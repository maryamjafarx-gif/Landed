import { suggestCities, hasCities } from '../lib/cities.js';
import { Router } from 'express';
import { z } from 'zod';
import QRCode from 'qrcode';
import { generateSecret, generateURI, verify as totpVerify } from 'otplib';
import { config, showLinks } from '../config.js';
import { one, many, q, tx } from '../db.js';
import { enc, dec, encJSON, decJSON, uuid, randomToken, sha256 } from '../lib/crypto.js';
import { hashPassword, verifyPassword, dummyVerify, passwordProblem, createSession, destroySession, requireAuth, requireOwner, loadSession, acceptTerms } from '../lib/auth.js';
import { TERMS_VERSION, legalDoc } from '../lib/legal.js';
import { t, lang, normLang, withLang } from '../../public/shared/i18n.js';
import { summary as billingSummary, trialEnd, syncSeats } from '../lib/billing.js';
import { audit } from '../lib/audit.js';
import { securityAlert, checkNewDevice, recentEvents } from '../lib/alerts.js';
import { watchStatus } from '../lib/watch.js';
import { sendMail, layout, mailConfigured } from '../lib/email.js';
import { aiConfigured } from '../lib/ai.js';
import { fail, parse } from '../lib/http.js';
import { ROLES } from '../../public/shared/rules.js';

const r = Router();
const email = z.string().trim().toLowerCase().email().max(200);
const str = (max = 300) => z.string().trim().max(max);

async function me(userId, csrf) {
  const u = await one('SELECT u.*, f.name_enc, f.sub_status, f.trial_ends_at, f.sub_cancel_at, f.sub_renews_at, f.sub_price_id, f.sub_customer_id FROM users u JOIN firms f ON f.id=u.firm_id WHERE u.id=$1', [userId]);
  return {
    user: { id: u.id, email: u.email, role: u.role, totp: u.totp_enabled, lang: u.lang },
    firm: { id: u.firm_id, name: dec(u.name_enc) },
    rep: { role: ROLES[0], name: '', lic: '', firm: '', addr: '', phone: '', email: '', ...decJSON(u.profile_enc, {}) },
    hasSignature: !!u.signature_enc,
    signature: dec(u.signature_enc),
    csrf,
    features: { email: mailConfigured(), ai: aiConfigured(), demo: config.demo },
    billing: (({ enabled, access: level, reason, trialEndsAt, status }) => ({ enabled, access: level, reason, trialEndsAt, status }))(billingSummary(u)),
    terms: { current: TERMS_VERSION, accepted: u.terms_version, ok: u.terms_version === TERMS_VERSION },
  };
}

/* ---------- sign up / sign in ---------- */
r.post('/auth/signup', async (req, res) => {
  if (!config.allowSignup) throw fail(403, 'New firm sign-up is turned off on this server.');
  const b = parse(z.object({ firmName: str(200).min(1), name: str(200).min(1), email, password: z.string(), acceptTerms: z.boolean().optional() }), req.body);
  if (b.acceptTerms !== true) throw fail(400, 'Please read and accept the Terms of Service and Privacy Policy.');
  const pp = passwordProblem(b.password, b.email); if (pp) throw fail(400, pp);
  if (await one('SELECT 1 FROM users WHERE email=$1', [b.email])) throw fail(409, 'An account with this email already exists.');
  const firmId = uuid(), userId = uuid(), ph = await hashPassword(b.password);
  await tx(async c => {
    await c.query('INSERT INTO firms(id,name_enc,trial_ends_at) VALUES ($1,$2,$3)', [firmId, enc(b.firmName), trialEnd()]);
    await c.query('INSERT INTO users(id,firm_id,email,password_hash,role,profile_enc) VALUES ($1,$2,$3,$4,$5,$6)',
      [userId, firmId, b.email, ph, 'owner', encJSON({ role: ROLES[0], name: b.name, firm: b.firmName, email: b.email, lic: '', addr: '', phone: '' })]);
    await acceptTerms(c, userId, req);
    await audit({ firmId, userId, action: 'firm.created', detail: `Firm account created by ${b.email}`, ip: req.ip }, c);
  });
  await checkNewDevice({ id: userId, firm_id: firmId, email: b.email }, req); // remember the first device
  const csrf = await createSession(res, req, userId);
  res.status(201).json(await me(userId, csrf));
});

