// Remove object & Magic Replace: 100% inbuilt on-device AI (coarse-to-fine Pyramid PatchMatch object removal
// + prompt-driven Magic Replace synthesis + quick spot heal). Zero API keys, zero uploads.
import { h, button, slider, section, withPhoto, notice, segmented } from '../helpers.js';
import { toast } from '../../ui/dom.js';
import { inpaint } from '../../core/cutout.js';
import { aiEraseObject, aiMagicReplace } from '../../core/local-ai.js';
import { makeCanvas } from '../../core/assets.js';
import { aiStatus, sourceCanvasForAi } from '../ai-util.js';
import { runLocalAi } from '../../ui/consent.js';
import { paintSegment, maskSize, canvasAlpha, inSourceSpace } from '../mask.js';

const E = { canvas: null, key: '', mode: 'paint', healMode: 'patchmatch', prompt: '', size: 0, hardness: 50, drag: false, last: null, hover: null, busy: false };
const sizeFor = (l) => E.size || Math.max(8, Math.round(Math.min(l.w, l.h) * 0.05));

function ensure(ctx, l) {
  const src = ctx.assets.get(l.assetId), key = l.id + ':' + l.assetId;
  if (!src) return false;
  if (E.key !== key || !E.canvas) {
    const [w, hh] = maskSize(src);
    E.canvas = makeCanvas(w, hh);
    E.key = key;
  }
  return true;
}

const hasPaint = () => {
  if (!E.canvas) return false;
  const a = canvasAlpha(E.canvas);
  for (let i = 0; i < a.length; i += 7) if (a[i] > 40) return true;
  return false;
};

function scaledMaskAlpha(w, h) {
  const mc = makeCanvas(w, h), g = mc.getContext('2d', { willReadFrequently: true });
  g.drawImage(E.canvas, 0, 0, w, h);
  return canvasAlpha(mc);
}

function compositeScaledPatch(ctx, l, prep) {
  const src = ctx.assets.get(l.assetId);
  if (!prep.scaled || !src) return prep.canvas;
  const full = makeCanvas(src.width, src.height), fg = full.getContext('2d');
  fg.drawImage(src.bitmap, 0, 0);
  const patch = makeCanvas(src.width, src.height), pg = patch.getContext('2d');
  pg.drawImage(prep.canvas, 0, 0, src.width, src.height);
  pg.globalCompositeOperation = 'destination-in';
  pg.drawImage(E.canvas, 0, 0, src.width, src.height);
  fg.drawImage(patch, 0, 0);
  return full;
}

async function runInbuiltErase(ctx, l) {
  if (E.busy) return;
  E.busy = true;
  try {
    await runLocalAi('Removing object (Inbuilt AI)', async (setStage) => {
      setStage('Synthesising multi-scale surrounding structure & texture…');
      const prep = sourceCanvasForAi(ctx, l, { maxSide: 1600, maxPixels: 2_600_000 });
      const img = prep.ctx2d.getImageData(0, 0, prep.width, prep.height);
      const mask = scaledMaskAlpha(prep.width, prep.height);
      aiEraseObject(img, mask);
      prep.ctx2d.putImageData(img, 0, 0);

      const outCanvas = compositeScaledPatch(ctx, l, prep);
      const made = await ctx.assets.addCanvas(outCanvas, 'image', 'image/png');
      ctx.editor.replaceSource(l.id, made, { keepMask: true });
      E.canvas = null;
      ctx.refresh();
      toast('Object removed on-device with Inbuilt AI. Undo restores the original.', { type: 'success', timeout: 5500 });
    });
  } finally { E.busy = false; }
}

async function runInbuiltReplace(ctx, l) {
  if (E.busy) return;
  const prompt = E.prompt.trim();
  if (prompt.length < 2) { toast('Describe what should appear in the painted area first.'); return; }
  E.busy = true;
  try {
    await runLocalAi('Magic replace (Inbuilt AI)', async (setStage) => {
      setStage('Erasing underlying area & generating harmonised elements…');
      const prep = sourceCanvasForAi(ctx, l, { maxSide: 1600, maxPixels: 2_600_000 });
      const img = prep.ctx2d.getImageData(0, 0, prep.width, prep.height);
      const mask = scaledMaskAlpha(prep.width, prep.height);
      aiMagicReplace(img, mask, prompt);
      prep.ctx2d.putImageData(img, 0, 0);
      const outCanvas = compositeScaledPatch(ctx, l, prep);
      const made = await ctx.assets.addCanvas(outCanvas, 'image', 'image/png');
      ctx.editor.replaceSource(l.id, made, { keepMask: true });
      E.canvas = null;
      ctx.refresh();
      toast(`Replaced painted area with “${prompt}” (Inbuilt AI). Undo restores the original.`, { type: 'success', timeout: 6000 });
    });
  } finally { E.busy = false; }
}

