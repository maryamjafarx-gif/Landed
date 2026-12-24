import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.BULK_ALERT_PER_HOUR = '3';
process.env.ALERT_EMAIL = 'ops@example.com';
process.env.WATCH_URLS = 'https://example.test/forms.html https://example.test/gone.html';
const { freshApp, signup, pool, request, PNG } = await import('./helpers.js');
const { sentLog } = await import('../server/lib/email.js');
const { checkAuditChains } = await import('../server/lib/alerts.js');
const { checkPages, fingerprint } = await import('../server/lib/watch.js');

let app;
before(async () => { app = await freshApp(); });
after(async () => { await pool.end(); });

const PW = 'a long enough password 1';
const mailsTo = (addr, re) => sentLog.filter(m => m.to === addr && re.test(m.subject));
const login = (email, ua) => request(app).post('/api/auth/login').set('user-agent', ua).send({ email, password: PW });

test('lockout after 8 wrong passwords alerts the user, the owner and ops', async () => {
  const u = await signup(app, 'lock@example.com');
  for (let i = 0; i < 8; i++) await request(app).post('/api/auth/login').send({ email: u.email, password: 'wrong password ' + i });
  assert.equal(mailsTo('lock@example.com', /locked/i).length, 1);
  assert.equal(mailsTo('ops@example.com', /locked/i).length, 1);
  const ev = (await u.get('/api/security/events')).body.events;
  assert.equal(ev[0].kind, 'locked');
  assert.equal(ev[0].severity, 'high');
});

test('sign-in from a new device alerts; the same device again does not', async () => {
  const u = await signup(app, 'device@example.com');
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605 Version/17 Safari/605.1';
  const android = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36';
  // signup (no user-agent) remembered the first device, so the first Mac sign-in counts as new
  assert.equal((await login(u.email, mac)).status, 200);
  assert.equal(mailsTo(u.email, /new sign-in/i).length, 1);
  sentLog.length = 0;
  assert.equal((await login(u.email, mac)).status, 200);
  assert.equal(mailsTo(u.email, /new sign-in/i).length, 0);
  await pool.query("UPDATE security_events SET emailed=false WHERE kind='new_device'"); // skip the 15-minute repeat window
  assert.equal((await login(u.email, android)).status, 200);
  assert.equal(mailsTo(u.email, /new sign-in/i).length, 1);
  assert.match(mailsTo(u.email, /new sign-in/i)[0].text, /Chrome on Android/);
});

test('password change, signature change and 2FA off send notices', async () => {
  const u = await signup(app, 'notice@example.com');
  await u.put('/api/me/signature', { dataUrl: PNG });
  assert.equal(mailsTo(u.email, /signature was changed/i).length, 1);
  assert.equal((await u.post('/api/me/password', { current: PW, password: 'another long password 2' })).status, 200);
  assert.equal(mailsTo(u.email, /password was changed/i).length, 1);
  const { secret } = (await u.post('/api/me/totp/setup')).body;
  const { generate } = await import('otplib');
  assert.equal((await u.post('/api/me/totp/enable', { code: await generate({ secret }) })).status, 200);
  assert.equal((await u.post('/api/me/totp/disable', { password: 'another long password 2' })).status, 200);
  assert.equal(mailsTo('ops@example.com', /2-step verification was turned off/i).length, 1);
});

test('bulk downloads trigger an alert', async () => {
  const u = await signup(app, 'bulk@example.com');
  const x = (await u.post('/api/files/sample')).body;
  for (let i = 0; i < 3; i++) assert.equal((await u.get(`/api/files/${x.id}/audit.pdf`)).status, 200);
  assert.equal(mailsTo('bulk@example.com', /unusual amount/i).length, 1);
  assert.equal(mailsTo('ops@example.com', /unusual amount/i).length, 1);
});

test('editing the audit history directly is detected', async () => {
  const u = await signup(app, 'tamper@example.com');
  await u.post('/api/files/sample');
  await checkAuditChains();
  assert.equal(mailsTo('tamper@example.com', /altered/i).length, 0);
  await pool.query("UPDATE audit_log SET action='file.nothing' WHERE id = (SELECT min(id) FROM audit_log WHERE firm_id=$1)", [u.me.firm.id]);
  await checkAuditChains();
  assert.equal(mailsTo('tamper@example.com', /URGENT.*altered/i).length, 1);
  assert.equal(mailsTo('ops@example.com', /altered/i).length >= 1, true);
});

test('IRCC page watcher: baseline, change, and broken page reported once', async () => {
  let modified = '2026-01-10';
  const fake = async url => (url.includes('gone')
    ? { ok: false, status: 404, text: async () => '' }
    : { ok: true, status: 200, text: async () => `<main><h1>Forms</h1><p>Date modified: <time property="dateModified">${modified}</time></p></main>` });
  let r = await checkPages({ fetchImpl: fake });
  assert.deepEqual(r.changed, []);
  assert.equal(r.broken.length, 1);
  r = await checkPages({ fetchImpl: fake });
  assert.deepEqual(r, { changed: [], broken: [] }); // nothing new, broken page not repeated
  modified = '2026-02-01';
  r = await checkPages({ fetchImpl: fake });
  assert.deepEqual(r.changed, ['https://example.test/forms.html']);
  assert.equal(mailsTo('ops@example.com', /IRCC pages changed/).length, 1);
  assert.equal(fingerprint('<main>a  b</main>'), fingerprint('<main>a b</main>'));
  const owner = await signup(app, 'watchowner@example.com');
  const w = (await owner.get('/api/security/watch')).body;
  assert.equal(w.pages.length, 2);
});
