import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshApp, signup, pool, request, PNG } from './helpers.js';
import { sentLog } from '../server/lib/email.js';
import { verifyChain } from '../server/lib/audit.js';
import { parseTD3 } from '../server/lib/mrz.js';
import { postProcess } from '../server/lib/ai.js';

let app;
before(async () => { app = await freshApp(); });
after(async () => { await pool.end(); });

const profile = { role: 'RCIC (Class L2)', name: 'Jordan Lee', lic: 'R712345', firm: 'Northline Immigration', addr: '100 King St W, Toronto ON', phone: '+1 416 555 0100', email: 'jordan@example.com' };
const bodyOf = x => ({ version: x.version, data: { app: x.app, fee: x.fee, sched: x.sched, disb: x.disb, docs: x.docs, lang: x.lang, disc: x.disc, stage: x.stage, transfer: x.transfer }, people: x.people.map(p => ({ id: p.id, role: p.role, rel: p.rel, c: p.c, travel: p.travel })) });

test('auth: signup, me, logout, login, lockout message, weak password', async () => {
  const weak = await request(app).post('/api/auth/signup').send({ firmName: 'X', name: 'Y', email: 'weak@example.com', password: 'short', acceptTerms: true });
  assert.equal(weak.status, 400);
  const u = await signup(app, 'owner1@example.com');
  assert.equal(u.me.user.role, 'owner');
  assert.equal((await u.get('/api/me')).status, 200);
  // CSRF required for writes
  assert.equal((await u.agent.put('/api/me/profile').send(profile)).status, 403);
  assert.equal((await u.post('/api/auth/logout')).status, 200);
  assert.equal((await u.get('/api/me')).status, 401);
  const bad = await request(app).post('/api/auth/login').send({ email: 'owner1@example.com', password: 'wrong password here' });
  assert.equal(bad.status, 401);
  const good = await request(app).post('/api/auth/login').send({ email: 'owner1@example.com', password: 'a long enough password 1' });
  assert.equal(good.status, 200);
  assert.ok(good.body.csrf);
});

test('data is encrypted at rest', async () => {
  const u = await signup(app);
  await u.put('/api/me/profile', profile);
  const f = (await u.post('/api/files/sample')).body;
  const row = (await pool.query('SELECT data_enc FROM people WHERE file_id=$1 LIMIT 1', [f.id])).rows[0];
  assert.match(row.data_enc, /^v1:/);
  assert.ok(!row.data_enc.includes('MORRISON'));
});

