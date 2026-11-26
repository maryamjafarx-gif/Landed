// Append-only, hash-chained audit trail per firm. Each entry's hash covers the
// previous entry's hash, so any edit or deletion breaks the chain (see verifyChain).
import { pool } from '../db.js';
import { enc, dec, sha256 } from './crypto.js';

export async function audit({ firmId, fileId = null, userId = null, actor = 'user', action, detail = '', ip = null }, client = null) {
  const run = async c => {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [firmId]);
    const prev = (await c.query('SELECT hash FROM audit_log WHERE firm_id=$1 ORDER BY id DESC LIMIT 1', [firmId])).rows[0]?.hash || '';
    const at = new Date().toISOString();
    const hash = sha256([prev, firmId, fileId || '', userId || '', actor, action, detail, ip || '', at].join('|'));
    await c.query('INSERT INTO audit_log(firm_id,file_id,user_id,actor,action,detail_enc,ip,created_at,prev_hash,hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [firmId, fileId, userId, actor, action, enc(detail), ip, at, prev, hash]);
  };
  if (client) return run(client);
  const c = await pool.connect();
  try { await c.query('BEGIN'); await run(c); await c.query('COMMIT'); } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}

export async function fileLog(firmId, fileId) {
  const rows = (await pool.query('SELECT created_at, actor, action, detail_enc, ip FROM audit_log WHERE firm_id=$1 AND file_id=$2 ORDER BY id DESC LIMIT 500', [firmId, fileId])).rows;
  return rows.map(r => ({ t: r.created_at, actor: r.actor, action: r.action, m: dec(r.detail_enc) || r.action, ip: r.ip }));
}

export async function verifyChain(firmId) {
  const rows = (await pool.query('SELECT * FROM audit_log WHERE firm_id=$1 ORDER BY id', [firmId])).rows;
  let prev = '';
  for (const r of rows) {
    const h = sha256([prev, r.firm_id, r.file_id || '', r.user_id || '', r.actor, r.action, dec(r.detail_enc), r.ip || '', new Date(r.created_at).toISOString()].join('|'));
    if (r.prev_hash !== prev || r.hash !== h) return { ok: false, brokenAt: r.id, entries: rows.length };
    prev = r.hash;
  }
  return { ok: true, entries: rows.length };
}
