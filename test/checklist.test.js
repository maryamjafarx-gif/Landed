import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshApp, signup, pool, request, PNG } from './helpers.js';
import { sentLog } from '../server/lib/email.js';
import fs from 'node:fs';
import { buildChecklist, CHECKLIST_LANGUAGES, loadChecklistLang } from '../public/shared/checklist.js';
import en from '../public/shared/checklist/en.js';
import { C } from '../public/shared/rules.js';

let app;
before(async () => { app = await freshApp(); });
after(async () => { await pool.end(); });

const bodyOf = x => ({ version: x.version, where: x.where, people: x.people.map(p => ({ id: p.id, role: p.role, rel: p.rel, c: p.c, travel: p.travel })), data: { app: x.app, fee: x.fee, sched: x.sched, disb: x.disb, docs: x.docs, lang: x.lang, disc: x.disc, stage: x.stage, transfer: x.transfer } });

test('every language has a complete translation file', async () => {
  assert.ok(CHECKLIST_LANGUAGES.length >= 60);
  for (const l of ['Русский', 'Oʻzbekcha', 'Türkçe', 'Azərbaycan dili']) assert.ok(CHECKLIST_LANGUAGES.some(x => x.name === l), l);
  for (const l of CHECKLIST_LANGUAGES) {
    assert.ok(fs.existsSync(new URL(`../public/shared/checklist/${l.code}.js`, import.meta.url)), `missing file for ${l.english}`);
    const d = (await import(`../public/shared/checklist/${l.code}.js`)).default;
    for (const part of ['ui', 'docs', 'info']) for (const k of Object.keys(en[part])) {
      assert.ok(d[part]?.[k], `${l.english}: ${part}.${k}`);
      for (const ph of [].concat(en[part][k]).join(' ').match(/\{\w+\}/g) || []) assert.ok([].concat(d[part][k]).join(' ').includes(ph), `${l.english}: ${part}.${k} lost ${ph}`);
    }
  }
});

test('every application has a plain-language item for every document, in every language', async () => {
  for (const l of CHECKLIST_LANGUAGES) {
    const dict = await loadChecklistLang(l.name);
    for (const ct of C) {
      const lang = l.name;
      const cl = buildChecklist(ct.id, dict);
      assert.equal(cl.docs.length, ct.docs.length, `${ct.id} ${lang}`);
      for (const d of [...cl.docs, ...cl.info]) assert.ok(d.title && d.how, `${ct.id} ${lang} ${d.key}`);
    }
  }
  assert.match(buildChecklist('trv').docs[0].how, /EVERY page/);
});

