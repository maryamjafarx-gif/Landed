import {
  PF, PL, ID, A, C, CT, CATS, ROLES, IRBOK, ROLE, REL, DOC_TYPES, LANGS, OPTIONAL_APP,
  whereTxt, pv, av, pname, adult, contact, formsFor, esign, missing, repMissing, repDocs, issues, unverified, readiness, agreementSections, appKeysFor,
  KIND, fieldProblem, cleanInput, formatUci,
  optionLabel, docLabel, relLabel, roleLabel, docTypeLabel, formCodeLabel,
} from '/shared/rules.js';
// Country names show in the current language (countryLabel); stored values stay the English names.
import { matchCountries, canonicalCountry, countryLabel } from '/shared/countries.js';
import { checkPhoto, photoWarning } from '/quality.js';
import { buildChecklist, CHECKLIST_LANGS } from '/shared/checklist.js';
import { t, setLang, lang, locale, fmtDate as fmtD, fmtNum } from '/shared/i18n.js';

/* ---------- language ---------- */
setLang(localStorage.getItem('landed.lang') || navigator.language);
document.documentElement.lang = lang();
/** The switch to the other language, shown in the top bar and on the sign-in pages. */
const langSwitch = (cls = 'linkbtn') => lang() === 'fr'
  ? `<button class="${cls} langsw" data-setlang="en" lang="en" title="Switch to English">English</button>`
  : `<button class="${cls} langsw" data-setlang="fr" lang="fr" title="Passer au français">Français</button>`;
async function switchLang(l) {
  localStorage.setItem('landed.lang', l);
  setLang(l); document.documentElement.lang = lang();
  if (ME) api('PUT', '/me/lang', { lang: l }).catch(() => {});
  LIB = null; if (X) await loadLib();
  route();
}
document.addEventListener('click', e => { const b = e.target.closest('[data-setlang]'); if (b) { e.preventDefault(); switchLang(b.dataset.setlang); } });
// "Sign out instead" on the terms page.
document.addEventListener('click', async e => { if (!e.target.closest('[data-act="logout"]')) return; e.preventDefault(); try { await api('POST', '/auth/logout'); } catch (ex) { return toast(ex.message, true); } ME = null; X = null; LIST = null; LIB = null; go('#login'); });

/* ---------- utilities ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = s => document.querySelector(s);
const uid = () => crypto.randomUUID();
let ME = null;      // signed-in user, firm, rep profile, csrf
let LIST = null;    // file summaries
let X = null;       // current file
let TEAM = null;
let SEC = null;     // security alerts + IRCC watch
let LIB = null;     // firm's library of official IRCC forms
let pi = 0, sel = 0;
let filt = { cat: 'all', where: 'all', q: '' };
const flash = {};   // transient UI messages

function toast(msg, err = false) {
  document.querySelectorAll('.toast').forEach(o => o.remove());
  const el = document.createElement('div');
  el.className = 'toast' + (err ? ' err' : '');
  el.setAttribute('role', err ? 'alert' : 'status');
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), err ? 6000 : 3200);
}

async function api(method, path, body, { raw = false } = {}) {
  const opts = { method, headers: { 'x-lang': lang() }, credentials: 'same-origin' };
  if (ME?.csrf) opts.headers['x-csrf-token'] = ME.csrf;
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['content-type'] = 'application/json'; opts.body = JSON.stringify(body); }
  let r;
  try { r = await fetch('/api' + path, opts); } catch { throw new Error(t('You’re offline or the server can’t be reached. Your last changes will save when you’re back online.')); }
  if (raw && r.ok) return r;
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : {};
  // Session expired while working: go back to sign-in (only once — never loop on /me).
  if (r.status === 401 && ME && !path.startsWith('/auth') && path !== '/me') { ME = null; X = null; LIB = null; route(); throw new Error(t('Your session ended. Please sign in again.')); }
  if (r.status === 402 && data.billing && ME) { ME.billing = { ...ME.billing, access: 'readonly' }; }
  if (r.status === 403 && data.terms && ME) { ME.terms = { ...ME.terms, ok: false }; route(); }
  if (!r.ok) throw Object.assign(new Error(data.error || t('Request failed ({n})', { n: r.status })), { status: r.status });
  return data;
}
const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };

/* ---------- saving ---------- */
let saveTimer = null, saving = false, editSeq = 0, savedSeq = 0;
const SERVER_ONLY = ['version', 'rs', 'documents', 'log', 'exported', 'exportedAt', 'rep', 'ownerId', 'updatedAt'];
const readOnly = () => ME?.billing?.enabled && ME.billing.access === 'readonly';
function changed() { if (readOnly()) return; editSeq++; clearTimeout(saveTimer); saveTimer = setTimeout(flush, 500); setSaving(t('Saving…')); }
function setSaving(s) { const el = $('#saving'); if (el) el.textContent = s; }
async function flush() {
  if (!X || saving) return;
  if (savedSeq === editSeq) return;
  saving = true;
  const seq = editSeq;
  const body = {
    version: X.version,
    data: { app: X.app, fee: X.fee, sched: X.sched, disb: X.disb, docs: X.docs, lang: X.lang, disc: X.disc, stage: X.stage, transfer: X.transfer },
    people: X.people.map(p => ({ id: p.id, role: p.role, rel: p.rel || '', c: p.c, travel: p.travel })),
  };
  try {
    const fresh = await api('PUT', `/files/${X.id}`, body);
    savedSeq = seq;
    adopt(fresh, seq === editSeq);
    setSaving(t('Saved'));
  } catch (e) {
    setSaving(t('Not saved'));
    toast(e.message, true);
    if (e.status === 409) { await openFile(X.id, currentStep()); }
  } finally {
    saving = false;
    if (savedSeq !== editSeq) flush();
  }
}
/** Take the server copy. If the user kept typing, keep their local edits and only take server-owned fields. */
function adopt(fresh, full) {
  if (full || !X || X.id !== fresh.id) { X = fresh; }
  else {
    for (const k of SERVER_ONLY) X[k] = fresh[k];
    for (const p of X.people) { const f = fresh.people.find(q => q.id === p.id); if (f) p.req = f.req; }
  }
  if (full && !editing()) render();
}
/** True while the cursor is in a text field, select or text area on the page. */
const editing = () => { const a = document.activeElement; return !!a && main.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'file'; };
/** Redraw after the browser has finished moving focus (e.g. on Tab or a click into the next field). */
let renderTimer = null;
const renderSoon = () => { clearTimeout(renderTimer); renderTimer = setTimeout(render, 0); };
/** Redraw once the person has left this field. Date fields fire "change" while you are still typing the year,
 *  and redrawing then throws the cursor out of the date (03/18/1994 became 1990-09-04). */
let renderOnLeave = null, lastFocus = null, rendering = false;
const renderAfter = el => { if (document.activeElement === el || lastFocus === el) renderOnLeave = el; else renderSoon(); };
async function saveNow() { clearTimeout(saveTimer); await flush(); while (saving) await new Promise(r => setTimeout(r, 50)); }

