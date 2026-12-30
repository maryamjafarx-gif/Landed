// Document checklists: the consultant sends one to a client (email, and a text message if set up);
// the client opens a secure link to upload each document and answer a few questions.
// Uploads land in the client's file, marked as sent by the client.
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { config, showLinks } from '../config.js';
import { one, many, q, tx } from '../db.js';
import { enc, dec, encJSON, decJSON, uuid, randomToken, sha256 } from '../lib/crypto.js';
import { requireAuth } from '../lib/auth.js';
import { audit, fileLog } from '../lib/audit.js';
import * as storage from '../lib/storage.js';
import { sendMail, layout, userLang } from '../lib/email.js';
import { sendSms, smsConfigured } from '../lib/sms.js';
import { loadFile } from '../lib/files.js';
import { fail, parse } from '../lib/http.js';
import { CT, pv, pname } from '../../public/shared/rules.js';
import EN from '../../public/shared/checklist/en.js';
import { buildChecklist, checklistUi, checklistLocale, CHECKLIST_LANGS, INFO_KEYS, RTL } from '../../public/shared/checklist.js';
import { t, withLang, normLang } from '../../public/shared/i18n.js';

const r = Router();
const MIME = { 'image/jpeg': [0xff, 0xd8, 0xff], 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/webp': [0x52, 0x49, 0x46, 0x46], 'application/pdf': [0x25, 0x50, 0x44, 0x46] };
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 1 } });
const MAX_UPLOADS = 300; // per link: plenty for every page of every passport, and a cap on abuse
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Which document type a checklist item is stored as (the consultant can change it). */
const docTypeFor = key => (/passport/i.test(key) ? 'Passport bio page' : /birth cert/i.test(key) ? 'Birth certificate' : /marriage/i.test(key) ? 'Marriage certificate'
  : /language/i.test(key) ? 'Language test result' : /assessment|tax/i.test(key) ? 'Tax assessment' : /acceptance/i.test(key) ? 'Letter of acceptance'
    : /job offer/i.test(key) ? 'Job offer' : /PR card/i.test(key) ? 'PR card' : 'Other');

/** The email: the whole checklist in the client's language, so they can always look back at it. */
function checklistEmail({ lang, client, names, rep, firm, application, url, items, expires }) {
  const u = checklistUi(lang);
  const dir = RTL.has(lang) ? 'rtl' : 'ltr';
  const date = new Date(expires).toLocaleDateString(checklistLocale(lang), { year: 'numeric', month: 'long', day: 'numeric' });
  const contact = [rep.email, rep.phone].filter(Boolean).join(' · ');
  const subject = u('subject', { rep: rep.name || firm });
  const li = list => list.map(i => `<li style="margin:0 0 12px"><b>${esc(i.title)}</b><br><span style="color:#334">${esc(i.how)}</span></li>`).join('');
  const html = layout({ heading: subject, paras: [u('hello', { name: client }), u('intro', { rep: rep.name || firm, application }), u('forEveryone', { names })], button: { label: u('button'), url }, foot: u('footer', { firm }), dir })
    // The list, tips and contact details go in just before the footer.
    .replace(/(<p style="font-size:12px;color:#667;margin-top:20px">)/, `<h3 style="font-size:17px;margin:22px 0 8px">${esc(u('listTitle'))}</h3><ol style="padding-${dir === 'rtl' ? 'right' : 'left'}:20px;margin:0">${li(items.docs)}</ol>`
      + (items.info.length ? `<h3 style="font-size:17px;margin:22px 0 8px">${esc(u('infoTitle'))}</h3><p style="margin:0 0 10px">${esc(u('infoBody'))}</p><ol style="padding-${dir === 'rtl' ? 'right' : 'left'}:20px;margin:0">${li(items.info)}</ol>` : '')
      + `<h3 style="font-size:17px;margin:22px 0 8px">${esc(u('tipsTitle'))}</h3><ul style="padding-${dir === 'rtl' ? 'right' : 'left'}:20px;margin:0">${['tip1', 'tip2', 'tip3', 'tip4', 'tip5'].map(k => `<li>${esc(u(k))}</li>`).join('')}</ul>`
      + `<h3 style="font-size:17px;margin:22px 0 8px">${esc(u('howToSend'))}</h3><p style="margin:0 0 10px">${esc(u('howToSendBody'))}</p>`
      + `<p style="margin:0 0 10px">${esc(u('questions', { rep: rep.name || firm, contact }))}</p><p style="font-size:13px;color:#556">${esc(u('linkNote', { date }))}</p>$1`);
  const text = [u('hello', { name: client }), '', u('intro', { rep: rep.name || firm, application }), u('forEveryone', { names }), '', `${u('button')}: ${url}`, '',
    `${u('listTitle')}:`, ...items.docs.map((i, n) => `${n + 1}. ${i.title}\n   ${i.how}`),
    ...(items.info.length ? ['', `${u('infoTitle')}:`, u('infoBody'), ...items.info.map((i, n) => `${n + 1}. ${i.title}\n   ${i.how}`)] : []),
    '', `${u('tipsTitle')}:`, ...['tip1', 'tip2', 'tip3', 'tip4', 'tip5'].map(k => `- ${u(k)}`), '', u('howToSendBody'), u('questions', { rep: rep.name || firm, contact }), u('linkNote', { date }), '', u('footer', { firm })].join('\n');
  return { subject, html, text };
}

