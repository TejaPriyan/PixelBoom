// Enhance: quick tone/detail fixes + 100% inbuilt on-device AI Portrait Retouch & Lanczos-3 + Iterative Back-Projection 2× Super-Resolution Upscale.
import { h, button, slider, section, withPhoto, notice, live } from '../helpers.js';
import { toast } from '../../ui/dom.js';
import { suggestAutoEnhance } from '../../core/imaging.js';
import { aiSuperUpscale, aiPortraitRetouch } from '../../core/local-ai.js';
import { effectiveCrop } from '../../core/imagelayer.js';
import { makeCanvas } from '../../core/assets.js';
import { rad } from '../../core/geometry.js';
import { visibleSample } from '../photo-data.js';
import { aiStatus, sourceCanvasForAi } from '../ai-util.js';
import { runLocalAi } from '../../ui/consent.js';

const KEYS = ['exposure', 'contrast', 'shadows', 'highlights', 'saturation', 'sharpness', 'clarity', 'denoise'];
const U = { retouchAmount: 65 };

function croppedDims(l, src) {
  const crop = effectiveCrop(l, src.width, src.height);
  return { crop, w: Math.max(1, Math.round(crop.w)), h: Math.max(1, Math.round(crop.h)) };
}

function renderRegion(bitmap, sw, sh, crop, straighten, cw, ch) {
  const c = makeCanvas(cw, ch), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.scale(cw / crop.w, ch / crop.h); g.translate(-crop.x, -crop.y);
  if (straighten) { g.translate(sw / 2, sh / 2); g.rotate(rad(straighten)); g.translate(-sw / 2, -sh / 2); }
  g.drawImage(bitmap, 0, 0, sw, sh);
  return c;
}

async function upscaleLocal(ctx, l) {
  const src = ctx.assets.get(l.assetId);
  if (!src) return;
  const { crop, w: cw, h: ch } = croppedDims(l, src);
  if (cw * ch > 4_200_000 || Math.max(cw, ch) > 2400) {
    toast(`This photo is already high resolution (${cw} × ${ch} px). Crop a smaller detail area if you want 2× super-resolution.`, { type: 'info', timeout: 7000 });
    return;
  }
  await runLocalAi('Super-resolution 2× (Inbuilt AI)', async (setStage) => {
    setStage('Running Lanczos-3 + Iterative Back-Projection super-resolution…');
    const region = renderRegion(src.bitmap, src.width, src.height, crop, l.straighten, cw, ch);
    const rg = region.getContext('2d', { willReadFrequently: true });
    const up = aiSuperUpscale(rg.getImageData(0, 0, cw, ch), { scale: 2, iterations: 3 });
    const outC = makeCanvas(up.width, up.height);
    outC.getContext('2d').putImageData(new ImageData(up.data, up.width, up.height), 0, 0);
    const made = await ctx.assets.addCanvas(outC, 'image', 'image/png');

    const wasCropped = crop.x > 0.5 || crop.y > 0.5 || Math.abs(crop.w - src.width) > 1 || Math.abs(crop.h - src.height) > 1 || Math.abs(l.straighten || 0) > 1e-3;
    const oldMask = wasCropped && l.maskId ? ctx.assets.get(l.maskId) : null;
    if (oldMask) {
      const mc = renderRegion(oldMask.bitmap, src.width, src.height, crop, l.straighten, cw, ch);
      const newMask = await ctx.assets.addCanvas(mc, 'mask');
      ctx.editor.replaceSource(l.id, made, { maskId: newMask.id, resetCrop: true });
    } else {
      ctx.editor.replaceSource(l.id, made, { keepMask: true, resetCrop: wasCropped });
    }
    ctx.refresh();
    toast(`Upscaled on-device: ${cw}×${ch} → ${made.width}×${made.height} px (Inbuilt AI IBP). Undo brings the original back.`, { type: 'success', timeout: 7000 });
  });
}

