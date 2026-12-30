import 'dotenv/config';
import path from 'node:path';
import crypto from 'node:crypto';

const env = process.env;
// A real server needs exactly 32 random bytes (base64). A demo server may use any
// long random string (e.g. one a host generates); it is hashed down to 32 bytes.
function masterKeyFrom(v, demo) {
  if (Buffer.from(v, 'base64').length === 32 || !demo || v.length < 32) return v;
  return crypto.createHash('sha256').update(v).digest('base64');
}
const bool = (v, d = false) => (v == null || v === '' ? d : /^(1|true|yes|on)$/i.test(v));

export const config = {
  env: env.NODE_ENV || 'development',
  isProd: env.NODE_ENV === 'production',
  port: +(env.PORT || 3000),
  // On Render, RENDER_EXTERNAL_URL is set automatically.
  appUrl: (env.APP_URL || env.RENDER_EXTERNAL_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, ''),
  // Demo server: signing/invite links are shown on screen when email isn't set up. Never for real clients.
  demo: bool(env.DEMO_MODE, false),
  databaseUrl: env.DATABASE_URL || 'postgres://landed:landed@localhost:5432/landed',
  masterKey: masterKeyFrom(env.MASTER_KEY || '', bool(env.DEMO_MODE, false)),
  storageDir: path.resolve(env.STORAGE_DIR || './data/uploads'),
  trustProxy: bool(env.TRUST_PROXY, false),
  allowSignup: bool(env.ALLOW_SIGNUP, true),
  sessionHours: +(env.SESSION_HOURS || 12),
  checklistLinkDays: +(env.CHECKLIST_LINK_DAYS || 60),
  // Text messages (optional): Twilio. Without these, checklists go by email only.
  sms: { sid: env.TWILIO_ACCOUNT_SID || '', token: env.TWILIO_AUTH_TOKEN || '', from: env.TWILIO_FROM || '' },
  idleMinutes: +(env.IDLE_MINUTES ?? 60), // signed out after this long without activity (0 = never)
  purgeDays: +(env.PURGE_DAYS || 90),     // a closed firm's data is deleted this many days after closing
  signLinkDays: +(env.SIGN_LINK_DAYS || 14),
  maxUploadMb: +(env.MAX_UPLOAD_MB || 15),
  mail: {
    host: env.SMTP_HOST || '',
    port: +(env.SMTP_PORT || 587),
    secure: bool(env.SMTP_SECURE, false),
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.MAIL_FROM || 'Landed <no-reply@localhost>',
  },
  // Who gets high/critical security alerts and IRCC change notices (comma-separated).
  alertEmails: (env.ALERT_EMAIL || '').split(',').map(s => s.trim()).filter(Boolean),
  bulkAlertPerHour: +(env.BULK_ALERT_PER_HOUR || 25),
  watch: {
    enabled: bool(env.WATCH_ENABLED, (env.NODE_ENV || 'development') === 'production'),
    hours: +(env.WATCH_EVERY_HOURS || 24),
    urls: (env.WATCH_URLS || '').split(/[\s,]+/).filter(Boolean),
  },
  // Subscriptions through Paddle (paddle.com). Off unless BILLING_ENABLED=true: then firms get a
  // free trial and need a subscription to keep adding and changing files (they can always view and export).
  billing: {
    enabled: bool(env.BILLING_ENABLED, false),
    env: env.PADDLE_ENV === 'production' ? 'production' : 'sandbox',
    clientToken: env.PADDLE_CLIENT_TOKEN || '',
    apiKey: env.PADDLE_API_KEY || '',
    webhookSecret: env.PADDLE_WEBHOOK_SECRET || '',
    priceMonthly: env.PADDLE_PRICE_MONTHLY || '',
    priceYearly: env.PADDLE_PRICE_YEARLY || '',
    trialDays: +(env.TRIAL_DAYS || 7),
    graceDays: +(env.BILLING_GRACE_DAYS || 7),
  },
  // Document reading. Either a Claude API key (direct) or an OpenRouter key.
  // If both are set, AI_PROVIDER picks; otherwise whichever key is present is used.
  ai: {
    provider: (env.AI_PROVIDER || (env.ANTHROPIC_API_KEY ? 'anthropic' : env.OPENROUTER_API_KEY ? 'openrouter' : 'anthropic')).toLowerCase(),
    apiKey: env.ANTHROPIC_API_KEY || '',
    model: env.AI_MODEL || 'claude-opus-5-5',
    openrouterKey: env.OPENROUTER_API_KEY || '',
    openrouterModel: env.OPENROUTER_MODEL || '~anthropic/claude-opus-latest',
    openrouterUrl: env.OPENROUTER_URL || 'https://openrouter.ai/api/v1/chat/completions',
  },
};

/** Show signing and invitation links on screen (development, or a demo server without email). */
export const showLinks = () => (config.env !== 'production' || config.demo) && !config.mail.host;

export function assertConfig() {
  const k = Buffer.from(config.masterKey, 'base64');
  if (k.length !== 32) {
    throw new Error('MASTER_KEY must be 32 random bytes, base64-encoded. Generate one with: npm run gen-key');
  }
  if (config.isProd && !config.appUrl.startsWith('https://')) {
    throw new Error('APP_URL must use https:// in production.');
  }
}
