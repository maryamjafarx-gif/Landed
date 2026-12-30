// Text messages through Twilio (optional). Without TWILIO_* settings, nothing is sent.
import { config } from '../config.js';

export const smsConfigured = () => !!(config.sms.sid && config.sms.token && config.sms.from);

/** Phone numbers as Twilio wants them: +countrycode and digits. Returns null if it can't be one. */
export function e164(phone) {
  const d = String(phone || '').replace(/[^\d+]/g, '');
  if (/^\+\d{8,15}$/.test(d)) return d;
  if (/^1\d{10}$/.test(d)) return '+' + d;   // North American number with the 1
  if (/^\d{10}$/.test(d)) return '+1' + d;   // North American number without it
  return null;
}

/** Send one text message. Returns 'sent', 'failed', 'off' (not set up) or 'bad_number'. */
export async function sendSms(to, body, fetchImpl = fetch) {
  if (!smsConfigured()) return 'off';
  const num = e164(to);
  if (!num) return 'bad_number';
  const { sid, token, from } = config.sms;
  const r = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: 'POST',
    headers: { authorization: 'Basic ' + Buffer.from(`${sid}:${token}`).toString('base64'), 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: num, From: from, Body: body.slice(0, 600) }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!r?.ok) { console.error(`[sms] Twilio refused a message (HTTP ${r?.status || 'no answer'})`); return 'failed'; }
  return 'sent';
}