r.post('/auth/login', async (req, res) => {
  const b = parse(z.object({ email, password: z.string().max(200) }), req.body);
  const u = await one('SELECT * FROM users WHERE email=$1', [b.email]);
  if (!u) { await dummyVerify(b.password); throw fail(401, 'Email or password is incorrect.'); }
  if (u.disabled) throw fail(403, 'This account has been turned off by your firm.');
  if ((await one('SELECT closed_at FROM firms WHERE id=$1', [u.firm_id]))?.closed_at) { await dummyVerify(b.password); throw fail(403, 'This firm’s Landed account has been closed.'); }
  if (u.locked_until && new Date(u.locked_until) > new Date()) throw fail(429, 'Too many attempts. Try again in 15 minutes, or reset your password.');
  if (!(await verifyPassword(u.password_hash, b.password))) {
    const n = u.failed_logins + 1;
    await q('UPDATE users SET failed_logins=$2, locked_until = CASE WHEN $2 >= 8 THEN now() + interval \'15 minutes\' ELSE NULL END WHERE id=$1', [u.id, n >= 8 ? 0 : n]);
    await audit({ firmId: u.firm_id, userId: u.id, action: 'auth.failed', detail: `Failed sign-in for ${u.email}`, ip: req.ip });
    if (n >= 8) await securityAlert({ firmId: u.firm_id, userId: u.id, kind: 'locked', severity: 'high', title: 'Account locked after repeated wrong passwords', detail: `Someone entered a wrong password for ${u.email} 8 times in a row. The account is locked for 15 minutes. If this wasn’t you, someone may be trying to get in.`, ip: req.ip });
    throw fail(401, 'Email or password is incorrect.');
  }
  await q('UPDATE users SET failed_logins=0, locked_until=NULL WHERE id=$1', [u.id]);
  if (u.totp_enabled) {
    await createSession(res, req, u.id, 'totp');
    return res.json({ totpRequired: true });
  }
  const csrf = await createSession(res, req, u.id);
  await audit({ firmId: u.firm_id, userId: u.id, action: 'auth.login', detail: `${u.email} signed in`, ip: req.ip });
  await checkNewDevice(u, req);
  res.json(await me(u.id, csrf));
});

