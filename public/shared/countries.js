// Countries and territories for country fields. English short names, with other
// common names as aliases so typing either finds it (e.g. "Tu" → Türkiye / Turkey).
// Used by the browser (type-to-filter lists) and the server (validation, AI clean-up).
const RAW = `Afghanistan|Albania|Algeria|Andorra|Angola|Antigua and Barbuda|Argentina|Armenia|Australia|Austria|Azerbaijan
Bahamas|Bahrain|Bangladesh|Barbados|Belarus|Belgium|Belize|Benin|Bhutan|Bolivia|Bosnia and Herzegovina|Botswana|Brazil|Brunei|Bulgaria|Burkina Faso|Burundi
Cabo Verde=Cape Verde|Cambodia|Cameroon|Canada|Central African Republic|Chad|Chile|China=People's Republic of China;PRC|Colombia|Comoros
Congo, Democratic Republic of the=DR Congo;DRC;Congo-Kinshasa;Zaire|Congo, Republic of the=Congo-Brazzaville|Costa Rica|Côte d'Ivoire=Ivory Coast|Croatia|Cuba|Cyprus|Czechia=Czech Republic
Denmark|Djibouti|Dominica|Dominican Republic|Ecuador|Egypt|El Salvador|Equatorial Guinea|Eritrea|Estonia|Eswatini=Swaziland|Ethiopia
Fiji|Finland|France|Gabon|Gambia|Georgia|Germany|Ghana|Greece|Grenada|Guatemala|Guinea|Guinea-Bissau|Guyana
Haiti|Honduras|Hong Kong SAR=Hong Kong|Hungary|Iceland|India|Indonesia|Iran|Iraq|Ireland|Israel|Italy
Jamaica|Japan|Jordan|Kazakhstan|Kenya|Kiribati|Korea, North=North Korea;DPRK|Korea, South=South Korea;Republic of Korea|Kosovo|Kuwait|Kyrgyzstan
Laos|Latvia|Lebanon|Lesotho|Liberia|Libya|Liechtenstein|Lithuania|Luxembourg
Macao SAR=Macau;Macao|Madagascar|Malawi|Malaysia|Maldives|Mali|Malta|Marshall Islands|Mauritania|Mauritius|Mexico|Micronesia|Moldova|Monaco|Mongolia|Montenegro|Morocco|Mozambique|Myanmar=Burma
Namibia|Nauru|Nepal|Netherlands=Holland|New Zealand|Nicaragua|Niger|Nigeria|North Macedonia=Macedonia|Norway|Oman
Pakistan|Palau|Palestinian Authority=Palestine;West Bank;Gaza|Panama|Papua New Guinea|Paraguay|Peru|Philippines|Poland|Portugal|Puerto Rico|Qatar
Romania|Russia=Russian Federation|Rwanda|Saint Kitts and Nevis=St Kitts|Saint Lucia=St Lucia|Saint Vincent and the Grenadines=St Vincent|Samoa|San Marino|São Tomé and Príncipe=Sao Tome|Saudi Arabia|Senegal|Serbia|Seychelles|Sierra Leone|Singapore|Slovakia|Slovenia|Solomon Islands|Somalia|South Africa|South Sudan|Spain|Sri Lanka|Sudan|Suriname|Sweden|Switzerland|Syria
Taiwan|Tajikistan|Tanzania|Thailand|Timor-Leste=East Timor|Togo|Tonga|Trinidad and Tobago|Tunisia|Türkiye=Turkey;Turkiye|Turkmenistan|Tuvalu
Uganda|Ukraine|United Arab Emirates=UAE;Emirates|United Kingdom=UK;Great Britain;Britain;England;Scotland;Wales;Northern Ireland|United States=USA;US;United States of America;America|Uruguay|Uzbekistan
Vanuatu|Vatican City=Holy See|Venezuela|Vietnam=Viet Nam|Yemen|Zambia|Zimbabwe
American Samoa|Anguilla|Aruba|Bermuda|Bonaire, Sint Eustatius and Saba=Caribbean Netherlands;Bonaire|British Virgin Islands|Cayman Islands|Cook Islands|Curaçao=Curacao|Falkland Islands=Malvinas|Faroe Islands|French Guiana|French Polynesia=Tahiti|Gibraltar|Greenland|Guadeloupe|Guam|Guernsey|Isle of Man|Jersey|Martinique|Mayotte|Montserrat|New Caledonia|Niue|Northern Mariana Islands|Réunion=Reunion|Saint Barthélemy=St Barts|Saint Helena|Saint Martin (French part)=Saint Martin;St Martin|Saint Pierre and Miquelon|Sint Maarten (Dutch part)=Sint Maarten|Turks and Caicos Islands|United States Virgin Islands=US Virgin Islands;U.S. Virgin Islands|Wallis and Futuna|Western Sahara
Stateless|Former USSR=Soviet Union;USSR|Former Yugoslavia=Yugoslavia|Former Czechoslovakia=Czechoslovakia`;

export const COUNTRIES = [], ALIASES = {};
for (const item of RAW.split(/[|\n]/)) {
  const [name, al] = item.split('=');
  COUNTRIES.push(name);
  ALIASES[name] = al ? al.split(';') : [];
}
export const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, "'").toLowerCase().replace(/\s+/g, ' ').trim();
const LAST = c => c === 'Stateless' || c.startsWith('Former ');
COUNTRIES.sort((a, b) => (LAST(a) - LAST(b)) || a.localeCompare(b, 'en'));
const EXACT = new Map();
for (const c of COUNTRIES) { EXACT.set(fold(c), c); for (const a of ALIASES[c]) EXACT.set(fold(a), c); }
// Forms that say "Turkey (Türkiye)" or "Republic of Turkey" also resolve.
for (const [k, v] of [['republic of turkey', 'Türkiye'], ['turkey (turkiye)', 'Türkiye'], ['great britain and northern ireland', 'United Kingdom'], ['united kingdom of great britain and northern ireland', 'United Kingdom'], ['islamic republic of iran', 'Iran'], ['republic of azerbaijan', 'Azerbaijan']]) EXACT.set(k, v);

/** The list's name for a country name or alias, or '' if it isn't one. */
export const canonicalCountry = s => EXACT.get(fold(s)) || '';

/** Countries matching what someone has typed so far: names first, then aliases and later words. */
export function matchCountries(q, limit = 8) {
  const f = fold(q);
  if (!f) return COUNTRIES.slice(0, limit);
  const starts = [], other = [];
  for (const c of COUNTRIES) {
    const n = fold(c);
    if (n.startsWith(f)) starts.push(c);
    else if (n.split(/[ ,\-]+/).some(w => w.startsWith(f)) || ALIASES[c].some(a => fold(a).startsWith(f))) other.push(c);
  }
  return starts.concat(other).slice(0, limit);
}
