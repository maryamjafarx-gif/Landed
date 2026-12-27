// Countries and territories for country fields. English short names, with other
// common names as aliases so typing either finds it (e.g. "Tu" → Türkiye / Turkey).
// Used by the browser (type-to-filter lists) and the server (validation, AI clean-up).
import { lang } from './i18n.js';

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

// French display names (first) and other French names people type (after ';').
const RAW_FR = `Afghanistan=Afghanistan|Albania=Albanie|Algeria=Algérie|American Samoa=Samoa américaines|Andorra=Andorre|Angola=Angola|Anguilla=Anguilla|Antigua and Barbuda=Antigua-et-Barbuda|Argentina=Argentine|Armenia=Arménie|Aruba=Aruba|Australia=Australie|Austria=Autriche|Azerbaijan=Azerbaïdjan
Bahamas=Bahamas|Bahrain=Bahreïn|Bangladesh=Bangladesh|Barbados=Barbade|Belarus=Bélarus;Biélorussie|Belgium=Belgique|Belize=Belize|Benin=Bénin|Bermuda=Bermudes|Bhutan=Bhoutan|Bolivia=Bolivie|Bonaire, Sint Eustatius and Saba=Bonaire, Saint-Eustache et Saba;Pays-Bas caribéens|Bosnia and Herzegovina=Bosnie-Herzégovine|Botswana=Botswana|Brazil=Brésil|British Virgin Islands=Îles Vierges britanniques|Brunei=Brunéi Darussalam;Brunei|Bulgaria=Bulgarie|Burkina Faso=Burkina Faso|Burundi=Burundi
Cabo Verde=Cabo Verde;Cap-Vert|Cambodia=Cambodge|Cameroon=Cameroun|Canada=Canada|Cayman Islands=Îles Caïmans|Central African Republic=République centrafricaine;Centrafrique|Chad=Tchad|Chile=Chili|China=Chine;République populaire de Chine|Colombia=Colombie|Comoros=Comores
Congo, Democratic Republic of the=Congo, République démocratique du;RDC;RD Congo;Congo-Kinshasa|Congo, Republic of the=Congo, République du;Congo-Brazzaville|Cook Islands=Îles Cook|Costa Rica=Costa Rica|Côte d'Ivoire=Côte d’Ivoire|Croatia=Croatie|Cuba=Cuba|Curaçao=Curaçao|Cyprus=Chypre|Czechia=Tchéquie;République tchèque
Denmark=Danemark|Djibouti=Djibouti|Dominica=Dominique|Dominican Republic=République dominicaine|Ecuador=Équateur|Egypt=Égypte|El Salvador=El Salvador;Salvador|Equatorial Guinea=Guinée équatoriale|Eritrea=Érythrée|Estonia=Estonie|Eswatini=Eswatini;Swaziland|Ethiopia=Éthiopie
Falkland Islands=Îles Falkland;Îles Malouines|Faroe Islands=Îles Féroé|Fiji=Fidji|Finland=Finlande|France=France|French Guiana=Guyane française;Guyane|French Polynesia=Polynésie française|Gabon=Gabon|Gambia=Gambie|Georgia=Géorgie|Germany=Allemagne|Ghana=Ghana|Gibraltar=Gibraltar|Greece=Grèce|Greenland=Groenland|Grenada=Grenade|Guadeloupe=Guadeloupe|Guam=Guam|Guatemala=Guatemala|Guernsey=Guernesey|Guinea=Guinée|Guinea-Bissau=Guinée-Bissau|Guyana=Guyana
Haiti=Haïti|Honduras=Honduras|Hong Kong SAR=RAS de Hong Kong;Hong Kong|Hungary=Hongrie|Iceland=Islande|India=Inde|Indonesia=Indonésie|Iran=Iran|Iraq=Iraq;Irak|Ireland=Irlande|Isle of Man=Île de Man|Israel=Israël|Italy=Italie
Jamaica=Jamaïque|Japan=Japon|Jersey=Jersey|Jordan=Jordanie|Kazakhstan=Kazakhstan|Kenya=Kenya|Kiribati=Kiribati|Korea, North=Corée du Nord|Korea, South=Corée du Sud;République de Corée|Kosovo=Kosovo|Kuwait=Koweït|Kyrgyzstan=Kirghizistan
Laos=Laos|Latvia=Lettonie|Lebanon=Liban|Lesotho=Lesotho|Liberia=Libéria|Libya=Libye|Liechtenstein=Liechtenstein|Lithuania=Lituanie|Luxembourg=Luxembourg
Macao SAR=RAS de Macao;Macao;Macau|Madagascar=Madagascar|Malawi=Malawi|Malaysia=Malaisie|Maldives=Maldives|Mali=Mali|Malta=Malte|Marshall Islands=Îles Marshall|Martinique=Martinique|Mauritania=Mauritanie|Mauritius=Maurice;Île Maurice|Mayotte=Mayotte|Mexico=Mexique|Micronesia=Micronésie|Moldova=Moldavie;Moldova|Monaco=Monaco|Mongolia=Mongolie|Montenegro=Monténégro|Montserrat=Montserrat|Morocco=Maroc|Mozambique=Mozambique|Myanmar=Myanmar;Birmanie
Namibia=Namibie|Nauru=Nauru|Nepal=Népal|Netherlands=Pays-Bas;Hollande|New Caledonia=Nouvelle-Calédonie|New Zealand=Nouvelle-Zélande|Nicaragua=Nicaragua|Niger=Niger|Nigeria=Nigéria|Niue=Niue|North Macedonia=Macédoine du Nord;Macédoine|Northern Mariana Islands=Îles Mariannes du Nord|Norway=Norvège|Oman=Oman
Pakistan=Pakistan|Palau=Palaos|Palestinian Authority=Autorité palestinienne;Palestine;Cisjordanie|Panama=Panama|Papua New Guinea=Papouasie-Nouvelle-Guinée|Paraguay=Paraguay|Peru=Pérou|Philippines=Philippines|Poland=Pologne|Portugal=Portugal|Puerto Rico=Porto Rico|Qatar=Qatar
Réunion=La Réunion;Réunion|Romania=Roumanie|Russia=Russie;Fédération de Russie|Rwanda=Rwanda|Saint Barthélemy=Saint-Barthélemy|Saint Helena=Sainte-Hélène|Saint Kitts and Nevis=Saint-Kitts-et-Nevis|Saint Lucia=Sainte-Lucie|Saint Martin (French part)=Saint-Martin (partie française);Saint-Martin|Saint Pierre and Miquelon=Saint-Pierre-et-Miquelon|Saint Vincent and the Grenadines=Saint-Vincent-et-les-Grenadines|Samoa=Samoa|San Marino=Saint-Marin|São Tomé and Príncipe=Sao Tomé-et-Principe|Saudi Arabia=Arabie saoudite|Senegal=Sénégal|Serbia=Serbie|Seychelles=Seychelles|Sierra Leone=Sierra Leone|Singapore=Singapour|Sint Maarten (Dutch part)=Saint-Martin (partie néerlandaise);Sint Maarten|Slovakia=Slovaquie|Slovenia=Slovénie|Solomon Islands=Îles Salomon|Somalia=Somalie|South Africa=Afrique du Sud|South Sudan=Soudan du Sud|Spain=Espagne|Sri Lanka=Sri Lanka|Sudan=Soudan|Suriname=Suriname|Sweden=Suède|Switzerland=Suisse|Syria=Syrie
Taiwan=Taïwan|Tajikistan=Tadjikistan|Tanzania=Tanzanie|Thailand=Thaïlande|Timor-Leste=Timor-Leste;Timor oriental|Togo=Togo|Tonga=Tonga|Trinidad and Tobago=Trinité-et-Tobago|Tunisia=Tunisie|Türkiye=Türkiye;Turquie|Turkmenistan=Turkménistan|Turks and Caicos Islands=Îles Turques-et-Caïques|Tuvalu=Tuvalu
Uganda=Ouganda|Ukraine=Ukraine|United Arab Emirates=Émirats arabes unis|United Kingdom=Royaume-Uni;Grande-Bretagne;Angleterre;Écosse;Pays de Galles;Irlande du Nord|United States=États-Unis;États-Unis d’Amérique;Amérique|United States Virgin Islands=Îles Vierges des États-Unis;Îles Vierges américaines|Uruguay=Uruguay|Uzbekistan=Ouzbékistan
Vanuatu=Vanuatu|Vatican City=Cité du Vatican;Saint-Siège;Vatican|Venezuela=Venezuela|Vietnam=Viet Nam;Vietnam|Wallis and Futuna=Wallis-et-Futuna|Western Sahara=Sahara occidental|Yemen=Yémen|Zambia=Zambie|Zimbabwe=Zimbabwe
Stateless=Apatride|Former USSR=Ex-URSS;Union soviétique;URSS|Former Yugoslavia=Ex-Yougoslavie;Yougoslavie|Former Czechoslovakia=Ex-Tchécoslovaquie;Tchécoslovaquie`;