r.post('/auth/totp', async (req, res) => {
  const s = await loadSession(req);
  if (!s || s.stage !== 'totp') throw fail(401, 'Please sign in again.');
  const b = parse(z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code') }), req.body);
  const u = await one('SELECT * FROM users WHERE id=$1', [s.user_id]);
  const ok = (await totpVerify({ secret: dec(u.totp_secret_enc), token: b.code, epochTolerance: 30 })).valid;
  if (!ok) {
    await audit({ firmId: u.firm_id, userId: u.id, action: 'auth.totp_failed', detail: `Wrong 2-step code for ${u.email}`, ip: req.ip });
    const fails = (await one("SELECT count(*)::int AS n FROM audit_log WHERE user_id=$1 AND action='auth.totp_failed' AND created_at > now() - interval '15 minutes'", [u.id])).n;
    if (fails >= 5) {
      await q('DELETE FROM sessions WHERE id_hash=$1', [s.id_hash]);
      await securityAlert({ firmId: u.firm_id, userId: u.id, kind: 'totp_failures', severity: 'high', title: 'Someone has your password but not your 2-step code', detail: `There were ${fails} wrong 2-step codes for ${u.email} after a correct password. Change your password now.`, ip: req.ip });
      throw fail(401, 'Too many wrong codes. Sign in again.');
    }
    throw fail(401, 'That code is not right. Codes change every 30 seconds.');
  }
  await q('DELETE FROM sessions WHERE id_hash=$1', [s.id_hash]);
  const csrf = await createSession(res, req, u.id);
  await audit({ firmId: u.firm_id, userId: u.id, action: 'auth.login', detail: `${u.email} signed in with 2-step verification`, ip: req.ip });
  await checkNewDevice(u, req);
  res.json(await me(u.id, csrf));
});

r.post('/auth/logout', async (req, res) => { await destroySession(req, res); res.json({ ok: true }); });

/* ---------- password reset ---------- */
r.post('/auth/forgot', async (req, res) => {
  const b = parse(z.object({ email }), req.body);
  const u = await one('SELECT id, firm_id, email, lang FROM users WHERE email=$1 AND NOT disabled', [b.email]);
  if (u) {
    const tok = randomToken();
    await q("INSERT INTO password_resets(token_hash,user_id,expires_at) VALUES ($1,$2, now() + interval '1 hour')", [sha256(tok), u.id]);
    const url = `${config.appUrl}/#reset=${tok}`;
    // In the account's own language, not the language of whoever asked.
    const mail = withLang(u.lang, () => ({
      subject: t('Reset your Landed password'),
      text: t('Reset your password: {url}\nThis link expires in 1 hour. If you didn\'t ask for this, ignore this email.', { url }),
      html: layout({ heading: t('Reset your password'), paras: [t('Someone asked to reset the password for your Landed account. If it was you, use the button below. The link expires in 1 hour.')], button: { label: t('Choose a new password'), url }, foot: t('If you didn’t ask for this, you can ignore this email.') }),
    }));
    await sendMail({ firmId: u.firm_id, to: u.email, ...mail }).catch(() => {});
    await audit({ firmId: u.firm_id, userId: u.id, action: 'auth.reset_requested', detail: `Password reset requested for ${u.email}`, ip: req.ip });
  }
  res.json({ ok: true }); // same reply whether or not the account exists
});

r.post('/auth/reset', async (req, res) => {
  const b = parse(z.object({ token: z.string().min(20), password: z.string() }), req.body);
  const row = await one('SELECT pr.*, u.email, u.firm_id FROM password_resets pr JOIN users u ON u.id=pr.user_id WHERE token_hash=$1 AND used_at IS NULL AND expires_at > now()', [sha256(b.token)]);
  if (!row) throw fail(400, 'This reset link is invalid or has expired.');
  const pp = passwordProblem(b.password, row.email); if (pp) throw fail(400, pp);
  await tx(async c => {
    await c.query('UPDATE users SET password_hash=$2, failed_logins=0, locked_until=NULL WHERE id=$1', [row.user_id, await hashPassword(b.password)]);
    await c.query('UPDATE password_resets SET used_at=now() WHERE token_hash=$1', [row.token_hash]);
    await c.query('DELETE FROM sessions WHERE user_id=$1', [row.user_id]);
    await audit({ firmId: row.firm_id, userId: row.user_id, action: 'auth.password_reset', detail: `Password reset for ${row.email}`, ip: req.ip }, c);
  });
  await securityAlert({ firmId: row.firm_id, userId: row.user_id, kind: 'password_reset', severity: 'medium', title: 'Your Landed password was reset', detail: `The password for ${row.email} was reset using an emailed link. All devices were signed out.`, ip: req.ip });
  res.json({ ok: true });
});

/* ---------- invitations ---------- */
r.get('/auth/invite/:token', async (req, res) => {
  const i = await one('SELECT i.email, f.name_enc FROM invites i JOIN firms f ON f.id=i.firm_id WHERE token_hash=$1 AND used_at IS NULL AND expires_at > now()', [sha256(req.params.token)]);
  if (!i) throw fail(404, 'This invitation is invalid or has expired.');
  res.json({ email: i.email, firm: dec(i.name_enc) });
});
r.post('/auth/accept-invite', async (req, res) => {
  const b = parse(z.object({ token: z.string().min(20), name: str(200).min(1), password: z.string(), acceptTerms: z.boolean().optional() }), req.body);
  if (b.acceptTerms !== true) throw fail(400, 'Please read and accept the Terms of Service and Privacy Policy.');
  const i = await one('SELECT * FROM invites WHERE token_hash=$1 AND used_at IS NULL AND expires_at > now()', [sha256(b.token)]);
  if (!i) throw fail(400, 'This invitation is invalid or has expired.');
  const pp = passwordProblem(b.password, i.email); if (pp) throw fail(400, pp);
  if (await one('SELECT 1 FROM users WHERE email=$1', [i.email])) throw fail(409, 'An account with this email already exists.');
  const userId = uuid();
  await tx(async c => {
    await c.query('INSERT INTO users(id,firm_id,email,password_hash,role,profile_enc) VALUES ($1,$2,$3,$4,$5,$6)', [userId, i.firm_id, i.email, await hashPassword(b.password), 'member', encJSON({ role: ROLES[0], name: b.name, email: i.email })]);
    await c.query('UPDATE invites SET used_at=now() WHERE token_hash=$1', [i.token_hash]);
    await acceptTerms(c, userId, req);
    await audit({ firmId: i.firm_id, userId, action: 'team.joined', detail: `${i.email} joined the firm`, ip: req.ip }, c);
  });
  await checkNewDevice({ id: userId, firm_id: i.firm_id, email: i.email }, req);
  const csrf = await createSession(res, req, userId);
  syncSeats(i.firm_id).catch(() => {}); // one more consultant on the subscription
  res.status(201).json(await me(userId, csrf));
});

/* ---------- signed-in user ---------- */
const auth = requireAuth();
r.get('/me', auth, async (req, res) => res.json(await me(req.user.id, req.csrf)));
r.put('/me/lang', auth, async (req, res) => {
  const b = parse(z.object({ lang: z.enum(['en', 'fr']) }), req.body);
  await q('UPDATE users SET lang=$2 WHERE id=$1', [req.user.id, b.lang]);
  res.json({ ok: true });
});
r.post('/me/accept-terms', auth, async (req, res) => {
  await tx(async c => {
    await acceptTerms(c, req.user.id, req);
    await audit({ firmId: req.user.firmId, userId: req.user.id, action: 'terms.accepted', detail: `Accepted ${TERMS_VERSION}`, ip: req.ip }, c);
  });
  res.json(await me(req.user.id, req.csrf));
});
/* Public: the Terms of Service and Privacy Policy. */
r.get('/legal/:doc', (req, res) => {
  const d = legalDoc(req.params.doc, normLang(req.query.lang || lang()));
  if (!d) throw fail(404, 'Not found.');
  res.set('Cache-Control', 'public, max-age=300').json(d);
});
r.get('/cities', auth, (req, res) => {
  const country = String(req.query.country || '').slice(0, 80), q = String(req.query.q || '').slice(0, 60);
  res.set('Cache-Control', 'private, max-age=3600').json({ cities: suggestCities(country, q), known: hasCities(country) });
});

r.put('/me/profile', auth, async (req, res) => {
  const b = parse(z.object({ role: z.enum(ROLES), name: str(200), lic: str(40), firm: str(200), addr: str(300), phone: str(60), email: z.union([email, z.literal('')]) }), req.body);
  await q('UPDATE users SET profile_enc=$2 WHERE id=$1', [req.user.id, encJSON(b)]);
  await audit({ firmId: req.user.firmId, userId: req.user.id, action: 'profile.updated', detail: 'Practitioner profile updated', ip: req.ip });
  res.json(await me(req.user.id, req.csrf));
});

r.put('/me/signature', auth, async (req, res) => {
  const b = parse(z.object({ dataUrl: z.string().max(400_000).regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/, 'must be a PNG image') }), req.body);
  await q('UPDATE users SET signature_enc=$2 WHERE id=$1', [req.user.id, enc(b.dataUrl)]);
  await audit({ firmId: req.user.firmId, userId: req.user.id, action: 'profile.signature', detail: 'Representative signature saved', ip: req.ip });
  await securityAlert({ firmId: req.user.firmId, userId: req.user.id, kind: 'signature_changed', severity: 'medium', title: 'Your representative signature was changed', detail: `A new signature was saved for ${req.user.email}. This signature goes on client documents.`, ip: req.ip });
  res.json(await me(req.user.id, req.csrf));
});

