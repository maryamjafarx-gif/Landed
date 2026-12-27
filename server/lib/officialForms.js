// Official IRCC PDF forms: a per-firm library of blank forms (fetched from IRCC
// or uploaded by the consultant when IRCC blocks automatic downloads), and
// filling them with a client's answers through server/forms/xfa.py.
import { spawn } from 'node:child_process';
import { writeFile, rm, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { t } from '../../public/shared/i18n.js';

const PY = process.env.PYTHON || 'python3';
const SCRIPT = new URL('../forms/xfa.py', import.meta.url).pathname;
const BASE = 'https://www.canada.ca';

/** IRCC forms that are PDFs (others are portal or online). Page = IRCC's page for the form. */
export const OFFICIAL = {
  'IMM 5257': 'imm5257', 'IMM 5645': 'imm5645', 'IMM 1294': 'imm1294', 'IMM 5709': 'imm5709', 'IMM 1295': 'imm1295',
  'IMM 5710': 'imm5710', 'IMM 5708': 'imm5708', 'IMM 5476': 'imm5476', 'IMM 5373': 'imm5373', 'IMM 5444': 'imm5444',
  'IMM 5406': 'imm5406', 'IMM 5669': 'imm5669', 'IMM 5562': 'imm5562', 'IMM 5532': 'imm5532', 'IMM 1344': 'imm1344',
  'IMM 5768': 'imm5768', 'IMM 5283': 'imm5283', 'IMM 0008': 'imm0008', 'IMM 5508': 'imm5508', 'CIT 0001': 'cit0001', 'CIT 0002': 'cit0002',
};
export const FORMS_HOME = `${BASE}/en/immigration-refugees-citizenship/services/application/application-forms-guides.html`;
export const pageFor = code => (OFFICIAL[code] ? `${BASE}/en/immigration-refugees-citizenship/services/application/application-forms-guides/${OFFICIAL[code]}.html` : FORMS_HOME);
/** Codes in Landed's catalogue may be combined ("IMM 5708 / 5709 / 5710"); the first real code is the form. */
export const officialCode = code => { const m = /^(IMM|CIT)\s?(\d{4})(?!\s*Sch)/.exec(code || ''); return m && OFFICIAL[`${m[1]} ${m[2]}`] ? `${m[1]} ${m[2]}` : null; };

function run(args, input) {
  return new Promise((resolve, reject) => {
    const p = spawn(PY, [SCRIPT, ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [], err = [];
    // A hostile or broken PDF must not tie up the server: stop the reader after 60 seconds.
    const timer = setTimeout(() => p.kill('SIGKILL'), 60_000);
    p.on('close', () => clearTimeout(timer));
    p.stdout.on('data', d => out.push(d)); p.stderr.on('data', d => err.push(d));
    p.on('error', e => reject(Object.assign(new Error('The form filler is not installed on this server (needs Python 3 with pypdf).'), { status: 503, expose: true, cause: e })));
    p.on('close', code => resolve({ code, out: Buffer.concat(out), err: Buffer.concat(err).toString('utf8') }));
    p.stdin.end(input);
  });
}
const lastJson = s => { const m = String(s).trim().split('\n').reverse().find(l => l.startsWith('{')); try { return m ? JSON.parse(m) : null; } catch { return null; } };

/** What form a PDF is. Throws a plain-language error if it isn't an IRCC form. */
export async function inspectForm(buf) {
  if (buf.subarray(0, 5).toString() !== '%PDF-') throw Object.assign(new Error('That file isn’t a PDF. Download the form from IRCC’s page and upload the PDF file.'), { status: 400, expose: true });
  const r = await run(['inspect'], buf);
  const info = lastJson(r.out.toString('utf8')) || lastJson(r.err);
  if (r.code !== 0 || !info || info.error) throw Object.assign(new Error(info?.error ? t(info.error) : 'Landed couldn’t read that PDF. Download it again from IRCC and upload the file as is.'), { status: 400, expose: true });
  return info;
}

/** Check an upload is the form we asked for, an original IRCC file (not printed or re-saved by another program). */
export async function checkUpload(buf, code) {
  const info = await inspectForm(buf);
  if (!info.xfa) throw Object.assign(new Error('This PDF isn’t IRCC’s fillable form. It may have been printed to PDF or opened and re-saved in another program. Download it again from IRCC and upload it without opening it in Preview.'), { status: 400, expose: true });
  if (info.code !== code) throw Object.assign(new Error(info.code ? t('This is {found}, not {code}. Check you downloaded the right form.', { found: info.code, code }) : t('This is a different form, not {code}. Check you downloaded the right form.', { code })), { status: 400, expose: true });
  return { ...info, sha256: createHash('sha256').update(buf).digest('hex') };
}

/** Try to download the current blank form straight from IRCC. Returns {buf, url, version} or throws. */
export async function fetchFromIrcc(code, { fetchImpl = fetch, timeoutMs = 30000 } = {}) {
  const page = pageFor(code);
  if (process.env.FORMS_AUTO_FETCH === 'false') throw Object.assign(new Error('Automatic downloads from IRCC are turned off on this server.'), { status: 502, expose: true, blocked: true });
  const get = async url => {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), timeoutMs);
    try { const res = await fetchImpl(url, { signal: ac.signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; Landed form library)' } }); if (!res.ok) throw new Error(`HTTP ${res.status}`); return res; } finally { clearTimeout(t); }
  };
  let html;
  try { html = await (await get(page)).text(); } catch (e) { throw Object.assign(new Error(t('IRCC’s website didn’t let Landed download {code} automatically.', { code })), { status: 502, expose: true, blocked: true, cause: e }); }
  const href = (html.match(/href="([^"]+\/kits\/forms\/[^"]+e\.pdf)"/i) || [])[1];
  if (!href) throw Object.assign(new Error(t('Couldn’t find the PDF link on IRCC’s page for {code}.', { code })), { status: 502, expose: true, blocked: true });
  const url = new URL(href, BASE).toString();
  let buf;
  try { buf = Buffer.from(await (await get(url)).arrayBuffer()); } catch (e) { throw Object.assign(new Error(t('IRCC’s website didn’t let Landed download {code} automatically.', { code })), { status: 502, expose: true, blocked: true, cause: e }); }
  const version = (url.match(/\/(\d{2}-\d{2}-\d{4})\//) || [])[1] || null;
  return { buf, url, version };
}

/** The version date IRCC currently publishes for a form (from its page), or null if unreachable. */
export async function currentVersion(code, opts) {
  try { const r = await fetchFromIrcc(code, opts); return r.version; } catch { return null; }
}

/** Fill a blank form. values: {path: value | {v, list}}. Returns {buf, report}. */
export async function fillForm(blank, values) {
  const dir = await mkdtemp(join(tmpdir(), 'landed-fill-'));
  try {
    const vf = join(dir, 'values.json');
    await writeFile(vf, JSON.stringify(values), { mode: 0o600 });
    const r = await run(['fill', vf], blank);
    const report = lastJson(r.err);
    if (r.code !== 0 || !r.out.length) throw Object.assign(new Error(report?.error ? t(report.error) : 'Landed couldn’t fill this form.'), { status: 422, expose: true });
    return { buf: r.out, report };
  } finally { await rm(dir, { recursive: true, force: true }); }
}
