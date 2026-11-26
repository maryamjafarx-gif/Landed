import { one, many } from '../db.js';
import { decJSON, dec, sha256 } from './crypto.js';
import { signingSnapshot, CT } from '../../public/shared/rules.js';

export const DATA_KEYS = ['app', 'fee', 'sched', 'disb', 'docs', 'lang', 'disc', 'stage', 'transfer'];
export const defaultData = () => ({ app: {}, fee: '', sched: '50% on signing, 50% before submission', disb: 'IRCC fees paid by the client directly', docs: {}, lang: 'English', disc: false, stage: '', transfer: '' });

export const snapshotHash = snap => sha256(JSON.stringify(snap));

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
  const current = Object.fromEntries(people.map(p => [p.id, snapshotHash(signingSnapshot(x, p, rep))]));
  for (const r of reqs) {
    const p = people.find(q => q.id === r.person_id);
    if (!p) continue;
    const stale = r.snapshot_hash !== current[p.id];
    const expired = r.status === 'sent' && new Date(r.expires_at) < new Date();
    p.req = { id: r.id, status: stale ? 'changed' : expired ? 'expired' : r.status, lang: r.lang, rem: r.reminders, sentAt: r.sent_at, viewedAt: r.viewed_at, signedAt: r.signed_at, expiresAt: r.expires_at };
  }
  // Representative signatures count only while the signed content is unchanged.
  for (const [k, v] of Object.entries(row.rs || {})) {
    const pid = k.split(':')[0];
    if (v && v.hash === current[pid]) x.rs[k] = v.at;
  }
  if (withDocs) {
    x.documents = (await many('SELECT id, person_id, doc_type, name_enc, mime, size, ai_status, created_at FROM documents WHERE file_id=$1 ORDER BY created_at', [id]))
      .map(d => ({ id: d.id, personId: d.person_id, type: d.doc_type, name: dec(d.name_enc), mime: d.mime, size: d.size, status: d.ai_status, createdAt: d.created_at }));
  }
  return x;
}

export function fileSummary(x) {
  const pa = x.people.find(p => p.role !== 'sp') || x.people[0], sp = x.people.find(p => p.role === 'sp');
  const nm = p => p && `${p.c.given?.v || ''} ${p.c.family?.v || ''}`.trim();
  const st = x.exported ? 'Exported' : x.people.some(p => p.req.status === 'signed') ? 'Signing' : x.people.some(p => p.req.status === 'sent') ? 'Out for signature' : 'Drafting';
  return { id: x.id, type: x.type, where: x.where, client: nm(pa) || '', sponsor: sp ? nm(sp) || '' : null, status: st, updatedAt: x.updatedAt, ownerId: x.ownerId };
}
