// Which Landed value goes into which box of each official IRCC form.
//
// Each form has a small JSON file in ./maps/ (imm5257.json, ...):
//   { "code": "IMM 5257", "edition": "09-2023", "fields": { "<path in the form's data>": "<source>" }, "left": "..." }
//
// A source says where the value comes from and how to write it:
//   p.family          this form's person          sp.given / pa.dob   the sponsor / principal applicant
//   a.uci             an application answer        rep.name           the representative's profile
//   p.fullName        "FAMILY, Given" for a single name box
//   p.dob.y / .m / .d one part of a date (YYYY, MM, DD)
//   ...:country       choose from the box's own IRCC country list
//   ...:sex  ...:marital  ...:prov  ...:status   choose from the box's own IRCC list
//   ...:digits        digits only (UCI, phone)   ...:upper  capitals
// Paths come from `python3 server/forms/xfa.py fields < form.pdf`. Boxes Landed has no
// data for (background questions, addresses split into parts) are left for the consultant
// and listed in "left" (English) and "left_fr" (French, used when the request or document is in French).
import { readFileSync, readdirSync } from 'node:fs';
import { pv, av } from '../../public/shared/rules.js';
import { t, lang } from '../../public/shared/i18n.js';

const COUNTRY = JSON.parse(readFileSync(new URL('./ircc-countries.json', import.meta.url), 'utf8'));
const SEX = { F: ['Female', 'F'], M: ['Male', 'M'], X: ['Unspecified', 'X', 'Another gender'], U: ['Unknown', 'U'] };
const MARITAL_ALT = { 'Legally separated': 'Separated', 'Common-law': 'Common law', 'Annulled marriage': 'Annulled' };
const MARITAL = { 'Annulled marriage': '09', 'Common-law': '03', Divorced: '04', 'Legally separated': '05', Married: '01', Single: '02', Unknown: '00', Widowed: '06' };
const PROV = { Alberta: 'AB', 'British Columbia': 'BC', Manitoba: 'MB', 'New Brunswick': 'NB', 'Newfoundland and Labrador': 'NL', 'Northwest Territories': 'NT', 'Nova Scotia': 'NS', Nunavut: 'NU', Ontario: 'ON', 'Prince Edward Island': 'PE', 'Québec': 'QC', Saskatchewan: 'SK', Yukon: 'YT' };
// IRCC's own spelling of a few countries, for boxes whose list has labels but no codes we know.
const IRCC_NAME = { 'Türkiye': 'Turkey', 'Côte d’Ivoire': 'Ivory Coast', 'Czechia': 'Czech Republic', 'Eswatini': 'Swaziland' };

const SRC = /^(p|sp|pa|a|rep)\.(\w+)(?:\.(y|m|d))?(?::(\w+))?$/;

/** The raw value a source points at, or ''. */
function raw(ctx, who, key) {
  if (who === 'a') return av(ctx.x, key);
  if (who === 'rep') return String(ctx.rep?.[key] || '');
  const person = who === 'p' ? ctx.p : ctx[who];
  if (!person) return '';
  if (key === 'fullName') return [pv(person, 'family'), pv(person, 'given')].filter(Boolean).join(', ');
  return pv(person, key);
}

/** Turn one source into what xfa.py writes: a string, or {pick: [...]} for list boxes. */
export function resolve(src, ctx) {
  const m = SRC.exec(src);
  if (!m) throw new Error(`Bad map source: ${src}`);
  const [, who, key, part, type] = m;
  let v = raw(ctx, who, key).trim();
  if (!v) return null;
  if (part) {
    const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (!d) return null;
    v = { y: d[1], m: d[2], d: d[3] }[part];
  }
  switch (type) {
    case 'country': return { pick: [COUNTRY[v], IRCC_NAME[v], v].filter(Boolean) };
    case 'sex': return SEX[v] ? { pick: SEX[v] } : null;
    case 'marital': return MARITAL[v] ? { pick: [MARITAL[v], v, MARITAL_ALT[v]].filter(Boolean) } : null;
    case 'prov': return { pick: [PROV[v], v].filter(Boolean) };
    case 'status': return { pick: [v] };
    case 'digits': return v.replace(/\D/g, '') || null;
    case 'upper': return v.toUpperCase();
    case undefined: return v;
    default: throw new Error(`Bad map type: ${type}`);
  }
}

const COUNTRY_KEYS = [['birthCountry', 'Country of birth'], ['citizenship', 'Citizenship'], ['residence', 'Country of residence'], ['passportCountry', 'Passport issuing country']];
function countryNotes(map, ctx) {
  const notes = [];
  const who = new Set(Object.values(map.fields).filter(s => s.endsWith(':country')).map(s => s.split('.')[0]));
  for (const w of who) {
    const person = w === 'p' ? ctx.p : ctx[w];
    if (!person) continue;
    for (const [k, label] of COUNTRY_KEYS) {
      const name = pv(person, k);
      if (!name || COUNTRY[name]) continue;
      notes.push(name === 'United Kingdom'
        ? t('{label}: IRCC splits the UK (England, Scotland, Wales, Northern Ireland, or a type of British citizenship) — choose it in the form.', { label: t(label) })
        : t('{label}: “{name}” has no IRCC code — choose it in the form.', { label: t(label), name }));
    }
  }
  return [...new Set(notes)];
}

function load() {
  const dir = new URL('./maps/', import.meta.url);
  const out = {};
  for (const f of readdirSync(dir).filter(n => n.endsWith('.json')).sort()) {
    const map = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
    for (const s of Object.values(map.fields)) if (!SRC.test(s)) throw new Error(`${f}: bad source ${s}`);
    out[map.code] = {
      ...map,
      /** ctx: { x: file, p: this form's person, sp, pa: sponsor and principal applicant, rep: representative profile } */
      build(ctx) {
        const values = {};
        for (const [path, src] of Object.entries(map.fields)) {
          const v = resolve(src, ctx);
          if (v != null) values[path] = v;
        }
        const notes = countryNotes(map, ctx);
        const left = lang() === 'fr' && map.left_fr ? map.left_fr : map.left;
        if (left) notes.push(t('Not filled by Landed: {left} Complete these in Adobe Reader.', { left }));
        return { values, notes };
      },
    };
  }
  return out;
}

export const MAPS = load();
export const fillable = code => !!MAPS[code];
