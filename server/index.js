import fs from 'node:fs';
import { config, assertConfig } from './config.js';
import { migrate } from './migrate.js';
import { createApp } from './app.js';
import { pool } from './db.js';
import { mailConfigured } from './lib/email.js';
import { aiConfigured } from './lib/ai.js';

assertConfig();
fs.mkdirSync(config.storageDir, { recursive: true, mode: 0o700 });
await migrate();
// Housekeeping: drop expired sessions every hour.
setInterval(() => pool.query('DELETE FROM sessions WHERE expires_at < now()').catch(() => {}), 3600_000).unref();

const server = createApp().listen(config.port, () => {
  console.log(`Landed running at ${config.appUrl} (port ${config.port})`);
  console.log(`  Email: ${mailConfigured() ? 'SMTP ' + config.mail.host : 'not configured — emails are printed to this log'}`);
  console.log(`  AI document reading: ${aiConfigured() ? 'on (' + config.ai.model + ')' : 'off — set ANTHROPIC_API_KEY'}`);
});
const stop = () => server.close(() => pool.end().then(() => process.exit(0)));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
