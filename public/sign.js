// Client signing page. Opened from the personal link in the signing email.
// Every visible string comes from the table T, keyed by the language the representative chose for the client.
import { t, withLang } from '/shared/i18n.js';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = s => document.querySelector(s);
const token = location.pathname.split('/').pop();

const T = {
  English: { t: n => `${n} sent you documents to sign`, intro: 'Read each document. If anything is wrong, don’t sign — contact your representative.', name: 'Type your full name', draw: 'Draw your signature', clear: 'Clear', agree: 'I have read these documents, the information is true, complete and correct, and I agree to sign them electronically.', sign: 'I agree and sign', e1: 'Type your full name.', e2: 'Draw your signature in the box.', e3: 'Tick the box to agree.', done: 'Thank you — your documents are signed', doneP: 'A signed copy has been emailed to you and your representative.', dl: 'Download my signed copy', open: 'Tap each document to read it.', rep: 'Representative', lock: '🔒 Secure signing', page: 'Sign your documents', loading: 'Loading…', bad: 'This link can’t be used', err: 'Something went wrong. Check your connection and try again.', code: 'en' },
  'Français': { t: n => `${n} vous a envoyé des documents à signer`, intro: 'Lisez chaque document. En cas d’erreur, ne signez pas et contactez votre représentant.', name: 'Tapez votre nom complet', draw: 'Dessinez votre signature', clear: 'Effacer', agree: 'J’ai lu ces documents, les renseignements sont vrais, complets et exacts, et j’accepte de les signer électroniquement.', sign: 'J’accepte et je signe', e1: 'Tapez votre nom complet.', e2: 'Dessinez votre signature dans le cadre.', e3: 'Cochez la case pour accepter.', done: 'Merci — vos documents sont signés', doneP: 'Une copie signée vous a été envoyée par courriel, ainsi qu’à votre représentant.', dl: 'Télécharger ma copie signée', open: 'Touchez chaque document pour le lire.', rep: 'Représentant', lock: '🔒 Signature sécurisée', page: 'Signez vos documents', loading: 'Chargement…', bad: 'Ce lien ne peut pas être utilisé', err: 'Une erreur s’est produite. Vérifiez votre connexion et réessayez.', code: 'fr' },
  'Türkçe': { t: n => `${n} size imzalamanız için belgeler gönderdi`, intro: 'Her belgeyi okuyun. Yanlış bir şey varsa imzalamayın, temsilcinizle iletişime geçin.', name: 'Tam adınızı yazın', draw: 'İmzanızı çizin', clear: 'Temizle', agree: 'Bu belgeleri okudum, bilgiler doğru, eksiksiz ve gerçektir; belgeleri elektronik olarak imzalamayı kabul ediyorum.', sign: 'Kabul ediyorum ve imzalıyorum', e1: 'Tam adınızı yazın.', e2: 'İmzanızı kutuya çizin.', e3: 'Kabul etmek için kutuyu işaretleyin.', done: 'Teşekkürler — belgeleriniz imzalandı', doneP: 'İmzalı bir kopya size ve temsilcinize e-postayla gönderildi.', dl: 'İmzalı kopyamı indir', open: 'Okumak için her belgeye dokunun.', rep: 'Temsilci', lock: '🔒 Güvenli imza', page: 'Belgelerinizi imzalayın', loading: 'Yükleniyor…', bad: 'Bu bağlantı kullanılamaz', err: 'Bir sorun oluştu. Bağlantınızı kontrol edip tekrar deneyin.', code: 'tr' },
  'فارسی': { t: n => `${n} مدارکی برای امضا برای شما فرستاده است`, intro: 'هر سند را بخوانید. اگر چیزی نادرست است، امضا نکنید و با نماینده‌تان تماس بگیرید.', name: 'نام کامل خود را تایپ کنید', draw: 'امضای خود را بکشید', clear: 'پاک کردن', agree: 'این مدارک را خوانده‌ام، اطلاعات درست، کامل و صحیح است و با امضای الکترونیکی آن‌ها موافقم.', sign: 'موافقم و امضا می‌کنم', e1: 'نام کامل خود را تایپ کنید.', e2: 'امضای خود را در کادر بکشید.', e3: 'برای موافقت، کادر را علامت بزنید.', done: 'سپاس — مدارک شما امضا شد', doneP: 'یک نسخهٔ امضاشده برای شما و نماینده‌تان ایمیل شد.', dl: 'دریافت نسخهٔ امضاشده', open: 'برای خواندن، روی هر سند بزنید.', rep: 'نماینده', dir: 'rtl', lock: '🔒 امضای امن', page: 'مدارک خود را امضا کنید', loading: 'در حال بارگذاری…', bad: 'این پیوند قابل استفاده نیست', err: 'مشکلی پیش آمد. اتصال خود را بررسی کنید و دوباره تلاش کنید.', code: 'fa' },
  'हिन्दी': { t: n => `${n} ने आपको हस्ताक्षर के लिए दस्तावेज़ भेजे हैं`, intro: 'हर दस्तावेज़ पढ़ें। कुछ गलत हो तो हस्ताक्षर न करें — अपने प्रतिनिधि से संपर्क करें।', name: 'अपना पूरा नाम टाइप करें', draw: 'अपना हस्ताक्षर बनाएँ', clear: 'मिटाएँ', agree: 'मैंने ये दस्तावेज़ पढ़ लिए हैं, जानकारी सत्य, पूर्ण और सही है, और मैं इन पर इलेक्ट्रॉनिक हस्ताक्षर करने के लिए सहमत हूँ।', sign: 'मैं सहमत हूँ और हस्ताक्षर करता/करती हूँ', e1: 'अपना पूरा नाम टाइप करें।', e2: 'बॉक्स में अपना हस्ताक्षर बनाएँ।', e3: 'सहमति के लिए बॉक्स पर टिक करें।', done: 'धन्यवाद — आपके दस्तावेज़ हस्ताक्षरित हो गए', doneP: 'हस्ताक्षरित प्रति आपको और आपके प्रतिनिधि को ईमेल कर दी गई है।', dl: 'मेरी हस्ताक्षरित प्रति डाउनलोड करें', open: 'पढ़ने के लिए हर दस्तावेज़ पर टैप करें।', rep: 'प्रतिनिधि', lock: '🔒 सुरक्षित हस्ताक्षर', page: 'अपने दस्तावेज़ों पर हस्ताक्षर करें', loading: 'लोड हो रहा है…', bad: 'इस लिंक का उपयोग नहीं किया जा सकता', err: 'कुछ गलत हो गया। अपना कनेक्शन जाँचें और फिर से प्रयास करें।', code: 'hi' },
  'Español': { t: n => `${n} le envió documentos para firmar`, intro: 'Lea cada documento. Si algo está mal, no firme y comuníquese con su representante.', name: 'Escriba su nombre completo', draw: 'Dibuje su firma', clear: 'Borrar', agree: 'He leído estos documentos, la información es verdadera, completa y correcta, y acepto firmarlos electrónicamente.', sign: 'Acepto y firmo', e1: 'Escriba su nombre completo.', e2: 'Dibuje su firma en el recuadro.', e3: 'Marque la casilla para aceptar.', done: 'Gracias: sus documentos están firmados', doneP: 'Se envió una copia firmada a usted y a su representante.', dl: 'Descargar mi copia firmada', open: 'Toque cada documento para leerlo.', rep: 'Representante', lock: '🔒 Firma segura', page: 'Firme sus documentos', loading: 'Cargando…', bad: 'Este enlace no se puede usar', err: 'Algo salió mal. Revise su conexión e inténtelo de nuevo.', code: 'es' },
  '中文': { t: n => `${n} 向您发送了待签署的文件`, intro: '请阅读每份文件。如有错误，请勿签署，并联系您的代理人。', name: '输入您的全名', draw: '手写您的签名', clear: '清除', agree: '我已阅读这些文件，所填信息真实、完整、准确，并同意以电子方式签署。', sign: '我同意并签署', e1: '请输入您的全名。', e2: '请在框内手写签名。', e3: '请勾选同意。', done: '谢谢，您的文件已签署', doneP: '已签署的副本已通过电子邮件发送给您和您的代理人。', dl: '下载我的签署副本', open: '点按每份文件即可阅读。', rep: '代理人', lock: '🔒 安全签署', page: '签署您的文件', loading: '加载中…', bad: '此链接无法使用', err: '出现问题。请检查网络连接后重试。', code: 'zh' },
  'العربية': { t: n => `أرسل لك ${n} مستندات للتوقيع`, intro: 'اقرأ كل مستند. إذا كان هناك خطأ فلا توقّع، وتواصل مع ممثلك.', name: 'اكتب اسمك الكامل', draw: 'ارسم توقيعك', clear: 'مسح', agree: 'قرأت هذه المستندات، والمعلومات صحيحة وكاملة ودقيقة، وأوافق على توقيعها إلكترونيًا.', sign: 'أوافق وأوقّع', e1: 'اكتب اسمك الكامل.', e2: 'ارسم توقيعك داخل المربع.', e3: 'ضع علامة في المربع للموافقة.', done: 'شكرًا — تم توقيع مستنداتك', doneP: 'أُرسلت نسخة موقّعة إليك وإلى ممثلك بالبريد الإلكتروني.', dl: 'تنزيل نسختي الموقّعة', open: 'اضغط على كل مستند لقراءته.', rep: 'الممثل', dir: 'rtl', lock: '🔒 توقيع آمن', page: 'وقّع مستنداتك', loading: 'جارٍ التحميل…', bad: 'لا يمكن استخدام هذا الرابط', err: 'حدث خطأ. تحقّق من اتصالك وحاول مرة أخرى.', code: 'ar' },
  'Português': { t: n => `${n} enviou documentos para você assinar`, intro: 'Leia cada documento. Se algo estiver errado, não assine e fale com seu representante.', name: 'Digite seu nome completo', draw: 'Desenhe sua assinatura', clear: 'Limpar', agree: 'Li estes documentos, as informações são verdadeiras, completas e corretas, e concordo em assiná-los eletronicamente.', sign: 'Concordo e assino', e1: 'Digite seu nome completo.', e2: 'Desenhe sua assinatura no quadro.', e3: 'Marque a caixa para concordar.', done: 'Obrigado — seus documentos foram assinados', doneP: 'Uma cópia assinada foi enviada por e-mail para você e seu representante.', dl: 'Baixar minha cópia assinada', open: 'Toque em cada documento para ler.', rep: 'Representante', lock: '🔒 Assinatura segura', page: 'Assine seus documentos', loading: 'Carregando…', bad: 'Este link não pode ser usado', err: 'Algo deu errado. Verifique sua conexão e tente novamente.', code: 'pt' },
};

