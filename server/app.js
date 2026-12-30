import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { q } from './db.js';
import authRoutes from './routes/auth.js';
import fileRoutes from './routes/files.js';
import signRoutes from './routes/sign.js';
import formRoutes from './routes/forms.js';
import billingRoutes, { webhook } from './routes/billing.js';
import checklistRoutes from './routes/checklist.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { t, normLang, setLangSource } from '../public/shared/i18n.js';

const pub = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

// Paddle's checkout runs in an overlay from Paddle's own domains (only when billing is on).
const PADDLE = config.billing.enabled
  ? { script: ['https://cdn.paddle.com'], style: ['https://cdn.paddle.com'], img: ['https://cdn.paddle.com'], connect: ['https://*.paddle.com'], frame: ['https://buy.paddle.com', 'https://sandbox-buy.paddle.com'] }
  : { script: [], style: [], img: [], connect: [], frame: [] };

// Every request runs in the language the browser asked for (x-lang header, else Accept-Language).
const langStore = new AsyncLocalStorage();
setLangSource(() => langStore.getStore());

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // Without an Accept-Language header, acceptsLanguages() returns its first argument, so English goes first.
  app.use((req, res, next) => langStore.run(normLang(req.get('x-lang') || (req.get('accept-language') && req.acceptsLanguages('en', 'fr')) || 'en'), next));
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'", ...PADDLE.script], styleSrc: ["'self'", "'unsafe-inline'", ...PADDLE.style],
        imgSrc: ["'self'", 'data:', 'blob:', ...PADDLE.img], connectSrc: ["'self'", ...PADDLE.connect], fontSrc: ["'self'"],
        objectSrc: ["'none'"], workerSrc: ["'self'"], manifestSrc: ["'self'"], frameSrc: ["'self'", ...PADDLE.frame], frameAncestors: ["'none'"], baseUri: ["'self'"], formAction: ["'self'"],
        upgradeInsecureRequests: config.isProd ? [] : null,
      },
    },
    strictTransportSecurity: config.isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
    referrerPolicy: { policy: 'no-referrer' },
    crossOriginEmbedderPolicy: false,
  }));
  app.use((req, res, next) => { res.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()'); next(); });

  const limiter = (windowMin, max) => rateLimit({ windowMs: windowMin * 60_000, limit: max, standardHeaders: 'draft-7', legacyHeaders: false, message: () => ({ error: t('Too many requests. Wait a few minutes and try again.') }), skip: () => config.env === 'test' });
  app.use('/api/auth', limiter(15, 30));
  app.use('/api/sign', limiter(15, 80));
  app.use('/api/checklist', limiter(15, 400)); // a client may send many pages
  app.use('/api', limiter(15, 3000));

  app.post('/api/billing/webhook', express.raw({ type: '*/*', limit: '1mb' }), (req, res, next) => webhook(req, res).catch(next));
  app.use('/api', express.json({ limit: '2mb' }));
  // Same-origin check for any state-changing API call (defense in depth with SameSite cookies + CSRF tokens).
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if (origin && origin !== config.appUrl && !(config.env !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) {
      return res.status(403).json({ error: t('Cross-site request blocked.') });
    }
    next();
  });

  app.get('/healthz', async (req, res) => { await q('SELECT 1'); res.json({ ok: true }); });
  app.use('/api', authRoutes, checklistRoutes, fileRoutes, formRoutes, signRoutes, billingRoutes);
  app.use('/api', (req, res) => res.status(404).json({ error: t('Not found.') }));

  app.get('/sign/:token', (req, res) => res.sendFile(path.join(pub, 'sign.html')));
  app.get('/c/:token', (req, res) => res.sendFile(path.join(pub, 'checklist.html')));
  // The service worker and manifest must never be cached long, or updates get stuck.
  app.get(['/sw.js', '/manifest.webmanifest'], (req, res, next) => { res.set('Cache-Control', 'no-cache'); next(); });
  app.use(express.static(pub, { index: 'index.html', maxAge: config.isProd ? '1h' : 0 }));

  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: t('Files must be under {n} MB.', { n: config.maxUploadMb }) });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: t('Invalid request.') });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: t('Request is too large.') });
    const status = err.status || 500;
    if (status >= 500 && !err.expose) console.error(err);
    if (res.headersSent) return res.destroy();
    res.status(status).json({ error: err.expose ? t(err.message) : t('Something went wrong. Try again.') });
  });
  return app;
}
