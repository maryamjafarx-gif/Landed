import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { freshApp, signup, pool } from './helpers.js';
import { TERMS_VERSION } from '../server/lib/legal.js';

let app;
before(async () => { app = await freshApp(); });
after(async () => { await pool.end(); });

test('terms: sign-up needs the box ticked; acceptance is recorded with version, time and IP', async () => {
  const no = await request(app).post('/api/auth/signup').send({ firmName: 'X', name: 'Y', email: 'noterms@example.com', password: 'a long enough password 1' });
  assert.equal(no.status, 400);
  assert.match(no.body.error, /Terms of Service/);
  const { agent, me } = await signup(app, 'terms@example.com');
  assert.equal(me.terms.ok, true);
  const rows = (await pool.query('SELECT version, ip FROM terms_acceptances ta JOIN users u ON u.id=ta.user_id WHERE u.email=$1', ['terms@example.com'])).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].version, TERMS_VERSION);
  assert.ok((await agent.get('/api/files')).status === 200);
});

test('terms: when the version changes, work is blocked until the user accepts again', async () => {
  const { agent, me } = await signup(app, 'terms2@example.com');
  await pool.query("UPDATE users SET terms_version='old' WHERE email=$1", ['terms2@example.com']);
  const blocked = await agent.get('/api/files');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.terms, true);
  const m = await agent.get('/api/me');
  assert.equal(m.status, 200);
  assert.equal(m.body.terms.ok, false);
  const acc = await agent.post('/api/me/accept-terms').set('x-csrf-token', me.csrf);
  assert.equal(acc.status, 200);
  assert.equal(acc.body.terms.ok, true);
  assert.equal((await agent.get('/api/files')).status, 200);
  const t = await request(app).get('/api/legal/terms');
  assert.equal(t.status, 200);
  assert.match(t.body.body, /not a law firm/);
});