r.post('/me/password', auth, async (req, res) => {
  const b = parse(z.object({ current: z.string(), password: z.string() }), req.body);
  const u = await one('SELECT * FROM users WHERE id=$1', [req.user.id]);
  if (!(await verifyPassword(u.password_hash, b.current))) throw fail(400, 'Current password is incorrect.');
  const pp = passwordProblem(b.password, u.email); if (pp) throw fail(400, pp);
  await q('UPDATE users SET password_hash=$2 WHERE id=$1', [u.id, await hashPassword(b.password)]);
  await q('DELETE FROM sessions WHERE user_id=$1 AND id_hash<>$2', [u.id, req.sessionId]);
  await audit({ firmId: u.firm_id, userId: u.id, action: 'auth.password_changed', detail: 'Password changed; other sessions signed out', ip: req.ip });
  await securityAlert({ firmId: u.firm_id, userId: u.id, kind: 'password_changed', severity: 'medium', title: 'Your Landed password was changed', detail: `The password for ${u.email} was changed and other devices were signed out.`, ip: req.ip });
  res.json({ ok: true });
});

r.post('/me/totp/setup', auth, async (req, res) => {
  const secret = generateSecret();
  await q('UPDATE users SET totp_secret_enc=$2 WHERE id=$1 AND NOT totp_enabled', [req.user.id, enc(secret)]);
  const uri = generateURI({ issuer: 'Landed', label: req.user.email, secret });
  res.json({ secret, qr: await QRCode.toDataURL(uri) });
});
r.post('/me/totp/enable', auth, async (req, res) => {
  const b = parse(z.object({ code: z.string().trim().regex(/^\d{6}$/) }), req.body);
  const u = await one('SELECT * FROM users WHERE id=$1', [req.user.id]);
  if (!u.totp_secret_enc || !(await totpVerify({ secret: dec(u.totp_secret_enc), token: b.code, epochTolerance: 30 })).valid) throw fail(400, 'That code is not right. Scan the QR code again and enter the current code.');
  await q('UPDATE users SET totp_enabled=true WHERE id=$1', [u.id]);
  await audit({ firmId: u.firm_id, userId: u.id, action: 'auth.totp_enabled', detail: '2-step verification turned on', ip: req.ip });
  res.json(await me(u.id, req.csrf));
});
r.post('/me/totp/disable', auth, async (req, res) => {
  const b = parse(z.object({ password: z.string() }), req.body);
  const u = await one('SELECT * FROM users WHERE id=$1', [req.user.id]);
  if (!(await verifyPassword(u.password_hash, b.password))) throw fail(400, 'Password is incorrect.');
  await q('UPDATE users SET totp_enabled=false, totp_secret_enc=NULL WHERE id=$1', [u.id]);
  await audit({ firmId: u.firm_id, userId: u.id, action: 'auth.totp_disabled', detail: '2-step verification turned off', ip: req.ip });
  if (u.totp_enabled) await securityAlert({ firmId: u.firm_id, userId: u.id, kind: 'totp_disabled', severity: 'high', title: '2-step verification was turned off', detail: `2-step verification was turned off for ${u.email}. The account is now protected by its password only.`, ip: req.ip });
  res.json(await me(u.id, req.csrf));
});