/* ---------- routing ---------- */
// #/files/<id>/<step> | #home | #profile | #security | #team | #login | #signup | #reset=… | #invite=…
const STEPS = [['intake', 'Intake'], ['forms', 'Forms'], ['agreement', 'Agreement'], ['sign', 'Signatures'], ['review', 'Review & export']];
const currentStep = () => (location.hash.match(/^#\/files\/[^/]+\/(\w+)/) || [])[1] || 'intake';
const go = h => { if (location.hash === h) route(); else location.hash = h; };

async function loadLib() { if (!LIB) LIB = (await api('GET', '/forms/library').catch(() => ({ forms: [] }))).forms; }
async function openFile(id, step = 'intake') {
  X = await api('GET', `/files/${id}`);
  await loadLib();
  editSeq = savedSeq = 0;
  pi = Math.min(pi, X.people.length - 1);
  if (location.hash !== `#/files/${id}/${step}`) location.hash = `#/files/${id}/${step}`; else render();
}

async function route() {
  const h = location.hash;
  const m = h.match(/^#(reset|invite)=([\w-]+)/);
  if (!ME) {
    try { ME = await api('GET', '/me'); } catch { ME = null; }
  }
  if (h === '#terms' || h === '#privacy') return renderLegal(h.slice(1));
  if (!ME) return renderAuth(m ? m[1] : h === '#signup' ? 'signup' : h === '#forgot' ? 'forgot' : 'login', m?.[2]);
  if (m) { history.replaceState(null, '', '#home'); }
  if (ME.terms && !ME.terms.ok) return renderTermsGate();
  const fm = h.match(/^#\/files\/([0-9a-f-]{36})\/(\w+)/);
  if (fm) {
    if (!X || X.id !== fm[1]) { try { await saveNow(); X = await api('GET', `/files/${fm[1]}`); pi = 0; editSeq = savedSeq = 0; } catch (e) { toast(e.message, true); return go('#home'); } }
    return render();
  }
  if (X) { await saveNow(); X = null; }
  if (['#profile', '#security', '#team', '#billing'].includes(h)) {
    if (h === '#team') TEAM = await api('GET', '/team').catch(() => null);
    if (h === '#billing') BILL = await api('GET', '/billing').catch(() => null);
    if (h === '#security') {
      const [ev, w] = await Promise.all([api('GET', '/security/events').catch(() => ({ events: [] })), ME.user.role === 'owner' ? api('GET', '/security/watch').catch(() => null) : null]);
      SEC = { events: ev.events, watch: w };
    }
    return render();
  }
  LIST = await api('GET', '/files').catch(e => { toast(e.message, true); return []; });
  render();
}
addEventListener('hashchange', guard(route));
addEventListener('beforeunload', e => { if (editSeq !== savedSeq) { flush(); e.preventDefault(); } });

/* ---------- auth screens ---------- */
let authInfo = null;
async function renderAuth(mode, token) {
  $('#band').className = 'band home';
  $('#band').innerHTML = `<div class="top"><span class="brand">${t('LANDED · IRCC form studio')}</span><span class="row">${langSwitch()}</span></div>`;
  const pw = (id, l, ac) => `<label>${l}<input id="${id}" type="password" autocomplete="${ac}" required></label>`;
  const agree = `<label class="chk agree"><input type="checkbox" id="agree" required> <span>${t('I have read and agree to the <a href="#terms" target="_blank" rel="noopener">Terms of Service</a> and the <a href="#privacy" target="_blank" rel="noopener">Privacy Policy</a>.')}</span></label>`;
  let body = '';
  if (mode === 'login') body = `<h1>${t('Sign in')}</h1><p class="mute">${t('Your firm’s secure workspace for IRCC applications.')}</p>
    <form id="fLogin"><label>${t('Email')}<input id="email" type="email" autocomplete="username" required></label>${pw('password', t('Password'), 'current-password')}<p class="formerr" id="err"></p><button class="pri">${t('Sign in')}</button></form>
    <div class="links"><a href="#forgot">${t('Forgot password?')}</a><a href="#signup">${t('Create a firm account')}</a></div>`;
  if (mode === 'totp') body = `<h1>${t('2-step verification')}</h1><p class="mute">${t('Enter the 6-digit code from your authenticator app.')}</p>
    <form id="fTotp"><label>${t('Code')}<input id="code" inputmode="numeric" autocomplete="one-time-code" pattern="\\d{6}" maxlength="6" required></label><p class="formerr" id="err"></p><button class="pri">${t('Verify')}</button></form>`;
  if (mode === 'signup') body = `<h1>${t('Create your firm')}</h1><p class="mute">${t('You’ll be the firm owner and can invite your team.')}</p>
    <form id="fSignup"><label>${t('Firm name')}<input id="firmName" required></label><label>${t('Your full name')}<input id="name" autocomplete="name" required></label><label>${t('Email')}<input id="email" type="email" autocomplete="username" required></label>${pw('password', t('Password (12+ characters)'), 'new-password')}${agree}<p class="formerr" id="err"></p><button class="pri">${t('Create account')}</button></form>
    <div class="links"><a href="#login">${t('I already have an account')}</a></div>`;
  if (mode === 'forgot') body = `<h1>${t('Reset password')}</h1><p class="mute">${t('We’ll email you a link to choose a new password.')}</p>
    <form id="fForgot"><label>${t('Email')}<input id="email" type="email" autocomplete="username" required></label><p class="formerr" id="err"></p><button class="pri">${t('Send reset link')}</button></form><div class="links"><a href="#login">${t('Back to sign in')}</a></div>`;
  if (mode === 'reset') body = `<h1>${t('Choose a new password')}</h1><form id="fReset" data-token="${esc(token)}">${pw('password', t('New password (12+ characters)'), 'new-password')}<p class="formerr" id="err"></p><button class="pri">${t('Save password')}</button></form>`;
  if (mode === 'invite') {
    try { authInfo = await api('GET', `/auth/invite/${token}`); } catch (e) { authInfo = { error: e.message }; }
    body = authInfo.error ? `<h1>${t('Invitation')}</h1><p>${esc(authInfo.error)}</p><div class="links"><a href="#login">${t('Sign in')}</a></div>`
      : `<h1>${t('Join {firm}', { firm: esc(authInfo.firm) })}</h1><p class="mute">${t('Create your account for {email}.', { email: esc(authInfo.email) })}</p><form id="fInvite" data-token="${esc(token)}"><label>${t('Your full name')}<input id="name" autocomplete="name" required></label>${pw('password', t('Password (12+ characters)'), 'new-password')}${agree}<p class="formerr" id="err"></p><button class="pri">${t('Create account')}</button></form>`;
  }
  $('#main').innerHTML = `<div class="auth view"><div class="panel">${body}</div><p class="sample" style="text-align:center">${t('Client information is encrypted at rest and every action is recorded in an audit trail.')}</p>${legalLinks()}</div>`;
  ($('#main input') || {}).focus?.();
}
const val = id => $('#' + id)?.value.trim() || '';

/* ---------- Terms of Service and Privacy Policy ---------- */
const legalLinks = () => `<p class="legal-links"><a href="#terms">${t('Terms of Service')}</a> · <a href="#privacy">${t('Privacy Policy')}</a></p>`;
/** Just enough Markdown for the legal texts: headings, lists, quotes, bold. Escaped first. */
function md(text) {
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const out = []; let para = [], list = [];
  const flush = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`);
    if (list.length) out.push(`<ul>${list.map(l => `<li>${inline(l)}</li>`).join('')}</ul>`);
    para = []; list = [];
  };
  for (const line of text.split('\n')) {
    if (!line.trim()) flush();
    else if (line.startsWith('## ')) { flush(); out.push(`<h2>${inline(line.slice(3))}</h2>`); }
    else if (line.startsWith('> ')) { flush(); out.push(`<div class="notice">${inline(line.slice(2))}</div>`); }
    else if (line.startsWith('- ')) { if (para.length) flush(); list.push(line.slice(2)); }
    else { if (list.length) flush(); para.push(line); }
  }
  flush();
  return out.join('');
}
async function renderLegal(doc) {
  $('#band').className = 'band home';
  $('#band').innerHTML = `<div class="top"><span class="brand">${t('LANDED · IRCC form studio')}</span><span class="row">${langSwitch()}</span></div>`;
  let d;
  try { d = await api('GET', `/legal/${doc}`); } catch (e) { d = { title: t('Unavailable'), body: e.message, version: '' }; }
  const back = ME ? '#home' : (history.length > 1 ? 'javascript:history.back()' : '#login');
  $('#main').innerHTML = `<div class="view legal"><div class="panel"><h1>${esc(d.title)}</h1><p class="mute">${t('Version {v}', { v: esc(d.version) })}</p>${md(d.body)}<div class="actions"><a class="btn" href="${back}">${t('Back')}</a></div></div>${legalLinks()}</div>`;
  scrollTo(0, 0);
}
function renderTermsGate() {
  $('#band').className = 'band home';
  $('#band').innerHTML = `<div class="top"><span class="brand">${t('LANDED · IRCC form studio')}</span><span class="row">${langSwitch()}</span></div>`;
  const first = !ME.terms.accepted;
  $('#main').innerHTML = `<div class="auth view"><div class="panel"><h1>${first ? t('Before you continue') : t('We’ve updated our terms')}</h1>
    <p>${first ? t('Please read and accept the Terms of Service and Privacy Policy to use Landed.') : t('The Terms of Service or Privacy Policy changed since you last accepted them. Please review them to keep using Landed.')}</p>
    <p><a href="#terms" target="_blank" rel="noopener">${t('Read the Terms of Service')}</a><br><a href="#privacy" target="_blank" rel="noopener">${t('Read the Privacy Policy')}</a></p>
    <form id="fTerms"><label class="chk agree"><input type="checkbox" id="agree" required> <span>${t('I have read and agree to the Terms of Service and the Privacy Policy.')}</span></label><p class="formerr" id="err"></p><button class="pri">${t('Accept and continue')}</button></form>
    <div class="links"><a href="#" data-act="logout">${t('Sign out instead')}</a></div></div></div>`;
}
document.addEventListener('submit', async e => {
  const f = e.target; if (!f.id?.startsWith('f')) return;
  e.preventDefault();
  const err = $('#err'), btn = f.querySelector('button.pri');
  if (err) err.textContent = '';
  if (btn) btn.disabled = true;
  try {
    if (f.id === 'fLogin') { const r = await api('POST', '/auth/login', { email: val('email'), password: $('#password').value }); if (r.totpRequired) return renderAuth('totp'); ME = r; go('#home'); }
    if (f.id === 'fTotp') { ME = await api('POST', '/auth/totp', { code: val('code') }); go('#home'); }
    if (f.id === 'fSignup') { ME = await api('POST', '/auth/signup', { firmName: val('firmName'), name: val('name'), email: val('email'), password: $('#password').value, acceptTerms: $('#agree').checked }); go('#profile'); toast(t('Welcome to Landed. Start with your practitioner profile.')); }
    if (f.id === 'fForgot') { await api('POST', '/auth/forgot', { email: val('email') }); $('#main .panel').innerHTML = `<h1>${t('Check your email')}</h1><p>${t('If an account exists for that address, a reset link is on its way. It expires in 1 hour.')}</p><div class="links"><a href="#login">${t('Back to sign in')}</a></div>`; }
    if (f.id === 'fReset') { await api('POST', '/auth/reset', { token: f.dataset.token, password: $('#password').value }); toast(t('Password saved. Sign in with your new password.')); history.replaceState(null, '', '#login'); renderAuth('login'); }
    if (f.id === 'fInvite') { ME = await api('POST', '/auth/accept-invite', { token: f.dataset.token, name: val('name'), password: $('#password').value, acceptTerms: $('#agree').checked }); history.replaceState(null, '', '#profile'); route(); }
    if (f.id === 'fTerms') { ME = await api('POST', '/me/accept-terms'); toast(t('Thank you. You’re all set.')); route(); }
    if (f.id === 'fPw') { await api('POST', '/me/password', { current: $('#pwCur').value, password: $('#pwNew').value }); toast(t('Password changed. Other devices were signed out.')); f.reset(); }
    if (f.id === 'fTotpOn') { ME = await api('POST', '/me/totp/enable', { code: val('totpCode') }); flash.totp = null; toast(t('2-step verification is on.')); render(); }
    if (f.id === 'fClose') { if (!confirm(t('Close your firm’s Landed account now? Everyone will be signed out.'))) return; await api('POST', '/firm/close', { password: $('#closePw').value, confirm: $('#closeConfirm').value }); ME = null; X = null; toast(t('Your account is closed. A confirmation email is on its way.')); return go('#login'); }
    if (f.id === 'fTotpOff') { ME = await api('POST', '/me/totp/disable', { password: $('#totpPw').value }); toast(t('2-step verification is off.')); render(); }
    if (f.id === 'fInviteTeam') { const r = await api('POST', '/team/invite', { email: val('invEmail') }); flash.invite = r.devLink || null; TEAM = await api('GET', '/team'); toast(t('Invitation sent.'));
 render(); }
  } catch (ex) {
    if (err) err.textContent = ex.message; else toast(ex.message, true);
  } finally { if (btn) btn.disabled = false; }
});

/* ---------- billing ---------- */
let BILL = null;
const daysLeft = d => Math.max(0, Math.ceil((new Date(d) - Date.now()) / 86400_000));
/** A strip above every page: trial days left, or read-only once the trial or subscription has ended. */
function billingBanner(v) {
  const b = ME.billing;
  if (!b?.enabled || v === 'billing') return '';
  const go2 = ME.user.role === 'owner' ? `<a class="btn pri" href="#billing">${t('Choose a plan')}</a>` : `<span class="mute">${t('Ask your firm owner to subscribe.')}</span>`;
  if (b.access === 'readonly') return `<div class="notice bad billing-strip"><div><b>${t('Landed is read-only for your firm.')}</b> ${b.reason === 'trial_over' ? t('Your free trial has ended.') : t('Your subscription isn’t active.')} ${t('You can still open and export every file; nothing has been deleted.')}</div>${go2}</div>`;
  if (b.reason === 'trial' && b.trialEndsAt && daysLeft(b.trialEndsAt) <= 7) { const n = daysLeft(b.trialEndsAt); return `<div class="notice billing-strip"><div><b>${n === 1 ? t('1 day left in your free trial.') : t('{n} days left in your free trial.', { n })}</b> ${t('Subscribe to keep working without interruption.')}</div>${go2}</div>`; }
  return '';
}
const fmtDate = d => fmtD(d);
function vBilling() {
  const b = BILL;
  if (!b) return `<div class="panel"><p>${t('Billing information couldn’t be loaded. Try again in a minute.')}</p></div>`;
  if (!b.enabled) return `<div class="panel"><h2>${t('Billing is off')}</h2><p>${t('This server doesn’t charge for Landed, so every feature is available.')}</p></div>`;
  const st = { active: ['ok', t('Active')], trialing: ['ok', t('Trial')], past_due: ['warn', t('Payment failed — Paddle will retry')], paused: ['warn', t('Paused')], canceled: ['warn', t('Cancelled')], none: ['', t('No subscription')] }[b.status] || ['', b.status];
  let h = `<div class="panel"><div class="row sp"><h2>${t('Your subscription')}</h2><span class="tag ${st[0]}">${esc(st[1])}</span></div>`;
  if (b.status === 'none' || (b.status === 'canceled' && b.access === 'readonly')) h += b.access === 'full' ? `<p>${t('Your free trial ends on <b>{date}</b> ({n} days left). Subscribe any time — you won’t lose any work.', { date: fmtDate(b.trialEndsAt), n: daysLeft(b.trialEndsAt) })}</p>` : `<p>${t('<b>Landed is read-only for your firm.</b> You can open and export every file. Subscribe to add and change files again.')}</p>`;
  else h += `<p>${b.plan === 'yearly' ? t('Yearly plan.') : t('Monthly plan.')} ${b.cancelAt ? t('Ends on <b>{date}</b>.', { date: fmtDate(b.cancelAt) }) : b.renewsAt ? t('Renews on <b>{date}</b>.', { date: fmtDate(b.renewsAt) }) : ''}</p>`;
  if (!b.owner) return h + `<p class="mute">${t('Only the firm owner can change the subscription.')}</p></div>`;
  const subscribed = ['active', 'trialing', 'past_due', 'paused'].includes(b.status) || (b.status === 'canceled' && b.access === 'full');
  if (subscribed) h += b.canManage ? `<div class="actions"><button class="pri" data-billportal="1">${t('Manage subscription')}</button></div><p class="mute">${t('Update your card, switch between monthly and yearly, download invoices or cancel — on Paddle’s secure page.')}</p>` : `<p class="mute">${t('To change or cancel, use the link in your Paddle receipt email.')}</p>`;
  else if (!b.configured) h += `<div class="notice">${t('Subscriptions aren’t set up on this server yet. The administrator needs to add the Paddle keys (see SETUP.md).')}</div>`;
  else {
    const seatTxt = b.seats > 1 ? t('Your firm has {n} consultants, so the price is multiplied by {n}.', { n: b.seats }) : t('Priced per consultant. Add teammates any time; they’re added to your bill automatically.');
    const pr = PRICES || {};
    const yearly = b.prices.yearly ? `<div class="plan best"><span class="tag ok">${t('Best value')}</span><h3>${t('Yearly')}</h3>${pr.yearly ? `<p class="price">${esc(pr.yearly)} <span class="mute">${t('per consultant / year')}</span></p>` : ''}<p class="mute">${pr.save ? t('Save {pct}% compared with paying monthly.', { pct: pr.save }) : t('Pay for 10 months, get 12.')}</p><button class="pri" data-checkout="yearly">${t('Subscribe yearly')}</button></div>` : '';
    const monthly = `<div class="plan"><h3>${t('Monthly')}</h3>${pr.monthly ? `<p class="price">${esc(pr.monthly)} <span class="mute">${t('per consultant / month')}</span></p>` : ''}<p class="mute">${t('Billed every month. Cancel any time.')}</p><button data-checkout="monthly">${t('Subscribe monthly')}</button></div>`;
    h += `<div class="plans">${yearly}${monthly}</div><p class="mute">${esc(seatTxt)} ${t('Prices, taxes and the total are shown in the secure checkout before you pay. Payments are processed by Paddle, our reseller and merchant of record.')}</p>`;
    if (!PRICES) loadPrices(b);
  }
  return h + `</div><div class="panel"><h2>${t('Questions')}</h2><p class="mute">${t('Your clients’ data stays yours whatever happens to the subscription: a firm without an active subscription can always open and export its files.')}</p></div>`;
}
let paddleReady = null;
function loadPaddle(b) {
  return paddleReady ||= new Promise((ok, no) => {
    const sc = document.createElement('script');
    sc.src = 'https://cdn.paddle.com/paddle/v2/paddle.js';
    sc.onload = () => {
      if (b.env !== 'production') window.Paddle.Environment.set('sandbox');
      window.Paddle.Initialize({ token: b.clientToken, eventCallback: ev => { if (ev.name === 'checkout.completed') checkoutDone(); } });
      ok(window.Paddle);
    };
    sc.onerror = () => { paddleReady = null; no(new Error(t('The secure checkout couldn’t load. Check your connection and try again.'))); };
    document.head.append(sc);
  });
}
/** Show real prices (in the visitor's currency, from Paddle) on the plan cards. Without them the cards still work. */
let PRICES = null;
async function loadPrices(b) {
  PRICES = {};
  try {
    const P = await loadPaddle(b);
    const items = [b.prices.monthly, b.prices.yearly].filter(Boolean).map(priceId => ({ priceId, quantity: 1 }));
    const r = await P.PricePreview({ items });
    const li = r?.data?.details?.lineItems || [];
    const by = id => li.find(l => l.price?.id === id);
    const m = by(b.prices.monthly), y = by(b.prices.yearly);
    PRICES = { monthly: m?.formattedTotals?.subtotal, yearly: y?.formattedTotals?.subtotal };
    const mv = +m?.totals?.subtotal, yv = +y?.totals?.subtotal;
    if (mv > 0 && yv > 0 && yv < mv * 12) PRICES.save = Math.round((1 - yv / (mv * 12)) * 100);
    if (location.hash === '#billing') render();
  } catch { /* prices stay hidden; checkout shows them */ }
}
async function openCheckout(plan) {
  const b = BILL; setSaving(t('Opening secure checkout…'));
  try {
    const P = await loadPaddle(b);
    P.Checkout.open({ items: [{ priceId: b.prices[plan], quantity: b.seats || 1 }], customer: { email: b.email }, customData: { firm_id: b.firmId }, settings: { displayMode: 'overlay', locale: lang() } });
  } finally { setSaving(''); }
}
async function checkoutDone() {
  api('POST', '/billing/checkout-done').catch(() => {});
  toast(t('Thank you! Your subscription is being activated…'));

  for (let i = 0; i < 10; i++) { // the webhook usually arrives within seconds
    await new Promise(r => setTimeout(r, 2000));
    BILL = await api('GET', '/billing').catch(() => BILL);
    if (BILL?.access === 'full' && BILL.status !== 'none') break;
  }
  ME = await api('GET', '/me'); render();
}

/* ---------- header ---------- */
function band(v) {
  const top = `<div class="top"><a class="brand" href="#home">${t('LANDED · IRCC form studio')}</a><span class="row"><span class="saving" id="saving" aria-live="polite"></span><a href="#home">${t('All files')}</a><a href="#profile">${esc(ME.rep.name || t('Your profile'))}</a><a href="#security">${t('Security')}</a>${ME.user.role === 'owner' ? `<a href="#team">${t('Team')}</a>` : ''}${ME.billing?.enabled ? `<a href="#billing">${t('Billing')}</a>` : ''}${langSwitch()}<button class="linkbtn" id="logout" style="color:#fff">${t('Sign out')}</button></span></div>`;
  const b = $('#band');
  if (X) {
    const ct = CT[X.type];
    b.className = 'band';
    b.innerHTML = `${top}<h1>${esc(X.people.map(pname).slice(0, 3).join(' · '))}</h1><p class="sub">${esc(ct.n)} · ${whereTxt(X.where)} · ${X.people.length > 1 ? t('{n} people', { n: X.people.length }) : t('1 person')}</p><nav class="rail">${STEPS.map(([k, l], i) => `<a href="#/files/${X.id}/${k}" class="${k === v ? 'on' : ''} ${done(k) ? 'done' : ''}" ${k === v ? 'aria-current="page"' : ''}><b>${done(k) ? '✓' : i + 1}</b>${t(l)}</a>`).join('')}</nav>`;
  } else {
    b.className = 'band home';
    const title = { profile: t('Practitioner profile'), security: t('Security'), team: t('Team'), billing: t('Billing') }[v] || t('What are we applying for?');
    b.innerHTML = `${top}<h1>${title}</h1>${v === 'home' ? `<p class="sub">${t('{n} application types across visit, study, work, permanent residence, family sponsorship, humanitarian, refugee and citizenship.', { n: C.length })}</p>` : ''}`;
  }
}
function done(k) {
  const x = X;
  return { intake: x.people.every(p => ID.every(q => pv(p, q))), forms: x.people.every(p => formsFor(x, p).every(fm => !missing(p, fm.req).length)), agreement: !!x.fee, sign: x.people.filter(adult).every(p => p.req?.status === 'signed'), review: !!x.exported }[k];
}

/* ---------- home ---------- */
/* ---------- install as an app (Add to Home Screen) ---------- */
let installPrompt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; if (ME && !X && ['', '#home'].includes(location.hash)) render(); });
addEventListener('appinstalled', () => { installPrompt = null; localStorage.setItem('landed-install-dismissed', '1'); toast(t('Landed is installed. Open it from your home screen.')); });
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function installTip() {
  if (standalone() || localStorage.getItem('landed-install-dismissed')) return '';
  const close = `<button class="linkbtn" id="installNo">${t('Not now')}</button>`;
  if (installPrompt) return `<div class="panel installtip"><span>${t('<b>Install Landed as an app</b> — open it from your home screen or dock, full screen, like any other app.')}</span><span class="row"><button class="pri" id="installYes">${t('Install')}</button>${close}</span></div>`;
  if (isIOS()) return `<div class="panel installtip"><span>${t('<b>Add Landed to your home screen:</b> tap the Share button <span aria-hidden="true">⬆︎</span> in Safari, then <b>Add to Home Screen</b>.')}</span>${close}</div>`;
  return '';
}
const offlineBar = () => { document.querySelector('.offline')?.remove(); if (!navigator.onLine) { const d = document.createElement('div'); d.className = 'offline'; d.setAttribute('role', 'status'); d.textContent = t('You’re offline. Changes will save when the connection is back.'); document.body.appendChild(d); } };
addEventListener('offline', offlineBar);
addEventListener('online', () => { offlineBar(); flush(); });
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

function vHome() {
  const fold = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), q = fold(filt.q);
  const list = C.filter(tp => (filt.cat === 'all' || tp.cat === filt.cat) && (filt.where === 'all' || tp.w === 'both' || tp.w === filt.where) && fold([tp.n, tp.d, ...tp.forms.map(x => x.code)].join(' ')).includes(q));
  const files = LIST || [];
  const repWarn = repMissing(ME.rep).length || !ME.hasSignature;
  const rm = repMissing(ME.rep).length, setupMsg = rm && !ME.hasSignature ? t('complete your practitioner profile and save your signature before sending documents.') : rm ? t('complete your practitioner profile before sending documents.') : t('save your signature before sending documents.');
  return `${repWarn ? `<div class="panel notice"><b>${t('Finish your setup:')}</b> ${setupMsg} <a href="#profile">${t('Open profile')}</a></div>` : ''}
${ME.features.demo ? `<div class="panel notice">${t('<b>Demo server.</b> For trying Landed only: don’t enter real client information. Data may be wiped at any time.')}</div>` : ''}${installTip()}${!ME.features.email ? `<div class="panel notice">${t('<b>Email is not set up on this server yet.</b> Signing links are shown on screen instead of emailed. See docs/SETUP.md → Email.')}</div>` : ''}
${!files.length ? `<div class="panel welcome"><h2>${t('Start here')}</h2><p>${t('Open the sample file to walk through a complete application: a spousal sponsorship with two fictional people. You’ll see intake, forms, the service agreement, client signing and the final package. Nothing is sent to anyone.')}</p><button class="pri" data-sample="1">${t('Open the sample file →')}</button></div>` : ''}
${files.length ? `<div class="panel"><div class="row sp"><h2>${t('Client files')}</h2><span class="mute">${files.length > 1 ? t('{n} files', { n: files.length }) : t('1 file')}</span></div><table class="stack files"><thead><tr><th>${t('Client')}</th><th>${t('Application')}</th><th>${t('Status')}</th><th></th></tr></thead><tbody>${files.map(x => `<tr><td><b>${esc(x.client || t('New client'))}</b>${x.sponsor != null ? `<br><span class="mute">${t('Sponsor: {name}', { name: esc(x.sponsor || '—') })}</span>` : ''}</td><td>${esc(CT[x.type].n)} · ${whereTxt(x.where)}</td><td>${esc(t(x.status))}</td><td><button data-open="${x.id}">${t('Open')}</button> <button data-del="${x.id}" aria-label="${t('Delete file')}">${t('Delete')}</button></td></tr>`).join('')}</tbody></table></div>` : ''}
<div class="panel"><div class="row sp"><h2>${t('Start a new application')}</h2>${files.length ? `<button id="sample">${t('Open a sample file')}</button>` : ''}</div>
<input id="q" type="search" placeholder="${t('Search: spousal, PGWP, IMM 5710…')}" value="${esc(filt.q)}" aria-label="${t('Search applications')}" style="margin:8px 0 12px">
<div class="chips" role="group" aria-label="${t('Category')}">${[['all', t('All')]].concat(Object.entries(CATS)).map(([k, l]) => `<button class="chip ${filt.cat === k ? 'on' : ''}" data-cat="${k}">${l}</button>`).join('')}</div>
<div class="chips" role="group" aria-label="${t('Where')}" style="margin-top:8px">${[['all', 'Inside or outside'], ['in', 'Inside Canada (inland)'], ['out', 'Outside Canada (outland)']].map(([k, l]) => `<button class="chip ${filt.where === k ? 'on' : ''}" data-where="${k}">${t(l)}</button>`).join('')}</div></div>
<div class="cards">${list.map(tp => `<div class="card"><span class="cat">${CATS[tp.cat]}</span><h3>${esc(tp.n)}</h3><p class="mute">${esc(tp.d)}</p><p class="mute">${[...new Set(tp.forms.map(x => x.code))].map(c => esc(formCodeLabel(c))).join(' · ')}</p><div class="row">${(tp.w === 'both' ? ['in', 'out'] : [tp.w]).filter(w => filt.where === 'all' || filt.where === w).map(w => `<button class="${tp.w === 'both' ? '' : 'pri'}" data-new="${tp.id}" data-w="${w}">${tp.w === 'both' ? (w === 'in' ? t('Inside Canada') : t('Outside Canada')) : t('Start · {where}', { where: whereTxt(w) })}</button>`).join('')}</div></div>`).join('') || `<p class="mute">${t('No application matches.')}</p>`}</div>
<p class="sample" style="margin-top:14px">${t('Form numbers and submission channels change. Check current IRCC instructions for each file.')}</p>`;

}

/* ---------- intake ---------- */
const fieldHTML = (sc, k, l, ty, c) => {
  const miss = c?.miss && !c.v, K = KIND[k] || {}, v = c?.v || '', id = `${sc}-${k}`, prob = fieldProblem(k, v);
  const attrs = `id="${id}" data-${sc}="${k}"${prob ? ` aria-invalid="true" aria-describedby="${id}-err"` : ''}`;
  let control;
  if (K.select) control = `<select ${attrs}><option value="">${t('Choose…')}</option>${K.select.map(([val, lab]) => `<option value="${esc(val)}" ${val === v ? 'selected' : ''}>${esc(lab)}</option>`).join('')}${v && !K.select.some(o => o[0] === v) ? `<option value="${esc(v)}" selected>${t('{v} (not an option)', { v: esc(v) })}</option>` : ''}</select>`;
  else if (K.country) control = `<input ${attrs} value="${esc(countryLabel(v))}" data-combo="country" role="combobox" aria-autocomplete="list" aria-expanded="false" autocomplete="off" placeholder="${t('Start typing a country')}">`;
  else if (K.city) control = `<input ${attrs} value="${esc(v)}" data-combo="city" data-in="${K.city}" role="combobox" aria-autocomplete="list" aria-expanded="false" autocomplete="off" placeholder="${t('Start typing — or type any town or village')}">`;
  else control = `<input ${attrs} type="${ty || 'text'}" value="${esc(v)}"${K.mode ? ` inputmode="${K.mode}"` : ''}${K.max ? ` maxlength="${K.max}"` : ''}${'min' in K ? ` min="${K.min}"` : ''}${'maxv' in K ? ` max="${K.maxv}"` : ''}${K.ph ? ` placeholder="${esc(K.ph)}"` : ''}${K.upper ? ' autocapitalize="characters"' : ''}${ty === 'number' ? ' step="any"' : ''}>`;
  return `<div class="field ${miss ? 'miss' : prob ? 'bad' : c && !c.ok ? 'ai' : ''}"><div class="fhead"><label for="${id}">${esc(l)}</label>${miss ? `<span class="tag bad">${t('couldn’t read')}</span>` : c && c.src !== 'typed' ? `<span class="tag ${c.ok ? 'ok' : 'ai'}">${c.ok ? t('verified') : t('AI')}</span>` : ''}</div>${control}${miss ? `<span class="hint">${t('Couldn’t read this from {src}. Type it in from the original.', { src: esc(c.src) })}</span>` : prob ? `<span class="hint err" id="${id}-err">${esc(prob)}</span>` : c && !c.ok ? `<button class="linkbtn" data-vf="${sc}:${k}" style="margin-top:4px">${t('Matches the document — verify')}</button>` : ''}</div>`;
};

/** Step one of every file: who the client is, and the document checklist they get by email (and text). */
function checklistPanel() {
  const x = X, c = contact(x), ci = x.people.indexOf(c), cl = x.checklist, items = buildChecklist(x.type, lang() === 'fr' ? 'Français' : 'English');
  const chosen = flash.clLang || cl?.lang || (CHECKLIST_LANGS.includes(x.lang) ? x.lang : 'English');
  const fromClient = (x.documents || []).filter(d => d.source === 'client');
  const ready = pv(c, 'email') && (pv(c, 'given') || pv(c, 'family'));
  const inp = (k, l, ty = 'text', ac = '') => `<label>${t(l)}<input type="${ty}" data-cp="${k}" data-cpi="${ci}" value="${esc(pv(c, k) || '')}" autocomplete="${ac}" ${ty === 'email' ? 'inputmode="email" autocapitalize="off"' : ty === 'tel' ? 'inputmode="tel"' : ''}></label>`;
  const status = cl ? `<p class="cl-status"><span class="tag ${cl.expired ? 'warn' : 'ok'}">${cl.expired ? t('Link expired') : t('Sent')}</span> ${t('Checklist sent {date} in {lang}.', { date: fmtD(cl.sentAt), lang: esc(cl.lang) })}${cl.sms === 'sent' ? ' ' + t('Text message sent too.') : cl.sms === 'failed' || cl.sms === 'bad_number' ? ' ' + t('The text message could not be sent — check the phone number.') : ''} ${cl.viewedAt ? t('The client opened it {date}.', { date: fmtD(cl.viewedAt) }) : t('Not opened yet.')}${cl.uploads ? ' ' + t('{n} files received.', { n: cl.uploads }) : ''}</p>` : '';
  const answers = cl && Object.keys(cl.answers || {}).length ? `<details class="pd" open><summary>${t('Client’s answers')}</summary>${items.info.filter(i => cl.answers[i.key]).map(i => `<p><b>${esc(i.title)}</b><br><span class="pre">${esc(cl.answers[i.key])}</span></p>`).join('')}</details>` : '';
  return `<div class="panel" id="clPanel"><h2>${t('1. Client details and document checklist')}</h2>
<p class="mute">${t('Add the client’s name, email and phone. Landed builds the list of documents IRCC asks for in a {app}, in plain words, and emails it in the language you choose. The client sends each document from their phone with a secure link, or replies to the email — it goes to your inbox.', { app: esc(CT[x.type].n) })}</p>
<div class="grid">${inp('given', 'Given name(s)', 'text', 'off')}${inp('family', 'Family name', 'text', 'off')}${inp('email', 'Email', 'email', 'off')}${inp('phone', 'Phone (for a text message)', 'tel', 'off')}</div>
<details class="pd"><summary>${t('What the client will be asked for ({n} documents, {q} questions)', { n: items.docs.length, q: items.info.length })}</summary><ol class="cl-preview">${items.docs.map(i => `<li>${esc(i.title)}<span class="mute">${esc(i.how)}</span></li>`).join('')}</ol>${items.info.length ? `<p><b>${t('Questions (things no document shows)')}</b></p><ol class="cl-preview">${items.info.map(i => `<li>${esc(i.title)}<span class="mute">${esc(i.how)}</span></li>`).join('')}</ol>` : ''}</details>
<div class="row" style="margin-top:12px;align-items:flex-end;flex-wrap:wrap"><label style="flex:1;min-width:180px">${t('Client’s language')}<select id="clLang">${CHECKLIST_LANGS.map(l => `<option ${l === chosen ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
<button class="pri" id="sendCl" ${ready ? '' : 'disabled'}>${cl ? t('Send checklist again') : t('Send checklist')}</button></div>
${ready ? '' : `<p class="mute">${t('Add a name and an email to send the checklist.')}</p>`}
${status}${flash.clLink ? `<div class="dev">${t('<b>Email isn’t set up on this server</b>, so here is the checklist link to open or share yourself:')}<br><a href="${esc(flash.clLink)}" target="_blank" rel="noopener">${esc(flash.clLink)}</a></div>` : ''}
${fromClient.length ? `<p>${t('{n} documents from the client are in the file — find them under each person below, marked “From client”.', { n: fromClient.length })}</p>` : ''}${answers}</div>`;
}

function vIntake() {
  const x = X, ct = CT[x.type], p = x.people[pi] || x.people[0], groups = [...new Set(PF.map(q => q[2]))];
  const mine = (x.documents || []).filter(d => d.personId === p.id);
  const unread = mine.filter(d => d.status !== 'read');
  const opts = (list, cur, lab = optionLabel) => list.map(o => `<option value="${esc(o)}" ${cur === o ? 'selected' : ''}>${esc(lab(o))}</option>`).join('');
  return `${checklistPanel()}<div class="ptabs">${x.people.map((q, i) => `<button class="${q === p ? 'on' : ''}" data-pi="${i}">${esc(pname(q))}<br><span style="font-size:12px;font-weight:500">${q.role === 'dep' ? esc(q.rel ? relLabel(q.rel) : t('Family member')) : ROLE[q.role]}</span></button>`).join('')}${ct.deps ? `<button id="addP">${t('+ Add family member')}</button>` : ''}</div>
${p.role === 'dep' ? `<div class="panel row sp"><label style="flex:1">${t('Relationship to principal applicant')}<select id="rel">${opts(REL, p.rel, relLabel)}</select></label><button id="rmP">${t('Remove this person')}</button></div>` : ''}
<div class="panel"><h2>${t('Documents for {name}', { name: esc(pname(p)) })}</h2><p class="mute">${t('Upload photos or scans of passports, stamps, certificates and test results (JPEG, PNG, WebP or PDF). Files are encrypted on the server.')} ${ME.features.ai ? t('Landed reads each one as soon as it’s uploaded and fills in the fields below for you to check.') : t('AI reading is turned off on this server — type the values below.')}</p>
<div class="drop"><label class="row" style="justify-content:center;gap:12px;color:inherit">${t('Type of document')} <select id="upType" style="width:auto">${opts(DOC_TYPES, undefined, docTypeLabel)}</select></label><input type="file" id="up" accept="image/jpeg,image/png,image/webp,application/pdf" multiple aria-label="${t('Upload documents')}" style="margin-top:10px"></div>
<div class="thumbs">${mine.map(d => `<div class="thumb">${d.source === 'client' ? `<span class="tag ok" title="${esc(d.item ? docLabel(d.item) : '')}">${t('From client')}</span>` : ''}${d.mime.startsWith('image/') ? `<a href="/api/files/${x.id}/docs/${d.id}" target="_blank" rel="noopener"><img data-doc="/api/files/${x.id}/docs/${d.id}" alt="${esc(docTypeLabel(d.type))}"></a>` : `<a href="/api/files/${x.id}/docs/${d.id}" target="_blank" rel="noopener" style="text-decoration:none"><div class="pdf">PDF</div></a>`}<select data-dt="${d.id}" aria-label="${t('Document type')}">${opts(DOC_TYPES, d.type, docTypeLabel)}</select><div style="margin-top:4px;overflow-wrap:anywhere">${esc(d.name)}</div><div class="row sp" style="margin-top:4px"><span class="tag ${d.status === 'read' ? 'ok' : d.status === 'retake' ? 'bad' : d.status === 'failed' ? 'warn' : ''}">${{ read: t('Read ✓'), failed: t('Couldn’t read'), reading: t('Reading…'), not_read: t('Not read yet'), retake: t('Retake photo') }[d.status] || esc(d.status)}</span><button class="linkbtn" data-ddel="${d.id}">${t('Delete')}</button></div></div>`).join('')}</div>
${mine.length && ME.features.ai ? `<div class="row" style="margin-top:12px"><button class="pri" id="extract" ${unread.length ? '' : 'disabled'}>${unread.length ? (unread.length > 1 ? t('Read {n} documents with AI', { n: unread.length }) : t('Read 1 document with AI')) : t('All documents read')}</button><span class="mute" id="exNote">${esc(flash.ex || '')}</span></div>` : ''}
${flash.qc ? `<div class="notice bad qcheck" role="alert"><b>${t('This photo may be hard to read.')}</b><ul class="issues">${flash.qc.bad.map(u => `<li>${esc(u)}</li>`).join('')}</ul><p class="mute" style="margin:6px 0 0">${t('For best results: lay the document flat, use good light, avoid glare, and fit all four corners in the picture.')}</p><div class="row"><button class="pri" id="qcRetake">${t('Choose another photo')}</button><button id="qcAnyway">${t('Upload anyway')}</button></div></div>` : ''}${flash.retake?.length ? `<div class="notice bad" role="alert" style="margin-top:12px"><b>${t('Please upload a clearer photo')}</b><ul class="issues">${flash.retake.map(u => `<li>${esc(u)}</li>`).join('')}</ul></div>` : ''}${flash.unclear?.length ? `<div class="notice" style="margin-top:12px"><b>${t('Check carefully:')}</b><ul class="issues">${flash.unclear.map(u => `<li>${esc(u)}</li>`).join('')}</ul></div>` : ''}</div>
<div class="panel"><h2>${t('{name} · personal details', { name: esc(pname(p)) })}</h2><p class="mute">${t('Everything you type saves automatically. Pink outline = read by AI, not yet verified. Typed values count as verified.')}</p>
${groups.map(g => `<h3 style="margin:16px 0 8px">${g}</h3><div class="grid">${PF.filter(q => q[2] === g).map(([k, l, , ty]) => fieldHTML('p', k, l, ty, p.c[k])).join('')}</div>`).join('')}</div>
<div class="panel"><div class="row sp"><h2>${t('Travel history')}</h2><button id="addT">${t('Add entry')}</button></div><p class="mute">${t('Filled from passport stamps; used for travel and background questions.')}</p>
${p.travel.length ? `<table class="stack"><thead><tr><th>${t('Date')}</th><th>${t('Country')}</th><th>${t('Entry / exit')}</th><th>${t('Port')}</th><th>${t('Source')}</th><th></th></tr></thead><tbody>${p.travel.map((r, i) => `<tr><td><input type="date" data-t="${i}" data-k="date" value="${esc(r.date)}" aria-label="${t('Date')}"></td><td><input data-t="${i}" data-k="country" value="${esc(countryLabel(r.country))}" aria-label="${t('Country')}" data-combo="country" role="combobox" aria-autocomplete="list" aria-expanded="false" autocomplete="off" id="t-${i}-country"></td><td><select data-t="${i}" data-k="dir" aria-label="${t('Direction')}">${opts(['entry', 'exit', 'unknown'], r.dir)}</select></td><td><input data-t="${i}" data-k="port" value="${esc(r.port)}" aria-label="${t('Port')}"></td><td>${r.ok ? `<span class="tag ok">${t('verified')}</span>` : `<button data-tok="${i}">${t('Verify')}</button>`}</td><td><button data-tdel="${i}">${t('Remove')}</button></td></tr>`).join('')}</tbody></table>` : `<p class="mute">${t('No travel entries yet.')}</p>`}</div>
${ct.app.length ? `<div class="panel"><h2>${t('Application details')}</h2><p class="mute">${t('Shared by everyone in this file.')}</p><div class="grid">${appKeysFor(x).map(k => fieldHTML('a', k, A[k][0] + (OPTIONAL_APP.includes(k) ? t(' — optional') : ''), A[k][1], x.app[k])).join('')}</div></div>` : ''}`;

}

/* ---------- forms ---------- */
function vForms() {
  const x = X, ct = CT[x.type], iss = issues(x, x.rep), appMiss = appKeysFor(x).filter(k => !OPTIONAL_APP.includes(k) && !av(x, k));
  return `<div class="panel welcome"><h2 style="margin-top:0">${t('These forms fill themselves')}</h2><p style="margin:0">${t('You don’t upload IRCC forms here. Landed works out which forms this application needs and fills them from the <a href="{href}">Intake</a>. Each bar shows how much of that form’s information is already filled in, and <b>Missing</b> lists what’s left. Fix anything under <b>Validation</b>, tick off the supporting documents as you collect them, then continue.', { href: `#/files/${x.id}/intake` })}</p>${getAllHTML(x)}</div>
<div class="cols"><div>${x.people.map(p => `<div class="panel"><h2>${esc(pname(p))}</h2><p class="mute">${p.role === 'dep' ? esc(relLabel(p.rel)) : ROLE[p.role]}${adult(p) ? '' : t(' · under 18')}</p>${formsFor(x, p).map(fm => { const m = missing(p, fm.req), pc = Math.round(100 * (fm.req.length - m.length) / fm.req.length); return `<div style="margin-top:14px"><div class="row sp"><h3>${esc(formCodeLabel(fm.code))} · ${esc(fm.t)}</h3><span class="tag ${pc === 100 ? 'ok' : 'warn'}">${pc}%</span></div><div class="meter"><i style="width:${pc}%"></i></div>${officialHTML(p, fm)}<p class="mute" style="margin:0">${fm.ch === 'portal' ? t('IRCC portal web form — the package includes a fill sheet; the applicant signs by typing their name in the portal.') : fm.ch === 'online' ? t('Online application — the package includes a fill sheet.') : t('Signed by the client through Landed’s email signing.')}${m.length ? ' ' + t('Missing: {list}.', { list: m.map(k => esc(PL[k])).join(', ') }) : ''}</p></div>`; }).join('')}</div>`).join('')}</div>
<div>${ct.irb ? stagePanel() : ''}<div class="panel"><h2>${t('Validation')}</h2>${iss.length ? `<ul class="issues">${iss.map(([c, m]) => `<li><span class="${c}">${c === 'err' ? t('Error') : t('Check')}</span> ${esc(m)}</li>`).join('')}</ul>` : `<p><span class="tag ok">${t('No issues found')}</span></p>`}${appMiss.length ? `<p class="mute">${t('Application details missing: {list}.', { list: appMiss.map(k => esc(A[k][0])).join(', ') })}</p>` : ''}<p class="mute">${t('Checks catch common mistakes. They don’t replace your review.')}</p></div>
<div class="panel"><h2>${t('Supporting documents')}</h2>${ct.docs.map(d => `<label class="check"><input type="checkbox" data-doc="${esc(d)}" ${x.docs[d] ? 'checked' : ''}><span>${esc(docLabel(d))}</span></label>`).join('')}<p class="mute" id="docCount">${t('{n} of {total} collected', { n: ct.docs.filter(d => x.docs[d]).length, total: ct.docs.length })}</p></div></div></div>`;
}
/* ---------- official IRCC forms ---------- */
const offCode = code => { const m = /^(IMM|CIT)\s?(\d{4})(?!\s*Sch)/.exec(code || ''); const c = m && `${m[1]} ${m[2]}`; return c && LIB?.some(f => f.code === c) ? c : null; };
const offKey = c => c.replace(' ', '-');
const IRCC = 'https://www.canada.ca/en/immigration-refugees-citizenship/services';
const OTHER_PAGES = {
  eTA: `${IRCC}/visit-canada/eta/apply.html`, IEC: `${IRCC}/work-canada/iec.html`, 'IRCC portal': `${IRCC}/application/account.html`,
  'CIT 0002': `${IRCC}/canadian-citizenship/become-canadian-citizen/apply.html`,
  'Basis of Claim': 'https://irb.gc.ca/en/forms/Pages/index.aspx', 'IRB counsel': 'https://irb.gc.ca/en/forms/Pages/index.aspx',
};
/** Where to get a form Landed doesn't keep as a PDF (online applications, portal, IRB forms, or a PDF IRCC isn't publishing). */
function otherFormHTML(fm) {
  const url = OTHER_PAGES[fm.code] || `${IRCC}/application/application-forms-guides.html`;
  const what = fm.ch === 'online' || fm.ch === 'portal' ? t('Apply on IRCC’s website') : OTHER_PAGES[fm.code] ? t('Get this form') : t('Find this form on IRCC’s forms page');
  return `<div class="row" style="margin:8px 0"><a class="btn" href="${esc(url)}" target="_blank" rel="noopener">${what} ↗</a></div>`;
}
function officialHTML(p, fm) {
  const c = offCode(fm.code); if (!c) return fm.agr ? '' : otherFormHTML(fm);
  const f = LIB.find(q => q.code === c), k = offKey(c), help = flash.offHelp?.[c], notes = flash.offNotes?.[p.id + c];
  let h = `<div class="official"><div class="row sp"><b>${t('Official IRCC form')}</b>${f.blank ? `<span class="tag ok">${f.blank.edition ? t('In your library · edition {ed}', { ed: esc(f.blank.edition) }) : t('In your library')}</span>` : `<span class="tag warn">${t('Not in your library yet')}</span>`}</div>`;
  if (f.blank) {
    h += `<div class="row" style="margin-top:8px">${f.fillable ? `<button class="pri" data-offfill="${k}" data-pid="${p.id}">${t('Download filled {code}', { code: esc(c) })}</button>` : `<button data-offblank="${k}">${t('Download blank {code}', { code: esc(c) })}</button>`}<button class="linkbtn" data-offget="${k}">${t('Check for a newer version')}</button></div>`;
    if (!f.fillable) h += `<p class="mute" style="margin:6px 0 0">${t('Landed can’t fill this form automatically yet. Use the answers sheet in the package and type them into the form in Adobe Reader.')}</p>`;
  } else h += `<div class="row" style="margin-top:8px"><button class="pri" data-offget="${k}">${t('Get {code} from IRCC', { code: esc(c) })}</button></div>`;
  if (help) h += `<div class="notice" style="margin-top:10px"><b>${t('IRCC’s website didn’t let Landed download it. You can get it yourself in a minute:')}</b>
<ol class="steps"><li><a class="btn" href="${esc(f.page)}" target="_blank" rel="noopener">${t('Open IRCC’s page for {code} ↗', { code: esc(c) })}</a></li>
<li>${t('On that page, click the link to the PDF form to download it. If your browser shows “Please wait…”, that’s normal — use the download button or <b>File → Save</b> to save the file.')}</li>
<li>${t('Don’t open and save it in Preview or another app first — that breaks IRCC’s form.')}</li>
<li>${t('Choose the file you saved:')} <input type="file" accept="application/pdf,.pdf" data-offup="${k}" aria-label="${t('Upload {code}', { code: esc(c) })}"></li></ol>
<p class="mute" style="margin:0">${t('You only do this once per form. Every client file in your firm then uses it, until IRCC releases a new version.')}</p></div>`;
  if (notes) h += `<div class="notice" style="margin-top:10px">${t('<b>Next:</b> open the downloaded form in <b>Adobe Acrobat Reader</b> (free — Preview on a Mac can’t open IRCC forms). Check every page against the documents, complete the parts below, then press <b>Validate</b> at the end of the form.')}<ul class="issues">${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></div>`;
  return h + '</div>';
}
/** Official forms this file needs that aren't in the firm's library yet. */
const missingOfficial = x => [...new Set(x.people.flatMap(p => formsFor(x, p).map(fm => offCode(fm.code)).filter(Boolean)))].filter(c => !LIB.find(f => f.code === c)?.blank);
const getAllHTML = x => { const m = missingOfficial(x); return m.length > 1 ? `<div class="row" style="margin-top:12px"><button class="pri" data-offgetall="1">${t('Get all {n} official forms from IRCC', { n: m.length })}</button><span class="mute">${m.map(esc).join(', ')}</span></div>` : ''; };
async function offFetchAll() {
  const list = missingOfficial(X); let got = 0, blocked = [];
  for (const [i, c] of list.entries()) {
    setSaving(t('Getting {code} from IRCC ({i} of {n})…', { code: c, i: i + 1, n: list.length }));
    try { const f = await api('POST', `/forms/library/${offKey(c)}/fetch`); LIB = LIB.map(q => (q.code === c ? f : q)); got++; }
    catch (e) { if (e.status === 409) { blocked.push(c); flash.offHelp = { ...flash.offHelp, [c]: true }; } else { toast(e.message, true); break; } }
  }
  setSaving(''); render();
  if (blocked.length) toast(blocked.length > 1 ? t('{n} added. IRCC didn’t let Landed download {codes} — follow the steps under each form to add them yourself.', { n: got, codes: blocked.join(', ') }) : t('{n} added. IRCC didn’t let Landed download {codes} — follow the steps under the form to add it yourself.', { n: got, codes: blocked.join(', ') }), !got);
  else if (got) toast(t('All {n} forms added to your library.', { n: got }));
}
async function offFetch(c) {
  setSaving(t('Getting {code} from IRCC…', { code: c }));
  try { const f = await api('POST', `/forms/library/${offKey(c)}/fetch`); LIB = LIB.map(q => (q.code === c ? f : q)); flash.offHelp = { ...flash.offHelp, [c]: false }; toast(t('{code} added to your library.', { code: c })); }
  catch (e) { if (e.status === 409) flash.offHelp = { ...flash.offHelp, [c]: true }; else toast(e.message, true); }
  setSaving(''); render();
}
async function offUpload(c, file) {
  const fd = new FormData(); fd.append('file', file);
  setSaving(t('Checking {name}…', { name: file.name }));
  try { const f = await api('POST', `/forms/library/${offKey(c)}`, fd); LIB = LIB.map(q => (q.code === c ? f : q)); flash.offHelp = { ...flash.offHelp, [c]: false }; toast(t('{code} added to your library.', { code: c })); }
  catch (e) { toast(e.message, true); }
  setSaving(''); render();
}
async function offDownload(url, fallbackName, notesKey) {
  setSaving(t('Preparing the form…'));
  try {
    const r = await fetch('/api' + url, { credentials: 'same-origin', headers: { 'x-lang': lang() } });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || t('Couldn’t prepare the form.'));
    const name = decodeURIComponent((r.headers.get('content-disposition') || '').match(/filename="([^"]+)"/)?.[1] || fallbackName);
    const notes = decodeURIComponent(r.headers.get('x-landed-notes') || '');
    const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    if (notesKey) flash.offNotes = { ...flash.offNotes, [notesKey]: notes ? notes.split('\n') : [] };
    setSaving(t('Downloaded')); render();

  } catch (e) { setSaving(''); toast(e.message, true); }
}

function stagePanel() {
  const x = X, ok = IRBOK(x.rep.role), irb = x.stage === 'irb';
  const role = esc(roleLabel(x.rep.role));
  return `<div class="panel ${irb && !ok && !x.transfer ? 'notice' : ''}"><h2>${t('Claim stage')}</h2>
<div class="row" style="margin:8px 0"><span class="tag ${irb ? '' : 'ok'}">${t('1 · IRCC stage')}</span><span class="tag ${irb ? 'warn' : ''}">${t('2 · Referred to the IRB')}</span></div>
${!irb ? `<p class="mute">${t('You’re preparing the online claim for IRCC.')} ${ok ? t('Your licence also covers the IRB hearing stage.') : t('As an {role}, you can prepare and submit this stage. The hearing stage needs an RCIC-IRB, a lawyer or another authorized representative.', { role })}</p><button id="toIrb">${t('Mark as referred to the IRB')}</button>`
    : ok ? `<p class="mute">${t('The claim is with the IRB. Your licence ({role}) lets you continue representing the client.', { role })}</p><button id="toIrcc">${t('Back to IRCC stage')}</button>`
      : x.transfer ? `<p>${t('Representation before the IRB transferred to <b>{name}</b>. Landed keeps the file history; share the package with them.', { name: esc(x.transfer) })}</p><button id="toIrcc">${t('Back to IRCC stage')}</button>`
        : `<p>${t('As an {role}, you can’t represent this client before the IRB. Transfer the file or bring in an authorized representative, and tell the client in writing.', { role })}</p><label>${t('Authorized representative taking over')}<input id="xfer" placeholder="${t('Name, licence class and number')}"></label><div class="row" style="margin-top:8px"><button class="pri" id="doXfer">${t('Record transfer')}</button><button id="toIrcc">${t('Back to IRCC stage')}</button></div>`}</div>`;
}

/* ---------- agreement ---------- */
function vAgreement() {
  const x = X, c = contact(x), n = pname(c), rsOk = x.rs[c.id + ':Service agreement'];
  const signedE = `<p><b>${t('Signed electronically')}</b></p>`, blank = '<div style="height:56px"></div>';
  return `<div class="cols"><div class="panel"><h2>${t('Service agreement')}</h2><p class="mute">${t('Built from the file. Check it against section 24 of the CICC Code of Professional Conduct (or your law society’s rules).')}</p>
<label>${t('Fee (CAD, before tax)')}<input id="fee" value="${esc(x.fee)}" inputmode="decimal"></label><label style="margin-top:10px">${t('Payment schedule')}<input id="sched" value="${esc(x.sched)}"></label><label style="margin-top:10px">${t('Disbursements')}<input id="disb" value="${esc(x.disb)}"></label>
<p class="mute" style="margin-top:12px">${t('Representative on file: <b>{name}</b>. Changing these terms after a client signs asks them to sign again.', { name: esc(x.rep.name || '—') })}</p></div>
<div class="doc"><h3 style="margin-top:0">${t('Service Agreement')}</h3>${agreementSections(x, x.rep).map(s => `<h3>${esc(s.h)}</h3><p>${esc(s.p)}</p>`).join('')}
<div class="sigbox"><div>${c.req?.status === 'signed' ? signedE : blank}${t('Client: {name}', { name: esc(n) })}</div><div>${rsOk ? signedE : blank}${t('Representative: {name}', { name: esc(x.rep.name || '—') })}</div></div></div></div>`;
}

/* ---------- signatures ---------- */
const ST = { signed: ['ok', 'Signed'], sent: ['warn', 'Waiting'], changed: ['warn', 'Changed since sent — send again'], expired: ['warn', 'Link expired'] }; // labels translated when shown
function vSign() {
  const x = X, ad = x.people.filter(adult), portal = [...new Set(x.people.flatMap(q => formsFor(x, q).filter(fm => fm.ch === 'portal').map(fm => fm.code)))];
  const rd = repDocs(x), repDone = rd.every(([q, fm]) => x.rs[q.id + ':' + fm.code]), mine = ME.user.id === x.ownerId;
  return `<div class="cols"><div><div class="panel"><h2>${t('Client signatures')}</h2><p class="mute">${t('Each adult gets one email with a personal link. They read everything on one page, sign once and agree. No account, no download.')}</p>
<table class="stack"><thead><tr><th>${t('Person')}</th><th>${t('Signs in Landed')}</th><th>${t('Status')}</th><th></th></tr></thead><tbody>${ad.map(q => { const R = q.req || {}, [cls, lab] = ST[R.status] || ['', 'Not sent']; return `<tr><td><b>${esc(pname(q))}</b><br><span class="mute">${esc(pv(q, 'email') || t('no email yet'))}</span></td><td>${esign(x, q).map(fm => esc(formCodeLabel(fm.code))).join(', ')}</td><td><span class="tag ${cls}">${t(lab)}${R.status === 'sent' && R.rem ? ' · ' + (R.rem > 1 ? t('{n} reminders', { n: R.rem }) : t('1 reminder')) : ''}</span>${R.viewedAt && R.status === 'sent' ? `<br><span class="mute">${t('Opened')}</span>` : ''}</td><td>${R.status === 'signed' ? `<a href="/api/files/${x.id}/people/${q.id}/signed.pdf" target="_blank" rel="noopener">${t('Signed copy')}</a> <button data-revoke="${q.id}">${t('Re-request')}</button>` : R.status === 'sent' || R.status === 'expired' ? `<button data-remind="${q.id}">${t('Send new link')}</button> <button data-revoke="${q.id}">${t('Cancel')}</button>` : `<button class="pri" data-send="${q.id}" ${pv(q, 'email') ? '' : 'disabled'}>${t('Send')}</button>`}</td></tr>`; }).join('')}</tbody></table>
${ad.some(q => !pv(q, 'email')) ? `<p class="mute">${t('Add an email in Intake to send a signing link.')}</p>` : ''}
<p class="mute">${t('Email language:')} <select id="lang" style="width:auto;display:inline-block;min-height:36px;padding:4px 8px">${LANGS.map(o => `<option value="${esc(o)}" ${x.lang === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></p>
${flash.devLink ? `<div class="dev">${t('<b>Email isn’t set up on this server</b>, so here is the signing link to open or share yourself:')}<br><a href="${esc(flash.devLink)}" target="_blank" rel="noopener">${esc(flash.devLink)}</a></div>` : ''}</div>
${portal.length ? `<div class="panel notice"><h3>${t('Signed in the IRCC portal')}</h3><p>${t('{forms} are web forms. IRCC asks each applicant to sign them by typing their name in the portal. Landed’s email tells the client what to expect, in their language.', { forms: portal.map(c => esc(formCodeLabel(c))).join(', ') })}</p></div>` : ''}
<div class="panel"><h2>${t('Your signature')}</h2>${!mine ? `<p class="mute">${t('Only the representative on this file ({name}) can sign as representative.', { name: esc(x.rep.name || '—') })}</p>` : ME.hasSignature ? (repDone ? `<p><span class="tag ok">${t('Signed')}</span> ${rd.length > 1 ? t('{n} documents.', { n: rd.length }) : t('1 document.')}</p>` : `<p class="mute">${t('Goes on {list}.', { list: rd.map(([q, fm]) => esc(formCodeLabel(fm.code)) + ' (' + esc(pname(q)) + ')').join(', ') })}</p><button class="pri" id="repSign">${t('Sign as representative')}</button>`) : `<p class="mute">${t('Add your signature in your <a href="#profile">profile</a> first.')}</p>`}</div>
<div class="panel"><div class="row sp"><h2>${t('Audit trail')}</h2><a href="/api/files/${x.id}/audit.pdf">${t('Download PDF')}</a></div>${x.log?.length ? `<ul class="mute issues">${x.log.slice(0, 40).map(l => `<li>${esc(when(l.t))} — ${esc(l.m)}</li>`).join('')}</ul>` : `<p class="mute">${t('Nothing logged yet.')}</p>`}</div></div>
<div><div class="panel"><h3>${t('How it works')}</h3><ol style="padding-left:20px"><li>${t('Press <b>Send</b> for each adult.')}</li><li>${t('They get one email with a personal link, in their language.')}</li><li>${t('They read their documents on one page, type their name, draw their signature and agree.')}</li><li>${t('Landed stores a signed PDF with a certificate of completion (time, IP address, device, content fingerprint) and emails a copy to both of you.')}</li><li>${t('If you change their information afterwards, the signature is marked out of date and you send a new link.')}</li></ol><p class="mute">${t('Export stays locked until everyone has signed the current version.')}</p></div></div></div>`;

}

/* ---------- review ---------- */
function vReview() {
  const x = X, rd = readiness(x, x.rep);
  const rows = x.people.flatMap(p => Object.entries(p.c).filter(([, c]) => !(c.miss && !c.v)).map(([k, c]) => [p.id, 'p', k, pname(p), PL[k], c])).concat(Object.entries(x.app).map(([k, c]) => ['', 'a', k, t('Application'), A[k][0], c]));
  const shown = (k, v) => (KIND[k]?.country ? countryLabel(v) : KIND[k]?.select?.find(o => o[0] === v) ? KIND[k].select.find(o => o[0] === v)[1] : v);
  const vtag = `<span class="tag ok">${t('verified')}</span>`;
  return `<div class="panel notice"><h2>${t('Your responsibility')}</h2><p>${t('Landed uses AI to read documents and pre-fill forms. AI can misread names, numbers and dates. As the authorized representative, you must check every value against the original documents before anything is signed or submitted.')}</p>
<label class="check"><input type="checkbox" id="disc" ${x.disc ? 'checked' : ''}><span>${t('I am authorized to represent these clients and I will verify all information before submission.')}</span></label></div>
<div class="cols"><div class="panel"><div class="row sp"><h2>${t('Verify each value')}</h2>${unverified(x) ? `<button id="verifyAll">${t('Verify all shown')}</button>` : ''}</div>${rows.length ? `<table class="stack"><thead><tr><th>${t('Person')}</th><th>${t('Field')}</th><th>${t('Value')}</th><th>${t('Source')}</th><th></th></tr></thead><tbody>${rows.map(([pid, sc, k, who, l, c]) => `<tr><td>${esc(who)}</td><td>${esc(l)}</td><td><b${/@|^\S{24,}$/.test(String(c.v ?? '')) ? ' class="brk"' : ''}>${esc(shown(k, c.v))}</b></td><td>${esc(t(c.src))}</td><td>${c.ok ? vtag : `<button data-ok="${sc}:${pid}:${k}">${t('Verify')}</button>`}</td></tr>`).join('')}${x.people.flatMap(p => p.travel.map((r, i) => `<tr><td>${esc(pname(p))}</td><td>${t('Travel: {dir}', { dir: esc(t(r.dir)) })}</td><td><b>${esc(r.date)} · ${esc(countryLabel(r.country))}</b></td><td>${esc(t(r.src))}</td><td>${r.ok ? vtag : `<button data-tv="${p.id}:${i}">${t('Verify')}</button>`}</td></tr>`)).join('')}</tbody></table>` : `<p class="mute">${t('No values yet.')}</p>`}</div>
<div class="panel"><h2>${t('Ready to export?')}</h2><ul class="issues" style="list-style:none;padding:0">
<li>${rd.disc ? '✓' : '✗'} ${t('Responsibility confirmed')}</li><li>${rd.unv ? '✗ ' + (rd.unv > 1 ? t('{n} values to verify', { n: rd.unv }) : t('1 value to verify')) : '✓ ' + t('All values verified')}</li><li>${rd.miss.length ? '✗ ' + t('Missing: {list}', { list: rd.miss.slice(0, 6).map(esc).join('; ') }) + (rd.miss.length > 6 ? t(' and {n} more', { n: rd.miss.length - 6 }) : '') : '✓ ' + t('All required fields filled')}</li><li>${rd.repMissing.length ? '✗ ' + t('Profile incomplete') : '✓ ' + t('Practitioner profile complete')}</li><li>${rd.errs ? '✗ ' + (rd.errs > 1 ? t('{n} validation errors', { n: rd.errs }) : t('1 validation error')) : '✓ ' + t('No validation errors')}</li><li>${rd.unsigned.length ? '✗ ' + t('Not signed yet: {list}', { list: rd.unsigned.map(esc).join(', ') }) : '✓ ' + t('All clients signed')}</li><li>${rd.repDone ? '✓ ' + t('You signed') : '✗ ' + t('Your signature pending')}</li></ul>
<div class="row"><button class="pri" id="exp" ${rd.ready ? '' : 'disabled'}>${t('Download application package')}</button></div><p class="mute" id="expNote">${x.exported ? t('Last exported {when}.', { when: esc(when(x.exportedAt)) }) + ' ' : ''}${t('The package is a ZIP with a fill sheet for every form, each person’s signed documents with certificates, their uploaded documents, travel history, the checklist and the audit trail.')}</p></div></div>`;
}

/* ---------- profile, security, team ---------- */
const REP_LABEL = { name: 'Full name', lic: 'Licence / membership number', firm: 'Firm or business name', addr: 'Business address', phone: 'Phone', email: 'Email' };
function vProfile() {
  const r = ME.rep, setup = repMissing(r).length > 0 || !ME.signature;
  const tried = flash.profileTried, miss = new Set(repMissing(r));
  const editSig = !ME.signature || flash.sigEdit;
  const steps = [[t('Your details'), !miss.size], [t('Your signature'), !!ME.signature], [t('Your first file'), false]];
  return `${setup ? `<ol class="setup">${steps.map(([l, ok], i) => `<li class="${ok ? 'ok' : ''}"><b>${ok ? '✓' : i + 1}</b>${l}</li>`).join('')}</ol>` : ''}
<div class="panel"><h2>${setup ? t('Set up your practitioner profile') : t('Your practitioner profile')}</h2><p class="mute">${t('Filled in once and reused on every Use of a Representative form (IMM 5476) and service agreement.')}</p>
<div class="grid"><label>${t('Licence class')}<select data-rep="role">${ROLES.map(o => `<option value="${esc(o)}" ${r.role === o ? 'selected' : ''}>${esc(roleLabel(o))}</option>`).join('')}</select></label>${Object.entries(REP_LABEL).map(([k, l]) => `<label class="${tried && miss.has(k) ? 'need' : ''}">${t(l)}<input data-rep="${k}" value="${esc(r[k])}" ${k === 'email' ? 'type="email" autocomplete="email"' : k === 'phone' ? 'type="tel" autocomplete="tel"' : ''}>${tried && miss.has(k) ? `<span class="hint">${t('Required')}</span>` : ''}</label>`).join('')}</div></div>
<div class="panel"><h2>${t('Your signature')}</h2><p class="mute">${t('Goes on documents you sign as the representative. Changing it later sends you a security email.')}</p>
${ME.signature && !flash.sigEdit ? `<div class="sigrow"><img src="${esc(ME.signature)}" alt="${t('Your saved signature')}" class="sigimg"><button id="chgSig">${t('Change signature')}</button></div>`
    : `<p class="mute">${t('Draw with your mouse, trackpad or finger:')}</p><canvas class="pad ${tried && !ME.signature ? 'need' : ''}" id="pad-rep" aria-label="${t('Signature pad')}"></canvas><div class="row" style="margin-top:8px"><button data-clear="rep">${t('Clear')}</button>${flash.sigEdit ? `<button id="keepSig">${t('Keep my old signature')}</button>` : ''}</div>${tried && !ME.signature ? `<p class="formerr">${t('Draw your signature to finish.')}</p>` : ''}`}</div>
<div class="actions"><span class="mute">${setup ? t('Next: open a sample file and see a whole application.') : ''}</span><button class="pri" id="saveProfile">${setup ? t('Save and continue →') : editSig ? t('Save changes') : t('Done')}</button></div>`;
}
function vSecurity() {
  return `<div class="cols"><div class="panel"><h2>${t('Change password')}</h2><form id="fPw"><label>${t('Current password')}<input id="pwCur" type="password" autocomplete="current-password" required></label><label style="margin-top:10px">${t('New password (12+ characters)')}<input id="pwNew" type="password" autocomplete="new-password" required></label><button class="pri" style="margin-top:14px">${t('Change password')}</button></form></div>
<div class="panel"><h2>${t('2-step verification')}</h2>${ME.user.totp ? `<p><span class="tag ok">${t('On')}</span> ${t('You’re asked for a code from your authenticator app when you sign in.')}</p><form id="fTotpOff"><label>${t('Password to turn it off')}<input id="totpPw" type="password" autocomplete="current-password" required></label><button style="margin-top:12px">${t('Turn off')}</button></form>`
    : flash.totp ? `<p>${t('Scan this QR code with Google Authenticator, Microsoft Authenticator, 1Password or Authy, then enter the 6-digit code.')}</p><img class="qr" src="${flash.totp.qr}" alt="${t('QR code for your authenticator app')}"><p class="mute">${t('Can’t scan? Enter this key:')} <code>${esc(flash.totp.secret)}</code></p><form id="fTotpOn"><label>${t('6-digit code')}<input id="totpCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></label><button class="pri" style="margin-top:12px">${t('Turn on')}</button></form>`
      : `<p>${t('Protect client files with a code from your phone in addition to your password. Strongly recommended.')}</p><button class="pri" id="totpSetup">${t('Set up 2-step verification')}</button>`}</div></div>
${vSecurityEvents()}${vWatch()}${vClose()}`;
}
/** Owners can close the firm's account; everything is deleted after the grace period. */
function vClose() {
  if (ME.user.role !== 'owner') return '';
  return `<details class="panel danger" style="margin-top:16px"><summary><h2>${t('Close your firm’s account')}</h2></summary><p>${t('Before closing, export every client file you need to keep (Review & export step → Download application package). Closing signs everyone in your firm out at once. All client files, documents and signatures are permanently deleted after 90 days.')}</p><form id="fClose"><label>${t('Your password')}<input id="closePw" type="password" autocomplete="current-password" required></label><label style="margin-top:10px">${t('Type CLOSE to confirm')}<input id="closeConfirm" autocomplete="off" autocapitalize="characters" required></label><button class="bad" style="margin-top:12px">${t('Close account')}</button></form></details>`;
}
const SEV = { low: ['', 'Notice'], medium: ['warn', 'Notice'], high: ['bad', 'Alert'], critical: ['bad', 'URGENT'] };
const when = d => new Date(d).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });
function vSecurityEvents() {
  const ev = SEC?.events || [];
  const owner = ME.user.role === 'owner';
  return `<div class="panel" style="margin-top:16px"><h2>${t('Security alerts')}</h2><p class="mute">${owner ? t('Landed emails you and the person affected straight away when something unusual happens: an account locked by wrong passwords, a sign-in from a new device, a password or signature change, 2-step verification turned off, unusually many downloads, or a change to the audit history.') : t('Landed emails you and your firm owner straight away when something unusual happens: an account locked by wrong passwords, a sign-in from a new device, a password or signature change, 2-step verification turned off, unusually many downloads, or a change to the audit history.')}</p>
${ev.length ? `<table class="stack"><thead><tr><th>${t('When')}</th><th>${t('What happened')}</th>${owner ? `<th>${t('Account')}</th>` : ''}<th>${t('IP address')}</th></tr></thead><tbody>${ev.map(e => `<tr><td>${esc(when(e.at))}</td><td><span class="tag ${SEV[e.severity]?.[0] || ''}">${t(SEV[e.severity]?.[1] || 'Notice')}</span> <b>${esc(t(e.title))}</b><br><span class="mute">${esc(e.detail)}</span></td>${owner ? `<td>${esc(e.who || '—')}</td>` : ''}<td>${esc(e.ip || '—')}</td></tr>`).join('')}</tbody></table>` : `<p><span class="tag ok">${t('Nothing unusual')}</span> ${t('No security alerts yet.')}</p>`}</div>`;
}
function vWatch() {
  const w = SEC?.watch;
  if (!w) return '';
  return `<div class="panel" style="margin-top:16px"><h2>${t('IRCC page watch')}</h2><p class="mute">${w.alertsTo ? t('Landed checks official IRCC pages every day and emails the alert address when one changes, so the form list can be checked and updated.') : t('Landed checks official IRCC pages every day and writes to the server log (set ALERT_EMAIL to get emails) when one changes, so the form list can be checked and updated.')}</p>
${w.pages.length ? `<table class="stack"><thead><tr><th>${t('Page')}</th><th>${t('Last checked')}</th><th>${t('Last change seen')}</th></tr></thead><tbody>${w.pages.map(p => `<tr><td style="word-break:break-all">${esc(p.url.replace(/^https:\/\/www\.canada\.ca\/en\/immigration-refugees-citizenship\//, 'IRCC › '))}${p.error ? ` <span class="tag bad">${t('can’t read: {error}', { error: esc(p.error) })}</span>` : ''}</td><td>${p.checked_at ? esc(when(p.checked_at)) : '—'}</td><td>${p.changed_at ? esc(when(p.changed_at)) : t('No change yet')}</td></tr>`).join('')}</tbody></table>` : `<p class="mute">${t('No checks have run yet. The first check runs a few minutes after the server starts (when WATCH_ENABLED is on).')}</p>`}</div>`;
}
function vTeam() {
  if (!TEAM) return `<p class="mute">${t('Team is available to the firm owner.')}</p>`;
  return `<div class="cols"><div class="panel"><h2>${t('People in {firm}', { firm: esc(ME.firm.name) })}</h2><table class="stack"><thead><tr><th>${t('Name')}</th><th>${t('Email')}</th><th>${t('Role')}</th><th>${t('2-step')}</th><th></th></tr></thead><tbody>${TEAM.users.map(u => `<tr><td>${esc(u.name || '—')}</td><td>${esc(u.email)}</td><td>${u.role === 'owner' ? t('Owner') : t('Member')}${u.disabled ? ` · <b>${t('turned off')}</b>` : ''}</td><td>${u.totp ? `<span class="tag ok">${t('on')}</span>` : `<span class="tag warn">${t('off')}</span>`}</td><td>${u.id !== ME.user.id ? `<button data-dis="${u.id}">${u.disabled ? t('Turn on') : t('Turn off')}</button>` : ''}</td></tr>`).join('')}</tbody></table>
${TEAM.invites.length ? `<p class="mute">${t('Pending invitations: {list}', { list: TEAM.invites.map(i => esc(i.email)).join(', ') })}</p>` : ''}</div>
<div class="panel"><h2>${t('Invite someone')}</h2><p class="mute">${t('Members can open and work on every file in the firm.')}</p><form id="fInviteTeam"><label>${t('Email')}<input id="invEmail" type="email" required></label><button class="pri" style="margin-top:12px">${t('Send invitation')}</button></form>${flash.invite ? `<div class="dev">${t('Email isn’t set up, so share this invitation link yourself:')}<br>${esc(flash.invite)}</div>` : ''}</div></div>`;

}

/* ---------- country list (type to filter, pick one) ---------- */
const combo = (() => {
  let ul = null, input = null, items = [], active = -1, note = '', seq = 0, timer = null;
  const place = () => { if (!ul || !input) return; const r = input.getBoundingClientRect(); Object.assign(ul.style, { left: r.left + 'px', top: r.bottom + 4 + 'px', width: Math.max(r.width, 220) + 'px' }); };
  const draw = () => {
    const city = input.dataset.combo === 'city';
    if (city && !items.length && !note) { ul.hidden = true; return; }
    ul.hidden = false;
    ul.innerHTML = (items.length ? items.map((c, i) => `<li role="option" id="cb-${i}" data-i="${i}" aria-selected="${i === active}" class="${i === active ? 'on' : ''}">${esc(city ? c : countryLabel(c))}</li>`).join('') : '') + (note ? `<li class="none">${esc(note)}</li>` : !items.length ? `<li class="none">${t('No country matches. Check the spelling.')}</li>` : '');
    input.setAttribute('aria-activedescendant', active >= 0 ? 'cb-' + active : '');
  };
  const pick = c => { const el = input; el.value = c; close(); el.dispatchEvent(new Event('change', { bubbles: true })); };
  function open(el) {
    if (!ul) {
      ul = document.createElement('ul'); ul.className = 'combo'; ul.setAttribute('role', 'listbox'); ul.id = 'comboList'; document.body.append(ul);
      ul.addEventListener('mousedown', e => { e.preventDefault(); const li = e.target.closest('li[data-i]'); if (li) pick(items[+li.dataset.i]); });
      addEventListener('scroll', place, true); addEventListener('resize', place);
    }
    input = el; el.setAttribute('aria-controls', 'comboList'); el.setAttribute('aria-expanded', 'true');
    if (el.dataset.combo === 'city') return cities(el);
    items = matchCountries(el.value, 8); active = el.value ? 0 : -1; note = ''; draw(); place();
  }
  // Cities come from the server, for the country chosen in the matching country field.
  function cities(el) {
    const p = X?.people[pi], country = p ? pv(p, el.dataset.in) : '';
    if (!country) { items = []; active = -1; note = t('Choose the country of birth first to see suggestions. You can still type any place.'); draw(); place(); return; }
    clearTimeout(timer);
    const my = ++seq, q = el.value;
    timer = setTimeout(async () => {
      let r; try { r = await api('GET', `/cities?country=${encodeURIComponent(country)}&q=${encodeURIComponent(q)}`); } catch { return; }
      if (my !== seq || input !== el) return;
      items = r.cities.filter(c => c !== q); active = -1;
      note = '';
      draw(); place();
    }, 120);
  }
  function close() { seq++; clearTimeout(timer); if (ul) ul.hidden = true; input?.setAttribute('aria-expanded', 'false'); input = null; }
  function key(e) {
    if (!ul || ul.hidden || input !== e.target) { if (e.key === 'ArrowDown') open(e.target); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; draw(); }
    else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); pick(items[active]); }
    else if (e.key === 'Tab' && active >= 0 && input.value) { input.value = items[active]; close(); }
    else if (e.key === 'Escape') close();
  }
  const closeIf = el => { if (input === el) close(); };
  return { open, close, closeIf, key };
})();


/* ---------- uploading ---------- */
async function uploadFiles(files, type) {
  const p = X.people[pi], before = new Set(X.documents.map(q => q.id));
  flash.qc = null; flash.retake = null;
  for (const [i, file] of files.entries()) {
    setSaving(t('Uploading {i} of {n}…', { i: i + 1, n: files.length }));
    const fd = new FormData(); fd.append('personId', p.id); fd.append('docType', /stamp/i.test(file.name) ? 'Passport stamps' : type); fd.append('file', file);
    await saveNow();
    X = await api('POST', `/files/${X.id}/docs`, fd);
  }
  setSaving(t('Uploaded')); render();
  if (ME.features.ai) await readDocs(X.documents.filter(q => q.personId === p.id && !before.has(q.id)));
}

/* ---------- reading documents with AI ---------- */
async function readDocs(todo) {
  let n = 0, miss = 0; const unclear = [], retake = [];
  const note = m => { const el = $('#exNote'); if (el) el.innerHTML = m; else setSaving(m.replace(/<[^>]+>/g, '')); };
  for (const [i, doc] of todo.entries()) {
    note(`<span class="spin"></span> ${t('Reading {i} of {n}: {name}…', { i: i + 1, n: todo.length, name: esc(doc.name) })}`);
    try {
      const r = await api('POST', `/files/${X.id}/docs/${doc.id}/read`); X = r.file;
      if (r.read.retake) { retake.push(`${doc.name}: ${r.read.retake}`); continue; }
      n += r.read.count; miss += (r.read.flagged || []).length; unclear.push(...r.read.unclear.map(u => `${doc.name}: ${u}`));
    }
    catch (ex) { unclear.push(`${doc.name}: ${ex.message}`); X = await api('GET', `/files/${X.id}`); }
  }
  flash.ex = todo.length && (n || !retake.length) ? (n === 1 ? t('1 value filled in. Check the pink fields against the documents.') : t('{n} values filled in. Check the pink fields against the documents.', { n })) + (miss ? ' ' + t('{n} couldn’t be read: they’re marked red, type them in.', { n: miss }) : '') : '';
  flash.unclear = unclear; flash.retake = retake; setSaving(''); render();
}

/* ---------- step navigation inside a file ---------- */
function stepNav(v) {
  const i = STEPS.findIndex(st => st[0] === v), prev = STEPS[i - 1], next = STEPS[i + 1];
  return `<div class="actions">${prev ? `<a class="btn" href="#/files/${X.id}/${prev[0]}">← ${t(prev[1])}</a>` : `<a class="btn" href="#home">← ${t('All files')}</a>`}${next ? `<a class="btn pri" href="#/files/${X.id}/${next[0]}">${t('Next: {step} →', { step: t(next[1]) })}</a>` : ''}</div>`;
}

/* ---------- render ---------- */
const VIEWS = { intake: vIntake, forms: vForms, agreement: vAgreement, sign: vSign, review: vReview };
let lastView = '';
function render() {
  if (!ME) return route();
  const h = location.hash;
  if (h !== lastView) { lastView = h; scrollTo(0, 0); }
  const v = X ? currentStep() : h === '#profile' ? 'profile' : h === '#security' ? 'security' : h === '#team' ? 'team' : h === '#billing' ? 'billing' : 'home';
  band(v);
  const html = billingBanner(v) + (X ? (VIEWS[v] || vIntake)() + stepNav(VIEWS[v] ? v : 'intake') : v === 'profile' ? vProfile() : v === 'security' ? vSecurity() : v === 'team' ? vTeam() : v === 'billing' ? vBilling() : vHome());
  const a = document.activeElement, focusId = a?.id;
  let sel = null; try { sel = a && typeof a.selectionStart === 'number' ? [a.selectionStart, a.selectionEnd, a.selectionDirection] : null; } catch { sel = null; }
  const sy = scrollY;
  rendering = true; renderOnLeave = null;
  $('#main').innerHTML = `<div class="view">${html}</div>`;
  rendering = false;
  if (scrollY !== sy) scrollTo(0, sy);
  if (focusId && focusId !== 'q') {
    const el = document.getElementById(focusId);
    if (el && el !== a) { el.focus({ preventScroll: true }); if (sel) try { el.setSelectionRange(...sel); } catch { /* date and select fields have no cursor */ } }
  }
  if (readOnly() && X) $('#main').querySelectorAll('.view input, .view select, .view textarea').forEach(el => { el.disabled = true; });
  loadThumbs();
  document.querySelectorAll('canvas.pad').forEach(initPad);
  labelStackCells();
}
const thumbCache = new Map(); // doc URL -> object URL, kept in memory only (never on disk)
function loadThumbs() {
  for (const img of document.querySelectorAll('img[data-doc]')) {
    const u = img.dataset.doc;
    if (thumbCache.has(u)) { const v = thumbCache.get(u); if (typeof v === 'string') img.src = v; else v.then(src => { img.src = src; }); continue; }
    const pr = fetch(u, { credentials: 'same-origin' }).then(r => r.blob()).then(b => { const src = URL.createObjectURL(b); thumbCache.set(u, src); return src; });
    thumbCache.set(u, pr); pr.then(src => { img.src = src; }).catch(() => thumbCache.delete(u));
  }
}
function labelStackCells() {
  for (const c of document.querySelectorAll('.stack td:not([data-l])')) { let i = 0, p = c; while ((p = p.previousElementSibling)) i += p.colSpan; c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || ''; }
}

/* ---------- signature pad ---------- */
function initPad(c) {
  const r = c.getBoundingClientRect(), d = devicePixelRatio || 1;
  c.width = r.width * d; c.height = r.height * d;
  const x = c.getContext('2d'); x.scale(d, d); x.lineWidth = 2.2; x.lineCap = 'round'; x.strokeStyle = '#0b1530';
  let on = false; c.dataset.ink = '';
  // Map the finger to the canvas even if its on-screen size changed since setup (an iPad rotated, a window resized).
  const p = e => { const b = c.getBoundingClientRect(); return [(e.clientX - b.left) * r.width / b.width, (e.clientY - b.top) * r.height / b.height]; };
  c.onpointerdown = e => { on = true; c.setPointerCapture(e.pointerId); x.beginPath(); x.moveTo(...p(e)); };
  c.onpointermove = e => { if (!on) return; x.lineTo(...p(e)); x.stroke(); c.dataset.ink = '1'; };
  c.onpointerup = c.onpointercancel = () => { on = false; };
}

/* ---------- events ---------- */
const main = $('#main');
main.addEventListener('input', e => {
  const el = e.target;
  if (el.id === 'q') { filt.q = el.value; const pos = el.selectionStart; render(); const q = $('#q'); q.focus(); q.setSelectionRange(pos, pos); return; }
  if (!X) return;
  const d = el.dataset;
  if (d.combo === 'country') return combo.open(el);
  if (d.combo === 'city') combo.open(el);
  const key = d.p ?? d.a;
  if (key && KIND[key]?.filter) {
    const clean = cleanInput(key, el.value);
    if (clean !== el.value) { const pos = Math.max(0, (el.selectionStart ?? clean.length) - (el.value.length - clean.length)); el.value = clean; try { el.setSelectionRange(pos, pos); } catch { /* */ } }
  }
  if (d.cp !== undefined) { const p = X.people[+d.cpi]; const v = el.value.trim(); if (v) p.c[d.cp] = { v, src: 'typed', ok: true }; else delete p.c[d.cp]; changed(); const sb = $('#sendCl'); if (sb) sb.disabled = !(pv(p, 'email') && (pv(p, 'given') || pv(p, 'family'))); }
  else if (d.p !== undefined) { const p = X.people[pi]; p.c[d.p] = { v: el.value, src: 'typed', ok: true }; changed(); }
  else if (d.a !== undefined) { X.app[d.a] = { v: el.value, src: 'typed', ok: true }; changed(); }
  else if (d.t !== undefined && el.tagName === 'INPUT') { const r = X.people[pi].travel[d.t]; r[d.k] = el.value; r.ok = true; changed(); }
  else if (['fee', 'sched', 'disb'].includes(el.id)) { X[el.id] = el.value; changed(); }
});
main.addEventListener('focusin', e => { lastFocus = e.target; if (e.target.dataset?.combo) combo.open(e.target); });
main.addEventListener('keydown', e => { if (e.target.dataset?.combo) combo.key(e); });
main.addEventListener('focusout', e => { if (e.target.dataset?.combo) setTimeout(() => { if (document.activeElement !== e.target) combo.closeIf(e.target); }, 0); });
// Date boxes briefly lose focus while you type the year, so wait and check focus really moved on.
main.addEventListener('focusout', e => {
  if (rendering || !renderOnLeave) return;
  const t = renderOnLeave;
  setTimeout(() => { if (renderOnLeave === t && document.activeElement !== t) { renderOnLeave = null; lastFocus = document.activeElement; render(); } }, 120);
});
main.addEventListener('change', guard(async e => {
  const el = e.target, d = el.dataset;
  if (d.rep) { const rep = { ...ME.rep, [d.rep]: el.value.trim() }; ME = await api('PUT', '/me/profile', rep); setSaving(t('Saved')); return; } // saved quietly; no re-render so a drawn signature isn't lost
  if (!X) return;
  if (d.cp !== undefined) { if (d.cp === 'email' && el.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(el.value.trim())) toast(t('Check the email address.'), true); return renderAfter(el); }
  if (el.id === 'clLang') { flash.clLang = el.value; return; }
  if (d.combo === 'city') combo.close();
  if (d.combo === 'country') {
    const raw = el.value.trim(), m = raw ? canonicalCountry(raw) || (matchCountries(raw, 2).length === 1 ? matchCountries(raw, 2)[0] : '') : '';
    combo.close();
    if (raw && !m) { toast(t('“{name}” isn’t in the country list. Start typing and pick from the list.', { name: raw }), true); const old = d.t !== undefined ? X.people[pi].travel[d.t].country : (d.p !== undefined ? X.people[pi].c[d.p]?.v : X.app[d.a]?.v); el.value = old ? countryLabel(old) : ''; return; }
    el.value = m;
  }
  if ((d.p ?? d.a) === 'uci') el.value = formatUci(el.value.trim());
  if (d.p !== undefined) { const p = X.people[pi]; const v = el.value.trim(); if (v) p.c[d.p] = { v: d.p === 'sex' ? v.toUpperCase() : v, src: 'typed', ok: true }; else delete p.c[d.p]; changed(); renderAfter(el); }
  else if (d.a !== undefined) { const v = el.value.trim(); if (v) X.app[d.a] = { v, src: 'typed', ok: true }; else delete X.app[d.a]; changed(); renderAfter(el); }
  else if (d.t !== undefined) { const r = X.people[pi].travel[d.t]; r[d.k] = el.value; r.ok = true; changed(); renderAfter(el); }
  else if (d.doc) { X.docs[d.doc] = el.checked; changed(); const t2 = CT[X.type]; const dc = $('#docCount'); if (dc) dc.textContent = t('{n} of {total} collected', { n: t2.docs.filter(q => X.docs[q]).length, total: t2.docs.length }); }
  else if (d.dt) { X = await api('PATCH', `/files/${X.id}/docs/${d.dt}`, { docType: el.value }); render(); }
  else if (el.id === 'rel') { X.people[pi].rel = el.value; changed(); render(); }
  else if (['fee', 'sched', 'disb'].includes(el.id)) { X[el.id] = el.value.trim(); changed(); render(); }
  else if (el.id === 'lang') { X.lang = el.value; changed(); }
  else if (el.id === 'disc') { X.disc = el.checked; changed(); render(); }
  else if (d.offup) { const f = el.files[0]; el.value = ''; if (f) await offUpload(d.offup.replace('-', ' '), f); }
  else if (el.id === 'up') {
    const files = [...el.files], type = $('#upType').value; el.value = '';
    const checks = await Promise.all(files.map(checkPhoto));
    const bad = files.map((f, i) => [f, checks[i]]).filter(([, c]) => !c.ok);
    if (bad.length) { flash.qc = { files, type, bad: bad.map(([f, c]) => photoWarning(f.name, c)) }; return render(); }
    await uploadFiles(files, type);
  }
}));

main.addEventListener('click', guard(async e => {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if (d.cat) { filt.cat = d.cat; return render(); }
  if (d.where) { filt.where = d.where; return render(); }
  if (d.new) { const f = await api('POST', '/files', { type: d.new, where: d.w }); await loadLib(); X = f; pi = 0; return go(`#/files/${f.id}/intake`); }
  if (d.open) { pi = 0; return go(`#/files/${d.open}/intake`); }
  if (d.del) { if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = t('Tap again to delete'); return; } await api('DELETE', `/files/${d.del}`); toast(t('File deleted.')); return route(); }
  if (b.id === 'installYes' && installPrompt) { installPrompt.prompt(); const c = await installPrompt.userChoice; installPrompt = null; if (c.outcome !== 'accepted') localStorage.setItem('landed-install-dismissed', '1'); return render(); }
  if (b.id === 'installNo') { localStorage.setItem('landed-install-dismissed', '1'); return render(); }
  if (b.id === 'sample' || d.sample) { const f = await api('POST', '/files/sample'); await loadLib(); X = f; pi = 0; return go(`#/files/${f.id}/intake`); }
  if (b.dataset.offget) return offFetch(b.dataset.offget.replace('-', ' '));
  if (b.dataset.offgetall) return offFetchAll();
  if (b.dataset.checkout) return openCheckout(b.dataset.checkout);
  if (b.dataset.billportal) { const w = window.open('', '_blank'); try { const { url } = await api('POST', '/billing/portal'); if (w) w.location = url; else location.href = url; } catch (e) { w?.close(); throw e; } return; }
  if (b.dataset.offblank) return offDownload(`/forms/library/${b.dataset.offblank}/blank`, b.dataset.offblank + '.pdf');
  if (b.dataset.offfill) { const c = b.dataset.offfill.replace('-', ' '); return offDownload(`/files/${X.id}/people/${b.dataset.pid}/official/${b.dataset.offfill}`, c + '.pdf', b.dataset.pid + c); }
  if (b.id === 'qcRetake') { flash.qc = null; render(); return $('#up')?.click(); }
  if (b.id === 'qcAnyway') { const q = flash.qc; return uploadFiles(q.files, q.type); }
  if (b.id === 'chgSig') { flash.sigEdit = true; return render(); }
  if (b.id === 'keepSig') { flash.sigEdit = false; return render(); }
  if (b.id === 'saveProfile') {
    const wasSetup = repMissing(ME.rep).length > 0 || !ME.signature;
    const rep = { ...ME.rep };
    document.querySelectorAll('[data-rep]').forEach(i => { rep[i.dataset.rep] = i.value.trim(); });
    ME = await api('PUT', '/me/profile', rep);
    const c = $('#pad-rep');
    if (c?.dataset.ink) ME = await api('PUT', '/me/signature', { dataUrl: c.toDataURL('image/png') });
    if (repMissing(ME.rep).length || !ME.signature) { flash.profileTried = true; render(); return toast(repMissing(ME.rep).length ? t('Fill in the highlighted fields.') : t('Draw your signature to finish.'), true); }
    flash.profileTried = false; flash.sigEdit = false;
    toast(wasSetup ? t('You’re all set.') : t('Profile saved.'));
    return go('#home');
  }
  if (b.id === 'saveRep') { const c = $('#pad-rep'); if (!c.dataset.ink) return toast(t('Draw your signature first.'), true); ME = await api('PUT', '/me/signature', { dataUrl: c.toDataURL('image/png') }); toast(t('Signature saved.')); return render(); }
  if (d.clear) return initPad($('#pad-' + d.clear));
  if (b.id === 'totpSetup') { flash.totp = await api('POST', '/me/totp/setup'); return render(); }
  if (d.dis) { await api('POST', `/team/${d.dis}/disable`); TEAM = await api('GET', '/team'); return render(); }
  if (!X) return;
  if (d.pi) { pi = +d.pi; flash.unclear = null; flash.retake = null; flash.ex = ''; return render(); }
  if (b.id === 'addP') { X.people.push({ id: uid(), role: 'dep', rel: 'Spouse or partner', c: {}, travel: [], req: {} }); pi = X.people.length - 1; changed(); return render(); }
  if (b.id === 'rmP') { if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = t('Tap again to remove'); return; } X.people.splice(pi, 1); pi = 0; changed(); return render(); }
  if (b.id === 'toIrb') { X.stage = 'irb'; changed(); return render(); }
  if (b.id === 'toIrcc') { X.stage = ''; X.transfer = ''; changed(); return render(); }
  if (b.id === 'doXfer') { const v = $('#xfer').value.trim(); if (!v) return $('#xfer').focus(); X.transfer = v; changed(); return render(); }
  if (d.vf) { const [sc, k] = d.vf.split(':'); const c = sc === 'a' ? X.app[k] : X.people[pi].c[k]; if (c) c.ok = true; changed(); return render(); }
  if (b.id === 'sendCl') {
    await saveNow();
    b.disabled = true;
    const c = contact(X), r = await api('POST', `/files/${X.id}/checklist`, { personId: c.id, lang: $('#clLang').value });
    X = r.file; flash.clLang = null; flash.clLink = ME.features.email ? null : r.devLink;
    toast(r.sms === 'sent' ? t('Checklist sent by email and text message.') : ME.features.email ? t('Checklist emailed.') : t('Checklist link created.'));
    return render();
  }
  if (b.id === 'extract') {
    await saveNow();
    b.disabled = true;
    return readDocs(X.documents.filter(q => q.personId === X.people[pi].id && q.status !== 'read'));
  }
  if (d.ddel) { if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = t('Tap again'); return; } await saveNow(); X = await api('DELETE', `/files/${X.id}/docs/${d.ddel}`); return render(); }
  if (b.id === 'addT') { X.people[pi].travel.push({ date: '', country: '', dir: 'entry', port: '', src: 'typed', ok: true }); changed(); return render(); }
  if (d.tdel) { X.people[pi].travel.splice(+d.tdel, 1); changed(); return render(); }
  if (d.tok) { X.people[pi].travel[d.tok].ok = true; changed(); return render(); }
  if (d.ok) { const [sc, pid, k] = d.ok.split(':'); const c = sc === 'a' ? X.app[k] : X.people.find(p => p.id === pid).c[k]; c.ok = true; changed(); return render(); }
  if (d.tv) { const [pid, i] = d.tv.split(':'); X.people.find(p => p.id === pid).travel[+i].ok = true; changed(); return render(); }
  if (b.id === 'verifyAll') { if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = t('I checked every value against the documents — confirm'); return; } for (const p of X.people) { for (const c of Object.values(p.c)) if (!(c.miss && !c.v)) c.ok = true; for (const r of p.travel) r.ok = true; } for (const c of Object.values(X.app)) c.ok = true; changed(); return render(); }
  if (d.send || d.remind) {
    await saveNow();
    const r = await api('POST', `/files/${X.id}/people/${d.send || d.remind}/${d.send ? 'sign' : 'remind'}`, { lang: X.lang || 'English' });
    X = r.file; flash.devLink = ME.features.email ? null : r.devLink; toast(ME.features.email ? t('Signing link emailed.') : t('Signing link created.')); return render();
  }
  if (d.revoke) { X = await api('POST', `/files/${X.id}/people/${d.revoke}/revoke`); return render(); }
  if (b.id === 'repSign') { await saveNow(); X = await api('POST', `/files/${X.id}/rep-sign`); toast(t('Signed as representative.')); return render(); }
  if (b.id === 'exp') {
    await saveNow(); b.disabled = true; $('#expNote').innerHTML = `<span class="spin"></span> ${t('Building the package…')}`;

    const res = await api('POST', `/files/${X.id}/export`, {}, { raw: true });
    const blob = await res.blob();
    const name = decodeURIComponent((res.headers.get('content-disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'application.zip');
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    X = await api('GET', `/files/${X.id}`); return render();
  }
}));
$('#band').addEventListener('click', guard(async e => {
  if (e.target.id !== 'logout') return;
  await saveNow(); await api('POST', '/auth/logout'); ME = null; X = null; LIST = null; LIB = null; go('#login');
}));

offlineBar();
route();
