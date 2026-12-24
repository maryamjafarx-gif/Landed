// Which Landed value goes into which box of each official IRCC form.
// Paths are inside the form's <xfa:data><form1>. Codes come from the form's own lists.
// Add a form here once its paths are checked against the current edition.
import { readFileSync } from 'node:fs';
import { pv, av } from '../../public/shared/rules.js';

const COUNTRY = JSON.parse(readFileSync(new URL('./ircc-countries.json', import.meta.url), 'utf8'));
const SEX = { F: 'Female', M: 'Male', X: 'Unspecified', U: 'Unknown' };
const MARITAL = { 'Annulled marriage': '09', 'Common-law': '03', Divorced: '04', 'Legally separated': '05', Married: '01', Single: '02', Unknown: '00', Widowed: '06' };

const country = (name, list) => (COUNTRY[name] ? { v: COUNTRY[name], list } : null);
const ymd = s => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? s.split('-') : null);

/** Notes for values Landed can't place, so the consultant knows what to pick in Adobe Reader. */
function countryNote(label, name) {
  if (!name || COUNTRY[name]) return null;
  if (name === 'United Kingdom') return `${label}: IRCC splits the UK (England, Scotland, Wales, Northern Ireland, or a type of British citizenship) — choose it in the form.`;
  return `${label}: “${name}” has no IRCC code — choose it in the form.`;
}

export const MAPS = {
  'IMM 5257': {
    edition: '09-2023',
    build(x, p) {
      const P1 = 'Page1/PersonalDetails', PP = 'Page2/MaritalStatus/SectionA/Passport';
      const v = {}, notes = [];
      const put = (k, val) => { if (val) v[k] = val; };
      put(`${P1}/Name/FamilyName`, pv(p, 'family'));
      put(`${P1}/Name/GivenName`, pv(p, 'given'));
      put(`${P1}/Sex/Sex`, SEX[pv(p, 'sex')] && { v: SEX[pv(p, 'sex')], list: 'GenderMelList' });
      const dob = ymd(pv(p, 'dob'));
      if (dob) { put(`${P1}/DOBYear`, dob[0]); put(`${P1}/DOBMonth`, dob[1]); put(`${P1}/DOBDay`, dob[2]); }
      put(`${P1}/PlaceBirthCity`, pv(p, 'birthCity'));
      put(`${P1}/PlaceBirthCountry`, country(pv(p, 'birthCountry'), 'CountryOfBirthList'));
      put(`${P1}/Citizenship/Citizenship`, country(pv(p, 'citizenship'), 'CountryOfCitizenshipList'));
      put(`${P1}/CurrentCOR/Row2/Country`, country(pv(p, 'residence'), 'CountryList'));
      put(`${P1}/UCIClientID`, av(x, 'uci').replace(/\D/g, ''));
      put('Page1/MaritalStatus/SectionA/MaritalStatus', MARITAL[pv(p, 'marital')] && { v: MARITAL[pv(p, 'marital')], list: 'MaritalStatusList' });
      put(`${PP}/PassportNum/PassportNum`, pv(p, 'passportNo'));
      put(`${PP}/CountryofIssue/CountryofIssue`, country(pv(p, 'passportCountry'), 'CountryOfIssueList'));
      put(`${PP}/IssueDate/IssueDate`, pv(p, 'passportIssue'));
      put(`${PP}/ExpiryDate`, pv(p, 'passportExpiry'));
      put('Page2/ContactInformation/contact/FaxEmail/Email', pv(p, 'email'));
      put('Page3/DetailsOfVisit/PurposeRow1/HowLongStay/FromDate', av(x, 'from'));
      put('Page3/DetailsOfVisit/PurposeRow1/HowLongStay/ToDate', av(x, 'to'));
      put('Page3/DetailsOfVisit/PurposeRow1/Funds/Funds', av(x, 'funds'));
      put('Page3/Occupation/OccupationRow1/Occupation/Occupation', pv(p, 'occupation'));
      for (const [l, k] of [['Country of birth', 'birthCountry'], ['Citizenship', 'citizenship'], ['Country of residence', 'residence'], ['Passport issuing country', 'passportCountry']]) { const n = countryNote(l, pv(p, k)); if (n) notes.push(n); }
      notes.push('Not filled by Landed: mailing address and phone (IRCC splits them into parts), purpose of visit, contacts in Canada, education, work history beyond the current job, and the background questions. Complete these in Adobe Reader.');
      return { values: v, notes };
    },
  },
};
export const fillable = code => !!MAPS[code];
