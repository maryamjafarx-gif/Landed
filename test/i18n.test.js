import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshApp, signup, pool, request, PNG } from './helpers.js';
import { sentLog } from '../server/lib/email.js';
import { MAPS } from '../server/forms/maps.js';
import { withLang } from '../public/shared/i18n.js';
import { signingSnapshot } from '../public/shared/rules.js';
import { snapshotHash, loadFile } from '../server/lib/files.js';

let app;
before(async () => { app = await freshApp(); });
after(async () => { await pool.end(); });

const profile = { role: 'RCIC (Class L2)', name: 'Jordan Lee', lic: 'R712345', firm: 'Northline Immigration', addr: '100 King St W, Toronto ON', phone: '+1 416 555 0100', email: 'jordan@example.com' };
const bodyOf = x => ({ version: x.version, data: { app: x.app, fee: x.fee, sched: x.sched, disb: x.disb, docs: x.docs, lang: x.lang, disc: x.disc, stage: x.stage, transfer: x.transfer }, people: x.people.map(p => ({ id: p.id, role: p.role, rel: p.rel, c: p.c, travel: p.travel })) });

test('errors come back in the language of the request', async () => {
  await signup(app, 'lang@example.com');
  const bad = { email: 'lang@example.com', password: 'not the right password' };
  const fr = await request(app).post('/api/auth/login').set('x-lang', 'fr').send(bad);
  assert.equal(fr.status, 401);
  assert.equal(fr.body.error, 'L’adresse courriel ou le mot de passe est incorrect.');
  const en = await request(app).post('/api/auth/login').send(bad);
  assert.equal(en.body.error, 'Email or password is incorrect.');
  const al = await request(app).post('/api/auth/login').set('accept-language', 'fr-CA,fr;q=0.9,en;q=0.5').send(bad);
  assert.match(al.body.error, /mot de passe/);
  const enAl = await request(app).post('/api/auth/login').set('accept-language', 'en-US,en;q=0.9').send(bad);
  assert.equal(enAl.body.error, 'Email or password is incorrect.');
  // Responses written by middleware, and messages built around a value
  assert.equal((await request(app).get('/api/files').set('x-lang', 'fr')).body.error, 'Veuillez vous connecter.');
  const u = await signup(app);
  assert.equal((await u.agent.get('/api/files/00000000-0000-0000-0000-000000000000').set('x-lang', 'fr')).body.error, 'Dossier introuvable.');
  const x = (await u.post('/api/files/sample')).body;
  const r = await u.agent.get(`/api/files/${x.id}/people/${x.people[0].id}/official/IMM-5257`).set('x-lang', 'fr');
  assert.equal(r.status, 400);
  assert.match(r.body.error, /^Le IMM 5257 ne fait pas partie des formulaires de DANIEL MORRISON/);
});

test('legal documents in French keep the English version string', async () => {
  const en = await request(app).get('/api/legal/terms');
  const fr = await request(app).get('/api/legal/terms?lang=fr');
  assert.equal(fr.status, 200);
  assert.equal(fr.body.title, 'Conditions d’utilisation');
  assert.equal(fr.body.version, en.body.version);
  assert.match(fr.body.body, /cabinet d’avocats/);
  const pen = await request(app).get('/api/legal/privacy');
  const pfr = await request(app).get('/api/legal/privacy').set('x-lang', 'fr');
  assert.equal(pfr.body.version, pen.body.version);
  assert.equal(pfr.body.title, 'Politique de confidentialité');
});

test('official form notes (IMM 5257) in French', () => {
  const x = { app: {}, people: [] };
  const p = { c: { birthCountry: { v: 'United Kingdom' } } };
  const fr = withLang('fr', () => MAPS['IMM 5257'].build({ x, p, rep: {} }).notes);
  assert.ok(fr.some(n => n.startsWith('Non rempli par Landed\u00A0: l’adresse postale')), fr.join('\n'));
  assert.ok(fr.some(n => /Pays de naissance\u00A0: IRCC divise le Royaume-Uni/.test(n)), fr.join('\n'));
  const en = MAPS['IMM 5257'].build({ x, p, rep: {} }).notes;
  assert.ok(en.some(n => n.startsWith('Not filled by Landed: mailing address')));
  for (const m of Object.values(MAPS)) assert.ok(m.left_fr, `${m.code} has left_fr`);
});

