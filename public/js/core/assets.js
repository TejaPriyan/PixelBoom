// Runtime asset manager: validates and decodes uploaded images, keeps decoded bitmaps, loads/saves blobs through the persistent store.
import { sniffImage, readJpegMeta, IMAGE_TYPES } from './binary.js';
import { uid } from './doc.js';

export const LIMITS = { maxFileBytes: 40 * 1024 * 1024, maxPixels: 120e6, maxSide: 6000 };
export class ImportError extends Error {}

export function makeCanvas(w, h) {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
export function canvasToBlob(canvas, type = 'image/png', quality) {
  if (canvas.convertToBlob) return canvas.convertToBlob({ type, quality });
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode the image.'))), type, quality));
}

// Validate by content (not file name or declared type), decode, and downscale very large photos.
export async function readImageFile(file, limits = LIMITS) {
  if (!file || typeof file.size !== 'number') throw new ImportError('No file was selected.');
  if (file.size === 0) throw new ImportError('That file is empty.');
  if (file.size > limits.maxFileBytes) throw new ImportError(`That file is ${(file.size / 1048576).toFixed(1)} MB. The limit is ${Math.round(limits.maxFileBytes / 1048576)} MB.`);
  const head = new Uint8Array(await file.slice(0, 262144).arrayBuffer());
  const info = sniffImage(head);
  if (!info) throw new ImportError("That doesn't look like a supported image. Use JPEG, PNG, WebP, GIF, BMP or AVIF.");
  if (info.width && info.height && info.width * info.height > limits.maxPixels) throw new ImportError(`That image is ${info.width}×${info.height} pixels, which is too large to open safely.`);
  const meta = info.type === 'jpeg' ? readJpegMeta(head) : { hasExif: false, hasGps: false, orientation: 1 };
  const blob = file.type === info.mime ? file : new Blob([file], { type: info.mime });
  let bitmap;
  try { bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
  catch { throw new ImportError(info.type === 'heic' ? "This browser can't open HEIC photos. Export or share the photo as JPEG and try again." : "This browser couldn't decode that image. It may be damaged or in an unsupported variant."); }
  let width = bitmap.width, height = bitmap.height, outBlob = blob, resized = false;
  if (Math.max(width, height) > limits.maxSide) {
    const k = limits.maxSide / Math.max(width, height), c = makeCanvas(width * k, height * k), g = c.getContext('2d');
    g.imageSmoothingQuality = 'high'; g.drawImage(bitmap, 0, 0, c.width, c.height); bitmap.close?.();
    outBlob = await canvasToBlob(c, info.type === 'jpeg' ? 'image/jpeg' : 'image/png', 0.95); bitmap = c; width = c.width; height = c.height; resized = true;
  }
  return { blob: outBlob, bitmap, width, height, meta, resized, type: info.type, name: file.name || 'photo' };
}

export function createAssetStore(persist = null) {
  const items = new Map(); // id -> { id, kind, blob, bitmap, width, height, version }
  const overrides = new Map(); // id -> { bitmap, width, height, version } (live brush editing)
  const api = {
    async addFile(file) {
      const r = await readImageFile(file); const id = uid('a');
      items.set(id, { id, kind: 'image', blob: r.blob, bitmap: r.bitmap, width: r.width, height: r.height, version: 0 });
      return { id, width: r.width, height: r.height, meta: r.meta, resized: r.resized, name: r.name };
    },
    async addBlob(blob, kind = 'image') {
      const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' }).catch(() => { throw new ImportError('The returned image could not be decoded.'); });
      const id = uid(kind === 'mask' ? 'm' : 'a'); items.set(id, { id, kind, blob, bitmap, width: bitmap.width, height: bitmap.height, version: 0 });
      return { id, width: bitmap.width, height: bitmap.height };
    },
    async addCanvas(canvas, kind = 'image', mime = 'image/png') {
      const blob = await canvasToBlob(canvas, mime, 0.95), id = uid(kind === 'mask' ? 'm' : 'a');
      items.set(id, { id, kind, blob, bitmap: canvas, width: canvas.width, height: canvas.height, version: 0 });
      return { id, width: canvas.width, height: canvas.height };
    },
    get(id) { return (id && (overrides.get(id) || items.get(id))) || null; },
    has(id) { return items.has(id); },
    blob(id) { return items.get(id)?.blob || null; },
    setOverride(id, bitmap) { const prev = overrides.get(id); overrides.set(id, { id, bitmap, width: bitmap.width, height: bitmap.height, version: (prev?.version || 0) + 1 }); },
    touchOverride(id) { const o = overrides.get(id); if (o) o.version++; },
    clearOverride(id) { overrides.delete(id); },
    forget(id) { const it = items.get(id); it?.bitmap?.close?.(); items.delete(id); },
    ids() { return [...items.keys()]; },
    // Load any of `ids` that are not in memory from the persistent store. Returns the ids that could not be found.
    async ensure(ids) {
      const missing = [];
      for (const id of ids) {
        if (!id || items.has(id)) continue;
        const rec = persist ? await persist.getAsset(id).catch(() => null) : null;
        if (!rec) { missing.push(id); continue; }
        try { const bitmap = await createImageBitmap(rec.blob, { imageOrientation: 'from-image' }); items.set(id, { id, kind: rec.kind || 'image', blob: rec.blob, bitmap, width: bitmap.width, height: bitmap.height, version: 0 }); }
        catch { missing.push(id); }
      }
      return missing;
    },
    async persistIds(ids) { if (!persist) return; for (const id of ids) { const it = items.get(id); if (it) await persist.putAsset({ id, kind: it.kind, blob: it.blob, width: it.width, height: it.height }); } },
    // Drop decoded assets that the open design no longer references (keeps memory bounded).
    prune(keep) { for (const id of [...items.keys()]) if (!keep.has(id)) api.forget(id); },
  };
  return api;
}
