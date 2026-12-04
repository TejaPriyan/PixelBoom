// Turns an image layer (source photo + non-destructive edits) into a ready-to-draw canvas at a given pixel size, with a small cache.
import { applyPipeline, hasAdjustments } from './imaging.js';
import { applyRegions } from './regions.js';
import { decontaminateEdge } from './cutout.js';
import { estimateDepthMap } from './vision.js';
import { canUseGpu, applyPipelineGpu } from './gl-pipeline.js';
import { makeCanvas } from './assets.js';
import { rad } from './geometry.js';

function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

// Crop (in source pixels) adjusted to the layer box aspect so the picture is never stretched.
export function effectiveCrop(layer, sw, sh) {
  const c = layer.crop || { x: 0, y: 0, w: 1, h: 1 };
  let x = c.x * sw, y = c.y * sh, w = c.w * sw, h = c.h * sh;
  const target = layer.w / layer.h, have = w / h;
  if (have > target + 1e-4) { const nw = h * target; x += (w - nw) / 2; w = nw; } else if (have < target - 1e-4) { const nh = w / target; y += (h - nh) / 2; h = nh; }
  return { x, y, w, h };
}

function drawSourceInto(g, bitmap, sw, sh, crop, straighten, outW, outH) {
  const k = outW / crop.w;
  g.save(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.scale(k, outH / crop.h); // box aspect == crop aspect by construction, so this is uniform up to pixel rounding
  g.translate(-crop.x, -crop.y);
  if (straighten) { g.translate(sw / 2, sh / 2); g.rotate(rad(straighten)); g.translate(-sw / 2, -sh / 2); }
  g.drawImage(bitmap, 0, 0, sw, sh); // masks may have a lower resolution than the photo: they are stretched to the photo's size here
  g.restore();
}

export function createImageProcessor(assets, { maxEntries = 18, maxPixels = 90e6 } = {}) {
  const cache = new Map(); let pixels = 0;
  function remember(key, canvas) {
    cache.set(key, canvas); pixels += canvas.width * canvas.height;
    for (const [k, v] of cache) { if (cache.size <= maxEntries && pixels <= maxPixels) break; if (k === key) continue; cache.delete(k); pixels -= v.width * v.height; }
  }
  function matteAlpha(layer, src, crop, outW, outH) {
    const m = assets.get(layer.maskId); if (!m) return null;
    const c = makeCanvas(outW, outH), g = c.getContext('2d', { willReadFrequently: true });
    // the matte has the same size/orientation as the source photo
    drawSourceInto(g, m.bitmap, src.width, src.height, crop, layer.straighten, outW, outH);
    const d = g.getImageData(0, 0, outW, outH).data, a = new Uint8ClampedArray(outW * outH);
    for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
    return a;
  }
  return {
    // Returns a canvas of size outW×outH showing the edited photo for this layer, or null if its asset is missing.
    process(layer, outW, outH) {
      const src = assets.get(layer.assetId); if (!src) return null;
      outW = Math.max(1, Math.round(outW)); outH = Math.max(1, Math.round(outH));
      const crop = effectiveCrop(layer, src.width, src.height), mask = layer.maskId ? assets.get(layer.maskId) : null;
      const wantsMatte = !!mask && (layer.cutout || layer.focus?.mode === 'subject');
      const key = JSON.stringify([layer.assetId, src.version, layer.maskId, mask?.version, wantsMatte && layer.cutout, layer.fringe || 0, crop, layer.straighten, layer.adjust, layer.filter, layer.curves || null, layer.hsl || null, layer.focus, layer.regions, outW, outH]);
      const hit = cache.get(key); if (hit) { cache.delete(key); cache.set(key, hit); return hit; }
      const canvas = makeCanvas(outW, outH), g = canvas.getContext('2d', { willReadFrequently: true });
      drawSourceInto(g, src.bitmap, src.width, src.height, crop, layer.straighten, outW, outH);
      const filterId = layer.filter?.id || 'none';
      const hasAdj = hasAdjustments({ adjust: layer.adjust, filter: filterId, filterAmount: layer.filter?.amount, curves: layer.curves, hsl: layer.hsl, focus: layer.focus });
      const needs = hasAdj || (layer.regions && layer.regions.length) || (wantsMatte && layer.cutout);
      if (needs) {
        const seed = hashStr(layer.id || 'x') % 997;
        const gpuOpts = { adjust: layer.adjust, filter: filterId, filterAmount: layer.filter?.amount ?? 100, curves: layer.curves, hsl: layer.hsl, focus: layer.focus, seed };
        const usedGpu = hasAdj && !layer.regions?.length && !(layer.cutout && layer.fringe > 0) && canUseGpu(gpuOpts) && applyPipelineGpu(canvas, gpuOpts);
        if (usedGpu) {
          if (layer.cutout && mask) {
            const mc = makeCanvas(outW, outH), mg = mc.getContext('2d');
            drawSourceInto(mg, mask.bitmap, src.width, src.height, crop, layer.straighten, outW, outH);
            g.save(); g.globalCompositeOperation = 'destination-in'; g.drawImage(mc, 0, 0); g.restore();
          }
        } else {
          const img = g.getImageData(0, 0, outW, outH);
          const matte = wantsMatte ? matteAlpha(layer, src, crop, outW, outH) : null;
          if (hasAdj) {
            const isDepth = layer.focus?.mode === 'depth';
            const focusMatte = isDepth ? estimateDepthMap(img) : matte;
            const focusCfg = isDepth ? { ...layer.focus, mode: 'subject' } : layer.focus && (layer.focus.mode !== 'subject' || matte) ? layer.focus : null;
            applyPipeline(img, { adjust: layer.adjust, filter: filterId, filterAmount: layer.filter?.amount ?? 100, curves: layer.curves, hsl: layer.hsl, focus: focusCfg, maskAlpha: focusMatte, seed });
          }
          if (layer.regions?.length) applyRegions(img, layer.regions);
          if (layer.cutout && matte) {
            if (layer.fringe > 0) decontaminateEdge(img, matte, { radius: Math.max(2, Math.round(Math.max(outW, outH) / 300)), strength: layer.fringe / 100 });
            const d = img.data; for (let i = 0; i < matte.length; i++) d[i * 4 + 3] = (d[i * 4 + 3] * matte[i]) / 255;
          }
          g.putImageData(img, 0, 0);
        }
      }
      remember(key, canvas); return canvas;
    },
    clear() { cache.clear(); pixels = 0; },
  };
}