test('send a checklist; the client uploads documents and answers; the consultant sees them', async () => {
  const u = await signup(app);
  let x = (await u.post('/api/files', { type: 'trv', where: 'out' })).body;
  const p = x.people[0];
  // Name and email are needed first
  assert.equal((await u.post(`/api/files/${x.id}/checklist`, { personId: p.id, lang: 'Español' })).status, 400);
  p.c = { given: { v: 'Ana', src: 'typed', ok: true }, family: { v: 'Pérez', src: 'typed', ok: true }, email: { v: 'ana@example.com', src: 'typed', ok: true }, phone: { v: '+90 555 111 2233', src: 'typed', ok: true } };
  const sv = await u.put(`/api/files/${x.id}`, bodyOf(x));
  assert.equal(sv.status, 200, JSON.stringify(sv.body));
  x = sv.body;
  sentLog.length = 0;
  let r = await u.post(`/api/files/${x.id}/checklist`, { personId: p.id, lang: 'Español' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const mail = sentLog[0];
  assert.equal(mail.to, 'ana@example.com');
  assert.match(mail.subject, /lista/i);
  assert.match(mail.text, /pasaporte/i);
  assert.match(mail.html, /dir="ltr"/);
  const token = r.body.devLink.split('/c/')[1];
  assert.equal(r.body.file.checklist.lang, 'Español');

  // The client's page
  r = await request(app).get(`/api/checklist/${token}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.client, 'Ana Pérez');
  assert.equal(r.body.docs[0].key, 'Passport (all stamped pages)');
  assert.equal(r.body.docs[0].sent, 0);
  assert.ok(r.body.ui.addFile);
  assert.equal((await request(app).get(`/api/checklist/${'x'.repeat(40)}`)).body.error, 'invalid');

  // Upload: a real image goes in, a fake one and an unknown item don't
  const png = Buffer.from(PNG.split(',')[1], 'base64');
  r = await request(app).post(`/api/checklist/${token}/upload`).field('item', 'Passport (all stamped pages)').attach('file', png, { filename: 'página 1.png', contentType: 'image/png' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.sent, 1);
  r = await request(app).post(`/api/checklist/${token}/upload`).field('item', 'Passport (all stamped pages)').attach('file', png, { filename: 'p2.png', contentType: 'image/png' });
  assert.equal(r.body.sent, 2);
  assert.equal((await request(app).post(`/api/checklist/${token}/upload`).field('item', 'Passport (all stamped pages)').attach('file', Buffer.from('nope'), { filename: 'x.png', contentType: 'image/png' })).status, 415);
  assert.equal((await request(app).post(`/api/checklist/${token}/upload`).field('item', 'Something else').attach('file', png, { filename: 'x.png', contentType: 'image/png' })).status, 400);
  // The consultant got one notice, not one per page
  assert.equal(sentLog.filter(m => /sending documents/.test(m.subject)).length, 1);

  // Answers
  r = await request(app).post(`/api/checklist/${token}/answers`).send({ answers: { refusals: 'Nunca', travel: '' } });
  assert.equal(r.status, 200);
  assert.equal((await request(app).post(`/api/checklist/${token}/answers`).send({ answers: { password: 'x' } })).status, 400);

  // The consultant's file shows it all
  x = (await u.get(`/api/files/${x.id}`)).body;
  const fromClient = x.documents.filter(d => d.source === 'client');
  assert.equal(fromClient.length, 2);
  assert.equal(fromClient[0].item, 'Passport (all stamped pages)');
  assert.equal(fromClient[0].type, 'Passport bio page');
  assert.equal(fromClient[0].status, 'not_read');
  assert.deepEqual(x.checklist.answers, { refusals: 'Nunca' });
  assert.equal(x.checklist.uploads, 2);
  assert.ok(x.checklist.viewedAt);
  assert.ok(x.log.some(l => /checklist/i.test(l.detail || l.action)));

  // Sending again replaces the old link
  r = await u.post(`/api/files/${x.id}/checklist`, { personId: p.id, lang: 'English' });
  assert.equal((await request(app).get(`/api/checklist/${token}`)).body.error, 'expired');
  const t2 = r.body.devLink.split('/c/')[1];
  assert.equal((await request(app).get(`/api/checklist/${t2}`)).body.docs[0].sent, 2);
  // Other firms can't send for this file
  const other = await signup(app);
  assert.equal((await other.post(`/api/files/${x.id}/checklist`, { personId: p.id, lang: 'English' })).status, 404);
});

test('checklists in Arabic read right to left; Russian and Uzbek work', async () => {
  const u = await signup(app);
  let x = (await u.post('/api/files', { type: 'sp', where: 'out' })).body;
  x.people[0].c = { given: { v: 'Sara', src: 'typed', ok: true }, email: { v: 'sara@example.com', src: 'typed', ok: true } };
  x = (await u.put(`/api/files/${x.id}`, bodyOf(x))).body;
  sentLog.length = 0;
  const r = await u.post(`/api/files/${x.id}/checklist`, { personId: x.people[0].id, lang: 'العربية' });
  assert.equal(r.status, 200);
  assert.match(sentLog[0].html, /dir="rtl"/);
  const v = (await request(app).get(`/api/checklist/${r.body.devLink.split('/c/')[1]}`)).body;
  assert.equal(v.dir, 'rtl');
  assert.equal(v.code, 'ar');
  // Russian and Uzbek, left to right
  for (const [lang, code, word] of [['Русский', 'ru', /паспорт/i], ['Oʻzbekcha', 'uz', /pasport/i]]) {
    sentLog.length = 0;
    const s = await u.post(`/api/files/${x.id}/checklist`, { personId: x.people[0].id, lang });
    assert.equal(s.status, 200);
    assert.match(sentLog[0].html, /dir="ltr"/);
    assert.match(sentLog[0].text, word);
    assert.equal((await request(app).get(`/api/checklist/${s.body.devLink.split('/c/')[1]}`)).body.code, code);
  }
});
