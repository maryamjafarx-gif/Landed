// Rebuilds server/data/cities.txt.gz from the all-the-cities package (GeoNames data, CC BY 4.0).
// Run:  npm i --no-save all-the-cities@3.1.0 && node scripts/build-cities.mjs
// One line per country: "<country as in countries.js>\t<city>|<city>|…", biggest cities first.
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { canonicalCountry } from '../public/shared/countries.js';
const require = createRequire(import.meta.url);
const cities = require('all-the-cities');
const names = new Intl.DisplayNames('en', { type: 'region' });
const OVERRIDE = { XK: 'Kosovo', CD: 'Congo, Democratic Republic of the', CG: 'Congo, Republic of the', HK: 'Hong Kong SAR', MO: 'Macao SAR', PS: 'Palestinian Authority', KR: 'Korea, South', KP: 'Korea, North', MM: 'Myanmar', TR: 'Türkiye', CI: "Côte d'Ivoire", ST: 'São Tomé and Príncipe', VC: 'Saint Vincent and the Grenadines', MF: 'Saint Martin (French part)', SX: 'Sint Maarten (Dutch part)', BQ: 'Bonaire, Sint Eustatius and Saba', BL: 'Saint Barthélemy', SH: 'Saint Helena', PM: 'Saint Pierre and Miquelon', VI: 'United States Virgin Islands', VG: 'British Virgin Islands' };
const byCountry = new Map(), skipped = new Set();
for (const c of cities) {
  let country = OVERRIDE[c.country];
  if (!country) { const n = names.of(c.country) || ''; country = canonicalCountry(n) || canonicalCountry(n.replace(/&/g, 'and').replace(/\bSt\.\s/g, 'Saint ').replace(/ \(.*\)$/, '')); }
  if (!country) { skipped.add(c.country); continue; }
  if (!byCountry.has(country)) byCountry.set(country, []);
  byCountry.get(country).push([c.name, c.population]);
}
const lines = [];
for (const [country, list] of [...byCountry].sort()) {
  const seen = new Set();
  const uniq = list.sort((a, b) => b[1] - a[1]).map(x => x[0].replace(/[|\t\n]/g, ' ')).filter(n => !seen.has(n) && seen.add(n));
  lines.push(`${country}\t${uniq.join('|')}`);
}
const out = gzipSync(lines.join('\n'), { level: 9 });
mkdirSync(new URL('../server/data/', import.meta.url), { recursive: true });
writeFileSync(new URL('../server/data/cities.txt.gz', import.meta.url), out);
console.log(`${byCountry.size} countries, ${lines.reduce((n, l) => n + l.split('|').length, 0)} cities, ${(out.length / 1024).toFixed(0)} KB. Not on our country list (left out): ${[...skipped].sort().join(' ')}`);
