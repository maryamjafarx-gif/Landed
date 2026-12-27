// Outbound email over SMTP (works with Postmark, SendGrid, Amazon SES, Mailgun,
// Microsoft 365, Google Workspace…). Without SMTP settings, emails are printed
// to the server log instead of sent, so development works without a provider.
import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { q, one } from '../db.js';
import { enc, uuid } from './crypto.js';
import { t } from '../../public/shared/i18n.js';

let transport;
const getTransport = () => transport ||= nodemailer.createTransport({
  host: config.mail.host, port: config.mail.port, secure: config.mail.secure,
  auth: config.mail.user ? { user: config.mail.user, pass: config.mail.pass } : undefined,
});
export const mailConfigured = () => !!config.mail.host;
export const sentLog = [];

/** A Landed user's language for emails ('en' or 'fr'), by user id or email address. Anyone else gets English. */
export async function userLang({ id, email } = {}) {
  const u = id ? await one('SELECT lang FROM users WHERE id=$1', [id]) : email ? await one('SELECT lang FROM users WHERE email=$1', [String(email).toLowerCase()]) : null;
  return u?.lang === 'fr' ? 'fr' : 'en';
} // last emails, for tests and development

const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Simple branded HTML around paragraphs and an optional button. */
export function layout({ heading, paras = [], button, foot, dir = 'ltr' }) {
  const p = paras.map(t => `<p style="margin:0 0 14px">${escapeHtml(t)}</p>`).join('');
  const b = button ? `<p style="margin:22px 0"><a href="${escapeHtml(button.url)}" style="background:#0b1f4b;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:600;display:inline-block">${escapeHtml(button.label)}</a></p><p style="font-size:12px;color:#667;word-break:break-all">${escapeHtml(button.url)}</p>` : '';
  return `<!doctype html><html dir="${dir}"><body style="margin:0;background:#f3f5f9;font:15px/1.55 -apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0b1530"><div style="max-width:560px;margin:0 auto;padding:24px"><div style="background:#0b1f4b;color:#fff;padding:14px 20px;border-radius:12px 12px 0 0;font-weight:700;letter-spacing:.03em">LANDED</div><div style="background:#fff;padding:24px 20px;border-radius:0 0 12px 12px"><h2 style="margin:0 0 14px;font-size:20px">${escapeHtml(heading)}</h2>${p}${b}${foot ? `<p style="font-size:12px;color:#667;margin-top:20px">${escapeHtml(foot)}</p>` : ''}</div></div></body></html>`;
}

export async function sendMail({ to, subject, html, text, attachments, firmId = null, replyTo }) {
  const id = uuid();
  let status = 'logged', error = null;
  if (mailConfigured()) {
    try {
      await getTransport().sendMail({ from: config.mail.from, to, subject, html, text, attachments, replyTo });
      status = 'sent';
    } catch (e) {
      status = 'failed'; error = String(e.message || e).slice(0, 500);
    }
  } else if (config.env !== 'test') {
    console.log(`\n[email not sent — SMTP not configured]\nTo: ${to}\nSubject: ${subject}\n${text || ''}\n`);
  }
  sentLog.unshift({ to, subject, text, html, attachments: (attachments || []).map(a => a.filename), status });
  sentLog.length = Math.min(sentLog.length, 50);
  await q('INSERT INTO email_outbox(id,firm_id,to_enc,subject_enc,status,error) VALUES ($1,$2,$3,$4,$5,$6)', [id, firmId, enc(to), enc(subject), status, error]);
  if (status === 'failed') throw Object.assign(new Error(t('Email could not be sent: {error}', { error })), { status: 502, expose: true });
  return status;
}

