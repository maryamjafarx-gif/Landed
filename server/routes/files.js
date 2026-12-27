import { Router } from 'express';
import multer from 'multer';
import { ZipArchive } from 'archiver';
import { z } from 'zod';
import { config, showLinks } from '../config.js';
import { one, many, q, tx } from '../db.js';
import { enc, dec, encJSON, uuid, randomToken, sha256 } from '../lib/crypto.js';
import { requireAuth } from '../lib/auth.js';
import { audit, fileLog } from '../lib/audit.js';
import { checkBulkAccess } from '../lib/alerts.js';
import * as storage from '../lib/storage.js';
import { sendMail, signEmail } from '../lib/email.js';
import { readDocument } from '../lib/ai.js';
import { formSheetPdf, auditPdf } from '../lib/pdf.js';
import { loadFile, fileSummary, defaultData, snapshotHash, clientSnapshot, repFor } from '../lib/files.js';
import { fail, parse } from '../lib/http.js';
import {
  CT, PERSON_KEYS, PL, A, LANGS, DOC_TYPES, ID, REL, ROLE, adult, pname, pv, formsFor, esign, missing, repMissing, repDocs,
  readiness, whereTxt, appKeysFor,
} from '../../public/shared/rules.js';
// The application type is called `t` in several handlers, so the translator is `tr` here.
import { t as tr, withLang, normLang } from '../../public/shared/i18n.js';

const r = Router();
r.use('/files', requireAuth());

const MIME = { 'image/jpeg': [0xff, 0xd8, 0xff], 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/webp': [0x52, 0x49, 0x46, 0x46], 'application/pdf': [0x25, 0x50, 0x44, 0x46] };
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 1 } });

async function getFile(req) {
  if (!/^[0-9a-f-]{36}$/.test(req.params.id)) throw fail(404, 'File not found.');
  const x = await loadFile(req.user.firmId, req.params.id);
  if (!x) throw fail(404, 'File not found.');
  return x;
}
const log = (req, x, action, detail, c) => audit({ firmId: req.user.firmId, fileId: x.id, userId: req.user.id, action, detail, ip: req.ip }, c);
const clientView = async (firmId, id) => {
  const x = await loadFile(firmId, id);
  x.log = await fileLog(firmId, id);
  return x;
};
const bump = (c, id) => c.query('UPDATE client_files SET version=version+1, updated_at=now() WHERE id=$1', [id]);

/* ---------- list / create ---------- */
r.get('/files', async (req, res) => {
  const rows = await many('SELECT id FROM client_files WHERE firm_id=$1 AND NOT archived ORDER BY updated_at DESC LIMIT 500', [req.user.firmId]);
  const out = [];
  for (const { id } of rows) out.push(fileSummary(await loadFile(req.user.firmId, id, { withDocs: false })));
  res.json(out);
});

async function createFile(req, type, where, init) {
  const t = CT[type];
  const id = uuid();
  const data = { ...defaultData(), ...(init?.data || {}) };
  const roles = t.roles || ['pa'];
  await tx(async c => {
    await c.query('INSERT INTO client_files(id,firm_id,owner_id,type,where_,data_enc) VALUES ($1,$2,$3,$4,$5,$6)', [id, req.user.firmId, req.user.id, type, where, encJSON(data)]);
    for (const [i, role] of roles.entries()) {
      const p = init?.people?.[i] || {};
      await c.query('INSERT INTO people(id,file_id,role,position,data_enc) VALUES ($1,$2,$3,$4,$5)', [uuid(), id, role, i, encJSON({ rel: '', c: p.c || {}, travel: p.travel || [] })]);
    }
    await audit({ firmId: req.user.firmId, fileId: id, userId: req.user.id, action: 'file.created', detail: `File opened: ${t.n} (${whereTxt(where)})`, ip: req.ip }, c);
  });
  return id;
}