/* ---------- team ---------- */
r.get('/team', auth, async (req, res) => {
  const users = await many('SELECT id, email, role, disabled, totp_enabled, profile_enc, created_at FROM users WHERE firm_id=$1 ORDER BY created_at', [req.user.firmId]);
  const invites = await many('SELECT email, expires_at FROM invites WHERE firm_id=$1 AND used_at IS NULL AND expires_at > now()', [req.user.firmId]);
  res.json({ users: users.map(u => ({ id: u.id, email: u.email, role: u.role, disabled: u.disabled, totp: u.totp_enabled, name: decJSON(u.profile_enc, {}).name || '' })), invites });
});
r.post('/team/invite', auth, requireOwner, async (req, res) => {
  const b = parse(z.object({ email }), req.body);
  if (await one('SELECT 1 FROM users WHERE email=$1', [b.email])) throw fail(409, 'That person already has a Landed account.');
  const tok = randomToken();
  await q("INSERT INTO invites(token_hash,firm_id,email,invited_by,expires_at) VALUES ($1,$2,$3,$4, now() + interval '7 days')", [sha256(tok), req.user.firmId, b.email, req.user.id]);
  const firm = dec((await one('SELECT name_enc FROM firms WHERE id=$1', [req.user.firmId])).name_enc);
  const url = `${config.appUrl}/#invite=${tok}`;
  // The invitee has no account yet, so the invitation goes out in the inviter's language.
  await sendMail({ firmId: req.user.firmId, to: b.email, subject: t('You’re invited to {firm} on Landed', { firm }), text: t('Join {firm} on Landed: {url}\nThe link expires in 7 days.', { firm, url }), html: layout({ heading: t('Join {firm} on Landed', { firm }), paras: [t('{email} invited you to prepare IRCC applications with {firm}.', { email: req.user.email, firm })], button: { label: t('Accept invitation'), url }, foot: t('The link expires in 7 days.') }) });
  await audit({ firmId: req.user.firmId, userId: req.user.id, action: 'team.invited', detail: `Invited ${b.email}`, ip: req.ip });
  await securityAlert({ firmId: req.user.firmId, userId: req.user.id, kind: 'team_invited', severity: 'low', title: 'New team member invited', detail: `${req.user.email} invited ${b.email} to the firm. They will see all client files once they join.`, ip: req.ip, email: false });
  res.status(201).json({ ok: true, ...(showLinks() ? { devLink: url } : {}) });
});
r.post('/team/:id/disable', auth, requireOwner, async (req, res) => {
  if (req.params.id === req.user.id) throw fail(400, 'You can’t turn off your own account.');
  const u = await one('UPDATE users SET disabled=NOT disabled WHERE id=$1 AND firm_id=$2 RETURNING email, disabled', [req.params.id, req.user.firmId]);
  if (!u) throw fail(404, 'Not found.');
  if (u.disabled) await q('DELETE FROM sessions WHERE user_id=$1', [req.params.id]);
  syncSeats(req.user.firmId).catch(() => {});
  await audit({ firmId: req.user.firmId, userId: req.user.id, action: 'team.access', detail: `${u.disabled ? 'Turned off' : 'Turned on'} access for ${u.email}`, ip: req.ip });
  res.json({ ok: true, disabled: u.disabled });
});

