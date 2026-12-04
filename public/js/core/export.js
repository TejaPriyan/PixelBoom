// Final-image export: size maths, rendering at export resolution, encoding, print resolution (DPI).
// Canvas encoding never writes EXIF/GPS metadata, so exported files carry no location data.
import { canvasToBlob, makeCanvas } from './assets.js';
import { setPngDpi, setJpegDpi } from './binary.js';

// iOS/iPadOS Safari caps canvases at ~16.7 MP; other browsers handle much more.
const IOS = typeof navigator !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
export const MAX_EXPORT_PIXELS = IOS ? 16_000_000 : 36_000_000;
export const MAX_EXPORT_SIDE = 8192;
export const FORMATS = {
  png: { mime: 'image/png', ext: 'png', alpha: true, label: 'PNG', hint: 'Lossless, supports transparency' },
  jpeg: { mime: 'image/jpeg', ext: 'jpg', alpha: false, label: 'JPEG', hint: 'Smaller files, no transparency' },
  webp: { mime: 'image/webp', ext: 'webp', alpha: true, label: 'WebP', hint: 'Small files, supports transparency (not in every browser)' },
};

// Work out the output pixel size. `mode`: 'scale' (multiplier of the design size), 'width' (target width in px), 'print' (physical size × dpi).
export function exportSize(doc, { mode = 'scale', scale = 1, width = doc.width, dpi = 300 } = {}) {
  let k = scale;
  if (mode === 'width') k = width / doc.width;
  else if (mode === 'print' && doc.physical) k = (doc.physical.w * dpi) / doc.width;
  k = Math.max(0.05, k);
  let w = Math.round(doc.width * k), h = Math.round(doc.height * k), reduced = false;
  const limit = Math.min(MAX_EXPORT_SIDE / Math.max(w, h), Math.sqrt(MAX_EXPORT_PIXELS / (w * h)), 1);
  if (limit < 1) { w = Math.max(1, Math.floor(w * limit)); h = Math.max(1, Math.floor(h * limit)); reduced = true; }
  return { w, h, reduced, scale: w / doc.width };
}

export async function renderToCanvas(renderer, doc, { w, h, transparent = false, matte = null, hidePlaceholders = true } = {}) {
  await renderer.prepare(doc);
  const c = makeCanvas(w, h), g = c.getContext('2d');
  if (matte) { g.fillStyle = matte; g.fillRect(0, 0, w, h); }
  const stats = renderer.renderDoc(g, doc, { scale: w / doc.width, maxProcDim: Math.max(w, h), hidePlaceholders, quality: 'final' });
  return { canvas: c, stats };
}

// Encode the design. Returns { blob, width, height, mime, ext, requestedMime, stats }.
export async function exportBlob(renderer, doc, { format = 'png', quality = 0.92, mode = 'scale', scale = 1, width, dpi = 300, transparent = false, setDpi = false } = {}) {
  const fmt = FORMATS[format] || FORMATS.png, size = exportSize(doc, { mode, scale, width, dpi });
  const keepAlpha = fmt.alpha && transparent && doc.background.type === 'transparent';
  const { canvas, stats } = await renderToCanvas(renderer, doc, { w: size.w, h: size.h, transparent: keepAlpha, matte: keepAlpha ? null : '#ffffff' });
  let blob = await canvasToBlob(canvas, fmt.mime, quality), mime = blob.type || fmt.mime;
  // A background that is not transparent is drawn by the renderer over the white matte; a transparent one stays see-through only if requested.
  const outFmt = Object.values(FORMATS).find((f) => f.mime === mime) || fmt;
  if (setDpi) {
    const dp = mode === 'print' ? dpi : doc.physical ? size.w / doc.physical.w : dpi;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (mime === 'image/png') blob = new Blob([setPngDpi(bytes, dp)], { type: mime }); else if (mime === 'image/jpeg') blob = new Blob([setJpegDpi(bytes, dp)], { type: mime });
  }
  return { blob, width: size.w, height: size.h, reduced: size.reduced, mime, ext: outFmt.ext, requestedMime: fmt.mime, stats };
}

export function fileNameFor(doc, ext, suffix = '') {
  const base = String(doc.name || 'design').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'design';
  return `${base}${suffix}.${ext}`;
}

export function formatBytes(n) { return n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`; }