r.post('/files', async (req, res) => {
  const b = parse(z.object({ type: z.enum(Object.keys(CT)), where: z.enum(['in', 'out']) }), req.body);
  const t = CT[b.type];
  if (t.w !== 'both' && t.w !== b.where) throw fail(400, tr('{app} is only for applicants {where}.', { app: tr(t.n), where: tr(whereTxt(t.w)) }));
  const id = await createFile(req, b.type, b.where);
  res.status(201).json(await clientView(req.user.firmId, id));
});

r.post('/files/sample', async (req, res) => {
  const put = (o, aiSrc) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { v, src: aiSrc && ID.includes(k) ? aiSrc : 'typed', ok: !(aiSrc && ID.includes(k)) }]));
  const sp = { c: put({ family: 'MORRISON', given: 'DANIEL', dob: '1990-07-22', sex: 'M', birthCity: 'TORONTO', birthCountry: 'Canada', citizenship: 'Canada', passportNo: 'AB123456', passportCountry: 'Canada', passportIssue: '2021-04-10', passportExpiry: '2031-04-10', marital: 'Married', occupation: 'Software developer', email: 'daniel.m@example.com', phone: '+1 416 555 0142', address: '22 Queen St E, Toronto ON', residence: 'Canada' }) };
  const pa = { c: put({ family: 'AYDIN', given: 'SELIN', dob: '1994-03-18', sex: 'F', birthCity: 'IZMIR', birthCountry: 'Türkiye', citizenship: 'Türkiye', passportNo: 'U12345678', passportCountry: 'Türkiye', passportIssue: '2019-06-02', passportExpiry: '2031-02-14', marital: 'Married', occupation: 'Pastry chef', email: 'selin.aydin@example.com', phone: '+1 416 555 0199', address: '22 Queen St E, Toronto ON', residence: 'Canada' }, 'sample-passport.jpg'), travel: [{ date: '2023-08-04', country: 'Canada', dir: 'entry', port: 'Toronto Pearson', src: 'sample-stamps.jpg', ok: false }] };
  const exp = new Date(Date.now() + 200 * 864e5).toISOString().slice(0, 10);
  const data = { fee: '3500', app: { relStart: { v: '2021-02-14', src: 'typed', ok: true }, marriage: { v: '2024-09-07', src: 'sample-certificate.jpg', ok: false }, status: { v: 'Visitor', src: 'typed', ok: true }, statusExp: { v: exp, src: 'typed', ok: true } } };
  const id = await createFile(req, 'spouse', 'in', { people: [sp, pa], data });
  await audit({ firmId: req.user.firmId, fileId: id, userId: req.user.id, action: 'file.sample', detail: 'Sample file loaded (fictional people)', ip: req.ip });
  res.status(201).json(await clientView(req.user.firmId, id));
});

r.get('/files/:id', async (req, res) => {
  await getFile(req);
  res.json(await clientView(req.user.firmId, req.params.id));
});

/* ---------- save ---------- */
const cell = z.object({ v: z.string().max(1000), src: z.string().max(300), ok: z.boolean(), miss: z.boolean().optional() });
const travelRow = z.object({ date: z.string().max(10), country: z.string().max(100), dir: z.enum(['entry', 'exit', 'unknown']), port: z.string().max(150), src: z.string().max(300), ok: z.boolean() });
const personIn = z.object({
  id: z.string().uuid(),
  role: z.enum(['pa', 'sp', 'dep']),
  rel: z.union([z.enum(REL), z.literal('')]),
  c: z.partialRecord(z.enum(PERSON_KEYS), cell),
  travel: z.array(travelRow).max(400),
});
const saveIn = z.object({
  version: z.number().int(),
  data: z.object({
    app: z.partialRecord(z.enum(Object.keys(A)), cell), fee: z.string().max(40), sched: z.string().max(300), disb: z.string().max(300),
    docs: z.record(z.string().max(200), z.boolean()), lang: z.enum(LANGS), disc: z.boolean(), stage: z.enum(['', 'irb']), transfer: z.string().max(300),
  }),
  people: z.array(personIn).min(1).max(20),
});

