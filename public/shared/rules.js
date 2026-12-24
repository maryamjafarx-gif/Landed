// Landed — shared catalogue and rules.
// Pure functions used by both the browser and the server, so the server can
// enforce the same checks (signing readiness, export gate) the UI shows.

import { canonicalCountry } from './countries.js';

/* ---------- person fields ---------- */
export const PF = [
  ['family', 'Family name (as on passport)', 'Identity'], ['given', 'Given name(s)', 'Identity'], ['dob', 'Date of birth', 'Identity', 'date'],
  ['sex', 'Sex', 'Identity'], ['birthCountry', 'Country of birth', 'Identity'], ['birthCity', 'City of birth', 'Identity'], ['citizenship', 'Country of citizenship', 'Identity'],
  ['passportNo', 'Passport number', 'Passport'], ['passportCountry', 'Passport issuing country', 'Passport'], ['passportIssue', 'Passport issue date', 'Passport', 'date'], ['passportExpiry', 'Passport expiry date', 'Passport', 'date'],
  ['marital', 'Marital status', 'Personal'], ['occupation', 'Current occupation', 'Personal'],
  ['email', 'Email', 'Contact', 'email'], ['phone', 'Phone', 'Contact', 'tel'], ['address', 'Mailing address', 'Contact'], ['residence', 'Country of residence', 'Contact'],
];
export const PL = Object.fromEntries(PF.map(f => [f[0], f[1]]));
export const PERSON_KEYS = PF.map(f => f[0]);
export const ID = PF.slice(0, 11).map(f => f[0]);
const CORE = PF.map(f => f[0]);
const BIO = ['family', 'given', 'dob', 'birthCountry', 'marital', 'address', 'occupation'];
const G8 = ID.concat(['marital', 'email', 'phone', 'address', 'residence']);
const SA = ['family', 'given', 'dob', 'birthCity', 'birthCountry', 'address', 'occupation'];
const TRAV = ['family', 'given', 'dob', 'passportNo'];
const SPON = ['family', 'given', 'dob', 'citizenship', 'marital', 'address', 'phone', 'email', 'occupation'];
const NM = ['family', 'given', 'dob'];
const CIT = ['family', 'given', 'dob', 'birthCountry', 'address', 'email', 'phone'];

/* ---------- application fields ---------- */
export const A = {
  purpose: ['Purpose of visit'], from: ['Intended start date', 'date'], to: ['Intended end date', 'date'], funds: ['Funds available (CAD)', 'number'], uci: ['UCI number (if any)'],
  school: ['School and program'], dli: ['DLI number of the school'], loa: ['Letter of acceptance number'], pal: ['Provincial attestation letter (PAL) number'], employer: ['Employer in Canada'], job: ['Job title / NOC code'],
  lmia: ['LMIA or offer-of-employment number'], status: ['Current status in Canada'], statusExp: ['Current status expiry', 'date'], grad: ['Program completion date', 'date'], aor: ['PR application acknowledgment date', 'date'],
  eeNo: ['Express Entry profile number'], crs: ['CRS score', 'number'], ita: ['Invitation to apply date', 'date'], lang: ['Language test and scores'], eca: ['Credential assessment (ECA) reference'],
  prov: ['Province or territory'], nom: ['Provincial nomination number'], csq: ['CSQ number'], endorse: ['Designated organization / endorsement'],
  relStart: ['Relationship start date', 'date'], marriage: ['Marriage date (if married)', 'date'], income: ['Sponsor or host income, last tax year (CAD)', 'number'], insurance: ['Canadian medical insurance provider'],
  hc: ['Main humanitarian factors'], claimDate: ['Date of arrival in Canada', 'date'], fear: ['Country feared and main reason (summary)'], removal: ['Removal order or PRRA notice date', 'date'],
  g5: ['Sponsoring group (Group of Five, community sponsor or SAH)'], prCard: ['PR card number'], prExp: ['PR card expiry', 'date'], days: ['Days physically present in Canada, last 5 years', 'number'],
};
export const OPTIONAL_APP = ['uci', 'marriage'];

