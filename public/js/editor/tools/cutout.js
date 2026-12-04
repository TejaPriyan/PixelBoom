// Remove background: 100% inbuilt on-device AI subject segmentation (OKLab K-means + geodesic barrier flood + Guided Filter matting),
// plus colour picker, erase/restore brushes, edge decontamination, and background replacement. Zero API keys or uploads.
import { h, button, slider, toggle, section, withPhoto, notice, live } from '../helpers.js';
import { toast } from '../../ui/dom.js';
import { BRAND } from '../../config.js';
import { findLayer } from '../../core/doc.js';
import { hitLayer } from '../../core/geometry.js';
import { floodSelect, selectionToAlpha, combineAlpha, guidedFilterAlpha } from '../../core/cutout.js';
import { aiRemoveBackground } from '../../core/local-ai.js';
import { sourceSample } from '../photo-data.js';
import { aiStatus } from '../ai-util.js';
import { runLocalAi } from '../../ui/consent.js';
import { MASK_MAX, opaqueMask, copyCanvas, canvasAlpha, alphaToCanvas, paintSegment, docToSource } from '../mask.js';

const C = { mode: 'none', sensitivity: 52, size: 0, hardness: 55, tol: 20, whole: false, soft: 1, shrink: 0, edgeRefine: true, busy: false, work: null, forId: null, drag: false, last: null, hover: null, dirty: false, timer: 0 };
const GRADIENTS = [['#7a3cc9', '#ff6b8b'], ['#4fc3f7', '#e8d9ff'], ['#ffc233', '#ff6b8b'], ['#2fbf9b', '#4fc3f7'], ['#1d1a3a', '#5b2ea6'], ['#ffd6e7', '#fff0c9']];
const sizeFor = (l) => C.size || Math.max(8, Math.round(Math.min(l.w, l.h) * 0.06));

