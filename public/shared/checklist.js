// What a client must collect for their application, in their language.
// Used by the consultant app (preview), the server (email, text message) and the client's upload page.
import { CT } from './rules.js';
import en from './checklist/en.js';
import fr from './checklist/fr.js';
import tr from './checklist/tr.js';
import fa from './checklist/fa.js';
import hi from './checklist/hi.js';
import es from './checklist/es.js';
import zh from './checklist/zh.js';
import ar from './checklist/ar.js';
import pt from './checklist/pt.js';

// Same language names as the signing page (LANGS in rules.js).
const BY_LANG = { English: en, 'Français': fr, 'Türkçe': tr, 'فارسی': fa, 'हिन्दी': hi, 'Español': es, '中文': zh, 'العربية': ar, 'Português': pt };
export const CHECKLIST_LANGS = Object.keys(BY_LANG);
export const RTL = new Set(['فارسی', 'العربية']);
const LOCALE = { English: 'en-CA', 'Français': 'fr-CA', 'Türkçe': 'tr', 'فارسی': 'fa', 'हिन्दी': 'hi', 'Español': 'es', '中文': 'zh-CN', 'العربية': 'ar', 'Português': 'pt-BR' };
export const checklistLocale = lang => LOCALE[lang] || 'en-CA';

// Questions the client answers in words, by application category (things no document shows).
const INFO_BY_CAT = {
  contact: ['visit', 'study', 'work', 'pr', 'family', 'hc', 'ref', 'status'],
  addresses: ['pr', 'family', 'hc', 'ref', 'status'],
  history: ['visit', 'study', 'work', 'pr', 'family', 'hc', 'ref', 'status'],
  travel: ['visit', 'study', 'work', 'pr', 'family', 'hc', 'ref', 'status'],
  family: ['visit', 'study', 'work', 'pr', 'family', 'hc', 'ref'],
  refusals: ['visit', 'study', 'work', 'pr', 'family', 'hc', 'ref', 'status'],
  service: ['pr', 'family', 'hc', 'ref'],
  reason: ['visit', 'hc'],
};
export const INFO_KEYS = Object.keys(INFO_BY_CAT);

const fill = (s, vars = {}) => String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

/** The interface texts in a language (falls back to English per text). */
export function checklistUi(lang) {
  const L = BY_LANG[lang] || en;
  const ui = { ...en.ui, ...L.ui };
  return (key, vars) => fill(ui[key] ?? key, vars);
}

/** The checklist for an application type: documents to send and questions to answer, in a language. */
export function buildChecklist(type, lang = 'English') {
  const ct = CT[type];
  if (!ct) return { docs: [], info: [] };
  const L = BY_LANG[lang] || en;
  const pick = (part, key) => L[part]?.[key] || en[part][key] || [key, ''];
  const docs = ct.docs.map(key => { const [title, how] = pick('docs', key); return { key, title, how }; });
  const info = INFO_KEYS.filter(k => INFO_BY_CAT[k].includes(ct.cat) && !(type === 'eta' && k !== 'contact' && k !== 'refusals'))
    .map(key => { const [title, how] = pick('info', key); return { key, title, how }; });
  return { docs, info };
}