/* ---------- what each field accepts ---------- */
// IRCC's list: Female, Male, Another gender (X) and Unknown (U).
export const SEX = [['F', 'Female'], ['M', 'Male'], ['X', 'Another gender (X)'], ['U', 'Unknown (U)']];
// The marital status options on IRCC forms.
export const MARITAL = ['Annulled marriage', 'Common-law', 'Divorced', 'Legally separated', 'Married', 'Single', 'Widowed', 'Unknown'];
export const PROVINCES = ['Alberta', 'British Columbia', 'Manitoba', 'New Brunswick', 'Newfoundland and Labrador', 'Northwest Territories', 'Nova Scotia', 'Nunavut', 'Ontario', 'Prince Edward Island', 'Québec', 'Saskatchewan', 'Yukon'];
const COUNTRY_FIELDS = ['birthCountry', 'citizenship', 'passportCountry', 'residence'];
/** How a field is entered: a fixed list (select), a country list, or typed with a character filter. */
export const KIND = {
  sex: { select: SEX }, marital: { select: MARITAL.map(m => [m, m]) }, prov: { select: PROVINCES.map(m => [m, m]) },
  ...Object.fromEntries(COUNTRY_FIELDS.map(k => [k, { country: 1 }])),
  birthCity: { city: 'birthCountry' }, // suggestions only — any place can be typed
  phone: { filter: 'phone', mode: 'tel', max: 22, ph: '+90 532 123 4567' },
  passportNo: { filter: 'alnum', upper: 1, max: 12 },
  uci: { filter: 'uci', mode: 'numeric', max: 12, ph: '0000-0000 or 00-0000-0000' },
  dli: { filter: 'alnum', upper: 1, max: 12, ph: 'O123456789012' },
  loa: { filter: 'ref', upper: 1, max: 40 }, pal: { filter: 'ref', upper: 1, max: 40 }, lmia: { filter: 'ref', upper: 1, max: 20 },
  eeNo: { filter: 'alnum', upper: 1, max: 15 }, nom: { filter: 'ref', upper: 1, max: 30 }, csq: { filter: 'ref', upper: 1, max: 30 }, prCard: { filter: 'alnum', upper: 1, max: 15 },
  funds: { min: 0 }, income: { min: 0 }, crs: { min: 0, maxv: 1200 }, days: { min: 0, maxv: 1827 },
};
/** Strip characters a field can't contain (letters from a phone number, etc.). */
export function cleanInput(k, v) {
  const f = KIND[k]?.filter;
  let out = v;
  if (f === 'phone') out = v.replace(/[^\d+\-() ]/g, '').replace(/ {2,}/g, ' ');
  else if (f === 'uci') { // digits and dashes, at most 10 digits
    let n = 0; out = [...v].filter(ch => (/\d/.test(ch) ? ++n <= 10 : ch === '-')).join('');
  }
  else if (f === 'alnum') out = v.replace(/[^A-Za-z0-9]/g, '');
  else if (f === 'ref') out = v.replace(/[^A-Za-z0-9\-\/ ]/g, '');
  if (KIND[k]?.upper) out = out.toUpperCase();
  return out;
}
/** UCI numbers are 8 or 10 digits: 0000-0000 or 00-0000-0000. */
export function formatUci(v) {
  const d = v.replace(/\D/g, '');
  return d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4)}` : d.length === 10 ? `${d.slice(0, 2)}-${d.slice(2, 6)}-${d.slice(6)}` : v;
}
/** What's wrong with a value, in plain words, or '' if it's fine. */
export function fieldProblem(k, v) {
  if (!v) return '';
  const K = KIND[k] || {};
  if (k === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return 'Doesn’t look like an email address (name@example.com).';
  if (K.country && !canonicalCountry(v)) return 'Pick a country from the list.';
  if (K.select && !K.select.some(o => o[0] === v)) return 'Pick one of the options.';
  if (k === 'phone') { const n = v.replace(/\D/g, '').length; if (n < 7 || n > 15) return 'A phone number has 7 to 15 digits, with the country code.'; }
  if (k === 'uci') { const n = v.replace(/\D/g, '').length; if (n !== 8 && n !== 10) return 'A UCI is 8 or 10 digits.'; }
  if (k === 'dli' && !/^O\d{11}$/.test(v)) return 'DLI numbers are the letter O followed by 11 digits.';
  if (k === 'passportNo' && v.length < 5) return 'Too short for a passport number.';
  if ('min' in K && (isNaN(+v) || +v < K.min)) return 'Must be a number, 0 or more.';
  if ('maxv' in K && +v > K.maxv) return `Can’t be more than ${K.maxv.toLocaleString('en-CA')}.`;
  return '';
}

/* ---------- catalogue ---------- */
const f = (code, t, who, req, ch = 'pdf', w) => ({ code, t, who, req, ch, w });
const P = 'portal';
const PRCORE = [f('IMM 0008', 'Generic Application Form for Canada', 'pa', G8, P), f('IMM 5669', 'Schedule A – Background / Declaration', 'adults', SA, P), f('IMM 5406', 'Additional Family Information', 'adults', BIO, P), f('IMM 5562', 'Supplementary Information – Your Travels', 'adults', TRAV, P)];
const PRDOCS = ['Passports', 'Police certificates (each country 6+ months)', 'Immigration medical exam', 'Digital photos', 'Birth certificates'];
export const CATS = { visit: 'Visit', study: 'Study', work: 'Work', pr: 'Permanent residence', family: 'Family sponsorship', hc: 'Humanitarian', ref: 'Refugee & protection', status: 'Citizenship & PR status' };
export const C = [
  { id: 'trv', cat: 'visit', n: 'Visitor visa', d: 'Tourism, family visits or business trips', w: 'out', deps: 1, app: ['purpose', 'from', 'to', 'funds', 'uci'], forms: [f('IMM 5257', 'Application for Temporary Resident Visa', 'pa', CORE), f('IMM 5645', 'Family Information', 'adults', BIO)], docs: ['Passport (all stamped pages)', 'Photo', 'Proof of funds', 'Invitation letter or itinerary', 'Ties to home country (job, property, family)'] },
  { id: 'super', cat: 'visit', n: 'Super visa', d: 'Parents and grandparents, stays up to 5 years at a time', w: 'out', app: ['from', 'income', 'insurance', 'uci'], forms: [f('IMM 5257', 'Application for Temporary Resident Visa', 'pa', CORE), f('IMM 5645', 'Family Information', 'adults', BIO)], docs: ['Letter of invitation from child or grandchild', 'Host’s proof of income (notice of assessment)', 'Canadian medical insurance (1 year)', 'Proof of relationship', 'Immigration medical exam'] },
  { id: 'vr', cat: 'visit', n: 'Extend stay as a visitor', d: 'Visitor record for people already in Canada', w: 'in', deps: 1, app: ['status', 'statusExp', 'purpose', 'to', 'funds', 'uci'], forms: [f('IMM 5708', 'Application to Change Conditions, Extend my Stay or Remain in Canada as a Visitor', 'pa', CORE)], docs: ['Passport', 'Current visa or entry stamp', 'Proof of funds', 'Reason for extension'] },
  { id: 'eta', cat: 'visit', n: 'Electronic Travel Authorization (eTA)', d: 'Visa-exempt travellers flying to Canada', w: 'out', app: ['uci'], forms: [f('eTA', 'Online eTA application', 'pa', ID.concat(['email', 'occupation']), 'online')], docs: ['Passport', 'Payment card'] },
  { id: 'sp', cat: 'study', n: 'Study permit', d: 'College or university studies longer than 6 months', w: 'both', deps: 1, app: ['school', 'dli', 'loa', 'pal', 'from', 'funds', 'uci', 'status', 'statusExp'], forms: [f('IMM 1294', 'Application for Study Permit Made Outside of Canada', 'pa', CORE, 'pdf', 'out'), f('IMM 5709', 'Application to Change Conditions, Extend my Stay or Remain in Canada as a Student', 'pa', CORE, 'pdf', 'in'), f('IMM 5645', 'Family Information', 'adults', BIO, 'pdf', 'out')], docs: ['Letter of acceptance', 'Provincial attestation letter', 'Proof of funds', 'Study plan', 'Passport', 'Photo'] },
  { id: 'wp', cat: 'work', n: 'Employer-specific work permit', d: 'Job offer with LMIA or LMIA-exempt offer', w: 'both', deps: 1, app: ['employer', 'job', 'lmia', 'from', 'uci', 'status', 'statusExp'], forms: [f('IMM 1295', 'Application for Work Permit Made Outside of Canada', 'pa', CORE, 'pdf', 'out'), f('IMM 5710', 'Application to Change Conditions, Extend my Stay or Remain in Canada as a Worker', 'pa', CORE, 'pdf', 'in'), f('IMM 5645', 'Family Information', 'adults', BIO, 'pdf', 'out')], docs: ['Job offer letter', 'LMIA or offer of employment number', 'Proof of qualifications', 'Resume', 'Passport'] },
  { id: 'pgwp', cat: 'work', n: 'Post-graduation work permit', d: 'Open work permit after graduating in Canada', w: 'in', app: ['school', 'grad', 'status', 'statusExp', 'uci'], forms: [f('IMM 5710', 'Application to Change Conditions, Extend my Stay or Remain in Canada as a Worker', 'pa', CORE)], docs: ['Program completion letter', 'Final transcript', 'Current study permit', 'Passport'] },
  { id: 'sowp', cat: 'work', n: 'Spousal open work permit', d: 'Spouse or partner of a student or worker', w: 'both', app: ['status', 'statusExp', 'relStart', 'marriage', 'uci'], forms: [f('IMM 1295', 'Application for Work Permit Made Outside of Canada', 'pa', CORE, 'pdf', 'out'), f('IMM 5710', 'Application to Change Conditions, Extend my Stay or Remain in Canada as a Worker', 'pa', CORE, 'pdf', 'in'), f('IMM 5645', 'Family Information', 'adults', BIO, 'pdf', 'out')], docs: ['Marriage certificate or proof of common-law', 'Spouse’s study or work permit', 'Spouse’s job letter or enrolment proof'] },
  { id: 'bowp', cat: 'work', n: 'Bridging open work permit', d: 'Keep working while a PR application is processed', w: 'in', app: ['aor', 'status', 'statusExp', 'employer', 'uci'], forms: [f('IMM 5710', 'Application to Change Conditions, Extend my Stay or Remain in Canada as a Worker', 'pa', CORE)], docs: ['PR acknowledgment of receipt', 'Current work permit', 'Pay stubs'] },
  { id: 'iec', cat: 'work', n: 'International Experience Canada', d: 'Working holiday, young professionals, co-op', w: 'out', app: ['uci'], forms: [f('IEC', 'Online IEC profile and work permit application', 'pa', CORE, 'online')], docs: ['Police certificates', 'Medical insurance for full stay', 'Resume', 'Passport'] },
  { id: 'ee', cat: 'pr', n: 'Express Entry', d: 'Federal skilled worker, Canadian experience, skilled trades', w: 'both', deps: 1, app: ['eeNo', 'crs', 'ita', 'lang', 'eca', 'job', 'status', 'statusExp'], forms: PRCORE, docs: ['Language test results', 'Credential assessment (ECA)', 'Reference letters for work experience', 'Proof of funds (unless exempt)'].concat(PRDOCS) },
  { id: 'pnp', cat: 'pr', n: 'Provincial nominee (paper-based)', d: 'After a province nominates outside Express Entry', w: 'both', deps: 1, app: ['prov', 'nom', 'lang', 'job'], forms: PRCORE.concat([f('Schedule 4', 'Economic Classes – Provincial Nominees', 'pa', NM, P)]), docs: ['Provincial nomination certificate', 'Language test results', 'Job offer (if required)'].concat(PRDOCS) },
  { id: 'qsw', cat: 'pr', n: 'Québec skilled worker', d: 'After receiving a CSQ from Québec', w: 'both', deps: 1, app: ['csq', 'lang'], forms: PRCORE.concat([f('Schedule 5', 'Declaration of Intent to Reside in Québec', 'pa', NM, P)]), docs: ['Certificat de sélection du Québec (CSQ)'].concat(PRDOCS) },
  { id: 'aip', cat: 'pr', n: 'Atlantic Immigration Program', d: 'Job offer from a designated Atlantic employer', w: 'both', deps: 1, app: ['prov', 'endorse', 'employer', 'job', 'lang'], forms: PRCORE, docs: ['Provincial endorsement letter', 'Job offer', 'Language test results', 'Credential assessment (ECA)'].concat(PRDOCS) },
  { id: 'suv', cat: 'pr', n: 'Start-up visa', d: 'Entrepreneurs backed by a designated organization', w: 'both', deps: 1, app: ['endorse', 'lang', 'funds'], forms: PRCORE, docs: ['Letter of support from designated organization', 'Language test results', 'Proof of settlement funds'].concat(PRDOCS) },
  { id: 'spouse', cat: 'family', n: 'Spouse or common-law partner sponsorship', d: 'Inside Canada uses the in-Canada class; outside uses the family class', w: 'both', deps: 1, roles: ['sp', 'pa'], app: ['relStart', 'marriage', 'status', 'statusExp'], forms: [f('IMM 1344', 'Application to Sponsor, Sponsorship Agreement and Undertaking', 'sp', SPON, P), f('IMM 5532', 'Relationship Information and Sponsorship Evaluation', 'sp+pa', BIO, P)].concat(PRCORE), docs: ['Marriage certificate or proof of common-law', 'Relationship photos', 'Proof of ongoing contact', 'Sponsor’s proof of status in Canada'].concat(PRDOCS) },
  { id: 'child', cat: 'family', n: 'Dependent child sponsorship', d: 'Biological or adopted child under 22', w: 'out', roles: ['sp', 'pa'], app: [], forms: [f('IMM 1344', 'Application to Sponsor, Sponsorship Agreement and Undertaking', 'sp', SPON, P)].concat(PRCORE), docs: ['Birth certificate naming the parents', 'Custody or consent documents', 'Sponsor’s proof of status in Canada'].concat(PRDOCS) },
  { id: 'pgp', cat: 'family', n: 'Parents and grandparents sponsorship', d: 'By invitation only, with income requirement', w: 'out', deps: 1, roles: ['sp', 'pa'], app: ['ita', 'income'], forms: [f('IMM 1344', 'Application to Sponsor, Sponsorship Agreement and Undertaking', 'sp', SPON, P), f('IMM 5768', 'Financial Evaluation for Parents and Grandparents Sponsorship', 'sp', SPON, P)].concat(PRCORE), docs: ['Invitation to apply', 'Notices of assessment (3 tax years)', 'Proof of relationship (birth certificates)', 'Sponsor’s proof of status in Canada'].concat(PRDOCS) },
  { id: 'hc', cat: 'hc', n: 'Humanitarian and compassionate', d: 'PR on H&C grounds from inside Canada', w: 'in', deps: 1, app: ['hc', 'status', 'statusExp'], forms: [f('IMM 5283', 'Humanitarian and Compassionate Considerations', 'pa', NM, P)].concat(PRCORE), docs: ['Evidence of establishment in Canada', 'Best interests of any children', 'Evidence of hardship if returned'].concat(PRDOCS) },
  { id: 'rc', cat: 'ref', n: 'Refugee claim inside Canada', d: 'Asylum claim started online in the IRCC portal', w: 'in', deps: 1, app: ['claimDate', 'fear', 'status', 'statusExp', 'uci'], forms: [f('IRCC portal', 'Online refugee claim (questions and documents)', 'pa', G8, 'online'), f('Basis of Claim', 'Basis of Claim information – one per family member', 'everyone', NM, P), f('IRB counsel', 'Counsel contact information for the IRB', 'pa', NM)], docs: ['Passport and identity documents', 'Evidence supporting the claim', 'Country condition reports', 'Translations of non-English or French documents', 'Explanation of any problems using the portal'], irb: 1 },
  { id: 'prra', cat: 'ref', n: 'Pre-removal risk assessment', d: 'Risk review before removal from Canada', w: 'in', deps: 1, app: ['removal', 'fear', 'uci'], forms: [f('IMM 5508', 'Application for a Pre-Removal Risk Assessment', 'pa', CORE)], docs: ['PRRA notification', 'New evidence of risk', 'Identity documents', 'Written submissions'] },
  { id: 'psr', cat: 'ref', n: 'Private refugee sponsorship', d: 'Groups sponsoring refugees abroad — intake may be paused or capped', w: 'out', deps: 1, roles: ['sp', 'pa'], app: ['g5', 'fear'], forms: [f('IMM 5373', 'Sponsorship Undertaking and Settlement Plan', 'sp', SPON), f('IMM 6000', 'Generic Application Form for Convention Refugees Abroad', 'pa', G8), f('IMM 0008 Sch 2', 'Schedule 2 – Refugees Outside Canada', 'adults', NM)], docs: ['Proof of refugee status (UNHCR or state) if required', 'Sponsors’ proof of funds and settlement plan', 'Identity documents', 'Police certificates and medical exam (later stage)'] },
  { id: 'cit', cat: 'status', n: 'Canadian citizenship (adult)', d: 'Grant of citizenship for permanent residents 18+', w: 'in', app: ['prCard', 'days', 'lang', 'uci'], forms: [f('CIT 0002', 'Application for Canadian Citizenship – Adults', 'pa', CIT, 'online')], docs: ['PR card or COPR', 'Travel history for 5 years', 'Language proof (ages 18–54)', 'Income tax filings (3 years)', 'Photos'] },
  { id: 'cert', cat: 'status', n: 'Citizenship certificate (proof)', d: 'For people born to Canadian parents abroad', w: 'both', app: ['uci'], forms: [f('CIT 0001', 'Application for a Citizenship Certificate (Proof of Citizenship)', 'pa', CIT)], docs: ['Birth certificate naming parents', 'Parent’s proof of Canadian citizenship', 'Photos'] },
  { id: 'prc', cat: 'status', n: 'PR card renewal', d: 'Renew or replace a permanent resident card', w: 'in', app: ['prCard', 'prExp', 'days'], forms: [f('IMM 5444', 'Application for a Permanent Resident Card', 'pa', CIT)], docs: ['Current PR card', 'Photos', 'Proof of residency obligation'] },
  { id: 'prtd', cat: 'status', n: 'PR travel document', d: 'Return to Canada as a PR without a valid card', w: 'out', app: ['prCard', 'days'], forms: [f('IMM 5524', 'Application for a Permanent Resident Travel Document', 'pa', CIT)], docs: ['Copy of PR card or COPR', 'Proof of meeting residency obligation', 'Photos'] },
  { id: 'restore', cat: 'status', n: 'Restoration of temporary status', d: 'Within 90 days of losing visitor, student or worker status', w: 'in', app: ['status', 'statusExp', 'uci'], forms: [f('IMM 5708 / 5709 / 5710', 'Change conditions form with restoration requested', 'pa', CORE)], docs: ['Expired permit', 'Explanation of what happened', 'Proof of funds'] },
];
export const CT = Object.fromEntries(C.map(t => [t.id, t]));
export const ROLES = ['RCIC (Class L2)', 'RCIC-IRB (Class L3)', 'Lawyer (provincial law society)', 'Québec notary', 'Ontario paralegal (LSO)', 'Unpaid representative'];
export const IRBOK = r => !/^RCIC \(/.test(r || '') && r !== 'RCIC';
export const ROLE = { pa: 'Principal applicant', sp: 'Sponsor', dep: 'Family member' };
export const REL = ['Spouse or partner', 'Child', 'Other dependant'];
export const DOC_TYPES = ['Passport bio page', 'Passport stamps', 'National ID', 'Birth certificate', 'Marriage certificate', 'Language test result', 'Tax assessment', 'Letter of acceptance', 'Job offer', 'PR card', 'Other'];
export const LANGS = ['English', 'Français', 'Türkçe', 'فارسی', 'हिन्दी', 'Español', '中文', 'العربية', 'Português'];

export const REP = { code: 'IMM 5476', t: 'Use of a Representative', req: NM, ch: 'pdf', rep: 1 };
export const AGR = { code: 'Service agreement', t: 'Client–representative service agreement', req: ['family', 'given', 'email', 'phone', 'address'], ch: 'pdf', agr: 1, rep: 1 };

/* ---------- helpers on a file object ---------- */
export const whereTxt = w => (w === 'in' ? 'inside Canada' : 'outside Canada');
export const pv = (p, k) => p.c?.[k]?.v || '';
export const av = (x, k) => x.app?.[k]?.v || '';
export const pname = p => `${pv(p, 'given')} ${pv(p, 'family')}`.trim() || (p.role === 'dep' ? (p.rel || 'Family member') : ROLE[p.role]);
export const age = (p, now = Date.now()) => (pv(p, 'dob') ? (now - new Date(pv(p, 'dob'))) / 3.15576e10 : null);
export const adult = p => { const a = age(p); return a == null ? p.role !== 'dep' || p.rel === 'Spouse or partner' : a >= 18; };
export const contact = x => x.people.find(p => p.role === 'sp') || x.people[0];
export const appKeysFor = x => CT[x.type].app.filter(k => !(['status', 'statusExp'].includes(k) && x.where === 'out'));

export function formsFor(x, p) {
  const t = CT[x.type];
  const out = t.forms.filter(fm => (!fm.w || fm.w === x.where) && (
    fm.who === 'pa' ? p.role === 'pa'
      : fm.who === 'sp' ? p.role === 'sp'
        : fm.who === 'sp+pa' ? p.role !== 'dep'
          : fm.who === 'everyone' ? true
            : adult(p) && p.role !== 'sp'));
  if (adult(p)) out.push(REP);
  if (p === contact(x)) out.push(AGR);
  return out;
}
/** Documents a person signs through Landed (PDF channel). */
export const esign = (x, p) => formsFor(x, p).filter(fm => fm.ch === 'pdf');
export const missing = (p, req) => req.filter(k => !pv(p, k));
export const REP_KEYS = ['name', 'lic', 'firm', 'addr', 'phone', 'email'];
export const repMissing = rep => REP_KEYS.filter(k => !rep?.[k]);
/** Representative-signed documents: [personId, formCode] pairs. */
export const repDocs = x => x.people.flatMap(q => formsFor(x, q).filter(fm => fm.rep).map(fm => [q, fm]));

export function unverified(x) {
  let n = Object.values(x.app || {}).filter(c => !c.ok).length;
  for (const p of x.people) n += Object.values(p.c || {}).filter(c => !c.ok).length + (p.travel || []).filter(r => !r.ok).length;
  return n;
}

/* ---------- validation ---------- */
export function issues(x, rep, nowMs = Date.now()) {
  const t = CT[x.type], out = [], now = new Date(nowMs), D = s => (s ? new Date(s) : null);
  for (const p of x.people) {
    const n = pname(p), exp = D(pv(p, 'passportExpiry'));
    if (exp) {
      const m = (exp - now) / 2.63e9;
      if (m < 0) out.push(['err', `${n}: passport has expired.`]);
      else if (m < 6) out.push(['wrn', `${n}: passport expires in under 6 months.`]);
      const to = D(av(x, 'to'));
      if (to && exp < to) out.push(['err', `${n}: passport expires before the intended end date.`]);
    }
    const iss = D(pv(p, 'passportIssue'));
    if (iss && exp && iss >= exp) out.push(['err', `${n}: passport issue date is after the expiry date.`]);
    const dob = D(pv(p, 'dob'));
    if (dob && dob > now) out.push(['err', `${n}: date of birth is in the future.`]);
    if (p.role !== 'dep' && age(p, nowMs) != null && age(p, nowMs) < 18) out.push(['wrn', `${n} is under 18 — a parent or guardian signs.`]);
    if (p.role === 'sp' && age(p, nowMs) != null && age(p, nowMs) < 18) out.push(['err', `${n}: sponsors must be at least 18.`]);
    for (const k of ['family', 'given']) if (pv(p, k) && /[^A-Za-zÀ-ÿ' \-]/.test(pv(p, k))) out.push(['wrn', `${n}: ${PL[k].toLowerCase()} has unusual characters.`]);
    for (const k of PERSON_KEYS) { const pr = fieldProblem(k, pv(p, k)); if (pr) out.push(['err', `${n}: ${PL[k].toLowerCase()} — ${pr}`]); }
    (p.travel || []).forEach((r, i) => {
      if (r.date && D(r.date) > now) out.push(['err', `${n}: travel row ${i + 1} is in the future.`]);
      if (r.dir === 'unknown') out.push(['wrn', `${n}: travel row ${i + 1} needs entry or exit.`]);
    });
  }
  for (const k of appKeysFor(x)) { const pr = fieldProblem(k, av(x, k)); if (pr) out.push(['err', `${A[k][0]} — ${pr}`]); }
  if (D(av(x, 'from')) && D(av(x, 'to')) && D(av(x, 'to')) < D(av(x, 'from'))) out.push(['err', 'Intended end date is before the start date.']);
  const se = D(av(x, 'statusExp'));
  if (t.app.includes('statusExp') && x.where === 'in' && se) {
    const dd = (now - se) / 864e5;
    if (dd > 90) out.push(['err', 'Status expired more than 90 days ago — restoration is no longer available.']);
    else if (dd > 0) out.push(['err', `Status expired ${Math.ceil(dd)} days ago — apply for restoration within 90 days.`]);
    else if (dd > -30) out.push(['wrn', 'Status expires within 30 days — file before it expires to keep maintained status.']);
  }
  if (av(x, 'ita') && ['ee', 'pgp'].includes(t.id)) {
    const left = Math.ceil((D(av(x, 'ita')).getTime() + 60 * 864e5 - now) / 864e5);
    out.push([left < 10 ? 'err' : 'wrn', left < 0 ? 'The 60-day deadline after the invitation has passed.' : `${left} days left of the 60-day deadline after the invitation.`]);
  }
  if (t.id === 'cit' && av(x, 'days') && +av(x, 'days') < 1095) out.push(['err', `Physical presence is ${av(x, 'days')} days — citizenship needs at least 1,095 in the last 5 years.`]);
  if (['prc', 'prtd'].includes(t.id) && av(x, 'days') && +av(x, 'days') < 730) out.push(['err', `Physical presence is ${av(x, 'days')} days — the PR residency obligation is 730 days in 5 years.`]);
  if (t.id === 'sp' && x.where === 'out' && !av(x, 'pal')) out.push(['wrn', 'Most study permit applicants need a provincial attestation letter — confirm if exempt.']);
  if (t.irb && x.stage === 'irb' && !IRBOK(rep?.role) && !x.transfer) out.push(['err', 'This claim is with the IRB. Your licence class can’t represent the client there — transfer the file or bring in an authorized representative.']);
  if (rep?.role?.startsWith('RCIC') && rep.lic && !/^R\d{6}$/i.test(rep.lic.trim())) out.push(['wrn', 'CICC licence numbers usually look like R123456.']);
  const un = unverified(x);
  if (un) out.push(['wrn', `${un} AI-read value${un > 1 ? 's are' : ' is'} not yet verified.`]);
  return out;
}

/** Which people still have missing required fields, as "Name: Field" strings. */
export const missingAll = x => x.people.flatMap(p => [...new Set(formsFor(x, p).flatMap(fm => missing(p, fm.req)))].map(k => pname(p) + ': ' + PL[k]));
export const appMissing = x => appKeysFor(x).filter(k => !OPTIONAL_APP.includes(k) && !av(x, k));

/** Export gate — the server calls this before building a package. */
export function readiness(x, rep) {
  const iss = issues(x, rep);
  const errs = iss.filter(i => i[0] === 'err').length;
  const unv = unverified(x);
  const unsigned = x.people.filter(adult).filter(p => p.req?.status !== 'signed').map(pname);
  const rd = repDocs(x);
  const repDone = rd.every(([q, fm]) => x.rs?.[q.id + ':' + fm.code]);
  const miss = missingAll(x);
  const rm = repMissing(rep);
  return { disc: !!x.disc, errs, unv, unsigned, repDone, miss, repMissing: rm, ready: !!x.disc && !errs && !unv && !unsigned.length && repDone && !miss.length && !rm.length };
}

/* ---------- service agreement text ---------- */
export function agreementSections(x, rep) {
  const t = CT[x.type], r = rep || {}, c = contact(x), n = pname(c), dash = v => v || '—';
  const codes = [...new Set(x.people.flatMap(p => formsFor(x, p).filter(q => !q.agr).map(q => q.code)))];
  const others = x.people.filter(p => p !== c).map(pname);
  return [
    { h: 'Parties', p: `Representative: ${dash(r.name)}, ${dash(r.role)}, licence ${dash(r.lic)}, ${dash(r.firm)}, ${dash(r.addr)}, ${dash(r.phone)}, ${dash(r.email)}. Client: ${n}, born ${dash(pv(c, 'dob'))}, ${dash(pv(c, 'address'))}, ${dash(pv(c, 'email'))}, ${dash(pv(c, 'phone'))}.${others.length ? ' Also covering: ' + others.join(', ') + '.' : ''}` },
    { h: '1. Services', p: `Preparation and submission of: ${t.n} (${whereTxt(x.where)}), including ${codes.join(', ')}, and correspondence with IRCC on this file.` },
    { h: '2. Fees and payment', p: `Professional fee: CAD ${dash(x.fee)} plus applicable taxes. Schedule: ${dash(x.sched)}. Disbursements: ${dash(x.disb)}.` },
    { h: '3. Client responsibilities', p: 'The client will provide complete, truthful information and documents and review every form before it is signed. Misrepresentation can lead to refusal and a five-year ban.' },
    { h: '4. No guarantee', p: 'The decision rests with IRCC. No outcome or processing time is guaranteed.' },
    { h: '5. Confidentiality', p: 'Client information is kept confidential, used only for this file and stored securely.' },
    { h: '6. Termination and complaints', p: 'Either party may end this agreement in writing. Unearned fees will be refunded. Complaints may be made to the representative’s regulator.' },
  ];
}

/* ---------- what a signer is shown and signs ---------- */
export const DECLARATION = 'I have read these documents, the information is true, complete and correct, and I agree to sign them electronically.';
export function signingSnapshot(x, p, rep) {
  const r = rep || {};
  const docs = esign(x, p).map(fm => {
    const d = { code: fm.code, title: fm.t, fields: fm.req.map(k => [PL[k], pv(p, k)]) };
    if (fm.agr) d.sections = agreementSections(x, r);
    else if (fm.code === REP.code) d.note = `I appoint ${r.name || '—'} (${r.role || '—'}, licence ${r.lic || '—'}, ${r.firm || '—'}) to represent me in my ${CT[x.type].n} application, and I authorize IRCC to share information from my file with this representative.`;
    else d.note = `I confirm that the information above, to be entered on ${fm.code} (${fm.t}), is true and complete.`;
    return d;
  });
  return { application: CT[x.type].n, where: whereTxt(x.where), signer: pname(p), rep: { name: r.name || '', role: r.role || '', lic: r.lic || '', firm: r.firm || '' }, declaration: DECLARATION, docs };
}
