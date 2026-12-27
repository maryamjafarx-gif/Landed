// Watches official pages (IRCC forms list, program delivery updates, notices)
// and emails ALERT_EMAIL when one changes, so you know to check whether Landed's
// form catalogue (public/shared/rules.js) needs updating. IRCC has no feed or API
// for form changes, so this is a change detector, not an automatic updater.
import { config } from '../config.js';
import { one, many, q } from '../db.js';
import { sha256 } from './crypto.js';
import { sendMail, layout, userLang } from './email.js';
import { t, withLang } from '../../public/shared/i18n.js';

export const DEFAULT_URLS = [
  'https://www.canada.ca/en/immigration-refugees-citizenship/services/application/application-forms-guides.html',
  'https://www.canada.ca/en/immigration-refugees-citizenship/corporate/publications-manuals/operational-bulletins-manuals/updates.html',
  'https://www.canada.ca/en/immigration-refugees-citizenship/news/notices.html',
];
export const watchUrls = () => (config.watch.urls.length ? config.watch.urls : DEFAULT_URLS);

/** What counts as "the page changed": canada.ca's own "Date modified" stamp if present, else the page text. */
export function fingerprint(html) {
  const s = String(html);
  const mod = s.match(/property=["']dateModified["'][^>]*>\s*([^<]+)</i) || s.match(/Date modified:\s*(?:<[^>]+>\s*)*([0-9]{4}-[0-9]{2}-[0-9]{2})/i);
  if (mod) return 'modified:' + mod[1].trim();
  const main = (s.match(/<main[\s\S]*?<\/main>/i) || [s])[0];
  const text = main.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return 'text:' + sha256(text);
}

// subject and lines are English; each email is translated for its recipient (a Landed user's language, else English).
// Page addresses have no dictionary entry, so they pass through unchanged.
async function notify(subject, lines) {
  if (!config.alertEmails.length) { console.log(`[watch] ${subject}\n  ${lines.join('\n  ')}`); return; }
  for (const to of config.alertEmails) {
    const mail = withLang(await userLang({ email: to }), () => {
      const s = t(subject), ls = lines.map(l => t(l));
      return { subject: s, text: ls.join('\n\n'), html: layout({ heading: s, paras: ls }) };
    });
    await sendMail({ to, ...mail }).catch(e => console.error('[watch] email failed:', e.message));
  }
}

export async function checkPages({ fetchImpl = fetch } = {}) {
  const changed = [], broken = [];
  for (const url of watchUrls()) {
    const before = await one('SELECT * FROM watched_pages WHERE url=$1', [url]);
    let fp = null, status = 0, error = null;
    try {
      const res = await fetchImpl(url, { headers: { 'user-agent': 'Landed page watcher' }, signal: AbortSignal.timeout(30_000), redirect: 'follow' });
      status = res.status;
      if (res.ok) fp = fingerprint(await res.text()); else error = `HTTP ${res.status}`;
    } catch (e) { error = String(e.message || e).slice(0, 300); }

    if (fp) {
      const isChange = before?.fingerprint && before.fingerprint !== fp;
      await q(`INSERT INTO watched_pages(url,fingerprint,last_status,error,checked_at,changed_at) VALUES ($1,$2,$3,NULL,now(),$4)
               ON CONFLICT (url) DO UPDATE SET fingerprint=$2, last_status=$3, error=NULL, checked_at=now(), changed_at=COALESCE($4, watched_pages.changed_at)`,
        [url, fp, status, isChange ? new Date() : null]);
      if (isChange) changed.push(url);
    } else {
      await q(`INSERT INTO watched_pages(url,last_status,error,checked_at) VALUES ($1,$2,$3,now())
               ON CONFLICT (url) DO UPDATE SET last_status=$2, error=$3, checked_at=now()`, [url, status, error]);
      if (!before?.error) broken.push(`${url} — ${error}`); // tell once, not every day
    }
  }
  if (changed.length) await notify('IRCC pages changed — check Landed’s forms', [
    'These official pages changed since the last check:', ...changed,
    'What to do: open each page and look for new form versions, new forms, or rule changes. If anything affects an application type in Landed, the form list in public/shared/rules.js needs updating (ask your developer), then deploy the update with scripts/update.sh.',
  ]);
  if (broken.length) await notify('Landed page watcher can’t read some pages', [
    'These pages could not be checked. The address may have moved; update WATCH_URLS in the server settings.', ...broken,
  ]);
  return { changed, broken };
}

export const watchStatus = () => many('SELECT url, last_status, error, checked_at, changed_at FROM watched_pages ORDER BY url');

export function startWatchJob() {
  if (!config.watch.enabled) return;
  const run = () => checkPages().catch(e => console.error('[watch] failed', e));
  setTimeout(run, 5 * 60_000).unref();
  setInterval(run, config.watch.hours * 3600_000).unref();
}
