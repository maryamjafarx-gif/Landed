// Permanently delete firms that closed their account more than PURGE_DAYS ago:
// every client file, document, signed PDF, form blank, user, and the firm's audit log.
import { many, q } from '../db.js';
import { config } from '../config.js';
import * as storage from './storage.js';

export async function purgeClosedFirms() {
  const firms = await many('SELECT id FROM firms WHERE closed_at IS NOT NULL AND closed_at < now() - make_interval(days => $1)', [config.purgeDays]);
  for (const { id } of firms) {
    const files = await many('SELECT id FROM client_files WHERE firm_id=$1', [id]);
    for (const f of files) await storage.delPrefix(f.id);
    await storage.delPrefix(id); // form library blanks
    await q('DELETE FROM audit_log WHERE firm_id=$1', [id]);
    await q('DELETE FROM email_outbox WHERE firm_id=$1', [id]);
    await q('DELETE FROM firms WHERE id=$1', [id]); // users, files, people, documents, signatures… cascade
    console.log(`[purge] deleted closed firm ${id} (${files.length} files)`);
  }
  return firms.length;
}

export function startPurge() {
  const run = () => purgeClosedFirms().catch(e => console.error('[purge] failed', e));
  setTimeout(run, 60_000).unref();
  setInterval(run, 24 * 3600_000).unref();
}