async function heal(ctx, l) {
  if (E.busy) return; E.busy = true; ctx.hint('Healing…', 0);
  try {
    await new Promise((r) => setTimeout(r, 20));
    const src = ctx.assets.get(l.assetId), a = canvasAlpha(E.canvas), mw = E.canvas.width, mh = E.canvas.height, kx = src.width / mw, ky = src.height / mh;
    let x0 = mw, y0 = mh, x1 = -1, y1 = -1;
    for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) if (a[y * mw + x] > 60) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) { toast('Paint over the spot first.'); return; }
    const bw = (x1 - x0 + 1) * kx, bh = (y1 - y0 + 1) * ky, pad = Math.max(24, Math.round(Math.max(bw, bh) * 0.6));
    const rx = Math.max(0, Math.floor(x0 * kx - pad)), ry = Math.max(0, Math.floor(y0 * ky - pad)), rw = Math.min(src.width - rx, Math.ceil(bw + pad * 2)), rh = Math.min(src.height - ry, Math.ceil(bh + pad * 2));
    if (bw * bh > src.width * src.height * 0.25) { toast('That area is large — use “Remove with AI” above for multi-scale object removal.', { type: 'info', timeout: 6500 }); return; }
    const tile = makeCanvas(rw, rh), tg = tile.getContext('2d', { willReadFrequently: true }); tg.drawImage(src.bitmap, rx, ry, rw, rh, 0, 0, rw, rh);
    const sel = makeCanvas(rw, rh), sg = sel.getContext('2d', { willReadFrequently: true }); sg.drawImage(E.canvas, rx / kx, ry / ky, rw / kx, rh / ky, 0, 0, rw, rh);
    const sd = sg.getImageData(0, 0, rw, rh).data, hole = new Uint8Array(rw * rh); for (let i = 0; i < hole.length; i++) hole[i] = sd[i * 4 + 3] > 70 ? 1 : 0;
    const grown = hole.slice(); for (let y = 1; y < rh - 1; y++) for (let x = 1; x < rw - 1; x++) { const p = y * rw + x; if (!hole[p] && (hole[p - 1] || hole[p + 1] || hole[p - rw] || hole[p + rw])) grown[p] = 1; }
    const img = tg.getImageData(0, 0, rw, rh); inpaint(img, grown, { mode: E.healMode }); tg.putImageData(img, 0, 0);
    const full = makeCanvas(src.width, src.height), fg = full.getContext('2d'); fg.drawImage(src.bitmap, 0, 0); fg.clearRect(rx, ry, rw, rh); fg.drawImage(tile, rx, ry);
    const made = await ctx.assets.addCanvas(full, 'image', 'image/png');
    ctx.editor.replaceSource(l.id, made, { keepMask: true }); E.canvas = null; ctx.refresh(); ctx.hint('Healed. Undo brings the original back.', 3500);
  } catch (e) { toast('Quick heal did not work: ' + (e.message || e), { type: 'error' }); } finally { E.busy = false; }
}