/** The table for a language name ('Français') or a browser code ('fr-CA'); English if there is none. */
const pick = l => T[l] || Object.values(T).find(x => String(l || '').toLowerCase().split('-')[0] === x.code) || T.English;
let L = pick(navigator.language);
/** Apply the language to the page itself: lang/dir attributes, tab title and the header. */
function applyLang() {
  document.documentElement.lang = L.code;
  document.documentElement.dir = L.dir || 'ltr';
  document.title = `${L.page} — Landed`;
  $('#lock').textContent = L.lock;
}
applyLang();
$('#title').textContent = L.loading;
// Licence classes are stored in English; show them in French on the French page.
const roleText = r => (L.code === 'fr' ? withLang('fr', () => t(r)) : r);
function initPad(c) {
  const r = c.getBoundingClientRect(), d = devicePixelRatio || 1;
  c.width = r.width * d; c.height = r.height * d;
  const x = c.getContext('2d'); x.scale(d, d); x.lineWidth = 2.4; x.lineCap = 'round'; x.strokeStyle = '#0b1530';
  let on = false; c.dataset.ink = '';
  // Map the finger to the canvas even if its on-screen size changed since setup (an iPad rotated, a window resized).
  const p = e => { const b = c.getBoundingClientRect(); return [(e.clientX - b.left) * r.width / b.width, (e.clientY - b.top) * r.height / b.height]; };
  c.onpointerdown = e => { on = true; c.setPointerCapture(e.pointerId); x.beginPath(); x.moveTo(...p(e)); };
  c.onpointermove = e => { if (!on) return; x.lineTo(...p(e)); x.stroke(); c.dataset.ink = '1'; };
  c.onpointerup = c.onpointercancel = () => { on = false; };
}

