// Quick photo check in the browser, before anything is uploaded: is the picture
// blurry, too dark, overexposed or too small to read? Free, instant and private —
// the image never leaves the device for this check.
//
// Sharpness is the variance of the Laplacian (edge strength) on a grey,
// downscaled copy: sharp text has strong edges, a blurry photo has weak ones.

import { t } from '/shared/i18n.js';

const MAX = 1000; // analyse at most this many pixels wide, so phones stay fast

// Tuned on test photos: sharp ≈ 600–1500, 1px blur ≈ 100, 2px blur ≈ 10. Only clearly blurry photos are flagged.
export const LIMITS = { blur: 40, dark: 60, bright: 235, minSide: 600 };

export async function checkPhoto(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return { ok: true, issues: [] }; // PDFs are checked by the reader
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { return { ok: true, issues: [] }; }
  const W = bmp.width, H = bmp.height;
  const scale = Math.min(1, MAX / W);
  const w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  const grey = new Float32Array(w * h);
  let sum = 0;
  for (let i = 0, j = 0; i < px.length; i += 4, j++) { const v = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]; grey[j] = v; sum += v; }
  const brightness = sum / grey.length;
  let n = 0, m = 0, m2 = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = grey[i - w] + grey[i + w] + grey[i - 1] + grey[i + 1] - 4 * grey[i];
      n++; const d = lap - m; m += d / n; m2 += d * (lap - m);
    }
  }
  const sharpness = n > 1 ? m2 / (n - 1) : 0;
  const issues = [];
  if (Math.min(W, H) < LIMITS.minSide) issues.push('too small');
  if (brightness < LIMITS.dark) issues.push('too dark');
  else if (brightness > LIMITS.bright) issues.push('washed out');
  if (sharpness < LIMITS.blur) issues.push('blurry');
  bmp.close?.();
  // issues: stable English codes ('too small', 'too dark', 'washed out', 'blurry'); labels: the same, translated for display.
  return { ok: !issues.length, issues, labels: issues.map(i => t(i)), sharpness: Math.round(sharpness), brightness: Math.round(brightness), width: W, height: H };
}

/** The warning shown to the consultant for one photo, in the current language: "IMG_1.jpg looks blurry and too dark". */
export const photoWarning = (fileName, check) => t('{file} looks {problems}', { file: fileName, problems: (check?.issues || []).map(i => t(i)).join(` ${t('and')} `) });
