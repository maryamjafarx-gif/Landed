// PDF generation: signed packets (with a certificate of completion), per-form
// fill sheets for the application package, and audit trail exports.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'fonts');
const REG = fs.readFileSync(path.join(dir, 'DejaVuSans.ttf'));
const BOLD = fs.readFileSync(path.join(dir, 'DejaVuSans-Bold.ttf'));
const glyphs = fontkit.create(REG);
// Characters the bundled font can't draw (e.g. CJK) are replaced, never dropped silently.
const safe = s => Array.from(String(s ?? '')).map(ch => (ch === '\n' || glyphs.hasGlyphForCodePoint(ch.codePointAt(0)) ? ch : '?')).join('');

const INK = rgb(0.04, 0.08, 0.19), MUTE = rgb(0.34, 0.38, 0.48), BAND = rgb(0.04, 0.12, 0.29), LINE = rgb(0.85, 0.87, 0.91);
const W = 612, H = 792, M = 54;

class Writer {
  static async create(title) {
    const w = new Writer();
    w.doc = await PDFDocument.create();
    w.doc.registerFontkit(fontkit);
    w.doc.setTitle(title); w.doc.setProducer('Landed'); w.doc.setCreator('Landed');
    w.f = await w.doc.embedFont(REG, { subset: true });
    w.b = await w.doc.embedFont(BOLD, { subset: true });
    w.title = title;
    w.newPage();
    return w;
  }
  newPage() {
    this.page = this.doc.addPage([W, H]);
    this.page.drawRectangle({ x: 0, y: H - 34, width: W, height: 34, color: BAND });
    this.page.drawText('LANDED', { x: M, y: H - 22, size: 10, font: this.b, color: rgb(1, 1, 1) });
    this.page.drawText(safe(this.title).slice(0, 80), { x: M + 60, y: H - 22, size: 9, font: this.f, color: rgb(0.8, 0.84, 0.93) });
    this.y = H - 64;
  }
  ensure(h) { if (this.y - h < M) this.newPage(); }
  lines(text, size, font, width) {
    const out = [];
    for (const para of safe(text).split('\n')) {
      let line = '';
      for (const word of para.split(/\s+/)) {
        const t = line ? line + ' ' + word : word;
        if (font.widthOfTextAtSize(t, size) <= width) line = t;
        else {
          if (line) out.push(line);
          let wd = word;
          while (font.widthOfTextAtSize(wd, size) > width) { // hard-wrap very long tokens
            let i = wd.length; while (i > 1 && font.widthOfTextAtSize(wd.slice(0, i), size) > width) i--;
            out.push(wd.slice(0, i)); wd = wd.slice(i);
          }
          line = wd;
        }
      }
      out.push(line);
    }
    return out;
  }
  text(t, { size = 10.5, bold = false, color = INK, gap = 4, x = M, width = W - 2 * M } = {}) {
    const font = bold ? this.b : this.f;
    for (const l of this.lines(t, size, font, width)) {
      this.ensure(size + 3);
      this.page.drawText(l, { x, y: this.y - size, size, font, color });
      this.y -= size + 3.5;
    }
    this.y -= gap;
  }
  h(t, size = 15) { this.ensure(size + 30); this.y -= 6; this.text(t, { size, bold: true, gap: 6 }); }
  rule() { this.ensure(10); this.page.drawLine({ start: { x: M, y: this.y }, end: { x: W - M, y: this.y }, thickness: 0.7, color: LINE }); this.y -= 10; }
  table(rows, labelW = 190) {
    for (const [k, v] of rows) {
      const lv = this.lines(v || '—', 10, this.b, W - 2 * M - labelW), lk = this.lines(k, 9.5, this.f, labelW - 10);
      const hgt = Math.max(lv.length, lk.length) * 13.5 + 6;
      this.ensure(hgt);
      lk.forEach((l, i) => this.page.drawText(l, { x: M, y: this.y - 10 - i * 13.5, size: 9.5, font: this.f, color: MUTE }));
      lv.forEach((l, i) => this.page.drawText(l, { x: M + labelW, y: this.y - 10 - i * 13.5, size: 10, font: this.b, color: INK }));
      this.y -= hgt;
      this.page.drawLine({ start: { x: M, y: this.y + 2 }, end: { x: W - M, y: this.y + 2 }, thickness: 0.4, color: LINE });
    }
    this.y -= 8;
  }
  async image(dataUrl, { width = 200, height = 60, label } = {}) {
    const m = /^data:image\/png;base64,(.+)$/.exec(dataUrl || '');
    this.ensure(height + 26);
    if (m) {
      const img = await this.doc.embedPng(Buffer.from(m[1], 'base64'));
      const s = Math.min(width / img.width, height / img.height);
      this.page.drawImage(img, { x: M, y: this.y - img.height * s, width: img.width * s, height: img.height * s });
    }
    this.y -= height + 2;
    this.page.drawLine({ start: { x: M, y: this.y }, end: { x: M + width + 40, y: this.y }, thickness: 0.7, color: MUTE });
    this.y -= 4;
    if (label) this.text(label, { size: 9, color: MUTE });
  }
  footer() {
    const pages = this.doc.getPages();
    pages.forEach((p, i) => p.drawText(`Page ${i + 1} of ${pages.length}`, { x: W - M - 60, y: 28, size: 8, font: this.f, color: MUTE }));
  }
  async save() { this.footer(); return Buffer.from(await this.doc.save()); }
}