export const COUNTRIES = [], ALIASES = {}, FR = {}, FR_ALIASES = {};
for (const item of RAW.split(/[|\n]/)) {
  const [name, al] = item.split('=');
  COUNTRIES.push(name);
  ALIASES[name] = al ? al.split(';') : [];
}
for (const item of RAW_FR.split(/[|\n]/)) {
  const [name, al] = item.split('=');
  const [fr, ...more] = al.split(';');
  FR[name] = fr; FR_ALIASES[name] = more;
}
export const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, "'").toLowerCase().replace(/\s+/g, ' ').trim();
const LAST = c => c === 'Stateless' || c.startsWith('Former ');
COUNTRIES.sort((a, b) => (LAST(a) - LAST(b)) || a.localeCompare(b, 'en'));
const EXACT = new Map();
for (const c of COUNTRIES) { EXACT.set(fold(c), c); for (const a of ALIASES[c]) EXACT.set(fold(a), c); }
// French names resolve too, without replacing an English name or alias that is spelled the same.
for (const c of COUNTRIES) for (const a of [FR[c], ...FR_ALIASES[c]]) if (a && !EXACT.has(fold(a))) EXACT.set(fold(a), c);
// Forms that say "Turkey (Türkiye)" or "Republic of Turkey" also resolve.
for (const [k, v] of [['republic of turkey', 'Türkiye'], ['turkey (turkiye)', 'Türkiye'], ['great britain and northern ireland', 'United Kingdom'], ['united kingdom of great britain and northern ireland', 'United Kingdom'], ['islamic republic of iran', 'Iran'], ['republic of azerbaijan', 'Azerbaijan'], ['republique de turquie', 'Türkiye'], ["republique islamique d'iran", 'Iran'], ['royaume-uni de grande-bretagne et d\'irlande du nord', 'United Kingdom']]) EXACT.set(k, v);

