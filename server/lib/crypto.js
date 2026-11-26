// Encryption at rest for client data and documents: AES-256-GCM with a
// random 96-bit IV per value. Ciphertext format: "v1:" + base64(iv|tag|ct).
import crypto from 'node:crypto';
import { config } from '../config.js';

let KEY;
const key = () => (KEY ||= Buffer.from(config.masterKey, 'base64'));

export function encryptBuffer(buf) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const ct = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]);
}
export function decryptBuffer(blob) {
  const iv = blob.subarray(0, 12), tag = blob.subarray(12, 28), ct = blob.subarray(28);
  const d = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]);
}
export const enc = s => (s == null ? null : 'v1:' + encryptBuffer(Buffer.from(String(s), 'utf8')).toString('base64'));
export const dec = s => (s == null ? null : decryptBuffer(Buffer.from(s.slice(3), 'base64')).toString('utf8'));
export const encJSON = o => enc(JSON.stringify(o ?? null));
export const decJSON = (s, d = null) => (s == null ? d : JSON.parse(dec(s)));

export const randomToken = (n = 32) => crypto.randomBytes(n).toString('base64url');
export const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
export const uuid = () => crypto.randomUUID();
export const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