const iso = d => new Date(d).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';

/** Render the documents a signer saw, with their signature, plus a certificate page. */
export async function signedPacketPdf(snap, s) {
  const w = await Writer.create(`Signed documents — ${snap.signer}`);
  w.h(`${snap.application} · ${snap.where}`, 17);
  w.text(`Signer: ${snap.signer}`, { color: MUTE, gap: 2 });
  w.text(`Representative: ${snap.rep.name} (${snap.rep.role}, licence ${snap.rep.lic}), ${snap.rep.firm}`, { color: MUTE });
  for (const d of snap.docs) {
    w.rule();
    w.h(`${d.code} · ${d.title}`, 13);
    if (d.sections) for (const sct of d.sections) { w.text(sct.h, { bold: true, gap: 1 }); w.text(sct.p); }
    else { w.table(d.fields); if (d.note) w.text(d.note); }
    if (s.signature) await w.image(s.signature, { label: `Signed electronically by ${s.signedName} on ${iso(s.signedAt)}` });
    if (d.repSigned && s.repSignature) await w.image(s.repSignature, { label: `Representative: ${snap.rep.name}, signed ${iso(d.repSigned)}` });
  }
  w.newPage();
  w.h('Certificate of completion', 17);
  w.table([
    ['Signer name (as typed)', s.signedName], ['Signer email', s.email], ['Signed at', s.signedAt ? iso(s.signedAt) : 'Not signed'],
    ['Link sent at', iso(s.sentAt)], ['First viewed at', s.viewedAt ? iso(s.viewedAt) : '—'],
    ['IP address', s.ip || '—'], ['Device / browser', s.ua || '—'],
    ['Documents', snap.docs.map(d => d.code).join(', ')],
    ['Content fingerprint (SHA-256)', s.snapshotHash],
  ]);
  w.text(`Declaration accepted: “${snap.declaration}”`);
  w.text('The fingerprint is computed over exactly what the signer was shown. Any later change to the file produces a different fingerprint, and Landed asks for a new signature.', { size: 9, color: MUTE });
  return w.save();
}

/** One fill sheet per form, for the representative to enter or upload. */
export async function formSheetPdf({ application, where, person, role, form, rows, channel, signature, signedAt }) {
  const w = await Writer.create(`${form.code} — ${person}`);
  w.h(`${form.code} · ${form.t}`, 16);
  w.text(`${application} · ${where} · ${person} (${role})`, { color: MUTE });
  w.text(channel === 'portal' ? 'IRCC portal web form: enter these values in the portal. The applicant signs there by typing their full name.'
    : channel === 'online' ? 'Online application: enter these values in the online form.'
      : 'PDF form: transfer these values to the current official IRCC PDF, validate it, and attach the signed copy from this package.', { size: 9.5, color: MUTE });
  w.rule();
  w.table(rows);
  if (signature) await w.image(signature, { label: `Signed electronically ${iso(signedAt)} — see the signed packet for the certificate.` });
  return w.save();
}

export async function auditPdf(title, entries) {
  const w = await Writer.create(title);
  w.h(title, 15);
  w.table(entries.map(e => [iso(e.t), `${e.m}${e.ip ? ` (${e.ip})` : ''}`]), 150);
  return w.save();
}
