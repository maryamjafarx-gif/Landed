import { one, many } from '../db.js';
import { decJSON, dec, sha256 } from './crypto.js';
import { signingSnapshot, CT } from '../../public/shared/rules.js';
import { withLang, normLang } from '../../public/shared/i18n.js';

export const DATA_KEYS = ['app', 'fee', 'sched', 'disb', 'docs', 'lang', 'disc', 'stage', 'transfer'];
export const defaultData = () => ({ app: {}, fee: '', sched: '50% on signing, 50% before submission', disb: 'IRCC fees paid by the client directly', docs: {}, lang: 'English', disc: false, stage: '', transfer: '' });

export const snapshotHash = snap => sha256(JSON.stringify(snap));

/*
 * What a signer is shown is fingerprinted (snapshotHash) and compared later to decide whether a
 * signature still holds. The text comes from rules.js through t(), so it depends on the language.
 * It must never depend on who is looking (a consultant switching their screen to French would
 * otherwise turn every signature into "changed"), so it is always built in a fixed language:
 *   - a signing request: the language it was sent in (sign_requests.lang, a name such as 'Français');
 *   - the representative's signature: the client's language on the file (x.lang).
 * Only English and French exist on the server, so any other client language reads as English.
 */
export const clientSnapshot = (x, p, rep, lang = x.lang) => withLang(normLang(lang), () => signingSnapshot(x, p, rep));
/** True when hash is the fingerprint of what p would be shown now, in that language. Fingerprints made
 * before Landed had French were always English, so a French request also matches its English text. */
export function snapshotMatches(x, p, rep, lang, hash) {
  if (!hash) return false;
  if (snapshotHash(clientSnapshot(x, p, rep, lang)) === hash) return true;
  return normLang(lang) === 'fr' && snapshotHash(clientSnapshot(x, p, rep, 'en')) === hash;
}

export async function repFor(userId) {
  const u = userId && await one('SELECT id, email, profile_enc, signature_enc FROM users WHERE id=$1', [userId]);
  if (!u) return { rep: {}, signature: null, userId: null };
  return { rep: decJSON(u.profile_enc, {}), signature: dec(u.signature_enc), userId: u.id };
}

/**
 * Load a client file with people, documents and live signing status.
 * Signatures whose content no longer matches the current data show as 'changed'.
 */
export async function loadFile(firmId, id, { withDocs = true } = {}) {
  const row = await one('SELECT * FROM client_files WHERE id=$1 AND firm_id=$2', [id, firmId]);
  if (!row) return null;
  const data = { ...defaultData(), ...decJSON(row.data_enc, {}) };
  const people = (await many('SELECT * FROM people WHERE file_id=$1 ORDER BY position', [id])).map(p => {
    const d = decJSON(p.data_enc, {});
    return { id: p.id, role: p.role, rel: d.rel || '', c: d.c || {}, travel: d.travel || [], req: {} };
  });
  const x = { id: row.id, type: row.type, where: row.where_, ownerId: row.owner_id, version: row.version, exported: !!row.exported_at, exportedAt: row.exported_at, createdAt: row.created_at, updatedAt: row.updated_at, ...data, people, rs: {} };
  if (!CT[x.type]) throw new Error('Unknown application type ' + x.type);
  const { rep } = await repFor(row.owner_id);
  x.rep = rep;

  const reqs = await many("SELECT id, person_id, status, lang, reminders, sent_at, expires_at, viewed_at, signed_at, snapshot_hash FROM sign_requests WHERE file_id=$1 AND status <> 'revoked' ORDER BY sent_at", [id]);
  for (const r of reqs) {
    const p = people.find(q => q.id === r.person_id);
    if (!p) continue;
    const stale = !snapshotMatches(x, p, rep, r.lang, r.snapshot_hash);
    const expired = r.status === 'sent' && new Date(r.expires_at) < new Date();
    p.req = { id: r.id, status: stale ? 'changed' : expired ? 'expired' : r.status, lang: r.lang, rem: r.reminders, sentAt: r.sent_at, viewedAt: r.viewed_at, signedAt: r.signed_at, expiresAt: r.expires_at };
  }
  // Representative signatures count only while the signed content is unchanged.
  for (const [k, v] of Object.entries(row.rs || {})) {
    const pid = k.split(':')[0];
    const p = people.find(q => q.id === pid);
    if (v && p && snapshotMatches(x, p, rep, x.lang, v.hash)) x.rs[k] = v.at;
  }
  // The latest document checklist sent to the client, with what came back.
  const cl = await one("SELECT * FROM checklist_requests WHERE file_id=$1 AND status='sent' ORDER BY sent_at DESC LIMIT 1", [id]);
  x.checklist = cl ? {
    personId: cl.person_id, lang: cl.lang, sentAt: cl.sent_at, expiresAt: cl.expires_at, expired: new Date(cl.expires_at) < new Date(), viewedAt: cl.viewed_at,
    uploads: cl.uploads, lastUploadAt: cl.last_upload_at, answers: decJSON(cl.answers_enc, {}), answeredAt: cl.answered_at, sms: cl.sms_status,
  } : null;
  if (withDocs) {
    x.documents = (await many('SELECT id, person_id, doc_type, name_enc, mime, size, ai_status, created_at, source, checklist_item FROM documents WHERE file_id=$1 ORDER BY created_at', [id]))
      .map(d => ({ id: d.id, personId: d.person_id, type: d.doc_type, name: dec(d.name_enc), mime: d.mime, size: d.size, status: d.ai_status, createdAt: d.created_at, source: d.source, item: d.checklist_item }));
  }
  return x;
}

export function fileSummary(x) {
  const pa = x.people.find(p => p.role !== 'sp') || x.people[0], sp = x.people.find(p => p.role === 'sp');
  const nm = p => p && `${p.c.given?.v || ''} ${p.c.family?.v || ''}`.trim();
  const st = x.exported ? 'Exported' : x.people.some(p => p.req.status === 'signed') ? 'Signing' : x.people.some(p => p.req.status === 'sent') ? 'Out for signature' : 'Drafting';
  return { id: x.id, type: x.type, where: x.where, client: nm(pa) || '', sponsor: sp ? nm(sp) || '' : null, status: st, updatedAt: x.updatedAt, ownerId: x.ownerId };
}
