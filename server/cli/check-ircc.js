// Run the IRCC page watcher once: npm run check-ircc
import { migrate } from '../migrate.js';
import { checkPages, watchStatus } from '../lib/watch.js';
import { pool } from '../db.js';

await migrate();
const r = await checkPages();
for (const p of await watchStatus()) console.log(`${p.error ? 'ERROR ' + p.error : 'ok'}  ${p.url}${p.changed_at ? '  (last change seen ' + new Date(p.changed_at).toISOString().slice(0, 10) + ')' : ''}`);
console.log(r.changed.length ? `\nChanged since last check: ${r.changed.length}` : '\nNo changes since last check.');
await pool.end();
