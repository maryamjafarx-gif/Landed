// Official IRCC form library and filled forms.
import { Router } from 'express';
import multer from 'multer';
import { config } from '../config.js';
import { one, many, q } from '../db.js';
import { uuid } from '../lib/crypto.js';
import { requireAuth } from '../lib/auth.js';
import { audit } from '../lib/audit.js';
import { checkBulkAccess } from '../lib/alerts.js';
import * as storage from '../lib/storage.js';
import { loadFile, repFor } from '../lib/files.js';
import { fail } from '../lib/http.js';
import { t } from '../../public/shared/i18n.js';
import { OFFICIAL, pageFor, officialCode, checkUpload, fetchFromIrcc, fillForm } from '../lib/officialForms.js';
import { MAPS } from '../forms/maps.js';
import { formsFor, pname } from '../../public/shared/rules.js';

const r = Router();
r.use('/forms', requireAuth());
r.use('/files', requireAuth());
/** Content-Disposition for any file name: an ASCII fallback plus the real (UTF-8) name, so names like "Çelik" don't break the header. */
const attachmentName = n => `attachment; filename="${n.normalize('NFD').replace(/[^\x20-\x7e]/g, '').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(n)}`;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } });
const codeOf = s => { const c = officialCode(String(s || '').replace(/-/g, ' ')); if (!c) throw fail(404, 'Landed doesn’t handle that form as a PDF.'); return c; };
const latest = (firmId, code) => one('SELECT * FROM form_blanks WHERE firm_id=$1 AND code=$2 ORDER BY created_at DESC LIMIT 1', [firmId, code]);
const view = (code, b) => ({
  code, page: pageFor(code), fillable: !!MAPS[code],
  blank: b ? { edition: b.edition, irccVersion: b.ircc_version, source: b.source, addedAt: b.created_at } : null,
});

/** The firm's library: every PDF form Landed knows, with what's on file. */
r.get('/forms/library', async (req, res) => {
  const rows = await many('SELECT DISTINCT ON (code) * FROM form_blanks WHERE firm_id=$1 ORDER BY code, created_at DESC', [req.user.firmId]);
  const by = Object.fromEntries(rows.map(b => [b.code, b]));
  res.json({ forms: Object.keys(OFFICIAL).map(c => view(c, by[c])) });
});

async function save(req, code, buf, info, source, irccVersion = null) {
  const key = await storage.put(req.user.firmId, buf);
  await q('INSERT INTO form_blanks(id,firm_id,code,edition,ircc_version,source,sha256,storage_key,added_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [uuid(), req.user.firmId, code, info.edition, irccVersion, source, info.sha256, key, req.user.id]);
  await audit({ firmId: req.user.firmId, userId: req.user.id, action: 'form.blank_added', detail: `${code}${info.edition ? ` (${info.edition})` : ''} added to the form library ${source === 'ircc' ? 'from IRCC' : 'by upload'}`, ip: req.ip });
}

/** Try IRCC first. If IRCC blocks it, the answer says so and the page shows the upload steps. */
r.post('/forms/library/:code/fetch', async (req, res) => {
  const code = codeOf(req.params.code);
  let got;
  try { got = await fetchFromIrcc(code); } catch (e) {
    if (e.blocked) return res.status(409).json({ blocked: true, error: t(e.message), page: pageFor(code) });
    throw e;
  }
  const info = await checkUpload(got.buf, code);
  await save(req, code, got.buf, info, 'ircc', got.version);
  res.json(view(code, await latest(req.user.firmId, code)));
});

r.post('/forms/library/:code', upload.single('file'), async (req, res) => {
  const code = codeOf(req.params.code);
  if (!req.file) throw fail(400, 'Choose the PDF you downloaded from IRCC.');
  const info = await checkUpload(req.file.buffer, code);
  await save(req, code, req.file.buffer, info, 'upload');
  res.status(201).json(view(code, await latest(req.user.firmId, code)));
});

/** The blank form as stored (for forms Landed can't fill yet). */
r.get('/forms/library/:code/blank', async (req, res) => {
  const code = codeOf(req.params.code);
  const b = await latest(req.user.firmId, code);
  if (!b) throw fail(404, 'This form isn’t in your library yet.');
  res.type('application/pdf').set('Content-Disposition', `attachment; filename="${code.replace(' ', '')}e-blank.pdf"`).send(await storage.get(b.storage_key));
});

/** The official form filled with one person's answers. */
r.get('/files/:id/people/:pid/official/:code', async (req, res) => {
  if (!/^[0-9a-f-]{36}$/.test(req.params.id)) throw fail(404, 'File not found.');
  const x = await loadFile(req.user.firmId, req.params.id);
  if (!x) throw fail(404, 'File not found.');
  const p = x.people.find(q2 => q2.id === req.params.pid);
  if (!p) throw fail(404, 'Person not found.');
  const code = codeOf(req.params.code);
  if (!formsFor(x, p).some(fm => officialCode(fm.code) === code)) throw fail(400, t('{code} isn’t one of {name}’s forms in this file.', { code, name: pname(p) }));
  const map = MAPS[code];
  if (!map) throw fail(400, t('Landed can’t fill {code} yet. Download the blank form and fill it in Adobe Reader.', { code }));
  const b = await latest(req.user.firmId, code);
  if (!b) throw fail(409, t('Add {code} to your form library first.', { code }));
  const { rep } = await repFor(x.ownerId);
  const { values, notes } = map.build({ x, p, sp: x.people.find(q2 => q2.role === 'sp'), pa: x.people.find(q2 => q2.role === 'pa'), rep });
  const { buf, report } = await fillForm(await storage.get(b.storage_key), values);
  await audit({ firmId: req.user.firmId, fileId: x.id, userId: req.user.id, action: 'form.official_filled', detail: `Filled official ${code} for ${pname(p)} (${report.filled.length} boxes)`, ip: req.ip });
  await checkBulkAccess(req);
  const skipped = report.skipped.map(s => s.path.split('/').pop()).join(', ');
  res.set('X-Landed-Notes', encodeURIComponent([...notes, skipped && t('Left blank (not on this edition or not in IRCC’s list): {skipped}', { skipped })].filter(Boolean).join('\n')));
  res.type('application/pdf').set('Content-Disposition', attachmentName(`${code.replace(' ', '')}e - ${pname(p).replace(/[^\p{L}\p{N} ]/gu, '')}.pdf`)).send(buf);
});

export default r;
