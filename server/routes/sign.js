// Public signing endpoints. Access is by an unguessable, single-person token
// sent by email; only a hash of the token is stored.
import { Router } from 'express';
import { z } from 'zod';
import { one, tx } from '../db.js';
import { enc, dec, decJSON, sha256 } from '../lib/crypto.js';
import { audit } from '../lib/audit.js';
import * as storage from '../lib/storage.js';
import { loadFile, snapshotMatches, repFor } from '../lib/files.js';
import { signedPacketPdf } from '../lib/pdf.js';
import { sendMail, layout, tr, userLang } from '../lib/email.js';
import { fail, parse } from '../lib/http.js';
import { CT } from '../../public/shared/rules.js';
import { t, withLang } from '../../public/shared/i18n.js';

const r = Router();

async function byToken(token) {
  if (!/^[A-Za-z0-9_-]{30,60}$/.test(token)) throw fail(404, 'This signing link is not valid.');
  const s = await one('SELECT sr.*, f.firm_id FROM sign_requests sr JOIN client_files f ON f.id=sr.file_id WHERE token_hash=$1', [sha256(token)]);
  if (!s) throw fail(404, 'This signing link is not valid.');
  return s;
}

/** Is what the signer was shown still exactly what the file says now? */
async function currentMatches(s) {
  const x = await loadFile(s.firm_id, s.file_id, { withDocs: false });
  const p = x?.people.find(q => q.id === s.person_id);
  if (!p) return { ok: false };
  // Rebuilt in the language the request was sent in, never the language of whoever is asking.
  return { ok: snapshotMatches(x, p, x.rep, s.lang, s.snapshot_hash), x, p };
}

function publicView(s, snap, extra = {}) {
  return {
    status: s.status, lang: s.lang, expiresAt: s.expires_at, signedAt: s.signed_at,
    signer: snap.signer, application: snap.application, where: snap.where, rep: snap.rep, declaration: snap.declaration, docs: snap.docs, ...extra,
  };
}

r.get('/sign/:token', async (req, res) => {
  const s = await byToken(req.params.token);
  const snap = decJSON(s.snapshot_enc);
  if (s.status === 'revoked') throw fail(410, 'This link was replaced by a newer one or cancelled. Check your email for the latest link, or contact your representative.');
  if (s.status === 'sent' && new Date(s.expires_at) < new Date()) throw fail(410, 'This signing link has expired. Ask your representative to send a new one.');
  if (s.status === 'sent') {
    const m = await currentMatches(s);
    if (!m.ok) throw fail(409, 'Your representative changed these documents after sending them. They will send you a new link.');
    if (!s.viewed_at) {
      await tx(async c => {
        await c.query('UPDATE sign_requests SET viewed_at=now() WHERE id=$1', [s.id]);
        await audit({ firmId: s.firm_id, fileId: s.file_id, actor: 'client', action: 'sign.viewed', detail: `${snap.signer} opened the signing link`, ip: req.ip }, c);
      });
    }
  }
  res.set('Cache-Control', 'no-store');
  res.json(publicView(s, snap));
});

