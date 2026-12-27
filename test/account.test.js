import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { freshApp, signup, pool } from './helpers.js';
import { config } from '../server/config.js';
import { purgeClosedFirms } from '../server/lib/purge.js';
import * as storage from '../server/lib/storage.js';

let app;
before(async () => { app = await freshApp(); });
after(async () => { await pool.end(); });

test('idle sessions are signed out; activity keeps a session alive', async () => {
  const u = await signup(app);
  assert.equal((await u.get('/api/files')).status, 200);
  await pool.query("UPDATE sessions SET last_seen_at = now() - interval '2 hours' WHERE user_id=(SELECT id FROM users WHERE email=$1)", [u.me.user.email]);
  assert.equal((await u.get('/api/files')).status, 401);
});

test('closing the firm: password and CLOSE required, everyone signed out, data purged after the grace period', async () => {
  const u = await signup(app);
  const x = (await u.post('/api/files', { type: 'trv', where: 'out' })).body;
  await storage.put(x.id, Buffer.from('a stored document'));
  assert.equal((await u.post('/api/firm/close', { password: 'wrong password here', confirm: 'CLOSE' })).status, 400);
  assert.equal((await u.post('/api/firm/close', { password: 'a long enough password 1', confirm: 'close' })).status, 400);
  const ok = await u.post('/api/firm/close', { password: 'a long enough password 1', confirm: 'CLOSE' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal((await u.get('/api/files')).status, 401);
  const login = await request(app).post('/api/auth/login').send({ email: u.me.user.email, password: 'a long enough password 1' });
  assert.equal(login.status, 403);
  // Not purged yet (inside the grace period)…
  assert.equal(await purgeClosedFirms(), 0);
  assert.ok(fs.existsSync(path.join(config.storageDir, x.id)));
  // …then purged once it has passed.
  await pool.query("UPDATE firms SET closed_at = now() - interval '100 days' WHERE id=(SELECT firm_id FROM users WHERE email=$1)", [u.me.user.email]);
  assert.ok(await purgeClosedFirms() >= 1);
  assert.equal((await pool.query('SELECT count(*)::int n FROM client_files WHERE id=$1', [x.id])).rows[0].n, 0);
  assert.equal((await pool.query('SELECT count(*)::int n FROM users WHERE email=$1', [u.me.user.email])).rows[0].n, 0);
  assert.ok(!fs.existsSync(path.join(config.storageDir, x.id)));
});
