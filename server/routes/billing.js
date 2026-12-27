// Subscription page data, Paddle customer portal, and Paddle's webhook.
import { Router } from 'express';
import { config } from '../config.js';
import { one } from '../db.js';
import { requireAuth, requireOwner } from '../lib/auth.js';
import { audit } from '../lib/audit.js';
import { fail } from '../lib/http.js';
import { summary, portalUrl, verifySignature, applyEvent, seats, syncSeats } from '../lib/billing.js';

const r = Router();
const firm = id => one('SELECT * FROM firms WHERE id=$1', [id]);

r.get('/billing', requireAuth(), async (req, res) => {
  const f = await firm(req.user.firmId);
  res.json({ ...summary(f, await seats(f.id)), email: req.user.email, firmId: f.id, owner: req.user.role === 'owner' });
});

r.post('/billing/portal', requireAuth(), requireOwner, async (req, res) => {
  const f = await firm(req.user.firmId);
  res.json({ url: await portalUrl(f) });
});

/** Called by the page after Paddle's checkout closes, so the owner sees progress while the webhook arrives. */
r.post('/billing/checkout-done', requireAuth(), requireOwner, async (req, res) => {
  await audit({ firmId: req.user.firmId, userId: req.user.id, action: 'billing.checkout', detail: 'Completed checkout with Paddle', ip: req.ip });
  res.json({ ok: true });
});

export default r;

/** Paddle → Landed. Mounted with a raw body parser, before JSON parsing, so the signature can be checked. */
export async function webhook(req, res) {
  if (!config.billing.enabled) return res.status(404).json({ error: 'Not found.' });
  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
  if (!verifySignature(raw, req.get('paddle-signature'))) return res.status(401).json({ error: 'Bad signature.' });
  let ev;
  try { ev = JSON.parse(raw); } catch { throw fail(400, 'Bad JSON.'); }
  const result = await applyEvent(ev);
  // A new subscription may have been bought before the team grew: make sure every consultant is billed.
  if (/^firm /.test(result)) syncSeats(result.split(' ')[1]).catch(() => {});
  if (config.env !== 'test') console.log(`Paddle ${ev.event_type} ${ev.event_id}: ${result}`);
  res.json({ ok: true });
}
