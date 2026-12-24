import 'dotenv/config';
import path from 'node:path';

const env = process.env;
const bool = (v, d = false) => (v == null || v === '' ? d : /^(1|true|yes|on)$/i.test(v));

export const config = {
  env: env.NODE_ENV || 'development',
  isProd: env.NODE_ENV === 'production',
  port: +(env.PORT || 3000),
  appUrl: (env.APP_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, ''),
  databaseUrl: env.DATABASE_URL || 'postgres://landed:landed@localhost:5432/landed',
  masterKey: env.MASTER_KEY || '',
  storageDir: path.resolve(env.STORAGE_DIR || './data/uploads'),
  trustProxy: bool(env.TRUST_PROXY, false),
  allowSignup: bool(env.ALLOW_SIGNUP, true),
  sessionHours: +(env.SESSION_HOURS || 12),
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
  ai: {
    apiKey: env.ANTHROPIC_API_KEY || '',
    model: env.AI_MODEL || 'claude-opus-5-5',
  },
};

export function assertConfig() {
  const k = Buffer.from(config.masterKey, 'base64');
  if (k.length !== 32) {
    throw new Error('MASTER_KEY must be 32 random bytes, base64-encoded. Generate one with: npm run gen-key');
  }
  if (config.isProd && !config.appUrl.startsWith('https://')) {
    throw new Error('APP_URL must use https:// in production.');
  }
}