async function setMatte(ctx, l, canvas, label) {
  const info = await ctx.assets.addCanvas(canvas, 'mask');
  ctx.editor.mutate((d) => {
    const L = findLayer(d, l.id); if (!L) return; L.maskId = info.id; L.cutout = true;
    if (d.layers.length === 1 && d.background.type === 'color' && /^#f{3}(f{3})?$/i.test(d.background.color)) d.background = { type: 'transparent' };
  }, { label });
  return info;
}

function syncWork(ctx, l) {
  const m = ctx.assets.get(l.maskId); if (!m) return false;
  if (!C.work || C.forId !== l.maskId) { C.work = copyCanvas(m.bitmap, m.width, m.height); C.forId = l.maskId; }
  ctx.assets.setOverride(l.maskId, C.work); return true;
}

async function flush(ctx) {
  clearTimeout(C.timer); if (!C.dirty || !C.work) return; const l = ctx.photo(); C.dirty = false; if (!l || !l.maskId) return; const old = l.maskId; C.busy = true;
  try { const info = await ctx.assets.addCanvas(copyCanvas(C.work), 'mask'); ctx.editor.update(l.id, { maskId: info.id }, { label: C.mode === 'erase' ? 'Erase' : 'Restore' }); C.forId = info.id; ctx.assets.clearOverride(old); ctx.assets.clearOverride(info.id); ctx.stage.request(); }
  finally { C.busy = false; }
}

async function removeByColour(ctx, l, x, y) {
  if (C.busy) return; C.busy = true; ctx.hint('Removing…', 0);
  try {
    await new Promise((r) => setTimeout(r, 20));
    const src = ctx.assets.get(l.assetId), old = l.maskId && l.cutout ? ctx.assets.get(l.maskId) : null;
    const img = sourceSample(ctx, l, old ? Math.max(MASK_MAX, old.width, old.height) : MASK_MAX); if (!src || !img) return;
    const [px, py] = docToSource(l, src, x, y), sel = floodSelect(img, (px * img.width) / src.width, (py * img.height) / src.height, C.tol, !C.whole);
    let alpha = selectionToAlpha(sel, img.width, img.height, { soft: C.soft, shrink: C.shrink });
    if (C.edgeRefine) alpha = guidedFilterAlpha(img, alpha, { radius: Math.max(2, Math.round(C.soft) + 2), eps: 0.01 });
    if (old) alpha = combineAlpha(alpha, canvasAlpha(copyCanvas(old.bitmap, img.width, img.height)));
    await setMatte(ctx, l, alphaToCanvas(alpha, img.width, img.height), 'Remove by colour'); ctx.refresh();
    ctx.hint('Removed. Tap again to remove more, or use Restore to bring parts back.', 4200);
  } catch (e) { toast('Could not remove that area: ' + (e.message || e), { type: 'error' }); } finally { C.busy = false; }
}

async function removeWithInbuiltAi(ctx, l) {
  if (C.busy) return;
  C.busy = true;
  try {
    await flush(ctx);
    await runLocalAi('Removing background (Inbuilt AI)', async (setStage) => {
      setStage('Analysing subject saliency & border colours…');
      const img = sourceSample(ctx, l, 1280);
      if (!img) throw new Error('The photo is not loaded.');
      const alpha = aiRemoveBackground(img, { sensitivity: C.sensitivity });
      let clear = 0;
      for (let i = 0; i < alpha.length; i++) if (alpha[i] < 245) clear++;
      if (clear < alpha.length * 0.008 || clear > alpha.length * 0.992) {
        toast('This background blends closely with the subject. Adjust AI sensitivity or use Pick colour / Erase brush.', { type: 'info', timeout: 6500 });
        return;
      }
      setStage('Refining cutout contours…');
      await setMatte(ctx, l, alphaToCanvas(alpha, img.width, img.height), 'Remove background (Inbuilt AI)');
      ctx.refresh();
      ctx.hint('Background removed locally by Inbuilt AI. Fine-tune with Erase and Restore.', 5000);
    });
  } finally { C.busy = false; }
}

async function refineCurrentMask(ctx, l) {
  if (C.busy || !l.maskId) return;
  C.busy = true; ctx.hint('Refining cutout edges…', 0);
  try {
    await flush(ctx);
    await new Promise((r) => setTimeout(r, 20));
    const old = ctx.assets.get(l.maskId); if (!old) return;
    const img = sourceSample(ctx, l, Math.max(MASK_MAX, old.width, old.height)); if (!img) return;
    const curAlpha = canvasAlpha(copyCanvas(old.bitmap, img.width, img.height));
    const refined = guidedFilterAlpha(img, curAlpha, { radius: Math.max(3, Math.round(Math.max(img.width, img.height) / 360)), eps: 0.008 });
    await setMatte(ctx, l, alphaToCanvas(refined, img.width, img.height), 'Refine cutout edges');
    ctx.refresh(); ctx.hint('Edges aligned to photo contours (Guided Filter).', 3600);
  } catch (e) { toast('Could not refine edges: ' + (e.message || e), { type: 'error' }); } finally { C.busy = false; }
}

async function setMode(ctx, l, mode) {
  await flush(ctx); if (mode === C.mode) mode = 'none';
  if ((mode === 'erase' || mode === 'restore') && !l.maskId) { await setMatte(ctx, l, opaqueMask(ctx.assets.get(l.assetId)), 'Start cutout'); }
  else if ((mode === 'erase' || mode === 'restore') && !l.cutout) ctx.editor.update(l.id, { cutout: true }, { label: 'Show cutout' });
  C.mode = mode; C.work = null; C.forId = null; ctx.stage.canvas.style.cursor = mode === 'none' ? '' : 'crosshair'; ctx.refresh(); ctx.stage.request();
}

export default {
  id: 'cutout', label: 'Cutout', title: 'Remove background', icon: 'scissors', group: 'Photo', selectionAware: true,
  help: 'Cut the subject out on your device with Inbuilt AI or manual brushes, then keep it see-through or pick a new background.',
  enter(ctx) { C.mode = 'none'; C.work = null; C.forId = null; ctx.photo({ select: true }); },
  async exit(ctx) { await flush(ctx); C.mode = 'none'; C.hover = null; },
  cancel(ctx) { if (C.mode !== 'none') { C.mode = 'none'; ctx.refresh(); } else ctx.setTool('select'); },
  onChange() { if (!C.dirty) { C.work = null; C.forId = null; } },

  panel(ctx) {
    return withPhoto(ctx, (l) => {
      const ed = ctx.editor, lv = live(ctx, l.id, 'Cutout fringe'), has = !!l.maskId;
      const modeBtn = (id, label, ic) => button({ label, icon: ic, cls: `btn-sm ${C.mode === id ? 'is-on' : ''}`, variant: C.mode === id ? 'soft' : 'ghost', onClick: () => setMode(ctx, l, id) });
      const bgTools = h('div', { class: 'stack' },
        h('div', { class: 'palette-row' }, BRAND.swatches.slice(0, 8).map((c) => h('button', { type: 'button', class: 'pal', style: { background: c, width: '34px', height: '34px' }, 'aria-label': `Background colour ${c}`, onClick: () => ed.setBackground({ type: 'color', color: c }) }))),
        h('div', { class: 'palette-row' }, GRADIENTS.map(([a, b]) => h('button', { type: 'button', class: 'pal', style: { background: `linear-gradient(135deg, ${a}, ${b})`, width: '34px', height: '34px' }, 'aria-label': `Gradient ${a} to ${b}`, onClick: () => ed.setBackground({ type: 'gradient', color: a, color2: b, angle: 135 }) }))),
        h('div', { class: 'row' }, button({ label: 'Choose a photo', icon: 'image', cls: 'btn-sm', onClick: async () => { const infos = await ctx.app.pickPhotos(); if (infos[0]) ed.setBackground({ type: 'asset', assetId: infos[0].id }); } }), button({ label: 'See-through (PNG)', cls: 'btn-sm', onClick: () => ed.setBackground({ type: 'transparent' }) })));
      const tools = C.mode === 'colour' ? h('div', { class: 'stack' }, h('p', { class: 'field-hint' }, 'Tap the part of the photo you want to remove. Works best on plain backgrounds.'),
        slider({ label: 'How similar', value: C.tol, min: 2, max: 60, defaultValue: 20, onInput: (v) => { C.tol = v; } }), toggle({ label: 'Whole photo', hint: 'Also remove the same colour in separate areas', checked: C.whole, onChange: (v) => { C.whole = v; } }),
        toggle({ label: 'Edge-aware refine', hint: 'Snaps the cutout border onto real photo contours (Guided Filter)', checked: C.edgeRefine, onChange: (v) => { C.edgeRefine = v; } }),
        slider({ label: 'Soft edge', value: C.soft, min: 0, max: 6, defaultValue: 1, onInput: (v) => { C.soft = v; } }), slider({ label: 'Shrink edge', value: C.shrink, min: 0, max: 6, defaultValue: 0, onInput: (v) => { C.shrink = v; } }))
        : C.mode === 'erase' || C.mode === 'restore' ? h('div', { class: 'stack' }, h('p', { class: 'field-hint' }, C.mode === 'erase' ? 'Paint over the parts you want to remove.' : 'Paint over parts to bring them back.'),
          slider({ label: 'Brush size', value: sizeFor(l), min: 4, max: 400, unit: ' px', onInput: (v) => { C.size = v; ctx.stage.request(); } }), slider({ label: 'Softness', value: 100 - C.hardness, min: 0, max: 100, unit: '%', onInput: (v) => { C.hardness = 100 - v; } })) : null;
      return h('div', {},
        section('Automatic · Inbuilt AI',
          aiStatus(),
          slider({ label: 'AI sensitivity', value: C.sensitivity, min: 15, max: 85, defaultValue: 52, onInput: (v) => { C.sensitivity = v; } }),
          button({ label: 'Remove background with AI', icon: 'sparkle', variant: 'primary', onClick: () => removeWithInbuiltAi(ctx, l) })),
        section('Precision touch-up tools',
          h('div', { class: 'row' }, modeBtn('colour', 'Pick colour', 'drop'), modeBtn('erase', 'Erase', 'eraser'), modeBtn('restore', 'Restore', 'brush')), tools),
        has ? section('Cutout refinement', toggle({ label: 'Show cutout', hint: 'Off shows the whole photo again', checked: l.cutout, onChange: (v) => ed.update(l.id, { cutout: v }, { label: 'Cutout on/off' }) }),
          slider({ label: 'Remove colour fringe', value: l.fringe || 0, min: 0, max: 100, unit: '%', defaultValue: 0, onInput: (v) => lv.input({ fringe: v }), onChange: lv.done }),
          h('div', { class: 'row', style: { marginTop: '8px' } },
            button({ label: 'Refine edges', icon: 'wand', cls: 'btn-sm', title: 'Snap the mask edge to photo contours using Guided Filter', onClick: () => refineCurrentMask(ctx, l) }),
            button({ label: 'Reset cutout', icon: 'undo', cls: 'btn-sm', onClick: async () => { await setMode(ctx, l, 'none'); ed.update(l.id, { maskId: null, cutout: false, fringe: 0 }, { label: 'Reset cutout' }); ctx.refresh(); } }))) : null,
        section('New background', bgTools),
        notice('Tip: choose See-through, then Export as PNG to keep the transparent background.', 'info'));
    }, 'Add a photo, then remove its background here.');
  },

  overlay(g, stage) {
    if ((C.mode !== 'erase' && C.mode !== 'restore') || !C.hover) return; const l = stage.ctx?.photo(); if (!l) return; const r = Math.max(3, sizeFor(l) * stage.view.scale);
    g.save(); g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,0.95)'; g.beginPath(); g.arc(C.hover[0], C.hover[1], r, 0, Math.PI * 2); g.stroke(); g.lineWidth = 1.5; g.strokeStyle = C.mode === 'erase' ? '#ff4d6d' : '#1fa383'; g.stroke(); g.restore();
  },
  pointer: {
    down(e, { x, y, sx, sy }, stage) {
      const ctx = stage.ctx; if (C.mode === 'none') return false; const l = ctx.photo(); if (!l) return false;
      if (C.mode === 'colour') { if (hitLayer(l, x, y)) removeByColour(ctx, l, x, y); return true; }
      if (C.busy) { flush(ctx); return true; } if (!l.maskId || !syncWork(ctx, l)) return true;
      const src = ctx.assets.get(l.assetId); C.drag = true; C.last = [x, y]; C.hover = [sx, sy];
      paintSegment(C.work, l, src, C.last, C.last, { radius: sizeFor(l), hardness: C.hardness / 100, erase: C.mode === 'erase' }); ctx.assets.touchOverride(l.maskId); C.dirty = true; stage.request(true); return true;
    },
    move(e, { x, y, sx, sy }, stage) {
      C.hover = [sx, sy]; if (!C.drag) return; const ctx = stage.ctx, l = ctx.photo(); if (!l || !C.work) return;
      paintSegment(C.work, l, ctx.assets.get(l.assetId), C.last, [x, y], { radius: sizeFor(l), hardness: C.hardness / 100, erase: C.mode === 'erase' }); C.last = [x, y]; ctx.assets.touchOverride(l.maskId); stage.request(true);
    },
    up(e, stage) { C.drag = false; clearTimeout(C.timer); C.timer = setTimeout(() => flush(stage.ctx), 120); },
    hover(e, { sx, sy }, stage) { if (C.mode === 'erase' || C.mode === 'restore') { C.hover = [sx, sy]; stage.canvas.style.cursor = 'none'; stage.request(); } else if (C.mode === 'colour') stage.canvas.style.cursor = 'crosshair'; },
  },
};