r.put('/files/:id', async (req, res) => {
  const x = await getFile(req);
  const b = parse(saveIn, req.body);
  if (b.version !== x.version) throw fail(409, 'This file was changed somewhere else. Reload to get the latest version.');
  const fixed = x.people.filter(p => p.role !== 'dep');
  for (const p of fixed) {
    const n = b.people.find(q => q.id === p.id);
    if (!n || n.role !== p.role) throw fail(400, tr('{role} can’t be removed from this file.', { role: tr(ROLE[p.role]) }));
  }
  if (b.people.filter(p => p.role !== 'dep').length !== fixed.length) throw fail(400, 'Only family members can be added.');
  if (!CT[x.type].deps && b.people.some(p => p.role === 'dep')) throw fail(400, 'This application type has no family members.');
  for (const k of Object.keys(b.data.app)) if (!CT[x.type].app.includes(k)) delete b.data.app[k];
  for (const k of Object.keys(b.data.docs)) if (!CT[x.type].docs.includes(k)) delete b.data.docs[k];

  const notes = [];
  for (const p of b.people) {
    const old = x.people.find(q => q.id === p.id);
    const name = pname(p);
    if (!old) { notes.push(`Added family member ${name}`); continue; }
    const changed = PERSON_KEYS.filter(k => (old.c[k]?.v || '') !== (p.c[k]?.v || ''));
    if (changed.length) notes.push(`${name}: updated ${changed.map(k => PL[k]).join(', ')}`);
    const verified = PERSON_KEYS.filter(k => old.c[k] && !old.c[k].ok && p.c[k]?.ok && old.c[k].v === p.c[k].v);
    if (verified.length) notes.push(`${name}: verified ${verified.map(k => PL[k]).join(', ')}`);
    if (old.travel.length !== p.travel.length || JSON.stringify(old.travel) !== JSON.stringify(p.travel)) notes.push(`${name}: travel history updated`);
  }
  for (const p of x.people) if (!b.people.some(q => q.id === p.id)) notes.push(`Removed ${pname(p)}`);
  const appChanged = Object.keys(A).filter(k => (x.app[k]?.v || '') !== (b.data.app[k]?.v || ''));
  if (appChanged.length) notes.push(`Application details: updated ${appChanged.map(k => A[k][0]).join(', ')}`);
  const appVerified = Object.keys(b.data.app).filter(k => x.app[k] && !x.app[k].ok && b.data.app[k].ok);
  if (appVerified.length) notes.push(`Verified ${appVerified.map(k => A[k][0]).join(', ')}`);
  if (b.data.disc && !x.disc) notes.push('Representative accepted the responsibility statement');
  if (b.data.stage !== x.stage) notes.push(b.data.stage === 'irb' ? 'Claim referred to the IRB' : 'Claim stage set back to IRCC');
  if (b.data.transfer && b.data.transfer !== x.transfer) notes.push('IRB representation transferred to ' + b.data.transfer);
  if (b.data.fee !== x.fee || b.data.sched !== x.sched || b.data.disb !== x.disb) notes.push('Service agreement terms updated');
  const docChanged = CT[x.type].docs.filter(d => !!x.docs[d] !== !!b.data.docs[d]);
  if (docChanged.length) notes.push(`Supporting documents checklist: ${docChanged.map(d => `${d} ${b.data.docs[d] ? 'collected' : 'unchecked'}`).join('; ')}`);

  await tx(async c => {
    const ids = b.people.map(p => p.id);
    await c.query('DELETE FROM people WHERE file_id=$1 AND role=\'dep\' AND NOT (id = ANY($2::uuid[]))', [x.id, ids]);
    for (const [i, p] of b.people.entries()) {
      const data = encJSON({ rel: p.role === 'dep' ? (p.rel || 'Spouse or partner') : '', c: p.c, travel: p.travel });
      const upd = await c.query('UPDATE people SET position=$3, data_enc=$4 WHERE id=$1 AND file_id=$2', [p.id, x.id, i, data]);
      if (!upd.rowCount) {
        if (p.role !== 'dep') throw fail(400, 'Unknown person.');
        if ((await c.query('SELECT 1 FROM people WHERE id=$1', [p.id])).rowCount) throw fail(400, 'Person id already in use.');
        await c.query('INSERT INTO people(id,file_id,role,position,data_enc) VALUES ($1,$2,\'dep\',$3,$4)', [p.id, x.id, i, data]);
      }
    }
    const v = await c.query('UPDATE client_files SET data_enc=$2, version=version+1, updated_at=now() WHERE id=$1 AND version=$3', [x.id, encJSON(b.data), b.version]);
    if (!v.rowCount) throw fail(409, 'This file was changed somewhere else. Reload to get the latest version.');
    for (const n of notes) await log(req, x, 'file.updated', n, c);
  });
  res.json(await clientView(req.user.firmId, x.id));
});

