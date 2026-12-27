// Fill an official form with a fictional client to check its map:
//   node scripts/try-form.mjs "IMM 5708" path/to/imm5708e.pdf [out.pdf]
// Prints every box filled and every box skipped (with the reason).
import { readFileSync, writeFileSync } from 'node:fs';
import { MAPS } from '../server/forms/maps.js';
import { fillForm } from '../server/lib/officialForms.js';

const [code, pdf, out] = process.argv.slice(2);
const c = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { v }]));
const pa = { id: 'pa', role: 'pa', c: c({ family: 'AYDIN', given: 'SELIN', dob: '1994-03-18', sex: 'F', birthCity: 'IZMIR', birthCountry: 'Türkiye', citizenship: 'Türkiye', passportNo: 'U12345678', passportCountry: 'Türkiye', passportIssue: '2019-06-02', passportExpiry: '2031-02-14', marital: 'Married', occupation: 'Pastry chef', email: 'selin.aydin@example.com', phone: '+1 416 555 0199', address: '22 Queen St E, Toronto ON M5C 1R5', residence: 'Canada' }) };
const sp = { id: 'sp', role: 'sp', c: c({ family: 'TREMBLAY', given: 'MARC', dob: '1990-11-02', sex: 'M', birthCity: 'MONTREAL', birthCountry: 'Canada', citizenship: 'Canada', passportNo: 'AB123456', passportCountry: 'Canada', passportIssue: '2020-01-10', passportExpiry: '2030-01-10', marital: 'Married', occupation: 'Engineer', email: 'marc@example.com', phone: '+1 416 555 0123', address: '22 Queen St E, Toronto ON M5C 1R5', residence: 'Canada' }) };
const app = c({ uci: '12-3456-7890', from: '2027-03-01', to: '2027-04-15', funds: '12000', purpose: 'Tourism', school: 'University of Toronto, BSc Computer Science', dli: 'O19395164553', loa: 'LOA-2027-1234', pal: 'ON-PAL-998877', employer: 'Maple Bakery Inc.', job: 'Pastry chef (NOC 63200)', lmia: 'A1234567', status: 'Visitor', statusExp: '2027-06-30', relStart: '2021-02-14', marriage: '2024-09-07', income: '85000', prCard: 'PA1234567', prExp: '2028-05-01', days: '1200', claimDate: '2026-11-03', removal: '2026-12-01', eeNo: 'E001234567', nom: 'ON-12345', csq: 'CSQ-778899', prov: 'Ontario', grad: '2026-12-15', aor: '2026-10-01' });
const x = { app, people: [sp, pa] };
const rep = { name: 'Dana Lee', role: 'RCIC', lic: 'R123456', firm: 'Lee Immigration', addr: '100 King St W, Toronto ON', phone: '+1 416 555 0100', email: 'dana@example.com' };
const map = MAPS[code];
if (!map) { console.error('No map for', code); process.exit(1); }
const who = (map.person || 'pa') === 'sp' ? sp : pa;
const { values, notes } = map.build({ x, p: who, sp, pa, rep });
const { buf, report } = await fillForm(readFileSync(pdf), values);
if (out) writeFileSync(out, buf);
console.log(`${code}: ${report.filled.length} filled, ${report.skipped.length} skipped (of ${Object.keys(map.fields).length} mapped)`);
for (const s of report.skipped) console.log('  SKIPPED', s.path, '-', s.why);
for (const n of notes) console.log('  note:', n);
