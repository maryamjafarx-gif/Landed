// Security alerts. Each alert is stored (shown on the Security page), written to
// the audit trail, and emailed straight away to the person affected and the firm
// owner. High and critical alerts also go to ALERT_EMAIL (whoever runs the server).
// Repeats of the same alert for the same person within 15 minutes are stored but
// not emailed again, so an attack can't flood inboxes.
import { config } from '../config.js';
import { one, many, q } from '../db.js';
import { enc, dec, sha256 } from './crypto.js';
import { audit, verifyChain } from './audit.js';
import { sendMail, layout, userLang } from './email.js';
import { t, lang, locale, withLang } from '../../public/shared/i18n.js';

const SEV_LABEL = { low: 'Notice', medium: 'Security notice', high: 'Security alert', critical: 'URGENT security alert' };

export async function securityAlert({ firmId = null, userId = null, kind, severity = 'medium', title, detail = '', ip = null, email = true }) {
  const recent = await one(
    "SELECT 1 FROM security_events WHERE kind=$1 AND user_id IS NOT DISTINCT FROM $2 AND firm_id IS NOT DISTINCT FROM $3 AND emailed AND created_at > now() - interval '15 minutes'",
    [kind, userId, firmId]);
  const send = email && !recent;
  await q('INSERT INTO security_events(firm_id,user_id,kind,severity,title,detail_enc,ip,emailed) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
    [firmId, userId, kind, severity, title, enc(detail), ip, send]);
  if (firmId) await audit({ firmId, userId, actor: 'system', action: 'security.' + kind, detail: `${title}. ${detail}`.trim(), ip }).catch(() => {});
  if (!send) return;

  const to = new Set();
  if (userId) { const u = await one('SELECT email FROM users WHERE id=$1', [userId]); if (u) to.add(u.email); }
  if (firmId) for (const o of await many("SELECT email FROM users WHERE firm_id=$1 AND role='owner' AND NOT disabled", [firmId])) to.add(o.email);
  if (['high', 'critical'].includes(severity)) for (const a of config.alertEmails) to.add(a);
  if (!to.size) { console.warn(`[security] ${severity}: ${title} — ${detail}`); return; }

  // Stored in English; each email is written in its recipient's language (Landed users: their setting).
  const at = new Date();
  for (const addr of to) {
    const mail = withLang(await userLang({ email: addr }), () => {
      const tt = t(title), dd = t(detail);
      const when = at.toLocaleString(locale(), { dateStyle: 'full', timeStyle: 'long', timeZone: 'UTC' });
      const paras = [dd, ip ? t('When: {when} · IP address: {ip}', { when, ip }) : t('When: {when}', { when }),
        t('If this was you or someone on your team, you can ignore this email.'),
        t('If it wasn’t: change your password now, turn on 2-step verification, and check the Security page in Landed. If you think client data was exposed, follow the steps in your breach plan (docs/INCIDENT_RESPONSE.md) and contact your lawyer.')];
      const subject = `${t(SEV_LABEL[severity] || 'Security notice')}${lang() === 'fr' ? '\u00A0: ' : ': '}${tt}`;
      return { subject, text: paras.join('\n\n') + `\n\n${config.appUrl}/#security`, html: layout({ heading: tt, paras, button: { label: t('Open the Security page'), url: `${config.appUrl}/#security` } }) };
    });
    await sendMail({ firmId, to: addr, ...mail })
      .catch(e => console.error('[security] alert email failed:', e.message));
  }
}

/* ---------- checks called from the routes ---------- */

const ipPrefix = ip => {
  const v4 = String(ip || '').replace(/^::ffff:/, '');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v4)) return v4.split('.').slice(0, 2).join('.'); // same network area
  return String(ip || '').split(':').slice(0, 3).join(':');
};
const uaFamily = ua => {
  const s = String(ua || '');
  const os = /iPhone|iPad/.test(s) ? 'iOS' : /Android/.test(s) ? 'Android' : /Mac OS X/.test(s) ? 'Mac' : /Windows/.test(s) ? 'Windows' : /Linux/.test(s) ? 'Linux' : 'Other';
  const br = /Edg\//.test(s) ? 'Edge' : /Firefox\//.test(s) ? 'Firefox' : /Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : 'Other';
  return `${br} on ${os}`;
};

