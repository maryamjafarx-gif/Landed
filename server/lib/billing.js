// Subscriptions through Paddle Billing. Paddle is the merchant of record: it runs the
// checkout, charges cards, handles sales tax and sends us webhooks about each
// subscription. We store only the subscription's status, never card details.
import { createHmac } from 'node:crypto';
import { config } from '../config.js';
import { one, q } from '../db.js';
import { safeEqual } from './crypto.js';

const B = () => config.billing;
const API = () => (B().env === 'production' ? 'https://api.paddle.com' : 'https://sandbox-api.paddle.com');
const FULL = new Set(['active', 'trialing', 'past_due']);

/**
 * What a firm may do: 'full' (trial or paid) or 'readonly' (view and export only).
 * Takes a firms row (or the same columns from a join).
 */
export function access(f, now = Date.now()) {
  if (!B().enabled || !f) return { level: 'full', reason: 'off' };
  if (FULL.has(f.sub_status)) return { level: 'full', reason: f.sub_status };
  if (f.sub_status === 'canceled' && f.sub_cancel_at && new Date(f.sub_cancel_at) > now) return { level: 'full', reason: 'ending' };
  if (f.trial_ends_at && new Date(f.trial_ends_at) > now) return { level: 'full', reason: 'trial' };
  return { level: 'readonly', reason: f.sub_status === 'none' ? 'trial_over' : f.sub_status };
}

/** Requests a firm without an active subscription may still make: billing, account, export, sign-out. */
export const BILLING_EXEMPT = [/^POST \/api\/billing\//, /^POST \/api\/auth\/logout$/, /^POST \/api\/me\//, /^PUT \/api\/me\//, /^POST \/api\/files\/[^/]+\/export$/];

export const trialEnd = () => new Date(Date.now() + B().trialDays * 86400_000);

/** The public view of a firm's subscription, for the Billing page. */
export function summary(f) {
  const a = access(f);
  return {
    enabled: B().enabled,
    configured: !!(B().clientToken && B().priceMonthly),
    env: B().env,
    clientToken: B().clientToken,
    prices: { monthly: B().priceMonthly, yearly: B().priceYearly },
    status: f.sub_status,
    plan: f.sub_price_id === B().priceYearly && B().priceYearly ? 'yearly' : f.sub_price_id ? 'monthly' : null,
    trialEndsAt: f.trial_ends_at,
    renewsAt: f.sub_renews_at,
    cancelAt: f.sub_cancel_at,
    canManage: !!(f.sub_customer_id && B().apiKey),
    access: a.level,
    reason: a.reason,
  };
}

/**
 * Check Paddle's webhook signature. Header: "ts=1671552777;h1=<hex hmac>".
 * The signed text is "<ts>:<raw body>"; deliveries older than 5 minutes are refused.
 */
export function verifySignature(raw, header, secret = B().webhookSecret, now = Date.now()) {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(String(header).split(';').map(kv => kv.split('=')));
  const ts = +parts.ts;
  if (!ts || Math.abs(now / 1000 - ts) > 300) return false;
  const want = createHmac('sha256', secret).update(`${ts}:${raw}`).digest('hex');
  return String(header).split(';').filter(kv => kv.startsWith('h1=')).some(kv => safeEqual(kv.slice(3), want));
}

/** Apply one webhook event. Returns what happened, for the log. Repeated deliveries do nothing. */
export async function applyEvent(ev) {
  if (!ev?.event_id || !ev.event_type) return 'ignored';
  const d = ev.data || {};
  const firmId = /^[0-9a-f-]{36}$/.test(d.custom_data?.firm_id || '') ? d.custom_data.firm_id : null;
  const inserted = await one('INSERT INTO billing_events(event_id, type, firm_id, occurred_at) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING event_id',
    [ev.event_id, ev.event_type, firmId, ev.occurred_at || null]);
  if (!inserted) return 'duplicate';
  if (!ev.event_type.startsWith('subscription.')) return 'recorded';
  const f = firmId ? await one('SELECT id, sub_updated_at FROM firms WHERE id=$1', [firmId])
    : await one('SELECT id, sub_updated_at FROM firms WHERE sub_id=$1 OR (sub_customer_id IS NOT NULL AND sub_customer_id=$2)', [d.id, d.customer_id]);
  if (!f) return 'no firm';
  // Events can arrive out of order; never let an older one overwrite a newer state.
  if (ev.occurred_at && f.sub_updated_at && new Date(ev.occurred_at) < new Date(f.sub_updated_at)) return 'stale';
  const cancelAt = d.scheduled_change?.action === 'cancel' ? d.scheduled_change.effective_at : d.status === 'canceled' ? (d.canceled_at || d.current_billing_period?.ends_at) : null;
  await q(`UPDATE firms SET sub_status=$2, sub_id=$3, sub_customer_id=$4, sub_price_id=$5, sub_renews_at=$6, sub_cancel_at=$7, sub_updated_at=$8 WHERE id=$1`,
    [f.id, String(d.status || 'none'), d.id || null, d.customer_id || null, d.items?.[0]?.price?.id || null,
      d.next_billed_at || d.current_billing_period?.ends_at || null, cancelAt || null, ev.occurred_at || new Date().toISOString()]);
  return `firm ${f.id} → ${d.status}`;
}

/** A link to Paddle's customer portal, where the firm updates its card, switches plan, cancels or gets invoices. */
export async function portalUrl(f, fetchImpl = fetch) {
  if (!B().apiKey || !f.sub_customer_id) throw Object.assign(new Error('Subscription management isn’t available yet.'), { status: 400, expose: true });
  const r = await fetchImpl(`${API()}/customers/${encodeURIComponent(f.sub_customer_id)}/portal-sessions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${B().apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify(f.sub_id ? { subscription_ids: [f.sub_id] } : {}),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  const body = r?.ok ? await r.json().catch(() => null) : null;
  const url = body?.data?.urls?.general?.overview;
  if (!url) throw Object.assign(new Error('Couldn’t open subscription management. Try again in a minute.'), { status: 502, expose: true });
  return url;
}
