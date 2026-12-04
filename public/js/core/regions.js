// Privacy blur: destructively blurs/pixelates regions of an RGBA frame. Used at render/export time so
// nothing readable remains in the exported pixels. Regions are normalised to the visible (cropped) image: x,y,w,h in 0..1.
import { blurRGBA, hasTransparency, premultiply, unpremultiply, clamp } from './imaging.js';

export function blurStrengthPx(w, h, amount) { return Math.max(2, Math.round((amount / 100) * Math.max(w, h) / 4)); }
export function pixelBlockPx(w, h, amount) { return Math.max(4, Math.round(Math.max(w, h) * (0.03 + 0.12 * (amount / 100)))); }

export function applyRegions(img, regions) {
  const { width: W, height: H, data } = img;
  for (const r of regions || []) {
    const x0 = clamp(Math.floor(r.x * W), 0, W), y0 = clamp(Math.floor(r.y * H), 0, H), x1 = clamp(Math.ceil((r.x + r.w) * W), 0, W), y1 = clamp(Math.ceil((r.y + r.h) * H), 0, H);
    const rw = x1 - x0, rh = y1 - y0; if (rw < 2 || rh < 2) continue;
    const sub = new Uint8ClampedArray(rw * rh * 4);
    for (let y = 0; y < rh; y++) sub.set(data.subarray(((y0 + y) * W + x0) * 4, ((y0 + y) * W + x0 + rw) * 4), y * rw * 4);
    const alpha = hasTransparency(sub); if (alpha) premultiply(sub);
    if (r.mode === 'pixelate') pixelate(sub, rw, rh, pixelBlockPx(rw, rh, r.amount ?? 60)); else blurRGBA(sub, rw, rh, blurStrengthPx(rw, rh, r.amount ?? 60), 3);
    if (alpha) unpremultiply(sub);
    const ellipse = r.shape === 'ellipse';
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        let k = 1;
        if (ellipse) { const nx = (x + 0.5 - rw / 2) / (rw / 2), ny = (y + 0.5 - rh / 2) / (rh / 2), d = nx * nx + ny * ny; if (d > 1) continue; if (d > 0.9) k = 1 - (d - 0.9) / 0.1; }
        const s = (y * rw + x) * 4, o = ((y0 + y) * W + x0 + x) * 4;
        if (k >= 1) { data[o] = sub[s]; data[o + 1] = sub[s + 1]; data[o + 2] = sub[s + 2]; data[o + 3] = sub[s + 3]; }
        else for (let c = 0; c < 4; c++) data[o + c] = data[o + c] + (sub[s + c] - data[o + c]) * k;
      }
    }
  }
  return img;
}

function pixelate(d, w, h, block) {
  for (let by = 0; by < h; by += block) {
    for (let bx = 0; bx < w; bx += block) {
      const ex = Math.min(w, bx + block), ey = Math.min(h, by + block); let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let y = by; y < ey; y++) for (let x = bx; x < ex; x++) { const i = (y * w + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; a += d[i + 3]; n++; }
      r /= n; g /= n; b /= n; a /= n;
      for (let y = by; y < ey; y++) for (let x = bx; x < ex; x++) { const i = (y * w + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a; }
    }
  }
}
