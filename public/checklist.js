// The client's checklist page: send each document from the phone, answer a few questions.
// Everything shown comes from the server in the client's language (see server/routes/checklist.js).
import { checkPhoto } from '/quality.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const token = location.pathname.split('/').pop();
const CODES = { English: 'en', 'Français': 'fr', 'Türkçe': 'tr', 'فارسی': 'fa', 'हिन्दी': 'hi', 'Español': 'es', '中文': 'zh', 'العربية': 'ar', 'Português': 'pt' };
// Before the server answers, the two link problems still need words: English and the browser’s language if it’s French.
const EARLY = {
  en: { invalid: 'This link is not valid. Check that you opened the full link from the email.', expired: 'This link has expired or was replaced. Check your email for a newer link, or contact your consultant.', net: 'This page could not load. Check your internet and try again.' },
  fr: { invalid: 'Ce lien n’est pas valide. Vérifiez que vous avez ouvert le lien complet du courriel.', expired: 'Ce lien a expiré ou a été remplacé. Cherchez un lien plus récent dans vos courriels, ou contactez votre consultant.', net: 'La page n’a pas pu se charger. Vérifiez votre connexion Internet et réessayez.' },
};
const early = EARLY[(navigator.language || 'en').slice(0, 2)] || EARLY.en;
let V, U;

function fail(msg) { $('#title').textContent = '—'; $('#main').innerHTML = `<div class="panel"><p>${esc(msg)}</p></div>`; }

async function load() {
  let r;
  try { r = await fetch(`/api/checklist/${encodeURIComponent(token)}`, { cache: 'no-store' }); } catch { return fail(early.net); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) return fail(early[data.error] || data.error || early.net);
  V = data; U = data.ui;
  document.documentElement.lang = CODES[V.lang] || 'en';
  document.documentElement.dir = V.dir;
  document.title = `${U.pageTitle} — Landed`;
  $('#lock').textContent = `🔒 ${U.secure}`;
  $('#title').textContent = U.pageTitle;
  render();
}

const fill = (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
const sentText = n => (n === 1 ? U.sent : fill(U.sentN, { n }));

function render() {
  const contact = [V.rep.email, V.rep.phone].filter(Boolean).map(esc).join(' · ');
  const tips = ['tip1', 'tip2', 'tip3', 'tip4', 'tip5'].map(k => `<li>${esc(U[k])}</li>`).join('');
  $('#main').innerHTML = `
<div class="panel"><p class="mute">${esc(V.application)} · ${esc(V.names)}</p><p>${esc(U.pageIntro)}</p>
<details class="pd"><summary>${esc(U.tipsTitle)}</summary><ul style="margin:8px 0">${tips}</ul></details></div>
<div class="panel"><h2>${esc(U.listTitle)}</h2><ol class="cl">${V.docs.map((d, i) => `
<li class="cl-item ${d.sent ? 'got' : ''}" data-i="${i}"><div class="cl-head"><b>${esc(d.title)}</b><span class="cl-sent" aria-live="polite">${d.sent ? esc(sentText(d.sent)) : ''}</span></div>
<p class="cl-how">${esc(d.how)}</p>
<label class="pri cl-btn"><input type="file" accept="image/*,application/pdf" data-i="${i}" hidden><span>${esc(d.sent ? U.addMore : U.addFile)}</span></label>
<p class="cl-msg" role="status"></p></li>`).join('')}</ol></div>
${V.info.length ? `<div class="panel"><h2>${esc(U.infoTitle)}</h2><p>${esc(U.infoBody)}</p>${V.info.map(q => `
<label class="cl-q"><b>${esc(q.title)}</b><span class="mute">${esc(q.how)}</span><textarea rows="4" maxlength="5000" data-k="${esc(q.key)}" placeholder="${esc(U.typeHere)}">${esc(V.answers[q.key] || '')}</textarea></label>`).join('')}
<button class="pri" id="saveA" style="width:100%">${esc(U.answersSave)}</button><p id="aMsg" role="status"></p></div>` : ''}
<div class="panel"><p>${esc(fill(U.done, { rep: V.rep.name }))}</p><p class="mute">${esc(fill(U.from, { rep: V.rep.name, firm: V.rep.firm }))}${contact ? `<br>${esc(U.contact)}: ${contact}` : ''}</p></div>`;
  for (const inp of document.querySelectorAll('input[type=file]')) inp.onchange = () => send(inp);
  const sa = $('#saveA');
  if (sa) sa.onclick = saveAnswers;
}

async function send(inp) {
  const f = inp.files[0];
  if (!f) return;
  const li = inp.closest('li'), d = V.docs[+inp.dataset.i], msg = li.querySelector('.cl-msg'), btn = li.querySelector('.cl-btn span');
  msg.className = 'cl-msg';
  if (f.size > V.maxMb * 1024 * 1024) { msg.textContent = U.tooBig; msg.classList.add('bad'); inp.value = ''; return; }
  if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.type)) { msg.textContent = U.badType; msg.classList.add('bad'); inp.value = ''; return; }
  btn.textContent = U.sending; li.classList.add('busy');
  const q = await checkPhoto(f).catch(() => ({ ok: true, issues: [] }));
  const fd = new FormData(); fd.append('item', d.key); fd.append('file', f);
  try {
    const r = await fetch(`/api/checklist/${encodeURIComponent(token)}/upload`, { method: 'POST', body: fd });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(U[data.error] || early[data.error] || data.error || U.sendFailed);
    d.sent = data.sent;
    li.classList.add('got');
    li.querySelector('.cl-sent').textContent = sentText(d.sent);
    // The quality words are English only, so leave them out: the sentence already says what to do.
    msg.textContent = q.ok ? '' : U.blurry.replace(/\s*[(（]\s*\{problems\}\s*[)）]/, '').replace('{problems}', '');
    if (!q.ok) msg.classList.add('warn');
  } catch (e) {
    msg.textContent = e.message === 'Failed to fetch' || e.name === 'TypeError' ? U.sendFailed : e.message; msg.classList.add('bad');
  } finally {
    li.classList.remove('busy'); btn.textContent = d.sent ? U.addMore : U.addFile; inp.value = '';
  }
}

async function saveAnswers() {
  const answers = {};
  for (const t of document.querySelectorAll('textarea[data-k]')) answers[t.dataset.k] = t.value;
  const m = $('#aMsg'), b = $('#saveA');
  b.disabled = true; m.className = ''; m.textContent = U.sending;
  try {
    const r = await fetch(`/api/checklist/${encodeURIComponent(token)}/answers`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ answers }) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(early[data.error] || data.error || U.sendFailed);
    m.textContent = fill(U.answersSaved, { rep: V.rep.name }); m.className = 'ok';
  } catch (e) { m.textContent = e.name === 'TypeError' ? U.sendFailed : e.message; m.className = 'bad'; } finally { b.disabled = false; }
}

load();