r.patch('/files/:id/owner', async (req, res) => {
  const x = await getFile(req);
  const b = parse(z.object({ ownerId: z.string().uuid() }), req.body);
  if (req.user.role !== 'owner' && req.user.id !== x.ownerId) throw fail(403, 'Only the representative on the file or the firm owner can reassign it.');
  const u = await one('SELECT id, email FROM users WHERE id=$1 AND firm_id=$2 AND NOT disabled', [b.ownerId, req.user.firmId]);
  if (!u) throw fail(404, 'Team member not found.');
  await tx(async c => {
    await c.query('UPDATE client_files SET owner_id=$2 WHERE id=$1', [x.id, u.id]);
    await bump(c, x.id);
    await log(req, x, 'file.reassigned', `Representative on file changed to ${u.email}`, c);
  });
  res.json(await clientView(req.user.firmId, x.id));
});

r.delete('/files/:id', async (req, res) => {
  const x = await getFile(req);
  if (req.user.role !== 'owner' && req.user.id !== x.ownerId) throw fail(403, 'Only the representative on the file or the firm owner can delete it.');
  await q('DELETE FROM client_files WHERE id=$1 AND firm_id=$2', [x.id, req.user.firmId]);
  await storage.delPrefix(x.id);
  await audit({ firmId: req.user.firmId, fileId: x.id, userId: req.user.id, action: 'file.deleted', detail: `File deleted: ${CT[x.type].n} for ${pname(x.people[0])}`, ip: req.ip });
  res.json({ ok: true });
});

/* ---------- documents ---------- */
r.post('/files/:id/docs', upload.single('file'), async (req, res) => {
  const x = await getFile(req);
  const b = parse(z.object({ personId: z.string().uuid(), docType: z.enum(DOC_TYPES) }), req.body);
  const p = x.people.find(q => q.id === b.personId);
  if (!p) throw fail(400, 'Choose a person in this file.');
  const f = req.file;
  if (!f) throw fail(400, 'Choose a file to upload.');
  const magic = MIME[f.mimetype];
  if (!magic || !magic.every((byte, i) => f.buffer[i] === byte)) throw fail(415, 'Upload a JPEG, PNG, WebP or PDF file.');
  const key = await storage.put(x.id, f.buffer);
  const id = uuid();
  const name = f.originalname.replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 150);
  await tx(async c => {
    await c.query('INSERT INTO documents(id,file_id,person_id,doc_type,name_enc,mime,size,sha256,storage_key,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [id, x.id, p.id, b.docType, enc(name), f.mimetype, f.size, sha256(f.buffer), key, req.user.id]);
    await bump(c, x.id);
    await log(req, x, 'doc.uploaded', `Uploaded ${b.docType} for ${pname(p)}: ${name}`, c);
  });
  res.status(201).json(await clientView(req.user.firmId, x.id));
});

async function getDoc(req, x) {
  const d = await one('SELECT * FROM documents WHERE id=$1 AND file_id=$2', [req.params.docId, x.id]);
  if (!d) throw fail(404, 'Document not found.');
  return d;
}

