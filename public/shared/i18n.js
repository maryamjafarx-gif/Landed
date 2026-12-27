// Landed's languages: English (the source) and French.
//
// Write every user-visible string in English and wrap it: t('Save profile').
// Values go in braces: t('{n} days left', { n: 3 }). French comes from the
// dictionaries in ./i18n/ (English text → French text). A missing entry falls
// back to English, so nothing ever shows blank.
//
// Browser: the language is set once from the user's choice (setLang).
// Server: each request runs in its own language (setLangSource with AsyncLocalStorage),
// and documents for a client use the client's language (withLang).
import APP from './i18n/fr-app.js';
import RULES from './i18n/fr-rules.js';
import SERVER from './i18n/fr-server.js';

export const LANG_CODES = ['en', 'fr'];
const FR = { ...RULES, ...APP, ...SERVER };
// Patterns for messages built around a value ("Files must be under 15 MB."): [RegExp, French with $1…].
const PATTERNS = [...(APP.__patterns || []), ...(RULES.__patterns || []), ...(SERVER.__patterns || [])];
delete FR.__patterns;

let LANG = 'en';
let source = () => LANG;
export const setLang = l => { LANG = normLang(l); };
export const setLangSource = fn => { source = fn; };
export const lang = () => source() || 'en';

/** 'fr', 'fr-CA', 'Français' → 'fr'; anything else → 'en'. */
export function normLang(l) {
  const s = String(l || '').toLowerCase();
  return s.startsWith('fr') ? 'fr' : 'en';
}

const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s);

/** Translate an English string into the current language. */
export function t(s, vars) {
  if (s == null) return '';
  if (lang() !== 'fr') return fill(String(s), vars);
  const hit = FR[s];
  if (hit) return fill(hit, vars);
  if (!vars) for (const [re, fr] of PATTERNS) if (re.test(s)) return s.replace(re, fr);
  return fill(String(s), vars);
}

/** Run fn with a given language (for a client's documents), then restore. Synchronous only. */
export function withLang(l, fn) {
  const prev = source;
  const want = normLang(l);
  source = () => want;
  try { return fn(); } finally { source = prev; }
}

/** Locale for dates and numbers. */
export const locale = () => (lang() === 'fr' ? 'fr-CA' : 'en-CA');
export const fmtDate = (d, opts = { year: 'numeric', month: 'long', day: 'numeric' }) => (d ? new Date(d).toLocaleDateString(locale(), opts) : '—');
export const fmtNum = n => Number(n).toLocaleString(locale());
