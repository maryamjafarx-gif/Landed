// Terms of Service and Privacy Policy. The text lives in server/legal/<doc>.<lang>.md;
// its first lines give "Version:" and "Title:". Changing a Version line makes every
// user accept the new text at their next sign-in (see requireAuth).
import { readFileSync, existsSync } from 'node:fs';

const DOCS = ['terms', 'privacy'];
const read = (doc, lang) => {
  const f = new URL(`../legal/${doc}.${lang}.md`, import.meta.url);
  if (!existsSync(f)) return null;
  const text = readFileSync(f, 'utf8');
  const head = Object.fromEntries([...text.matchAll(/^(Version|Title):\s*(.+)$/gm)].map(m => [m[1].toLowerCase(), m[2].trim()]));
  return { version: head.version, title: head.title, body: text.replace(/^(Version|Title):.*\n/gm, '').trim() };
};
const CACHE = {};
export function legalDoc(doc, lang = 'en') {
  if (!DOCS.includes(doc)) return null;
  const key = `${doc}.${lang}`;
  return (CACHE[key] ||= read(doc, lang) || read(doc, 'en'));
}
/** One string naming the current versions of both documents (English is the reference). */
export const TERMS_VERSION = DOCS.map(d => `${d}:${legalDoc(d).version}`).join(' ');
/** Requests a user who hasn't accepted the current terms may still make. */
export const TERMS_EXEMPT = new Set(['GET /api/me', 'POST /api/me/accept-terms', 'POST /api/auth/logout']);
