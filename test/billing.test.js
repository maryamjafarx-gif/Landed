import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import request from 'supertest';
import { freshApp, signup, pool } from './helpers.js';
import { config } from '../server/config.js';
import { verifySignature, access } from '../server/lib/billing.js';

let app;
const SECRET = 'pdl_ntfset_test_secret';
before(async () => { app = await freshApp(); Object.assign(config.billing, { enabled: true, webhookSecret: SECRET, priceMonthly: 'pri_m', priceYearly: 'pri_y', clientToken: 'test_tok' }); });
after(async () => { config.billing.enabled = false; await pool.end(); });

const sign = (body, ts = Math.floor(Date.now() / 1000)) => `ts=${ts};h1=${createHmac('sha256', SECRET).update(`${ts}:${body}`).digest('hex')}`;
const hook = (ev, sig) => { const body = JSON.stringify(ev); return request(app).post('/api/billing/webhook').set('content-type', 'application/json').set('paddle-signature', sig ?? sign(body)).send(body); };
const subEvent = (id, firmId, status, at, extra = {}) => ({ event_id: id, event_type: 'subscription.updated', occurred_at: at, data: { id: 'sub_1', status, customer_id: 'ctm_1', custom_data: { firm_id: firmId }, items: [{ price: { id: 'pri_y' } }], next_billed_at: '2027-12-27T00:00:00Z', ...extra } });

test('signature: right secret and fresh timestamp only', () => {
  const body = '{"a":1}';
  assert.ok(verifySignature(body, sign(body), SECRET));
  assert.ok(!verifySignature(body + ' ', sign(body), SECRET));
  assert.ok(!verifySignature(body, sign(body, Math.floor(Date.now() / 1000) - 600), SECRET));
  assert.ok(!verifySignature(body, 'ts=1;h1=abc', SECRET));
});

test('access: trial, paid, past due, cancelled at period end, lapsed', () => {
  const day = 86400_000, now = Date.now();
  assert.equal(access({ sub_status: 'none', trial_ends_at: new Date(now + day) }).level, 'full');
  assert.equal(access({ sub_status: 'none', trial_ends_at: new Date(now - day) }).level, 'readonly');
  assert.equal(access({ sub_status: 'active' }).level, 'full');
  assert.equal(access({ sub_status: 'past_due' }).level, 'full');
  assert.equal(access({ sub_status: 'canceled', sub_cancel_at: new Date(now + day) }).level, 'full');
  assert.equal(access({ sub_status: 'canceled', sub_cancel_at: new Date(now - day) }).level, 'readonly');
});

test('trial over → read-only (can view and export, not change); webhook activates; duplicates and stale events ignored', async () => {
  const s = await signup(app, 'bill@example.com');
  assert.equal(s.me.billing.access, 'full');
  const created = await s.post('/api/files', { type: 'trv', where: 'out' });
  assert.equal(created.status, 201);
  const firmId = s.me.firm.id;
  await pool.query("UPDATE firms SET trial_ends_at = now() - interval '1 day' WHERE id=$1", [firmId]);
  const blocked = await s.post('/api/files', { type: 'trv', where: 'out' });
  assert.equal(blocked.status, 402);
  assert.equal(blocked.body.billing, true);
  assert.equal((await s.get('/api/files')).status, 200, 'still readable');
  assert.equal((await s.get('/api/billing')).body.access, 'readonly');

  assert.equal((await hook(subEvent('evt_1', firmId, 'active', '2026-12-27T10:00:00Z'), 'ts=1;h1=forged')).status, 401);
  assert.equal((await hook(subEvent('evt_1', firmId, 'active', '2026-12-27T10:00:00Z'))).status, 200);
  const b = (await s.get('/api/billing')).body;
  assert.equal(b.access, 'full'); assert.equal(b.status, 'active'); assert.equal(b.plan, 'yearly');
  assert.equal((await s.post('/api/files', { type: 'trv', where: 'out' })).status, 201);

  await hook(subEvent('evt_old', firmId, 'canceled', '2026-12-27T09:00:00Z')); // older than the last one
  assert.equal((await s.get('/api/billing')).body.status, 'active', 'stale event ignored');
  await hook(subEvent('evt_1', firmId, 'canceled', '2026-12-27T11:00:00Z')); // same id again
  assert.equal((await s.get('/api/billing')).body.status, 'active', 'duplicate ignored');
  await hook(subEvent('evt_2', firmId, 'canceled', '2026-12-27T12:00:00Z', { canceled_at: '2026-12-01T00:00:00Z' }));
  assert.equal((await s.get('/api/billing')).body.access, 'readonly');
});
