// What a client must collect for their application, in their language.
// Used by the consultant app (preview), the server (the email) and the client's upload page.
// Each language is its own file in ./checklist/ (same keys as en.js) and is loaded only when needed.
import { CT } from './rules.js';
import en from './checklist/en.js';

// [code (file name), name in the language itself — what is stored and shown, English name, writing direction]
const L = (code, name, english, dir = 'ltr') => ({ code, name, english, dir });
export const CHECKLIST_LANGUAGES = [
  L('en', 'English', 'English'), L('fr', 'Français', 'French'),
  L('sq', 'Shqip', 'Albanian'), L('ar', 'العربية', 'Arabic', 'rtl'), L('am', 'አማርኛ', 'Amharic'), L('hy', 'Հայերեն', 'Armenian'), L('az', 'Azərbaycan dili', 'Azerbaijani'),
  L('bn', 'বাংলা', 'Bengali'), L('bs', 'Bosanski', 'Bosnian'), L('bg', 'Български', 'Bulgarian'), L('my', 'မြန်မာ', 'Burmese'),
  L('zh', '中文', 'Chinese (Simplified)'), L('zh-Hant', '中文（繁體）', 'Chinese (Traditional)'), L('hr', 'Hrvatski', 'Croatian'), L('cs', 'Čeština', 'Czech'),
  L('prs', 'دری', 'Dari', 'rtl'), L('nl', 'Nederlands', 'Dutch'), L('ka', 'ქართული', 'Georgian'), L('de', 'Deutsch', 'German'), L('el', 'Ελληνικά', 'Greek'),
  L('gu', 'ગુજરાતી', 'Gujarati'), L('ht', 'Kreyòl ayisyen', 'Haitian Creole'), L('ha', 'Hausa', 'Hausa'), L('he', 'עברית', 'Hebrew', 'rtl'), L('hi', 'हिन्दी', 'Hindi'),
  L('hu', 'Magyar', 'Hungarian'), L('ig', 'Igbo', 'Igbo'), L('id', 'Bahasa Indonesia', 'Indonesian'), L('it', 'Italiano', 'Italian'), L('ja', '日本語', 'Japanese'),
  L('kn', 'ಕನ್ನಡ', 'Kannada'), L('kk', 'Қазақ тілі', 'Kazakh'), L('km', 'ខ្មែរ', 'Khmer'), L('ko', '한국어', 'Korean'),
  L('ckb', 'کوردی (سۆرانی)', 'Kurdish (Sorani)', 'rtl'), L('kmr', 'Kurdî (Kurmancî)', 'Kurdish (Kurmanji)'), L('ky', 'Кыргызча', 'Kyrgyz'),
  L('ms', 'Bahasa Melayu', 'Malay'), L('ml', 'മലയാളം', 'Malayalam'), L('mr', 'मराठी', 'Marathi'), L('mn', 'Монгол', 'Mongolian'), L('ne', 'नेपाली', 'Nepali'),
  L('om', 'Afaan Oromoo', 'Oromo'), L('ps', 'پښتو', 'Pashto', 'rtl'), L('fa', 'فارسی', 'Persian (Farsi)', 'rtl'), L('pl', 'Polski', 'Polish'), L('pt', 'Português', 'Portuguese'),
  L('pa', 'ਪੰਜਾਬੀ', 'Punjabi'), L('ro', 'Română', 'Romanian'), L('ru', 'Русский', 'Russian'), L('sr', 'Српски', 'Serbian'), L('si', 'සිංහල', 'Sinhala'),
  L('so', 'Soomaali', 'Somali'), L('es', 'Español', 'Spanish'), L('sw', 'Kiswahili', 'Swahili'), L('tl', 'Tagalog', 'Tagalog (Filipino)'), L('tg', 'Тоҷикӣ', 'Tajik'),
  L('ta', 'தமிழ்', 'Tamil'), L('te', 'తెలుగు', 'Telugu'), L('th', 'ไทย', 'Thai'), L('ti', 'ትግርኛ', 'Tigrinya'), L('tr', 'Türkçe', 'Turkish'), L('tk', 'Türkmençe', 'Turkmen'),
  L('uk', 'Українська', 'Ukrainian'), L('ur', 'اردو', 'Urdu', 'rtl'), L('uz', 'Oʻzbekcha', 'Uzbek'), L('vi', 'Tiếng Việt', 'Vietnamese'), L('yo', 'Yorùbá', 'Yoruba'),
].sort((a, b) => (a.code === 'en' ? -1 : b.code === 'en' ? 1 : a.code === 'fr' ? -1 : b.code === 'fr' ? 1 : a.english.localeCompare(b.english)));
const byName = new Map(CHECKLIST_LANGUAGES.map(l => [l.name, l]));
export const CHECKLIST_LANGS = CHECKLIST_LANGUAGES.map(l => l.name);
export const langInfo = name => byName.get(name) || CHECKLIST_LANGUAGES[0];
export const isRtl = name => langInfo(name).dir === 'rtl';
/** A date-friendly locale for a language ('fr' → 'fr-CA'). */
export const checklistLocale = name => ({ en: 'en-CA', fr: 'fr-CA', 'zh-Hant': 'zh-TW', prs: 'fa-AF', ckb: 'ckb', kmr: 'ku' }[langInfo(name).code] || langInfo(name).code);

const cache = new Map([['en', en]]);
/** The dictionary for a language; English when it can't be loaded. */
export async function loadChecklistLang(name) {
  const { code } = langInfo(name);
  if (!cache.has(code)) {
    try { cache.set(code, (await import(`./checklist/${code}.js`)).default); } catch { cache.set(code, en); }
  }
  return cache.get(code);
}
export const preloadChecklistLang = (name, dict) => cache.set(langInfo(name).code, dict);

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

/** Interface texts from a dictionary (falls back to English per text). */
export function checklistUi(dict = en) {
  const ui = { ...en.ui, ...dict.ui };
  return (key, vars) => fill(ui[key] ?? key, vars);
}

/** The checklist for an application type from a loaded dictionary: documents to send and questions to answer. */
export function buildChecklist(type, dict = en) {
  const ct = CT[type];
  if (!ct) return { docs: [], info: [] };
  const pick = (part, key) => dict[part]?.[key] || en[part][key] || [key, ''];
  const docs = ct.docs.map(key => { const [title, how] = pick('docs', key); return { key, title, how }; });
  const info = INFO_KEYS.filter(k => INFO_BY_CAT[k].includes(ct.cat) && !(type === 'eta' && k !== 'contact' && k !== 'refusals'))
    .map(key => { const [title, how] = pick('info', key); return { key, title, how }; });
  return { docs, info };
}