export default {
  id: 'eraser', label: 'Remove', title: 'Remove object', icon: 'eraser', group: 'Photo', selectionAware: true,
  help: 'Paint over what you want removed or replaced — runs 100% locally with Inbuilt AI.',
  enter(ctx) { ctx.photo({ select: true }); },
  exit() { E.hover = null; },
  cancel(ctx) { ctx.setTool('select'); },
  onChange(ctx) { const l = ctx.photo(); if (l && E.key !== l.id + ':' + l.assetId) E.canvas = null; },
  panel(ctx) {
    return withPhoto(ctx, (l) => {
      ensure(ctx, l);
      return h('div', {},
        section('Paint mask', segmented({ label: 'Brush', options: [{ value: 'paint', label: 'Paint' }, { value: 'unpaint', label: 'Unpaint' }], value: E.mode, onChange: (v) => { E.mode = v; } }),
          slider({ label: 'Brush size', value: sizeFor(l), min: 4, max: 300, unit: ' px', onInput: (v) => { E.size = v; ctx.stage.request(); } }), slider({ label: 'Softness', value: 100 - E.hardness, min: 0, max: 100, unit: '%', onInput: (v) => { E.hardness = 100 - v; } }),
          button({ label: 'Clear painting', icon: 'trash', cls: 'btn-sm', onClick: () => { E.canvas = null; ensure(ctx, l); ctx.refresh(); ctx.stage.request(); } })),
        section('Remove with Inbuilt AI',
          aiStatus(),
          h('div', { style: { marginTop: '8px' } },
            button({ label: 'Remove with AI', icon: 'sparkle', variant: 'primary', onClick: () => (hasPaint() ? runInbuiltErase(ctx, l) : toast('Paint over the object first.')) }))),
        section('Magic replace · Inbuilt AI',
          aiStatus(),
          h('label', { class: 'field', style: { marginTop: '8px' } }, h('span', { class: 'field-label' }, 'What should appear in the painted area?'),
            h('input', { class: 'input', type: 'text', maxlength: 200, value: E.prompt, placeholder: 'e.g. sunflowers, pink roses, golden sparkles, clouds', onInput: (e) => { E.prompt = e.target.value; } })),
          button({ label: 'Replace with AI', icon: 'sparkle', onClick: () => (hasPaint() ? runInbuiltReplace(ctx, l) : toast('Paint over the area you want to replace first.')) })),
        section('Quick spot heal',
          segmented({ label: 'Heal style', options: [{ value: 'patchmatch', label: 'Texture heal' }, { value: 'smooth', label: 'Smooth fill' }], value: E.healMode, onChange: (v) => { E.healMode = v; } }),
          button({ label: 'Heal painted spot', icon: 'wand', onClick: () => (hasPaint() ? heal(ctx, l) : toast('Paint over the spot first.')) })),
        notice('Nothing leaves your browser. Your original photo comes back any time with Undo.', 'info'));
    }, 'Add a photo to remove things from it.');
  },
  overlay(g, stage) {
    const ctx = stage.ctx, l = ctx?.photo(); if (!l || !E.canvas) return; const src = ctx.assets.get(l.assetId); if (!src) return;
    g.save(); g.globalAlpha = 0.55; inSourceSpace(g, stage.view, l, src, () => g.drawImage(E.canvas, 0, 0, src.width, src.height)); g.restore();
    if (E.hover) { const r = Math.max(3, sizeFor(l) * stage.view.scale); g.save(); g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,0.95)'; g.beginPath(); g.arc(E.hover[0], E.hover[1], r, 0, Math.PI * 2); g.stroke(); g.lineWidth = 1.5; g.strokeStyle = E.mode === 'paint' ? '#ff4d6d' : '#1fa383'; g.stroke(); g.restore(); }
  },
  pointer: {
    down(e, { x, y, sx, sy }, stage) {
      const ctx = stage.ctx, l = ctx.photo(); if (!l || !ensure(ctx, l)) return false; E.drag = true; E.last = [x, y]; E.hover = [sx, sy]; const src = ctx.assets.get(l.assetId);
      paintSegment(E.canvas, l, src, E.last, E.last, { radius: sizeFor(l), hardness: E.hardness / 100, erase: E.mode === 'unpaint', color: '255,77,109' }); stage.request(); return true;
    },
    move(e, { x, y, sx, sy }, stage) { E.hover = [sx, sy]; if (!E.drag) { stage.request(); return; } const ctx = stage.ctx, l = ctx.photo(); if (!l || !E.canvas) return; paintSegment(E.canvas, l, ctx.assets.get(l.assetId), E.last, [x, y], { radius: sizeFor(l), hardness: E.hardness / 100, erase: E.mode === 'unpaint', color: '255,77,109' }); E.last = [x, y]; stage.request(); },
    up() { E.drag = false; },
    hover(e, { sx, sy }, stage) { E.hover = [sx, sy]; stage.canvas.style.cursor = 'none'; stage.request(); },
  },
};