r.post('/sign/:token', async (req, res) => {
  const s = await byToken(req.params.token);
  const b = parse(z.object({
    name: z.string().trim().min(2).max(200),
    signature: z.string().max(400_000).regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/, 'must be a drawn signature'),
    agree: z.literal(true),
  }), req.body);
  if (s.status === 'signed') throw fail(409, 'These documents are already signed.');
  if (s.status !== 'sent') throw fail(410, 'This link is no longer active. Contact your representative.');
  if (new Date(s.expires_at) < new Date()) throw fail(410, 'This signing link has expired. Ask your representative to send a new one.');
  const m = await currentMatches(s);
  if (!m.ok) throw fail(409, 'Your representative changed these documents after sending them. They will send you a new link.');
  const snap = decJSON(s.snapshot_enc);
  const signedAt = new Date();
  const email = dec(s.email_enc);
  const ua = String(req.get('user-agent') || '').slice(0, 300);
  const pdf = await signedPacketPdf(snap, { signature: b.signature, signedName: b.name, signedAt, sentAt: s.sent_at, viewedAt: s.viewed_at, ip: req.ip, ua, email, snapshotHash: s.snapshot_hash }, s.lang);
  const key = await storage.put(s.file_id, pdf);
  const won = await tx(async c => {
    const u = await c.query("UPDATE sign_requests SET status='signed', signed_at=$2, signed_name_enc=$3, signature_enc=$4, signer_ip=$5, signer_ua=$6, signed_pdf_key=$7, signed_pdf_hash=$8 WHERE id=$1 AND status='sent'",
      [s.id, signedAt, enc(b.name), enc(b.signature), req.ip, ua, key, sha256(pdf)]);
    if (!u.rowCount) return false;
    await c.query('UPDATE client_files SET version=version+1, updated_at=now() WHERE id=$1', [s.file_id]);
    await audit({ firmId: s.firm_id, fileId: s.file_id, actor: 'client', action: 'sign.signed', detail: `${snap.signer} signed ${snap.docs.map(d => d.code).join(', ')} as “${b.name}” (document fingerprint ${s.snapshot_hash.slice(0, 16)}…)`, ip: req.ip }, c);
    return true;
  });
  if (!won) { await storage.del(key); throw fail(409, 'These documents are already signed.'); }

  // Signed copies to the client and the representative.
  const L = tr(s.lang);
  const { rep } = await repFor(m.x.ownerId);
  const owner = await one('SELECT email FROM users WHERE id=$1', [m.x.ownerId]);
  const att = [{ filename: `signed-${snap.signer.replace(/[^\p{L}\p{N}]+/gu, '-')}.pdf`, content: pdf }];
  const sends = [sendMail({ firmId: s.firm_id, to: email, subject: L.doneS, text: L.done, html: layout({ heading: L.doneS, paras: [L.h(snap.signer), L.done], dir: L.dir || 'ltr' }), attachments: att })];
  const repTo = rep.email || owner?.email;
  if (repTo) {
    // The representative's copy is in the representative's own language (their Landed setting).
    const mail = withLang(await userLang({ id: m.x.ownerId }), () => {
      const vars = { name: snap.signer, codes: snap.docs.map(d => d.code).join(', '), app: CT[m.x.type].n };
      return {
        subject: t('{name} signed their documents', vars),
        text: t('{name} signed {codes} for {app}. The signed copy is attached and saved in the file.', vars),
        html: layout({ heading: t('{name} signed', vars), paras: [t('{name} signed {codes} for {app}.', vars), t('The signed copy is attached and saved in the client file.')] }),
      };
    });
    sends.push(sendMail({ firmId: s.firm_id, to: repTo, ...mail, attachments: att }));
  }
  const results = await Promise.allSettled(sends);
  await audit({ firmId: s.firm_id, fileId: s.file_id, actor: 'system', action: 'sign.copies', detail: results.every(x => x.status === 'fulfilled') ? `Signed copies emailed to ${snap.signer} and the representative` : 'Signed copies could not be emailed to everyone — download them from the file', ip: null });
  res.json(publicView({ ...s, status: 'signed', signed_at: signedAt }, snap));
});

r.get('/sign/:token/pdf', async (req, res) => {
  const s = await byToken(req.params.token);
  if (s.status !== 'signed' || !s.signed_pdf_key) throw fail(404, 'No signed copy yet.');
  if (Date.now() - new Date(s.signed_at) > 30 * 864e5) throw fail(410, 'This link has expired. Use the copy we emailed you, or ask your representative.');
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="signed-documents.pdf"', 'Cache-Control': 'no-store' });
  res.send(await storage.get(s.signed_pdf_key));
});

export default r;