r.get('/files/:id/docs/:docId', async (req, res) => {
  const x = await getFile(req);
  const d = await getDoc(req, x);
  const buf = await storage.get(d.storage_key);
  await log(req, x, 'doc.viewed', `Opened document ${dec(d.name_enc)}`);
  await checkBulkAccess(req);
  res.set({ 'Content-Type': d.mime, 'Content-Disposition': `${req.query.dl ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(dec(d.name_enc))}`, 'Cache-Control': 'no-store' });
  res.send(buf);
});

r.patch('/files/:id/docs/:docId', async (req, res) => {
  const x = await getFile(req);
  const d = await getDoc(req, x);
  const b = parse(z.object({ docType: z.enum(DOC_TYPES) }), req.body);
  await tx(async c => { await c.query('UPDATE documents SET doc_type=$2 WHERE id=$1', [d.id, b.docType]); await bump(c, x.id); });
  res.json(await clientView(req.user.firmId, x.id));
});

r.delete('/files/:id/docs/:docId', async (req, res) => {
  const x = await getFile(req);
  const d = await getDoc(req, x);
  await tx(async c => {
    await c.query('DELETE FROM documents WHERE id=$1', [d.id]);
    await bump(c, x.id);
    await log(req, x, 'doc.deleted', `Deleted document ${dec(d.name_enc)}`, c);
  });
  await storage.del(d.storage_key);
  res.json(await clientView(req.user.firmId, x.id));
});

/** Read a document with AI and merge the values in as unverified. */
r.post('/files/:id/docs/:docId/read', async (req, res) => {
  const x = await getFile(req);
  const d = await getDoc(req, x);
  const p = x.people.find(q => q.id === d.person_id);
  if (!p) throw fail(400, 'This document is not linked to a person.');
  const name = dec(d.name_enc);
  await q("UPDATE documents SET ai_status='reading' WHERE id=$1", [d.id]);
  let out;
  try {
    out = await readDocument({ buf: await storage.get(d.storage_key), mime: d.mime, docType: d.doc_type, applicationName: withLang('en', () => CT[x.type].n) /* the AI prompt is always English */, appKeys: appKeysFor(x) });
  } catch (e) {
    await q("UPDATE documents SET ai_status='failed' WHERE id=$1", [d.id]);
    throw e;
  }
  if (out.retake) {
    await q("UPDATE documents SET ai_status='retake' WHERE id=$1", [d.id]);
    await log(req, x, 'doc.ai_retake', `${name} was too hard to read; nothing filled in (${out.quality.issues.join(', ') || 'poor quality'})`);
    return res.json({ file: await clientView(req.user.firmId, x.id), read: { count: 0, unclear: [], retake: out.retake, flagged: [] } });
  }
  let got = 0;
  await tx(async c => {
    const row = (await c.query('SELECT data_enc FROM people WHERE id=$1 FOR UPDATE', [p.id])).rows[0];
    const pd = JSON.parse(dec(row.data_enc));
    for (const [k, v] of Object.entries(out.fields)) { pd.c[k] = { v, src: name, ok: false }; got++; }
    // Printed but unreadable: mark red so the person types it in (never overwrite a value already there).
    for (const k of out.flagged) if (!pd.c[k]?.v) pd.c[k] = { v: '', src: name, ok: false, miss: true };
    for (const s of out.stamps) { pd.travel.push({ ...s, src: name, ok: false }); got++; }
    await c.query('UPDATE people SET data_enc=$2 WHERE id=$1', [p.id, encJSON(pd)]);
    if (Object.keys(out.app).length) {
      const fr = (await c.query('SELECT data_enc FROM client_files WHERE id=$1 FOR UPDATE', [x.id])).rows[0];
      const fd = JSON.parse(dec(fr.data_enc));
      for (const [k, v] of Object.entries(out.app)) { fd.app[k] = { v, src: name, ok: false }; got++; }
      await c.query('UPDATE client_files SET data_enc=$2 WHERE id=$1', [x.id, encJSON(fd)]);
    }
    await c.query("UPDATE documents SET ai_status='read' WHERE id=$1", [d.id]);
    await bump(c, x.id);
    await log(req, x, 'doc.ai_read', `AI read ${got} values from ${name} for ${pname(p)}${out.mrz ? (out.mrz.valid ? ' (MRZ check digits valid)' : ' (MRZ check digits failed)') : ''}`, c);
  });
  res.json({ file: await clientView(req.user.firmId, x.id), read: { count: got, unclear: out.unclear, mrz: out.mrz, flagged: out.flagged, quality: out.quality.overall } });
});

