// Subscriptions through Paddle Billing. Paddle is the merchant of record: it runs the
// checkout, charges cards, handles sales tax and sends us webhooks about each
// subscription. We store only the subscription's status, never card details.
import { createHmac } from 'node:crypto';
import { config } from '../config.js';
import { one, many, q } from '../db.js';
import { t, withLang } from '../../public/shared/i18n.js';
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

/** Seats = consultants who can sign in (turned-off accounts aren't billed). At least 1. */
export async function seats(firmId) {
  const r = await one('SELECT count(*)::int AS n FROM users WHERE firm_id=$1 AND NOT disabled', [firmId]);
  return Math.max(1, r?.n || 1);
}

/** The public view of a firm's subscription, for the Billing page. */
export function summary(f, seatCount = null) {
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
    seats: seatCount,
    billedSeats: f.sub_quantity ?? null,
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
  await q(`UPDATE firms SET sub_status=$2, sub_id=$3, sub_customer_id=$4, sub_price_id=$5, sub_renews_at=$6, sub_cancel_at=$7, sub_updated_at=$8, sub_quantity=$9 WHERE id=$1`,
    [f.id, String(d.status || 'none'), d.id || null, d.customer_id || null, d.items?.[0]?.price?.id || null,
      d.next_billed_at || d.current_billing_period?.ends_at || null, cancelAt || null, ev.occurred_at || new Date().toISOString(), Number.isInteger(d.items?.[0]?.quantity) ? d.items[0].quantity : null]);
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

/**
 * Keep the Paddle subscription billed for the right number of consultants.
 * Called when someone joins or is turned on/off, and once a day for every firm.
 * Paddle prorates: an added consultant is charged for the rest of the period, a removed one credited.
 */
export async function syncSeats(firmId, fetchImpl = fetch) {
  if (!B().enabled || !B().apiKey) return 'off';
  const f = await one('SELECT sub_id, sub_status, sub_price_id, sub_quantity FROM firms WHERE id=$1', [firmId]);
  if (!f?.sub_id || !['active', 'trialing', 'past_due'].includes(f.sub_status) || !f.sub_price_id) return 'no subscription';
  const n = await seats(firmId);
  if (f.sub_quantity === n) return 'same';
  const r = await fetchImpl(`${API()}/subscriptions/${encodeURIComponent(f.sub_id)}`, {
    method: 'PATCH',
    headers: { authorization: `Bearer ${B().apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ items: [{ price_id: f.sub_price_id, quantity: n }], proration_billing_mode: 'prorated_immediately' }),
    signal: AbortSignal.timeout(15000),
  }).catch(e => ({ ok: false, status: 0, e }));
  if (!r.ok) { console.error(`[billing] couldn't update seats for firm ${firmId} to ${n} (HTTP ${r.status})`); return 'failed'; }
  await q('UPDATE firms SET sub_quantity=$2 WHERE id=$1', [firmId, n]);
  return `seats → ${n}`;
}

/** Email firm owners 3 days before their free trial ends, and on the day it ends. */
export async function trialReminders(send) {
  if (!B().enabled) return 0;
  const due = await many(`SELECT f.id, f.trial_ends_at, f.trial_reminded, u.email, u.lang FROM firms f
      JOIN users u ON u.firm_id=f.id AND u.role='owner' AND NOT u.disabled
     WHERE f.sub_status='none' AND f.closed_at IS NULL AND f.trial_ends_at IS NOT NULL
       AND ((f.trial_reminded IS NULL AND f.trial_ends_at BETWEEN now() AND now() + interval '3 days')
         OR (coalesce(f.trial_reminded,'') <> 'end' AND f.trial_ends_at BETWEEN now() - interval '2 days' AND now() + interval '1 day'))`);
  let n = 0;
  for (const f of due) {
    const last = new Date(f.trial_ends_at) - Date.now() < 86400_000;
    const url = `${config.appUrl}/#billing`;
    const mail = withLang(f.lang, () => {
      const subject = last ? t('Your Landed free trial ends today') : t('Your Landed free trial ends in 3 days');
      const body = last
        ? t('Your free trial ends today. Choose a plan to keep adding and changing files. If you don’t, your files stay safe and you can still open and export them.')
        : t('Your free trial ends in 3 days. Choose a plan now so your work isn’t interrupted. The yearly plan is the best value.');
      return { subject, text: `${body}\n${url}`, html: { heading: subject, paras: [body], button: { label: t('Choose a plan'), url } } };
    });
    await send({ firmId: f.id, to: f.email, ...mail });
    await q('UPDATE firms SET trial_reminded=$2 WHERE id=$1', [f.id, last ? 'end' : '3d']);
    n++;
  }
  return n;
}

export function startBillingJobs(send) {
  const run = async () => {
    try {
      await trialReminders(send);
      for (const { id } of await many("SELECT id FROM firms WHERE sub_id IS NOT NULL AND sub_status IN ('active','trialing','past_due')")) await syncSeats(id);
    } catch (e) { console.error('[billing] daily job failed', e); }
  };
  setTimeout(run, 90_000).unref();
  setInterval(run, 6 * 3600_000).unref();
}
