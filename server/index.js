import fs from 'node:fs';
import { config, assertConfig } from './config.js';
import { migrate } from './migrate.js';
import { createApp } from './app.js';
import { pool } from './db.js';
import { aiConfigured, aiDescription } from './lib/ai.js';
import { startSecurityJobs } from './lib/alerts.js';
import { startWatchJob, watchUrls } from './lib/watch.js';
import { startPurge } from './lib/purge.js';
import { startBillingJobs } from './lib/billing.js';
import { sendMail, layout, mailConfigured } from './lib/email.js';

assertConfig();
fs.mkdirSync(config.storageDir, { recursive: true, mode: 0o700 });
await migrate();
// Housekeeping: drop expired sessions every hour.
setInterval(() => pool.query('DELETE FROM sessions WHERE expires_at < now()').catch(() => {}), 3600_000).unref();

startSecurityJobs();
startWatchJob();
startPurge();
startBillingJobs(m => sendMail({ ...m, html: layout(m.html) }));

const server = createApp().listen(config.port, () => {
  console.log(`Landed running at ${config.appUrl} (port ${config.port})`);
  console.log(`  Email: ${mailConfigured() ? 'SMTP ' + config.mail.host : 'not configured — emails are printed to this log'}`);
  console.log(`  Security alerts to: ${config.alertEmails.length ? config.alertEmails.join(', ') : 'firm owners only (set ALERT_EMAIL to get high alerts too)'}`);
  console.log(`  IRCC page watch: ${config.watch.enabled ? `${watchUrls().length} pages every ${config.watch.hours}h` : 'off (WATCH_ENABLED=true to turn on)'}`);
  console.log(`  AI document reading: ${aiConfigured() ? 'on (' + aiDescription() + ')' : 'off — set ANTHROPIC_API_KEY or OPENROUTER_API_KEY'}`);
});
const stop = () => server.close(() => pool.end().then(() => process.exit(0)));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