/* ---------- signing ---------- */
function signProblems(x, p, rep) {
  if (!adult(p)) return 'Only adults sign. A parent or guardian signs for a minor.';
  if (!pv(p, 'email')) return tr('Add an email for {name} first.', { name: pname(p) });
  const ds = esign(x, p);
  const miss = [...new Set(ds.flatMap(fm => missing(p, fm.req)))];
  if (miss.length) return tr('{name} is missing: {fields}.', { name: pname(p), fields: miss.map(k => tr(PL[k])).join(', ') });
  if (repMissing(rep).length) return 'Complete your practitioner profile before sending documents.';
  if (ds.some(fm => fm.agr) && !x.fee) return 'Set the fee in the service agreement first.';
  return null;
}

async function issueLink(req, x, p, { lang, reminder = 0 }) {
  const rep = x.rep;
  // What the client signs is built in the language it is sent in (see clientSnapshot), so its fingerprint
  // doesn't depend on the consultant's screen language.
  const snap = clientSnapshot(x, p, rep, lang);
  const token = randomToken();
  const expires = new Date(Date.now() + config.signLinkDays * 864e5);
  const to = pv(p, 'email');
  const firm = dec((await one('SELECT name_enc FROM firms WHERE id=$1', [req.user.firmId])).name_enc);
  const url = `${config.appUrl}/sign/${token}`;
  const portal = formsFor(x, p).some(fm => fm.ch === 'portal');
  const mail = signEmail({ lang, signer: pname(p), rep: rep.name, firm: rep.firm || firm, application: withLang(normLang(lang), () => tr(CT[x.type].n)), url, expires, portal, reminder: reminder > 0 });
  await tx(async c => {
    await c.query("UPDATE sign_requests SET status='revoked' WHERE person_id=$1 AND status='sent'", [p.id]);
    await c.query('INSERT INTO sign_requests(id,file_id,person_id,token_hash,status,lang,email_enc,snapshot_enc,snapshot_hash,reminders,expires_at) VALUES ($1,$2,$3,$4,\'sent\',$5,$6,$7,$8,$9,$10)',
      [uuid(), x.id, p.id, sha256(token), lang, enc(to), encJSON(snap), snapshotHash(snap), reminder, expires]);
    await bump(c, x.id);
    await log(req, x, reminder ? 'sign.reminded' : 'sign.sent', `${reminder ? 'Reminder with a new signing link' : 'Signing link'} sent to ${pname(p)} at ${to} (${lang}) for ${snap.docs.map(d => d.code).join(', ')}`, c);
  });
  await sendMail({ firmId: req.user.firmId, to, subject: mail.subject, html: mail.html, text: mail.text, replyTo: rep.email || undefined });
  return { url };
}

r.post('/files/:id/people/:pid/sign', async (req, res) => {
  const x = await getFile(req);
  const p = x.people.find(q => q.id === req.params.pid);
  if (!p) throw fail(404, 'Person not found.');
  const b = parse(z.object({ lang: z.enum(LANGS).default('English') }), req.body);
  const prob = signProblems(x, p, x.rep);
  if (prob) throw fail(400, prob);
  if (p.req.status === 'signed') throw fail(400, tr('{name} has already signed the current version.', { name: pname(p) }));
  const { url } = await issueLink(req, x, p, { lang: b.lang });
  res.json({ file: await clientView(req.user.firmId, x.id), ...(showLinks() ? { devLink: url } : {}) });
});

