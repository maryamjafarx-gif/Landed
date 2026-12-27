import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
import { config } from '../config.js';
import { one, q } from '../db.js';
import { randomToken, sha256, safeEqual } from './crypto.js';
import { TERMS_VERSION, TERMS_EXEMPT } from './legal.js';
import { access, BILLING_EXEMPT } from './billing.js';
import { t } from '../../public/shared/i18n.js';

export const COOKIE = config.isProd ? '__Host-landed' : 'landed_sid';

export const hashPassword = pw => argonHash(pw, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
export const verifyPassword = (h, pw) => argonVerify(h, pw).catch(() => false);
// Equalizes timing when the email doesn't exist.
const DUMMY = await hashPassword(randomToken());
export const dummyVerify = pw => verifyPassword(DUMMY, pw);

export function passwordProblem(pw, email = '') {
  if (typeof pw !== 'string' || pw.length < 12) return 'Use at least 12 characters.';
  if (pw.length > 200) return 'Password is too long.';
  if (email && pw.toLowerCase().includes(email.split('@')[0].toLowerCase()) && email.split('@')[0].length > 3) return 'Don’t use your email in your password.';
  if (/^(.)\1+$/.test(pw) || /^(password|123456|qwerty)/i.test(pw)) return 'Choose a less common password.';
  return null;
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function setCookie(res, value, maxAgeSec) {
  const attrs = [`${COOKIE}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAgeSec}`];
  if (config.isProd) attrs.push('Secure');
  res.append('Set-Cookie', attrs.join('; '));
}

export async function createSession(res, req, userId, stage = 'full') {
  const token = randomToken(), csrf = randomToken(24);
  const hours = stage === 'totp' ? 0.25 : config.sessionHours;
  await q('INSERT INTO sessions(id_hash,user_id,stage,csrf,ip,ua,expires_at) VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(secs => $7))',
    [sha256(token), userId, stage, csrf, req.ip, String(req.get('user-agent') || '').slice(0, 300), Math.round(hours * 3600)]);
  setCookie(res, token, Math.round(hours * 3600));
  return csrf;
}

export async function destroySession(req, res) {
  const t = parseCookies(req.headers.cookie)[COOKIE];
  if (t) await q('DELETE FROM sessions WHERE id_hash=$1', [sha256(t)]);
  setCookie(res, '', 0);
}

export async function loadSession(req) {
  const t = parseCookies(req.headers.cookie)[COOKIE];
  if (!t) return null;
  return one(`SELECT s.id_hash, s.stage, s.csrf, u.id AS user_id, u.firm_id, u.role, u.email, u.disabled, u.terms_version,
                     f.sub_status, f.trial_ends_at, f.sub_cancel_at
              FROM sessions s JOIN users u ON u.id = s.user_id JOIN firms f ON f.id = u.firm_id
              WHERE s.id_hash=$1 AND s.expires_at > now() AND f.closed_at IS NULL
                AND ($2 = 0 OR s.last_seen_at > now() - make_interval(mins => $2))`, [sha256(t), config.idleMinutes]);
}

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
export function requireAuth(stage = 'full') {
  return async (req, res, next) => {
    try {
      const s = await loadSession(req);
      if (!s || s.disabled || s.stage !== stage) return res.status(401).json({ error: t('Please sign in.') });
      if (!SAFE.has(req.method) && !safeEqual(req.get('x-csrf-token') || '', s.csrf)) return res.status(403).json({ error: t('Your session token is out of date. Reload the page.') });
      if (stage === 'full' && s.terms_version !== TERMS_VERSION && !TERMS_EXEMPT.has(`${req.method} ${req.baseUrl}${req.path}`)) {
        return res.status(403).json({ error: t('Please review and accept the updated Terms of Service and Privacy Policy.'), terms: true });
      }
      if (stage === 'full' && !SAFE.has(req.method) && access(s).level === 'readonly' && !BILLING_EXEMPT.some(re => re.test(`${req.method} ${req.baseUrl}${req.path}`))) {
        return res.status(402).json({ error: t('Your firm’s subscription isn’t active, so Landed is read-only. You can still view and export your files. Subscribe on the Billing page to continue working.'), billing: true });
      }
      // Activity keeps the session alive (written at most once a minute).
      q("UPDATE sessions SET last_seen_at=now() WHERE id_hash=$1 AND last_seen_at < now() - interval '1 minute'", [s.id_hash]).catch(() => {});
      req.user = { id: s.user_id, firmId: s.firm_id, role: s.role, email: s.email };
      req.sessionId = s.id_hash;
      req.csrf = s.csrf;
      next();
    } catch (e) { next(e); }
  };
}

export const requireOwner = (req, res, next) => (req.user.role === 'owner' ? next() : res.status(403).json({ error: t('Only the firm owner can do this.') }));

/** Record that a user accepted the current Terms of Service and Privacy Policy. */
export async function acceptTerms(c, userId, req) {
  await c.query('UPDATE users SET terms_version=$2, terms_accepted_at=now() WHERE id=$1', [userId, TERMS_VERSION]);
  await c.query('INSERT INTO terms_acceptances(user_id, version, ip, user_agent) VALUES ($1,$2,$3,$4)', [userId, TERMS_VERSION, req.ip, String(req.get('user-agent') || '').slice(0, 300)]);
}