/** The list's name (English, as stored) for a country name or alias in English or French, or '' if it isn't one. */
export const canonicalCountry = s => EXACT.get(fold(s)) || '';

/** How a stored (English) country name is shown: French name when the language is French. Unknown names are shown as they are. */
export const countryLabel = name => (lang() === 'fr' && FR[name]) || name || '';

let BY_FR = null; // the list in French alphabetical order, built on first use
/** Countries matching what someone has typed so far (in French: French or English names): names first, then aliases and later words. Returns English names. */
export function matchCountries(q, limit = 8) {
  const f = fold(q);
  const fr = lang() === 'fr';
  const list = fr ? (BY_FR ||= [...COUNTRIES].sort((a, b) => (LAST(a) - LAST(b)) || FR[a].localeCompare(FR[b], 'fr'))) : COUNTRIES;
  if (!f) return list.slice(0, limit);
  const words = s => fold(s).split(/[ ,\-()’']+/);
  const starts = [], other = [];
  for (const c of list) {
    if (!fr) { // English: as before
      if (fold(c).startsWith(f)) starts.push(c);
      else if (fold(c).split(/[ ,\-]+/).some(w => w.startsWith(f)) || ALIASES[c].some(a => fold(a).startsWith(f))) other.push(c);
      continue;
    }
    if (fold(FR[c]).startsWith(f)) starts.push(c);
    else if (fold(c).startsWith(f) || words(FR[c]).some(w => w.startsWith(f)) || words(c).some(w => w.startsWith(f))
      || FR_ALIASES[c].concat(ALIASES[c]).some(a => fold(a).startsWith(f))) other.push(c);
  }
  return starts.concat(other).slice(0, limit);
}