test('full flow: file, save, upload, sign, invalidate, rep sign, export', async () => {
  const u = await signup(app);
  await u.put('/api/me/profile', profile);
  await u.put('/api/me/signature', { dataUrl: PNG });
  let x = (await u.post('/api/files/sample')).body;
  assert.equal(x.people.length, 2);
  const [sp, pa] = x.people;

  // Save: verify everything, accept responsibility
  for (const p of x.people) { for (const c of Object.values(p.c)) c.ok = true; for (const t of p.travel) t.ok = true; }
  for (const c of Object.values(x.app)) c.ok = true;
  x.disc = true;
  let r = await u.put(`/api/files/${x.id}`, bodyOf(x));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  x = r.body;
  // Stale version is rejected
  r = await u.put(`/api/files/${x.id}`, { ...bodyOf(x), version: x.version - 1 });
  assert.equal(r.status, 409);

  // Upload a document (PNG magic bytes) and reject a fake one
  const png = Buffer.from(PNG.split(',')[1], 'base64');
  r = await u.upload(`/api/files/${x.id}/docs`).field('personId', pa.id).field('docType', 'Passport bio page').attach('file', png, { filename: 'passport.png', contentType: 'image/png' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  x = r.body;
  assert.equal(x.documents.length, 1);
  r = await u.upload(`/api/files/${x.id}/docs`).field('personId', pa.id).field('docType', 'Other').attach('file', Buffer.from('not an image'), { filename: 'x.png', contentType: 'image/png' });
  assert.equal(r.status, 415);
  r = await u.get(`/api/files/${x.id}/docs/${x.documents[0].id}`);
  assert.equal(r.status, 200);
  assert.deepEqual(Buffer.from(r.body), png);
  // AI not configured → clear error
  r = await u.post(`/api/files/${x.id}/docs/${x.documents[0].id}/read`, {});
  assert.equal(r.status, 503);

  // Export locked before signatures
  assert.equal((await u.post(`/api/files/${x.id}/export`, {})).status, 400);

  // Send signing links
  r = await u.post(`/api/files/${x.id}/people/${sp.id}/sign`, { lang: 'Türkçe' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const spLink = r.body.devLink;
  assert.match(sentLog[0].subject, /imzalamanız/);
  r = await u.post(`/api/files/${x.id}/people/${pa.id}/sign`, { lang: 'English' });
  const paLink = r.body.devLink;
  x = r.body.file;
  assert.equal(x.people.find(p => p.id === pa.id).req.status, 'sent');

  // Client opens and signs
  const spTok = spLink.split('/').pop(), paTok = paLink.split('/').pop();
  r = await request(app).get(`/api/sign/${spTok}`);
  assert.equal(r.status, 200);
  assert.ok(r.body.docs.some(d => d.code === 'Service agreement'));
  assert.equal((await request(app).post(`/api/sign/${spTok}`).send({ name: 'Daniel Morrison', signature: PNG, agree: false })).status, 400);
  r = await request(app).post(`/api/sign/${spTok}`).send({ name: 'Daniel Morrison', signature: PNG, agree: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'signed');
  assert.equal((await request(app).post(`/api/sign/${spTok}`).send({ name: 'Daniel Morrison', signature: PNG, agree: true })).status, 409);
  r = await request(app).get(`/api/sign/${spTok}/pdf`);
  assert.equal(r.status, 200);
  assert.equal(r.headers['content-type'], 'application/pdf');
  assert.ok(sentLog.some(m => m.attachments.length && m.to === 'daniel.m@example.com'));

  // Change the principal applicant's data after the link was sent → link refuses, status 'changed'
  x = (await u.get(`/api/files/${x.id}`)).body;
  // Occupation is not on anything the applicant signs here, so the signature request stays valid
  x.people.find(p => p.id === pa.id).c.occupation = { v: 'Head pastry chef', src: 'typed', ok: true };
  x = (await u.put(`/api/files/${x.id}`, bodyOf(x))).body;
  assert.equal(x.people.find(p => p.id === pa.id).req.status, 'sent');
  // Date of birth is on IMM 5476, so it invalidates the request
  x.people.find(p => p.id === pa.id).c.dob = { v: '1994-03-19', src: 'typed', ok: true };
  x = (await u.put(`/api/files/${x.id}`, bodyOf(x))).body;
  assert.equal(x.people.find(p => p.id === pa.id).req.status, 'changed');
  assert.equal((await request(app).get(`/api/sign/${paTok}`)).status, 409);
  // Sponsor's signature unaffected
  assert.equal(x.people.find(p => p.id === sp.id).req.status, 'signed');

  // New link, sign
  r = await u.post(`/api/files/${x.id}/people/${pa.id}/sign`, { lang: 'English' });
  const paTok2 = r.body.devLink.split('/').pop();
  assert.equal((await request(app).get(`/api/sign/${paTok}`)).status, 410); // old link revoked
  assert.equal((await request(app).post(`/api/sign/${paTok2}`).send({ name: 'Selin Aydin', signature: PNG, agree: true })).status, 200);

  // Rep signs, export
  r = await u.post(`/api/files/${x.id}/rep-sign`, {});
  assert.equal(r.status, 200);
  assert.ok(Object.keys(r.body.rs).length >= 2);
  r = await u.agent.post(`/api/files/${x.id}/export`).set('x-csrf-token', u.csrf).buffer(true).parse((res, cb) => { const ch = []; res.on('data', c => ch.push(c)); res.on('end', () => cb(null, Buffer.concat(ch))); });
  assert.equal(r.status, 200, r.body.toString().slice(0, 300));
  assert.equal(r.headers['content-type'], 'application/zip');
  assert.equal(r.body.subarray(0, 2).toString(), 'PK');
  const names = r.body.toString('latin1');
  assert.ok(names.includes('INDEX.txt') && names.includes('audit-trail.pdf') && names.includes('IMM 1344.pdf'));

  // Audit trail is intact and covers the signing
  const log = (await u.get(`/api/files/${x.id}`)).body.log.map(l => l.m).join('\n');
  assert.match(log, /signed .*Service agreement/);
  assert.match(log, /exported|package built/i);
  assert.equal((await verifyChain(u.me.firm.id)).ok, true);
});

test('tenant isolation: another firm cannot see or touch a file', async () => {
  const a = await signup(app, 'a@firm-a.example', 'Firm A');
  const b = await signup(app, 'b@firm-b.example', 'Firm B');
  const f = (await a.post('/api/files', { type: 'trv', where: 'out' })).body;
  assert.equal((await b.get(`/api/files/${f.id}`)).status, 404);
  assert.equal((await b.del(`/api/files/${f.id}`)).status, 404);
  assert.equal((await b.get('/api/files')).body.length, 0);
  assert.equal((await a.get('/api/files')).body.length, 1);
});

test('validation: wrong inland/outland and unknown fields are rejected', async () => {
  const u = await signup(app);
  assert.equal((await u.post('/api/files', { type: 'trv', where: 'in' })).status, 400);
  const f = (await u.post('/api/files', { type: 'trv', where: 'out' })).body;
  const b = bodyOf(f);
  b.people[0].c.hackerField = { v: 'x', src: 'typed', ok: true };
  assert.equal((await u.put(`/api/files/${f.id}`, b)).status, 400);
  const b2 = bodyOf(f);
  b2.people = [];
  assert.equal((await u.put(`/api/files/${f.id}`, b2)).status, 400);
});

test('team invite and member access', async () => {
  const o = await signup(app, 'boss@team.example', 'Team Firm');
  const r = await o.post('/api/team/invite', { email: 'staff@team.example' });
  assert.equal(r.status, 201);
  const token = r.body.devLink.split('invite=')[1];
  const m = request.agent(app);
  const acc = await m.post('/api/auth/accept-invite').send({ token, name: 'Sam Staff', password: 'another long password', acceptTerms: true });
  assert.equal(acc.status, 201);
  assert.equal(acc.body.user.role, 'member');
  const f = (await o.post('/api/files', { type: 'pgwp', where: 'in' })).body;
  assert.equal((await m.get(`/api/files/${f.id}`)).status, 200);
  assert.equal((await m.post('/api/team/invite').set('x-csrf-token', acc.body.csrf).send({ email: 'z@team.example' })).status, 403);
});

test('MRZ parser validates check digits (ICAO sample)', () => {
  const l1 = 'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<';
  const l2 = 'L898902C36UTO7408122F1204159ZE184226B<<<<<10';
  const m = parseTD3(l1, l2);
  assert.equal(m.valid, true);
  assert.equal(m.family, 'ERIKSSON');
  assert.equal(m.given, 'ANNA MARIA');
  assert.equal(m.passportNo, 'L898902C3');
  assert.equal(m.dob, '1974-08-12');
  assert.equal(m.sex, 'F');
  assert.equal(parseTD3(l1, l2.replace('7408122', '7408123')).valid, false);
  const pp = postProcess({ fields: { family: 'ERIKSSON', given: 'ANNA MARIA', dob: '1974-08-12', sex: 'F', birthCity: '', birthCountry: '', citizenship: '', passportNo: 'L898902C4', passportCountry: '', passportIssue: 'garbage', passportExpiry: '', marital: '' }, app: [{ key: 'uci', value: '1234' }, { key: 'nope', value: 'x' }], stamps: [], mrz: { line1: l1, line2: l2 }, unclear: [] }, ['uci']);
  assert.equal(pp.fields.passportIssue, undefined);
  assert.equal(pp.app.uci, '1234');
  assert.equal(pp.app.nope, undefined);
  assert.ok(pp.unclear.some(u => u.includes('Passport number differs')));
});