/* ---------- signing email in the client's language ---------- */
const T = {
  English: { s: (r) => `${r} sent you documents to sign`, h: n => `Hello ${n},`, b: (r, f, a) => `${r} (${f}) has prepared documents for your ${a} application. Please read them and sign online. It takes a few minutes and you don't need an account.`, btn: 'Review and sign', exp: d => `This link is personal and expires on ${d}. Do not forward it.`, portal: 'Some forms are signed separately in the IRCC portal: you will be asked to type your full name there. Your representative will guide you.', rem: 'Reminder: ', done: 'Your signed documents are attached. Keep them for your records.', doneS: 'Your signed documents' },
  'Français': { s: (r) => `${r} vous a envoyé des documents à signer`, h: n => `Bonjour ${n},`, b: (r, f, a) => `${r} (${f}) a préparé des documents pour votre demande (${a}). Veuillez les lire et les signer en ligne. Cela prend quelques minutes et aucun compte n'est nécessaire.`, btn: 'Lire et signer', exp: d => `Ce lien est personnel et expire le ${d}. Ne le transférez pas.`, portal: 'Certains formulaires se signent séparément dans le portail d’IRCC : vous devrez y taper votre nom complet. Votre représentant vous guidera.', rem: 'Rappel : ', done: 'Vos documents signés sont joints. Conservez-les.', doneS: 'Vos documents signés' },
  'Türkçe': { s: (r) => `${r} size imzalamanız için belgeler gönderdi`, h: n => `Merhaba ${n},`, b: (r, f, a) => `${r} (${f}), ${a} başvurunuz için belgeler hazırladı. Lütfen belgeleri okuyup çevrimiçi imzalayın. Birkaç dakika sürer, hesap açmanız gerekmez.`, btn: 'İncele ve imzala', exp: d => `Bu bağlantı size özeldir ve ${d} tarihinde sona erer. Başkasına iletmeyin.`, portal: 'Bazı formlar IRCC portalında ayrıca imzalanır: orada tam adınızı yazmanız istenecek. Temsilciniz size yol gösterecek.', rem: 'Hatırlatma: ', done: 'İmzalı belgeleriniz ektedir. Lütfen saklayın.', doneS: 'İmzalı belgeleriniz' },
  'فارسی': { s: (r) => `${r} مدارکی برای امضا برای شما فرستاده است`, h: n => `${n} عزیز، سلام`, b: (r, f, a) => `${r} (${f}) مدارکی برای درخواست ${a} شما آماده کرده است. لطفاً آن‌ها را بخوانید و به‌صورت آنلاین امضا کنید. چند دقیقه طول می‌کشد و به حساب کاربری نیاز ندارید.`, btn: 'مشاهده و امضا', exp: d => `این پیوند شخصی است و در تاریخ ${d} منقضی می‌شود. آن را برای کسی نفرستید.`, portal: 'برخی فرم‌ها جداگانه در پورتال IRCC امضا می‌شوند: در آنجا باید نام کامل خود را تایپ کنید. نماینده‌تان شما را راهنمایی می‌کند.', rem: 'یادآوری: ', done: 'مدارک امضاشدهٔ شما پیوست شده است. آن‌ها را نگه دارید.', doneS: 'مدارک امضاشدهٔ شما', dir: 'rtl' },
  'हिन्दी': { s: (r) => `${r} ने आपको हस्ताक्षर के लिए दस्तावेज़ भेजे हैं`, h: n => `नमस्ते ${n},`, b: (r, f, a) => `${r} (${f}) ने आपके ${a} आवेदन के लिए दस्तावेज़ तैयार किए हैं। कृपया उन्हें पढ़ें और ऑनलाइन हस्ताक्षर करें। इसमें कुछ ही मिनट लगते हैं और खाते की ज़रूरत नहीं है।`, btn: 'देखें और हस्ताक्षर करें', exp: d => `यह लिंक व्यक्तिगत है और ${d} को समाप्त हो जाएगा। इसे किसी को न भेजें।`, portal: 'कुछ फ़ॉर्म IRCC पोर्टल में अलग से हस्ताक्षरित होते हैं: वहाँ आपको अपना पूरा नाम टाइप करना होगा। आपके प्रतिनिधि आपका मार्गदर्शन करेंगे।', rem: 'अनुस्मारक: ', done: 'आपके हस्ताक्षरित दस्तावेज़ संलग्न हैं। इन्हें सुरक्षित रखें।', doneS: 'आपके हस्ताक्षरित दस्तावेज़' },
  'Español': { s: (r) => `${r} le envió documentos para firmar`, h: n => `Hola ${n}:`, b: (r, f, a) => `${r} (${f}) preparó documentos para su solicitud de ${a}. Léalos y fírmelos en línea. Toma unos minutos y no necesita una cuenta.`, btn: 'Revisar y firmar', exp: d => `Este enlace es personal y vence el ${d}. No lo reenvíe.`, portal: 'Algunos formularios se firman aparte en el portal de IRCC: allí deberá escribir su nombre completo. Su representante le guiará.', rem: 'Recordatorio: ', done: 'Se adjuntan sus documentos firmados. Consérvelos.', doneS: 'Sus documentos firmados' },
  '中文': { s: (r) => `${r} 向您发送了待签署的文件`, h: n => `${n}，您好：`, b: (r, f, a) => `${r}（${f}）已为您的 ${a} 申请准备好文件。请阅读并在线签署。只需几分钟，无需注册账户。`, btn: '查看并签署', exp: d => `此链接仅供您本人使用，将于 ${d} 失效。请勿转发。`, portal: '部分表格需在 IRCC 门户网站单独签署：届时需要输入您的全名。您的代理人会为您指导。', rem: '提醒：', done: '已附上您签署的文件，请妥善保存。', doneS: '您已签署的文件' },
  'العربية': { s: (r) => `أرسل لك ${r} مستندات للتوقيع`, h: n => `مرحبًا ${n}،`, b: (r, f, a) => `أعدّ ${r} (${f}) مستندات لطلبك (${a}). يُرجى قراءتها وتوقيعها عبر الإنترنت. يستغرق ذلك بضع دقائق ولا تحتاج إلى حساب.`, btn: 'المراجعة والتوقيع', exp: d => `هذا الرابط شخصي وتنتهي صلاحيته في ${d}. لا تُعِد توجيهه.`, portal: 'تُوقَّع بعض النماذج بشكل منفصل في بوابة IRCC: سيُطلب منك كتابة اسمك الكامل هناك. سيرشدك ممثلك.', rem: 'تذكير: ', done: 'مستنداتك الموقّعة مرفقة. احتفظ بها.', doneS: 'مستنداتك الموقّعة', dir: 'rtl' },
  'Português': { s: (r) => `${r} enviou documentos para você assinar`, h: n => `Olá, ${n}.`, b: (r, f, a) => `${r} (${f}) preparou documentos para o seu pedido de ${a}. Leia-os e assine on-line. Leva poucos minutos e não é preciso criar conta.`, btn: 'Revisar e assinar', exp: d => `Este link é pessoal e expira em ${d}. Não o encaminhe.`, portal: 'Alguns formulários são assinados à parte no portal do IRCC: lá você precisará digitar seu nome completo. Seu representante vai orientar você.', rem: 'Lembrete: ', done: 'Seus documentos assinados estão em anexo. Guarde-os.', doneS: 'Seus documentos assinados' },
};
export const tr = lang => T[lang] || T.English;

export function signEmail({ lang, signer, rep, firm, application, url, expires, portal, reminder }) {
  const L = tr(lang);
  const d = new Date(expires).toISOString().slice(0, 10);
  const subject = (reminder ? L.rem : '') + L.s(rep);
  const paras = [L.h(signer), L.b(rep, firm, application), ...(portal ? [L.portal] : [])];
  const foot = L.exp(d);
  const html = layout({ heading: L.s(rep), paras, button: { label: L.btn, url }, foot, dir: L.dir || 'ltr' });
  const text = [...paras, '', `${L.btn}: ${url}`, '', foot].join('\n');
  return { subject, html, text };
}
