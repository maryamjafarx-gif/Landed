import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { freshApp, signup, pool } from './helpers.js';
import { inspectForm, checkUpload, fillForm, officialCode, pageFor, fetchFromIrcc } from '../server/lib/officialForms.js';
import { MAPS } from '../server/forms/maps.js';

const make = code => execFileSync('python3', [new URL('./fixtures/make_xfa.py', import.meta.url).pathname, code], { maxBuffer: 1 << 24 });
const readBack = buf => JSON.parse(execFileSync('python3', ['-c', `
import sys, io, re, json, pypdf
r = pypdf.PdfReader(io.BytesIO(sys.stdin.buffer.read()))
x = r.trailer['/Root']['/AcroForm'].get_object()['/XFA'].get_object()
d = {str(x[i]): x[i+1].get_object().get_data().decode() for i in range(0, len(x), 2)}
ds = d['datasets']; seg = ds[ds.index('<xfa:data'):]
print(json.dumps({'enc': r.is_encrypted, 'fields': dict(re.findall(r'<(FamilyName|GivenName|PlaceBirthCountry)>([^<]+)<', seg)), 'dataNode': 'xfa:dataNode' in seg, 'ns0': 'ns0' in ds}))`], { input: buf }).toString());

let app;
before(async () => { app = await freshApp(); });
after(async () => { await pool.end(); });

test('inspect and check an IRCC-style form; reject the wrong form or a non-PDF', async () => {
  const pdf = make('IMM 5257');
  const info = await inspectForm(pdf);
  assert.equal(info.code, 'IMM 5257'); assert.equal(info.edition, '09-2023'); assert.ok(info.xfa && info.encrypted && info.hasData);
  assert.ok((await checkUpload(pdf, 'IMM 5257')).sha256);
  await assert.rejects(checkUpload(make('IMM 5645'), 'IMM 5257'), /This is IMM 5645, not IMM 5257/);
  await assert.rejects(checkUpload(Buffer.from('hello'), 'IMM 5257'), /isn’t a PDF/);
});

test('fill: answers written, still encrypted, original bytes kept, codes checked against the form’s list', async () => {
  const blank = make('IMM 5257');
  const { buf, report } = await fillForm(blank, {
    'Page1/PersonalDetails/Name/FamilyName': 'AYDIN', 'Page1/PersonalDetails/Name/GivenName': 'SELIN',
    'Page1/PersonalDetails/PlaceBirthCountry': { v: '999', list: 'CountryOfBirthList' }, 'Page9/Nope': 'x',
  });
  assert.ok(buf.subarray(0, blank.length).equals(blank), 'original bytes untouched');
  const back = readBack(buf);
  assert.deepEqual(back.fields, { FamilyName: 'AYDIN', GivenName: 'SELIN' });
  assert.equal(back.enc, true); assert.equal(back.dataNode, true); assert.equal(back.ns0, false);
  assert.deepEqual(report.skipped.map(s => s.path).sort(), ['Page1/PersonalDetails/PlaceBirthCountry', 'Page9/Nope']);
  const ok = await fillForm(blank, { 'Page1/PersonalDetails/PlaceBirthCountry': { v: '045', list: 'CountryOfBirthList' } });
  assert.equal(readBack(ok.buf).fields.PlaceBirthCountry, '045');
});

