// Painting into a matte (the see-through mask of a cutout) or into a throw-away "area to change" mask. Mattes live in source-photo space,
// so they follow the photo when it is moved, rotated, flipped, straightened or cropped.
import { makeCanvas } from '../core/assets.js';
import { effectiveCrop } from '../core/imagelayer.js';
import { rad } from '../core/geometry.js';
import { layerUV } from './photo-data.js';

export const MASK_MAX = 2048;

// A document point -> pixel in the source photo (undoes the layer's rotation, flips, crop and straighten).
export function docToSource(l, src, x, y) {
  const [u, v] = layerUV(l, x, y), c = effectiveCrop(l, src.width, src.height), fx = c.x + u * c.w, fy = c.y + v * c.h;
  const a = -rad(l.straighten || 0), cx = src.width / 2, cy = src.height / 2, dx = fx - cx, dy = fy - cy;
  return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)];
}
// ... and back: a pixel in the source photo -> position in the visible photo, 0..1 on both axes (before flips).
export function sourceToUV(l, src, sx, sy) {
  const c = effectiveCrop(l, src.width, src.height), a = rad(l.straighten || 0), cx = src.width / 2, cy = src.height / 2, dx = sx - cx, dy = sy - cy;
  const fx = cx + dx * Math.cos(a) - dy * Math.sin(a), fy = cy + dx * Math.sin(a) + dy * Math.cos(a);
  return [(fx - c.x) / c.w, (fy - c.y) / c.h];
}
export function boxToRegion(l, src, box, { padFrac = 0.12, mode = 'blur', shape = 'ellipse', amount = 80 } = {}) {
  const corners = [
    sourceToUV(l, src, box.x, box.y),
    sourceToUV(l, src, box.x + box.width, box.y),
    sourceToUV(l, src, box.x + box.width, box.y + box.height),
    sourceToUV(l, src, box.x, box.y + box.height),
  ];
  const us = corners.map((p) => p[0]), vs = corners.map((p) => p[1]);
  const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
  if (u1 <= 0 || u0 >= 1 || v1 <= 0 || v0 >= 1) return null;
  const pad = padFrac * Math.max(u1 - u0, v1 - v0);
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const x = clamp01(u0 - pad), y = clamp01(v0 - pad), w = clamp01(u1 + pad) - x, h = clamp01(v1 + pad) - y;
  return w >= 0.005 && h >= 0.005 ? { x, y, w, h, mode, shape, amount } : null;
}
export const maskSize = (src) => { const k = Math.min(1, MASK_MAX / Math.max(src.width, src.height)); return [Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k))]; };

export function opaqueMask(src) { const [w, h] = maskSize(src), c = makeCanvas(w, h), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); return c; }
export function emptyMask(src) { const [w, h] = maskSize(src); return makeCanvas(w, h); }
export function copyCanvas(from, w = from.width, h = from.height) { const c = makeCanvas(w, h); c.getContext('2d').drawImage(from, 0, 0, w, h); return c; }

export function canvasAlpha(canvas) { const { width: w, height: h } = canvas, d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data, a = new Uint8ClampedArray(w * h); for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3]; return a; }
export function alphaToCanvas(alpha, w, h) { const c = makeCanvas(w, h), g = c.getContext('2d'), img = g.createImageData(w, h); for (let i = 0; i < alpha.length; i++) { img.data[i * 4] = 255; img.data[i * 4 + 1] = 255; img.data[i * 4 + 2] = 255; img.data[i * 4 + 3] = alpha[i]; } g.putImageData(img, 0, 0); return c; }

// Round soft brush from document point a to b. `radius` is in document pixels; erase removes alpha, otherwise alpha is added.
export function paintSegment(canvas, l, src, a, b, { radius, hardness = 0.5, erase = false, color = '255,255,255' }) {
  const g = canvas.getContext('2d'), sx = canvas.width / src.width, sy = canvas.height / src.height, c = effectiveCrop(l, src.width, src.height);
  const p0 = docToSource(l, src, a[0], a[1]), p1 = docToSource(l, src, b[0], b[1]), r = Math.max(0.5, radius * (c.w / l.w) * sx);
  const dist = Math.hypot((p1[0] - p0[0]) * sx, (p1[1] - p0[1]) * sy), n = Math.max(1, Math.ceil(dist / Math.max(1, r * 0.22)));
  g.save(); g.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = (p0[0] + (p1[0] - p0[0]) * t) * sx, y = (p0[1] + (p1[1] - p0[1]) * t) * sy, gr = g.createRadialGradient(x, y, r * Math.min(0.98, hardness), x, y, r);
    gr.addColorStop(0, `rgba(${color},1)`); gr.addColorStop(1, `rgba(${color},0)`); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

// Run `draw` with the canvas set up in source-photo pixels, so a mask canvas can be drawn exactly over the photo on stage (used by overlays).
export function inSourceSpace(g, view, l, src, draw) {
  const c = effectiveCrop(l, src.width, src.height), k = l.w / c.w;
  g.save(); g.translate(view.tx, view.ty); g.scale(view.scale, view.scale);
  g.translate(l.x, l.y); g.rotate(rad(l.rotation || 0)); g.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1); g.scale(k, k);
  g.translate(-(c.x + c.w / 2), -(c.y + c.h / 2));
  g.translate(src.width / 2, src.height / 2); g.rotate(rad(l.straighten || 0)); g.translate(-src.width / 2, -src.height / 2);
  draw(); g.restore();
}