test('emails go out in the recipient’s language', async () => {
  const u = await signup(app, 'franco@example.com');
  assert.equal((await u.put('/api/me/lang', { lang: 'fr' })).status, 200);
  // Password reset asked from an English browser: the account is French, so the email is French.
  await request(app).post('/api/auth/forgot').send({ email: 'franco@example.com' });
  assert.equal(sentLog[0].to, 'franco@example.com');
  assert.equal(sentLog[0].subject, 'Réinitialisez votre mot de passe Landed');
  // Security alert email, then the Security page in either language
  await u.put('/api/me/signature', { dataUrl: PNG });
  assert.equal(sentLog[0].subject, 'Avis de sécurité\u00A0: Votre signature de représentant a été modifiée');
  assert.match(sentLog[0].text, /Une nouvelle signature a été enregistrée pour franco@example\.com/);
  const ev = (await u.get('/api/security/events').set('x-lang', 'fr')).body.events[0];
  assert.equal(ev.title, 'Votre signature de représentant a été modifiée');
  assert.match(ev.detail, /^Une nouvelle signature/);
  const evEn = (await u.get('/api/security/events')).body.events[0];
  assert.equal(evEn.title, 'Your representative signature was changed');
});

test('a signature does not go out of date when the consultant switches language', async () => {
  const u = await signup(app);
  await u.put('/api/me/profile', profile);
  let x = (await u.post('/api/files/sample')).body;
  for (const p of x.people) { for (const c of Object.values(p.c)) c.ok = true; for (const tr of p.travel) tr.ok = true; }
  for (const c of Object.values(x.app)) c.ok = true;
  x.disc = true; x.lang = 'Français';
  const saved = await u.put(`/api/files/${x.id}`, bodyOf(x));
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  x = saved.body;
  const sp = x.people.find(p => p.role === 'sp');

  // Sent from an English screen, in the client's language (French)
  let r = await u.post(`/api/files/${x.id}/people/${sp.id}/sign`, { lang: 'Français' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(sentLog[0].subject, /vous a envoyé des documents à signer/);
  const token = r.body.devLink.split('/').pop();

  // The stored fingerprint is the French document's, whatever the sender's screen language
  const row = (await pool.query('SELECT snapshot_hash FROM sign_requests WHERE person_id=$1', [sp.id])).rows[0];
  const file = await loadFile(u.me.firm.id, x.id);
  const p = file.people.find(q => q.id === sp.id);
  assert.equal(row.snapshot_hash, snapshotHash(withLang('fr', () => signingSnapshot(file, p, file.rep))));

  // Consultant looks in French, then in English: still 'sent'
  for (const l of ['fr', 'en']) {
    const v = await u.agent.get(`/api/files/${x.id}`).set('x-lang', l);
    assert.equal(v.body.people.find(q => q.id === sp.id).req.status, 'sent', l);
  }
  // Client opens the link from an English browser: still valid, the documents are French; then signs
  const view = await request(app).get(`/api/sign/${token}`).set('x-lang', 'en');
  assert.equal(view.status, 200);
  assert.match(view.body.declaration, /^J’ai lu ces documents/);
  r = await request(app).post(`/api/sign/${token}`).set('x-lang', 'en').send({ name: 'Daniel Morrison', signature: PNG, agree: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await u.agent.get(`/api/files/${x.id}`).set('x-lang', 'fr')).body.people.find(q => q.id === sp.id).req.status, 'signed');
  assert.ok(sentLog.some(m => m.to === 'daniel.m@example.com' && m.subject === 'Vos documents signés'));
});