test('codes, IRCC pages, blocked download, IMM 5257 map', async () => {
  assert.equal(officialCode('IMM 5708 / 5709 / 5710'), 'IMM 5708');
  assert.equal(officialCode('IMM 0008'), 'IMM 0008');
  assert.equal(officialCode('IMM 6000'), null);
  assert.match(pageFor('IMM 5257'), /application-forms-guides\/imm5257\.html$/);
  await assert.rejects(fetchFromIrcc('IMM 5257', { fetchImpl: async () => { throw new Error('reset'); } }), e => e.blocked === true);
  const x = { app: { uci: { v: '1234-5678' }, funds: { v: '9000' } } };
  const p = { c: { family: { v: 'AYDIN' }, sex: { v: 'F' }, dob: { v: '1994-03-18' }, birthCountry: { v: 'Türkiye' }, citizenship: { v: 'United Kingdom' }, marital: { v: 'Married' } } };
  const { values, notes } = MAPS['IMM 5257'].build({ x, p, pa: p });
  assert.equal(values['Page1/PersonalDetails/DOBMonth'], '03');
  assert.deepEqual(values['Page1/PersonalDetails/PlaceBirthCountry'], { pick: ['045', 'Turkey', 'Türkiye'] });
  assert.deepEqual(values['Page1/PersonalDetails/Sex/Sex'], { pick: ['Female', 'F'] });
  assert.equal(values['Page1/PersonalDetails/UCIClientID'], '12345678');
  assert.deepEqual(values['Page1/PersonalDetails/Citizenship/Citizenship'], { pick: ['United Kingdom'] });
  assert.ok(notes.some(n => /Citizenship: IRCC splits the UK/.test(n)));
});

test('library routes: upload checked, then a filled form for a visitor visa file', async () => {
  const u = await signup(app);
  const lib0 = (await u.get('/api/forms/library')).body.forms;
  assert.equal(lib0.find(f => f.code === 'IMM 5257').blank, null);
  const wrong = await u.agent.post('/api/forms/library/IMM-5257').set('x-csrf-token', u.csrf).attach('file', make('IMM 5645'), 'imm5645e.pdf');
  assert.equal(wrong.status, 400);
  const up = await u.agent.post('/api/forms/library/IMM-5257').set('x-csrf-token', u.csrf).attach('file', make('IMM 5257'), 'imm5257e.pdf');
  assert.equal(up.status, 201, JSON.stringify(up.body));
  assert.equal(up.body.blank.edition, '09-2023'); assert.equal(up.body.fillable, true);
  const x = (await u.post('/api/files', { type: 'trv', where: 'out' })).body;
  const pa = x.people[0];
  pa.c.family = { v: 'AYDIN', src: 'typed', ok: true }; pa.c.given = { v: 'ŞELİN', src: 'typed', ok: true }; // non-ASCII name: the download header must not break
  await u.put(`/api/files/${x.id}`, { version: x.version, data: { app: x.app, fee: x.fee, sched: x.sched, disb: x.disb, docs: x.docs, lang: x.lang, disc: x.disc, stage: x.stage, transfer: x.transfer }, people: x.people.map(p => ({ id: p.id, role: p.role, rel: p.rel || '', c: p.c, travel: p.travel })) });
  const res = await u.agent.get(`/api/files/${x.id}/people/${pa.id}/official/IMM-5257`).buffer(true).parse((r, cb) => { const d = []; r.on('data', c => d.push(c)); r.on('end', () => cb(null, Buffer.concat(d))); });
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /pdf/);
  assert.deepEqual(readBack(res.body).fields, { FamilyName: 'AYDIN', GivenName: 'ŞELİN' });
  assert.match(res.headers['content-disposition'], /filename\*=UTF-8''IMM5257e%20-%20%C5%9E/);
  assert.match(decodeURIComponent(res.headers['x-landed-notes']), /Adobe Reader/);
  const nope = await u.get(`/api/files/${x.id}/people/${pa.id}/official/IMM-1294`);
  assert.equal(nope.status, 400);
});

test('every official form has a map; schedules are not mistaken for the main form', async () => {
  const { OFFICIAL } = await import('../server/lib/officialForms.js');
  for (const code of Object.keys(OFFICIAL)) assert.ok(MAPS[code], `${code} has a map`);
  assert.equal(officialCode('IMM 0008 Sch 2'), null);
  const { resolve } = await import('../server/forms/maps.js');
  const p = { c: { family: { v: 'AYDIN' }, given: { v: 'SELIN' }, marital: { v: 'Legally separated' } } };
  assert.equal(resolve('p.fullName', { p }), 'AYDIN, SELIN');
  assert.deepEqual(resolve('p.marital:marital', { p }), { pick: ['05', 'Legally separated', 'Separated'] });
});