async function retouchPortraitLocal(ctx, l) {
  await runLocalAi('Portrait retouch (Inbuilt AI)', async (setStage) => {
    setStage('Running skin-selective frequency separation…');
    const prep = sourceCanvasForAi(ctx, l, { maxSide: 2048, maxPixels: 4_200_000 });
    const img = prep.ctx2d.getImageData(0, 0, prep.width, prep.height);
    aiPortraitRetouch(img, { amount: U.retouchAmount });
    prep.ctx2d.putImageData(img, 0, 0);
    const made = await ctx.assets.addCanvas(prep.canvas, 'image', 'image/png');
    ctx.editor.replaceSource(l.id, made, { keepMask: true });
    ctx.refresh();
    toast('Portrait skin tone smoothed while preserving fine pore & hair detail (Inbuilt AI). Undo restores original.', { type: 'success', timeout: 6500 });
  });
}

export default {
  id: 'enhance', label: 'Enhance', title: 'Enhance', icon: 'wand', group: 'Photo', selectionAware: true,
  help: '100% on-device tone fixes, skin-selective AI portrait retouching, and 2× AI super-resolution upscaling.',
  panel(ctx) {
    return withPhoto(ctx, (l) => {
      const ed = ctx.editor, lv = live(ctx, l.id, 'Enhance'), adj = l.adjust || {}, src = ctx.assets.get(l.assetId);
      const { w: cw, h: ch } = croppedDims(l, src);
      const auto = () => { const img = visibleSample(ctx, l, 512); if (!img) return; const s = suggestAutoEnhance(img); ed.update(l.id, { adjust: { ...adj, ...s } }, { label: 'Auto enhance' }); ctx.refresh(); ctx.hint('Auto enhance applied. Fine-tune it below or in Adjust.'); };
      const lowLight = () => { ed.update(l.id, { adjust: { ...adj, exposure: Math.max(adj.exposure || 0, 28), shadows: Math.max(adj.shadows || 0, 35), denoise: Math.max(adj.denoise || 0, 30), contrast: Math.max(adj.contrast || 0, 6) } }, { label: 'Low-light boost' }); ctx.refresh(); };
      const reset = () => { const a = { ...adj }; for (const k of KEYS) delete a[k]; ed.update(l.id, { adjust: a }, { label: 'Reset enhance' }); ctx.refresh(); };
      const sl = (label, key, min, max, def = 0) => slider({ label, value: adj[key] || 0, min, max, defaultValue: def, onInput: (v) => lv.input((x) => ({ adjust: { ...(x.adjust || {}), [key]: v } })), onChange: lv.done });
      return h('div', {},
        section('Quick fixes · on this device', h('div', { class: 'row' }, button({ label: 'Auto enhance', icon: 'wand', variant: 'primary', onClick: auto }), button({ label: 'Low-light boost', icon: 'sun', onClick: lowLight })),
          h('p', { class: 'field-hint', style: { marginTop: '6px' } }, 'Balances exposure, contrast and shadow lift non-destructively.')),
        section('Detail sliders', sl('Reduce noise', 'denoise', 0, 100), sl('Sharpen', 'sharpness', 0, 100), sl('Clarity', 'clarity', -100, 100),
          button({ label: 'Reset enhancements', icon: 'undo', cls: 'btn-sm', onClick: reset })),
        section('AI portrait retouch · Inbuilt AI',
          aiStatus(),
          slider({ label: 'Retouch strength', value: U.retouchAmount, min: 20, max: 100, unit: '%', defaultValue: 65, onInput: (v) => { U.retouchAmount = v; } }),
          button({ label: 'Retouch portrait skin', icon: 'sparkle', onClick: () => retouchPortraitLocal(ctx, l) }),
          h('p', { class: 'field-hint', style: { marginTop: '6px' } }, 'Frequency-separation skin smoothing that evens blotchiness without blurring eyes, hair or pores.')),
        section('AI super-resolution 2× · Inbuilt AI',
          aiStatus(),
          h('p', { class: 'field-hint', style: { marginTop: '6px' } }, `Current region: ${cw} × ${ch} px → ${cw * 2} × ${ch * 2} px using Lanczos-3 + Iterative Back-Projection.`),
          button({ label: 'Upscale 2× with AI', icon: 'sparkle', variant: 'primary', onClick: () => upscaleLocal(ctx, l) })),
        notice('Making a design bigger in Resize only changes the canvas dimensions; Super-Resolution 2× rebuilds higher-density pixels.', 'info'));
    }, 'Add a photo to enhance it.');
  },
};
