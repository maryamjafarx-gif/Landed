// ICAO 9303 TD3 (passport) machine-readable zone parser with check-digit validation.
// Used to cross-check what the AI reads from a passport photo.

const val = ch => (ch === '<' ? 0 : /[0-9]/.test(ch) ? +ch : /[A-Z]/.test(ch) ? ch.charCodeAt(0) - 55 : NaN);
export function checkDigit(s) {
  const w = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < s.length; i++) sum += val(s[i]) * w[i % 3];
  return sum % 10;
}
const ok = (field, digit) => digit !== '<' && checkDigit(field) === +digit;

function date(yymmdd, future) {
  if (!/^\d{6}$/.test(yymmdd)) return '';
  const yy = +yymmdd.slice(0, 2), mm = yymmdd.slice(2, 4), dd = yymmdd.slice(4, 6);
  const nowYY = new Date().getUTCFullYear() % 100;
  // Birth dates are in the past; expiry dates are usually within the next ~20 years.
  const century = future ? (yy < nowYY + 30 ? 2000 : 1900) : (yy > nowYY ? 1900 : 2000);
  return `${century + yy}-${mm}-${dd}`;
}

/** Parse two 44-character TD3 lines. Returns null if they don't look like TD3. */
export function parseTD3(l1, l2) {
  const clean = s => String(s || '').toUpperCase().replace(/\s/g, '').replace(/[«‹]/g, '<');
  l1 = clean(l1); l2 = clean(l2);
  if (l1.length !== 44 || l2.length !== 44 || l1[0] !== 'P') return null;
  const [famRaw, givRaw = ''] = l1.slice(5).split('<<');
  const nm = s => s.replace(/<+/g, ' ').trim();
  const num = l2.slice(0, 9), dob = l2.slice(13, 19), exp = l2.slice(21, 27);
  const checks = {
    number: ok(num, l2[9]),
    dob: ok(dob, l2[19]),
    expiry: ok(exp, l2[27]),
    composite: ok(l2.slice(0, 10) + l2.slice(13, 20) + l2.slice(21, 43), l2[43]),
  };
  return {
    issuingState: l1.slice(2, 5).replace(/</g, ''),
    family: nm(famRaw), given: nm(givRaw),
    passportNo: num.replace(/</g, ''),
    nationality: l2.slice(10, 13).replace(/</g, ''),
    dob: date(dob, false),
    sex: { M: 'M', F: 'F' }[l2[20]] || 'X',
    passportExpiry: date(exp, true),
    checks,
    valid: Object.values(checks).every(Boolean),
  };
}