/* ---------- consultant: send ---------- */
r.post('/files/:id/checklist', requireAuth(), async (req, res) => {
  if (!/^[0-9a-f-]{36}$/.test(req.params.id)) throw fail(404, 'File not found.');
  const x = await loadFile(req.user.firmId, req.params.id, { withDocs: false });
  if (!x) throw fail(404, 'File not found.');
  const b = parse(z.object({ personId: z.string().uuid(), lang: z.enum(CHECKLIST_LANGS).default('English'), sms: z.boolean().default(true) }), req.body);
  const p = x.people.find(q2 => q2.id === b.personId);
  if (!p) throw fail(400, 'Choose a person in this file.');
  const to = pv(p, 'email');
  if (!to) throw fail(400, t('Add an email for {name} first.', { name: pname(p) }));
  if (!pv(p, 'given') && !pv(p, 'family')) throw fail(400, 'Add the client’s name first.');
  const rep = x.rep;
  const firm = dec((await one('SELECT name_enc FROM firms WHERE id=$1', [req.user.firmId])).name_enc);
  const token = randomToken();
  const expires = new Date(Date.now() + config.checklistLinkDays * 864e5);
  const url = `${config.appUrl}/c/${token}`;
  const items = buildChecklist(x.type, b.lang);
  const application = withLang(normLang(b.lang), () => CT[x.type].n);
  const names = x.people.map(pname).join(', ');
  const mail = checklistEmail({ lang: b.lang, client: pname(p), names, rep: { ...rep, name: rep.name || firm }, firm: rep.firm || firm, application, url, items, expires });
  const phone = pv(p, 'phone');
  const id = uuid();
  await tx(async c => {
    await c.query("UPDATE checklist_requests SET status='revoked' WHERE file_id=$1 AND status='sent'", [x.id]);
    await c.query('INSERT INTO checklist_requests(id,file_id,person_id,token_hash,lang,email_enc,phone_enc,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [id, x.id, p.id, sha256(token), b.lang, enc(to), phone ? enc(phone) : null, expires]);
    await c.query('UPDATE client_files SET version=version+1, updated_at=now() WHERE id=$1', [x.id]);
    await audit({ firmId: req.user.firmId, fileId: x.id, userId: req.user.id, action: 'checklist.sent', detail: `Document checklist (${items.docs.length} documents, ${items.info.length} questions) sent to ${pname(p)} at ${to} (${b.lang})`, ip: req.ip }, c);
  });
  await sendMail({ firmId: req.user.firmId, to, subject: mail.subject, html: mail.html, text: mail.text, replyTo: rep.email || undefined });
  let sms = null;
  if (b.sms && phone) {
    sms = await sendSms(phone, checklistUi(b.lang)('sms', { rep: rep.name || firm, url }));
    await q('UPDATE checklist_requests SET sms_status=$2 WHERE id=$1', [id, sms]);
  }
  const file = await loadFile(req.user.firmId, x.id);
  file.log = await fileLog(req.user.firmId, x.id);
  res.json({ file, sms, smsConfigured: smsConfigured(), ...(showLinks() ? { devLink: url } : {}) });
});

/* ---------- client: the secure page ---------- */
async function byToken(token) {
  if (!/^[A-Za-z0-9_-]{30,60}$/.test(token)) throw Object.assign(fail(404, 'invalid'), { code: 'invalid' });
  const c = await one('SELECT cr.*, f.firm_id, f.owner_id, f.type FROM checklist_requests cr JOIN client_files f ON f.id=cr.file_id WHERE token_hash=$1', [sha256(token)]);
  if (!c) throw Object.assign(fail(404, 'invalid'), { code: 'invalid' });
  if (c.status !== 'sent' || new Date(c.expires_at) < new Date()) throw Object.assign(fail(410, 'expired'), { code: 'expired' });
  return c;
}
// The page shows its own message in the client's language for these two cases.
const linkError = (res, e) => (e.code ? res.status(e.status).json({ error: e.code }) : null);

r.get('/checklist/:token', async (req, res) => {
  let c; try { c = await byToken(req.params.token); } catch (e) { if (linkError(res, e)) return; throw e; }
  const x = await loadFile(c.firm_id, c.file_id, { withDocs: false });
  const p = x.people.find(q2 => q2.id === c.person_id);
  if (!c.viewed_at) {
    await q('UPDATE checklist_requests SET viewed_at=now() WHERE id=$1', [c.id]);
    await audit({ firmId: c.firm_id, fileId: c.file_id, actor: 'client', action: 'checklist.viewed', detail: `${pname(p)} opened the document checklist`, ip: req.ip });
  }
  const counts = Object.fromEntries((await many("SELECT checklist_item, count(*)::int AS n FROM documents WHERE file_id=$1 AND source='client' AND checklist_item IS NOT NULL GROUP BY checklist_item", [c.file_id])).map(d => [d.checklist_item, d.n]));
  const items = buildChecklist(x.type, c.lang);
  const u = checklistUi(c.lang);
  const firm = dec((await one('SELECT name_enc FROM firms WHERE id=$1', [c.firm_id])).name_enc);
  const ui = Object.fromEntries(Object.keys(EN.ui).map(k => [k, u(k)]));
  res.set('Cache-Control', 'no-store');
  res.json({
    lang: c.lang, dir: RTL.has(c.lang) ? 'rtl' : 'ltr', ui, client: pname(p), names: x.people.map(pname).join(', '),
    rep: { name: x.rep.name || firm, firm: x.rep.firm || firm, email: x.rep.email, phone: x.rep.phone },
    application: withLang(normLang(c.lang), () => CT[x.type].n), expiresAt: c.expires_at,
    docs: items.docs.map(i => ({ ...i, sent: counts[i.key] || 0 })), info: items.info, answers: decJSON(c.answers_enc, {}), maxMb: config.maxUploadMb,
  });
});

r.post('/checklist/:token/upload', upload.single('file'), async (req, res) => {
  let c; try { c = await byToken(req.params.token); } catch (e) { if (linkError(res, e)) return; throw e; }
  const item = String(req.body?.item || '');
  if (!CT[c.type].docs.includes(item)) throw fail(400, 'Unknown checklist item.');
  if (c.uploads >= MAX_UPLOADS) throw fail(429, 'Too many files were sent with this link. Contact your consultant.');
  const f = req.file;
  if (!f) throw fail(400, 'Choose a file to upload.');
  const magic = MIME[f.mimetype];
  if (!magic || !magic.every((byte, i) => f.buffer[i] === byte)) return res.status(415).json({ error: 'badType' });
  const key = await storage.put(c.file_id, f.buffer);
  const name = `${item} — ${f.originalname}`.replace(/[^\p{L}\p{N} ._()—-]/gu, '_').slice(0, 150);
  const x = await loadFile(c.firm_id, c.file_id, { withDocs: false });
  const p = x.people.find(q2 => q2.id === c.person_id);
  await tx(async cl => {
    await cl.query("INSERT INTO documents(id,file_id,person_id,doc_type,name_enc,mime,size,sha256,storage_key,source,checklist_item) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'client',$10)",
      [uuid(), c.file_id, c.person_id, docTypeFor(item), enc(name), f.mimetype, f.size, sha256(f.buffer), key, item]);
    await cl.query('UPDATE checklist_requests SET uploads=uploads+1, last_upload_at=now() WHERE id=$1', [c.id]);
    await cl.query('UPDATE client_files SET version=version+1, updated_at=now() WHERE id=$1', [c.file_id]);
    await audit({ firmId: c.firm_id, fileId: c.file_id, actor: 'client', action: 'checklist.uploaded', detail: `${pname(p)} sent “${item}” (${f.originalname.slice(0, 80)}) through the checklist link`, ip: req.ip }, cl);
  });
  await notifyRep(c, x, p);
  const n = (await one("SELECT count(*)::int AS n FROM documents WHERE file_id=$1 AND source='client' AND checklist_item=$2", [c.file_id, item])).n;
  res.status(201).json({ ok: true, item, sent: n });
});

r.post('/checklist/:token/answers', async (req, res) => {
  let c; try { c = await byToken(req.params.token); } catch (e) { if (linkError(res, e)) return; throw e; }
  const b = parse(z.object({ answers: z.partialRecord(z.enum(INFO_KEYS), z.string().max(5000)) }), req.body);
  const x = await loadFile(c.firm_id, c.file_id, { withDocs: false });
  const p = x.people.find(q2 => q2.id === c.person_id);
  const answers = Object.fromEntries(Object.entries(b.answers).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
  await tx(async cl => {
    await cl.query('UPDATE checklist_requests SET answers_enc=$2, answered_at=now() WHERE id=$1', [c.id, encJSON(answers)]);
    await cl.query('UPDATE client_files SET version=version+1, updated_at=now() WHERE id=$1', [c.file_id]);
    await audit({ firmId: c.firm_id, fileId: c.file_id, actor: 'client', action: 'checklist.answered', detail: `${pname(p)} answered ${Object.keys(answers).length} checklist questions`, ip: req.ip }, cl);
  });
  await notifyRep(c, x, p);
  res.json({ ok: true });
});

/** Tell the consultant something arrived — at most once an hour per checklist, so a 40-page passport is one email. */
async function notifyRep(c, x, p) {
  const due = await one("UPDATE checklist_requests SET notified_at=now() WHERE id=$1 AND (notified_at IS NULL OR notified_at < now() - interval '1 hour') RETURNING id", [c.id]);
  if (!due) return;
  const owner = await one('SELECT email, lang FROM users WHERE id=$1', [c.owner_id]);
  if (!owner) return;
  const url = `${config.appUrl}/#/files/${c.file_id}/checklist`;
  const m = withLang(owner.lang, () => ({
    subject: t('{name} is sending documents', { name: pname(p) }),
    text: t('{name} is sending documents and answers through the checklist link for {application}. Open the file to see them: {url}', { name: pname(p), application: CT[x.type].n, url }),
    html: layout({ heading: t('{name} is sending documents', { name: pname(p) }), paras: [t('{name} is sending documents and answers through the checklist link for {application}.', { name: pname(p), application: CT[x.type].n })], button: { label: t('Open the file'), url } }),
  }));
  await sendMail({ firmId: c.firm_id, to: owner.email, ...m }).catch(() => {});
}

export default r;
