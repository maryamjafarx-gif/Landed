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

test('per-consultant seats: the subscription is updated when the team changes', async () => {
  const { syncSeats, seats } = await import('../server/lib/billing.js');
  const s = await signup(app, 'seats@example.com');
  const firmId = s.me.firm.id;
  await pool.query("UPDATE firms SET sub_id='sub_9', sub_status='active', sub_price_id='pri_y', sub_quantity=1 WHERE id=$1", [firmId]);
  config.billing.apiKey = 'test_api_key';
  const calls = [];
  const fake = async (url, opts) => { calls.push({ url, body: JSON.parse(opts.body) }); return { ok: true, status: 200 }; };
  assert.equal(await syncSeats(firmId, fake), 'same');
  await pool.query("INSERT INTO users(id,firm_id,email,password_hash,role,profile_enc) SELECT gen_random_uuid(), $1, 'second@example.com', password_hash, 'member', profile_enc FROM users WHERE email='seats@example.com'", [firmId]);
  assert.equal(await seats(firmId), 2);
  assert.equal(await syncSeats(firmId, fake), 'seats → 2');
  assert.match(calls[0].url, /\/subscriptions\/sub_9$/);
  assert.deepEqual(calls[0].body, { items: [{ price_id: 'pri_y', quantity: 2 }], proration_billing_mode: 'prorated_immediately' });
  await pool.query("UPDATE users SET disabled=true WHERE email='second@example.com'");
  assert.equal(await syncSeats(firmId, fake), 'seats → 1');
  assert.equal((await s.get('/api/billing')).body.seats, 1);
  config.billing.apiKey = '';
});

test('trial reminders: 3 days before, then on the last day, once each, in the owner’s language', async () => {
  const { trialReminders } = await import('../server/lib/billing.js');
  const s = await signup(app, 'remind@example.com');
  await s.put('/api/me/lang', { lang: 'fr' });
  await pool.query("UPDATE firms SET trial_ends_at = now() + interval '2 days 12 hours' WHERE id=$1", [s.me.firm.id]);
  const sent = []; const send = m => { sent.push(m); return Promise.resolve(); };
  await trialReminders(send);
  const mine = () => sent.filter(m => m.to === 'remind@example.com');
  assert.equal(mine().length, 1);
  assert.match(mine()[0].subject, /dans 3/);
  await trialReminders(send);
  assert.equal(mine().length, 1); // not twice
  await pool.query("UPDATE firms SET trial_ends_at = now() + interval '5 hours' WHERE id=$1", [s.me.firm.id]);
  await trialReminders(send);
  assert.equal(mine().length, 2);
  assert.match(mine()[1].subject, /aujourd’hui/);
  await trialReminders(send);
  assert.equal(mine().length, 2);
});