r.post('/files/:id/people/:pid/remind', async (req, res) => {
  const x = await getFile(req);
  const p = x.people.find(q => q.id === req.params.pid);
  if (!p || !['sent', 'expired'].includes(p.req.status)) throw fail(400, 'There is no open signing request for this person.');
  const prob = signProblems(x, p, x.rep);
  if (prob) throw fail(400, prob);
  const { url } = await issueLink(req, x, p, { lang: p.req.lang, reminder: (p.req.rem || 0) + 1 });
  res.json({ file: await clientView(req.user.firmId, x.id), ...(showLinks() ? { devLink: url } : {}) });
});

r.post('/files/:id/people/:pid/revoke', async (req, res) => {
  const x = await getFile(req);
  const p = x.people.find(q => q.id === req.params.pid);
  if (!p) throw fail(404, 'Person not found.');
  await tx(async c => {
    await c.query("UPDATE sign_requests SET status='revoked' WHERE person_id=$1 AND status IN ('sent','signed')", [p.id]);
    await bump(c, x.id);
    await log(req, x, 'sign.revoked', `Signing request for ${pname(p)} cancelled; a new signature will be needed`, c);
  });
  res.json(await clientView(req.user.firmId, x.id));
});

r.get('/files/:id/people/:pid/signed.pdf', async (req, res) => {
  const x = await getFile(req);
  const s = await one("SELECT signed_pdf_key FROM sign_requests WHERE file_id=$1 AND person_id=$2 AND status='signed' ORDER BY signed_at DESC LIMIT 1", [x.id, req.params.pid]);
  if (!s?.signed_pdf_key) throw fail(404, 'No signed copy yet.');
  await log(req, x, 'sign.pdf_viewed', 'Opened a signed copy');
  await checkBulkAccess(req);
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="signed.pdf"', 'Cache-Control': 'no-store' });
  res.send(await storage.get(s.signed_pdf_key));
});

r.post('/files/:id/rep-sign', async (req, res) => {
  const x = await getFile(req);
  if (req.user.id !== x.ownerId) throw fail(403, 'Only the representative on this file can sign as representative.');
  const { signature } = await repFor(req.user.id);
  if (!signature) throw fail(400, 'Save your signature in your profile first.');
  if (repMissing(x.rep).length) throw fail(400, 'Complete your practitioner profile first.');
  const rs = {};
  const at = new Date().toISOString();
  for (const [p, fm] of repDocs(x)) rs[p.id + ':' + fm.code] = { at, hash: snapshotHash(clientSnapshot(x, p, x.rep)) };
  await tx(async c => {
    await c.query('UPDATE client_files SET rs=$2 WHERE id=$1', [x.id, JSON.stringify(rs)]);
    await bump(c, x.id);
    await log(req, x, 'sign.rep', `Representative signed ${repDocs(x).map(([p, fm]) => `${fm.code} (${pname(p)})`).join(', ')}`, c);
  });
  res.json(await clientView(req.user.firmId, x.id));
});

/* ---------- audit + export ---------- */
r.get('/files/:id/audit.pdf', async (req, res) => {
  const x = await getFile(req);
  await log(req, x, 'file.audit_pdf', 'Downloaded the audit trail');
  await checkBulkAccess(req);
  const pdf = await auditPdf(tr('Audit trail — {app} — {name}', { app: tr(CT[x.type].n), name: pname(x.people[0]) }), (await fileLog(req.user.firmId, x.id)).reverse());
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="audit-trail.pdf"', 'Cache-Control': 'no-store' });
  res.send(pdf);
});