/* ---------- security page ---------- */
r.get('/security/events', auth, async (req, res) => res.json({ events: await recentEvents(req.user) }));
r.get('/security/watch', auth, requireOwner, async (req, res) => res.json({ pages: await watchStatus(), alertsTo: config.alertEmails.length > 0 }));

/* ---------- closing the firm's account ---------- */
r.post('/firm/close', auth, requireOwner, async (req, res) => {
  const b = parse(z.object({ password: z.string().max(200), confirm: z.string().max(200) }), req.body);
  const u = await one('SELECT u.password_hash, f.sub_status, f.sub_cancel_at FROM users u JOIN firms f ON f.id=u.firm_id WHERE u.id=$1', [req.user.id]);
  if (!(await verifyPassword(u.password_hash, b.password))) throw fail(400, 'That password is incorrect.');
  if (b.confirm.trim() !== 'CLOSE') throw fail(400, 'Type CLOSE in capital letters to confirm.');
  if (config.billing.enabled && ['active', 'trialing', 'past_due', 'paused'].includes(u.sub_status) && !u.sub_cancel_at) {
    throw fail(409, 'Cancel your subscription on the Billing page first, so you are not charged again.');
  }
  await q('UPDATE firms SET closed_at=now() WHERE id=$1', [req.user.firmId]);
  await q('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE firm_id=$1)', [req.user.firmId]);
  await audit({ firmId: req.user.firmId, userId: req.user.id, action: 'firm.closed', detail: `Firm account closed by the owner. All data will be deleted after ${config.purgeDays} days.`, ip: req.ip });
  await sendMail({
    firmId: req.user.firmId, to: req.user.email,
    subject: t('Your Landed account is closed'),
    text: t('Your firm’s Landed account was closed. Everyone has been signed out. All client files and documents will be permanently deleted in {n} days. If this was a mistake, reply to this email before then.', { n: config.purgeDays }),
    html: layout({ heading: t('Your Landed account is closed'), paras: [t('Your firm’s Landed account was closed. Everyone has been signed out. All client files and documents will be permanently deleted in {n} days. If this was a mistake, reply to this email before then.', { n: config.purgeDays })] }),
  }).catch(() => {});
  await destroySession(req, res);
  res.json({ ok: true, purgeDays: config.purgeDays });
});

export default r;
