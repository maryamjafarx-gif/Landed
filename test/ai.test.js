import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.NODE_ENV = 'test';
const { postProcess, PASSPORT_CORE } = await import('../server/lib/ai.js');

const L1 = 'P<TURAYDIN<<SELIN<<<<<<<<<<<<<<<<<<<<<<<<<<<', L2 = 'U123456784TUR9403187F3102145<<<<<<<<<<<<<<06';
const base = (fields, extra = {}) => ({ fields, app: [], stamps: [], mrz: { line1: '', line2: '' }, unclear: [], quality: { overall: 'good', issues: [] }, illegible: [], ...extra });
const full = { family: 'AYDIN', given: 'SELIN', dob: '1994-03-18', sex: 'F', birthCity: 'IZMIR', birthCountry: 'Türkiye', citizenship: 'Türkiye', passportNo: 'U12345678', passportCountry: 'Türkiye', passportIssue: '2019-06-02', passportExpiry: '2031-02-14', marital: '' };

test('clear passport: everything filled, nothing flagged, no retake', () => {
  const r = postProcess(base(full), [], 'Passport bio page');
  assert.equal(r.retake, null);
  assert.deepEqual(r.flagged, []);
  assert.equal(Object.keys(r.fields).length, 11);
});

test('a couple of fields unreadable: the rest fill in, those are flagged red', () => {
  const r = postProcess(base({ ...full, passportIssue: '', birthCity: '' }, { quality: { overall: 'poor', issues: ['glare'] }, illegible: ['passportIssue', 'birthCity'] }), [], 'Passport bio page');
  assert.equal(r.retake, null);
  assert.deepEqual(r.flagged.sort(), ['birthCity', 'passportIssue']);
  assert.equal(r.fields.family, 'AYDIN');
});

test('more than half of the passport unreadable: retake, explained', () => {
  const few = { ...Object.fromEntries(Object.keys(full).map(k => [k, ''])), family: 'AYDIN', given: 'SELIN', sex: 'F' };
  const r = postProcess(base(few, { quality: { overall: 'poor', issues: ['blurry', 'too_dark'] } }), [], 'Passport bio page');
  assert.match(r.retake, /clearer picture/);
  assert.match(r.retake, /blurry, too dark/);
});

test('MRZ rescues a blurry printed page (MRZ fields count as read)', () => {
  const blank = Object.fromEntries(Object.keys(full).map(k => [k, '']));
  const r = postProcess(base({ ...blank, passportCountry: 'Türkiye', citizenship: 'Türkiye', passportIssue: '2019-06-02' }, { mrz: { line1: L1, line2: L2 } }), [], 'Passport bio page');
  assert.equal(r.retake, null); // MRZ gives family, given, dob, sex, number, expiry
  assert.deepEqual(r.flagged, []);
  assert.equal(r.fields.given, 'SELIN');
  assert.equal(r.fields.passportNo, 'U12345678');
});

test('the model calling the photo unreadable always means retake, any document', () => {
  const r = postProcess(base({}, { quality: { overall: 'unreadable', issues: ['blurry'] } }), [], 'Marriage certificate');
  assert.ok(r.retake);
  assert.equal(PASSPORT_CORE.length, 9);
});

test('stamps page: missing passport fields are not flagged', () => {
  const r = postProcess(base({}, { stamps: [{ date: '2023-08-04', country: 'Canada', dir: 'entry', port: 'Toronto' }] }), [], 'Passport stamps');
  assert.equal(r.retake, null);
  assert.deepEqual(r.flagged, []);
  assert.equal(r.stamps.length, 1);
});