/** Call after a successful sign-in. Alerts when the browser/network combination is new for this person. */
export async function checkNewDevice(user, req) {
  const ua = req.get('user-agent');
  const fp = sha256(`${uaFamily(ua)}|${ipPrefix(req.ip)}`);
  const known = await many('SELECT fp_hash FROM known_devices WHERE user_id=$1', [user.id]);
  await q('INSERT INTO known_devices(user_id,fp_hash) VALUES ($1,$2) ON CONFLICT (user_id,fp_hash) DO UPDATE SET last_seen=now()', [user.id, fp]);
  if (known.length && !known.some(k => k.fp_hash === fp)) {
    await securityAlert({ firmId: user.firm_id, userId: user.id, kind: 'new_device', severity: 'medium', title: 'New sign-in to your Landed account',
      detail: `${user.email} signed in from a device or place not seen before (${uaFamily(ua)}).`, ip: req.ip });
  }
}

/** Many downloads of client data in a short time can mean a stolen account copying everything. */
const BULK_ACTIONS = ['file.exported', 'doc.viewed', 'sign.pdf_viewed', 'file.audit_pdf', 'form.official_filled'];
export async function checkBulkAccess(req) {
  const n = +(await one(`SELECT count(*)::int AS n FROM audit_log WHERE user_id=$1 AND action = ANY($2) AND created_at > now() - interval '1 hour'`, [req.user.id, BULK_ACTIONS])).n;
  if (n === config.bulkAlertPerHour || (n > config.bulkAlertPerHour && n % config.bulkAlertPerHour === 0)) {
    await securityAlert({ firmId: req.user.firmId, userId: req.user.id, kind: 'bulk_access', severity: 'high', title: 'Unusual amount of client data downloaded',
      detail: `${req.user.email} opened or downloaded ${n} client documents or packages in the last hour. That is more than usual.`, ip: req.ip });
  }
}

/** Daily: confirm nobody has edited or deleted audit history directly in the database. */
export async function checkAuditChains() {
  for (const f of await many('SELECT id FROM firms')) {
    const r = await verifyChain(f.id);
    if (!r.ok) {
      await securityAlert({ firmId: f.id, kind: 'audit_tampered', severity: 'critical', title: 'Audit trail has been altered',
        detail: `Entry ${r.brokenAt} of ${r.entries} in the audit history doesn't match. Someone may have changed the database directly. Treat this as a possible breach.` });
    }
  }
}

export async function recentEvents(user) {
  const rows = user.role === 'owner'
    ? await many('SELECT e.*, u.email FROM security_events e LEFT JOIN users u ON u.id=e.user_id WHERE e.firm_id=$1 ORDER BY e.id DESC LIMIT 100', [user.firmId])
    : await many('SELECT e.*, u.email FROM security_events e LEFT JOIN users u ON u.id=e.user_id WHERE e.user_id=$1 ORDER BY e.id DESC LIMIT 100', [user.id]);
  // Stored in English; shown in the reader's language (titles from the dictionary, details through its patterns).
  return rows.map(r => ({ at: r.created_at, kind: r.kind, severity: r.severity, title: t(r.title), detail: t(dec(r.detail_enc)), ip: r.ip, who: r.email, emailed: r.emailed }));
}

export function startSecurityJobs() {
  const day = 24 * 3600_000;
  setTimeout(() => checkAuditChains().catch(e => console.error('[security] audit check failed', e)), 60_000).unref();
  setInterval(() => checkAuditChains().catch(e => console.error('[security] audit check failed', e)), day).unref();
}
