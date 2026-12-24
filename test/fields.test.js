import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldProblem, cleanInput, formatUci, KIND } from '../public/shared/rules.js';
import { canonicalCountry, matchCountries } from '../public/shared/countries.js';

test('phone keeps digits, +, spaces, dashes and brackets only', () => {
  assert.equal(cleanInput('phone', '+1 (416) abc 555-0199'), '+1 (416) 555-0199');
  assert.equal(fieldProblem('phone', '+90 532 123 4567'), '');
  assert.match(fieldProblem('phone', '12345'), /7 to 15 digits/);
});

test('UCI: digits only, at most 10, formatted with dashes', () => {
  assert.equal(cleanInput('uci', '12ab34567890xyz99'), '1234567890');
  assert.equal(formatUci('12345678'), '1234-5678');
  assert.equal(formatUci('1234567890'), '12-3456-7890');
  assert.equal(fieldProblem('uci', '1234-5678'), '');
  assert.match(fieldProblem('uci', '123456789'), /8 or 10 digits/);
});

test('countries come from the list; aliases resolve; type-ahead filters by first letters', () => {
  assert.equal(canonicalCountry('turkey'), 'Türkiye');
  assert.equal(canonicalCountry('USA'), 'United States');
  assert.equal(canonicalCountry('Narnia'), '');
  assert.deepEqual(matchCountries('tu'), ['Tunisia', 'Türkiye', 'Turkmenistan', 'Turks and Caicos Islands', 'Tuvalu']);
  assert.ok(matchCountries('az').includes('Azerbaijan'));
  assert.match(fieldProblem('residence', 'Narnia'), /from the list/);
  assert.equal(fieldProblem('residence', 'Canada'), '');
});

test('sex and marital status are fixed choices; other formats checked', () => {
  assert.deepEqual(KIND.sex.select.map(o => o[0]), ['F', 'M', 'X', 'U']);
  assert.match(fieldProblem('sex', 'Q'), /options/);
  assert.equal(fieldProblem('marital', 'Married'), '');
  assert.match(fieldProblem('email', 'asdfgh'), /email address/);
  assert.equal(fieldProblem('dli', 'O19395677462'), '');
  assert.match(fieldProblem('dli', '12345'), /letter O/);
  assert.match(fieldProblem('crs', '1500'), /1,200/);
  assert.equal(cleanInput('passportNo', 'u12-345 678'), 'U12345678');
});

test('city suggestions: by country, first letters, accents ignored; unknown country gives none', async () => {
  const { suggestCities } = await import('../server/lib/cities.js');
  assert.deepEqual(suggestCities('Türkiye', 'iz').slice(0, 2), ['İzmir', 'İzmit']);
  assert.equal(suggestCities('Turkey', 'ist')[0], 'Istanbul');
  assert.ok(suggestCities('Canada', 'saint j').includes('Saint-Jérôme'));
  assert.ok(suggestCities('Azerbaijan', 'gan').includes('Ganja'));
  assert.deepEqual(suggestCities('Narnia', 'x'), []);
});
