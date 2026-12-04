// Shared helpers for inbuilt on-device AI tools: prepare clean pixel canvases and render clear local-AI badges.
import { h, badge } from '../ui/dom.js';
import { makeCanvas } from '../core/assets.js';

export function sourceCanvasForAi(ctx, layer, { maxSide = 1600, maxPixels = 3_600_000 } = {}) {
  const src = ctx.assets.get(layer.assetId);
  if (!src) throw new Error('The photo is not loaded.');
  const k = Math.min(1, maxSide / Math.max(src.width, src.height), Math.sqrt(maxPixels / (src.width * src.height)));
  const w = Math.max(1, Math.round(src.width * k)), hh = Math.max(1, Math.round(src.height * k));
  const c = makeCanvas(w, hh), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src.bitmap, 0, 0, w, hh);
  return { canvas: c, ctx2d: g, width: w, height: hh, srcWidth: src.width, srcHeight: src.height, scaled: k < 1 };
}

export function aiStatus() {
  return h('div', { class: 'ai-status' },
    badge('Inbuilt AI · No API key', 'ok'),
    h('small', {}, 'Runs 100% on your device — zero uploads, zero external APIs.'));
}