r.post('/files/:id/export', async (req, res) => {
  const x = await getFile(req);
  const rd = readiness(x, x.rep);
  if (!rd.ready) throw fail(400, 'This file is not ready to export yet. Open Review & export to see what is left.');
  const t = CT[x.type];
  const safeName = s => s.replace(/[^\p{L}\p{N} ._-]/gu, '_').trim() || 'file';
  const signed = await many("SELECT person_id, signed_pdf_key, signed_at, signature_enc FROM sign_requests WHERE file_id=$1 AND status='signed'", [x.id]);
  const docs = await many('SELECT * FROM documents WHERE file_id=$1', [x.id]);

  await tx(async c => {
    await c.query('UPDATE client_files SET exported_at=now() WHERE id=$1', [x.id]);
    await bump(c, x.id);
    await log(req, x, 'file.exported', 'Application package built and downloaded', c);
  });
  await checkBulkAccess(req);

  const zip = new ZipArchive({ zlib: { level: 9 } });
  res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': ((n) => `attachment; filename="${n.normalize('NFD').replace(/[^\x20-\x7e]/g, '')}"; filename*=UTF-8''${encodeURIComponent(n)}`)(`${safeName(`${pname(x.people.find(p => p.role !== 'sp') || x.people[0])} - ${t.n}`)}.zip`), 'Cache-Control': 'no-store' });
  zip.on('error', e => res.destroy(e));
  zip.pipe(res);

  // The package is for the representative, so it is in their language (this request's).
  const appName = tr(t.n), where = tr(whereTxt(x.where));
  const roleOf = p => (p.role === 'dep' ? tr(p.rel) : tr(ROLE[p.role]));
  const CH = { pdf: 'PDF form', portal: 'IRCC portal', online: 'online' };
  const index = [`${appName} (${where})`, tr('Built {date} by {name} ({role}, {lic})', { date: new Date().toISOString(), name: x.rep.name, role: tr(x.rep.role), lic: x.rep.lic }), ''];
  for (const p of x.people) {
    const pn = safeName(pname(p));
    const s = signed.filter(q => q.person_id === p.id).sort((a, b) => b.signed_at - a.signed_at)[0];
    index.push(`${pname(p)} — ${roleOf(p)}`);
    for (const fm of formsFor(x, p)) {
      const rows = fm.req.map(k => [tr(PL[k]), pv(p, k)]);
      if (fm === formsFor(x, p)[0] && p.role !== 'sp') for (const k of appKeysFor(x)) if (x.app[k]?.v) rows.push([tr(A[k][0]), x.app[k].v]);
      const sig = fm.ch === 'pdf' && s ? dec(s.signature_enc) : null;
      zip.append(await formSheetPdf({ application: appName, where, person: pname(p), role: roleOf(p), form: fm, rows, channel: fm.ch, signature: sig, signedAt: s?.signed_at }), { name: `${pn}/forms/${safeName(fm.code)}.pdf` });
      index.push(`  forms/${safeName(fm.code)}.pdf — ${tr(fm.t)} (${tr(CH[fm.ch] || fm.ch)})`);
    }
    if (s?.signed_pdf_key) { zip.append(await storage.get(s.signed_pdf_key), { name: `${pn}/signed - ${pn}.pdf` }); index.push(`  signed - ${pn}.pdf — ${tr('signed documents with certificate of completion')}`); }
    if ((p.travel || []).length) zip.append(['date,country,direction,port', ...p.travel.map(r => [r.date, r.country, r.dir, r.port].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))].join('\n'), { name: `${pn}/travel-history.csv` });
    for (const d of docs.filter(q => q.person_id === p.id)) zip.append(await storage.get(d.storage_key), { name: `${pn}/documents/${safeName(d.doc_type)} - ${safeName(dec(d.name_enc))}` });
    index.push('');
  }
  index.push(tr('Supporting documents checklist:'), ...t.docs.map(d => `  [${x.docs[d] ? 'x' : ' '}] ${tr(d)}`));
  zip.append(index.join('\n'), { name: 'INDEX.txt' });
  zip.append(await auditPdf(tr('Audit trail — {app}', { app: appName }), (await fileLog(req.user.firmId, x.id)).reverse()), { name: 'audit-trail.pdf' });
  const data = { application: t.n, where: whereTxt(x.where), people: x.people.map(p => ({ role: p.role, relationship: p.rel, ...Object.fromEntries(Object.entries(p.c).map(([k, c]) => [k, c.v])), travel: p.travel })), details: Object.fromEntries(Object.entries(x.app).map(([k, c]) => [k, c.v])), representative: x.rep };
  zip.append(JSON.stringify(data, null, 2), { name: 'data.json' });
  await zip.finalize();
});

export default r;