function docHTML(d, i) {
  const body = d.sections ? d.sections.map(s => `<h4 style="margin:12px 0 4px">${esc(s.h)}</h4><p style="margin:0">${esc(s.p)}</p>`).join('')
    : `<table><tbody>${d.fields.map(([k, v]) => `<tr><td class="mute">${esc(k)}</td><td><b>${esc(v || '—')}</b></td></tr>`).join('')}</tbody></table>${d.note ? `<p>${esc(d.note)}</p>` : ''}`;
  return `<details class="pd" ${i === 0 ? 'open' : ''}><summary>${esc(d.label || d.code)} · ${esc(d.title)}</summary><div style="font-size:15px;padding:8px 0">${body}</div></details>`;
}

function show(v) {
  L = pick(v.lang);
  applyLang();
  $('#title').textContent = v.status === 'signed' ? L.done : L.t(v.rep.name || L.rep);
  if (v.status === 'signed') {
    $('#main').innerHTML = `<div class="panel"><p>${esc(L.doneP)}</p><p><a class="pri" href="/api/sign/${esc(token)}/pdf" style="display:inline-block;padding:12px 18px;border-radius:8px;background:#0b1f4b;color:#fff;text-decoration:none;font-weight:600">${esc(L.dl)}</a></p></div>`;
    return;
  }
  $('#main').innerHTML = `<div class="panel"><p class="mute">${esc(v.application)} · ${esc(v.signer)}</p><p>${esc(L.intro)}</p><p class="mute">${esc(L.open)}</p>${v.docs.map(docHTML).join('')}
<p class="mute" style="margin-top:14px">${esc(L.rep)}${L.code === 'fr' ? '\u00A0' : ''}: ${esc(v.rep.name)} · ${esc(roleText(v.rep.role))} · ${esc(v.rep.lic)} · ${esc(v.rep.firm)}</p></div>
<div class="panel"><label>${esc(L.name)}<input id="cName" autocomplete="name" value=""></label><label style="margin-top:12px">${esc(L.draw)}</label><canvas class="pad" id="pad" aria-label="${esc(L.draw)}"></canvas><button id="clr" style="margin-top:6px">${esc(L.clear)}</button>
<label class="check" style="margin-top:14px"><input type="checkbox" id="cAgree"><span>${esc(L.agree)}</span></label>
<button class="pri" id="go" style="width:100%;margin-top:8px">${esc(L.sign)}</button><p id="cErr" class="formerr" role="alert"></p></div>`;
  initPad($('#pad'));
  $('#clr').onclick = () => initPad($('#pad'));
  $('#go').onclick = async () => {
    const nm = $('#cName').value.trim(), c = $('#pad'), er = $('#cErr');
    if (nm.length < 2) return (er.textContent = L.e1);
    if (!c.dataset.ink) return (er.textContent = L.e2);
    if (!$('#cAgree').checked) return (er.textContent = L.e3);
    $('#go').disabled = true; er.textContent = '';
    try {
      const r = await fetch(`/api/sign/${token}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: nm, signature: c.toDataURL('image/png'), agree: true }) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || L.err);
      show(data);
      scrollTo(0, 0);
    } catch (e) { er.textContent = e instanceof TypeError ? L.err : e.message; $('#go').disabled = false; }
  };
}

(async () => {
  try {
    const r = await fetch(`/api/sign/${token}`);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || L.err);
    show(data);
  } catch (e) {
    $('#title').textContent = L.bad;
    $('#main').innerHTML = `<div class="panel"><p>${esc(e instanceof TypeError ? L.err : e.message)}</p></div>`;
  }
})();
