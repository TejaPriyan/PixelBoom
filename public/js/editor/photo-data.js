// Helpers that read pixels from the photo a tool is working on (always at reduced size: tools only need a sample).
import { makeCanvas } from '../core/assets.js';
import { toLocal } from '../core/geometry.js';

// The visible part of the photo, with all edits switched off, at a small size (cached by the renderer).
export function baseCanvas(ctx, l, w) {
  const h = Math.max(1, Math.round((w * l.h) / l.w));
  return ctx.renderer.processor.process({ ...l, adjust: {}, filter: { id: 'none', amount: 100 }, curves: null, hsl: null, focus: null, regions: [], cutout: false, fringe: 0 }, w, h);
}
// ImageData of the whole source photo shrunk to `maxSide` (for statistics such as auto-enhance and palettes).
export function sourceSample(ctx, l, maxSide = 512) {
  const src = ctx.assets.get(l.assetId); if (!src) return null;
  const k = Math.min(1, maxSide / Math.max(src.width, src.height)), c = makeCanvas(src.width * k, src.height * k), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(src.bitmap, 0, 0, c.width, c.height); return g.getImageData(0, 0, c.width, c.height);
}
// ImageData of the visible cropped, straightened and cutout-masked photo (with edits switched off).
export function visibleSample(ctx, l, maxSide = 512) {
  if (!l || !ctx.assets.get(l.assetId)) return null;
  const k = Math.min(1, maxSide / Math.max(1, l.w, l.h)), w = Math.max(1, Math.round(l.w * k)), h = Math.max(1, Math.round(l.h * k));
  const c = ctx.renderer.processor.process({ ...l, adjust: {}, filter: { id: 'none', amount: 100 }, curves: null, hsl: null, focus: null, regions: [], fringe: 0 }, w, h);
  return c ? c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height) : null;
}
// Document point -> position inside the layer's box, 0..1 on both axes (honours rotation and flips). Used for focus points, regions and brushes.
export function layerUV(l, x, y) {
  const [lx, ly] = toLocal(l, x, y); let u = lx / l.w + 0.5, v = ly / l.h + 0.5;
  if (l.flipX) u = 1 - u; if (l.flipY) v = 1 - v; return [u, v];
}
// ... and back: position in the box (0..1) -> document point.
export function uvToDoc(l, u, v) {
  if (l.flipX) u = 1 - u; if (l.flipY) v = 1 - v;
  const lx = (u - 0.5) * l.w, ly = (v - 0.5) * l.h, a = ((l.rotation || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [l.x + lx * c - ly * s, l.y + lx * s + ly * c];
}
