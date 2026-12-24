// City suggestions for "City of birth". Data: GeoNames via the all-the-cities package
// (places with 1,000+ people), rebuilt by scripts/build-cities.mjs. Suggestions only:
// any place can still be typed, because no list has every village.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { canonicalCountry, fold as fold0 } from '../../public/shared/countries.js';
const fold = s => fold0(s).replace(/-/g, ' ');

let DATA = null; // country -> [[name, folded], …] biggest first
function load() {
  if (DATA) return DATA;
  DATA = new Map();
  const txt = gunzipSync(readFileSync(new URL('../data/cities.txt.gz', import.meta.url))).toString('utf8');
  for (const line of txt.split('\n')) {
    const [country, list] = line.split('\t');
    DATA.set(country, list.split('|').map(n => [n, fold(n)]));
  }
  return DATA;
}

/** Up to `limit` cities in a country whose name (or a word in it) starts with what was typed. */
export function suggestCities(country, q, limit = 8) {
  const list = load().get(canonicalCountry(country)) || [];
  const f = fold(q);
  if (!f) return list.slice(0, limit).map(x => x[0]);
  const starts = [], words = [];
  for (const [name, n] of list) {
    if (n.startsWith(f)) { starts.push(name); if (starts.length >= limit) break; }
    else if (words.length < limit && n.split(/[ \-']+/).some(w => w.startsWith(f))) words.push(name);
  }
  return starts.concat(words).slice(0, limit);
}
export const hasCities = country => load().has(canonicalCountry(country));
