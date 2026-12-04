// AI Studio: 100% inbuilt, API-key-free on-device AI tools:
// - Expand photo (horizon- & seam-aware outpainting)
// - AI Scene Background generator (natural-language procedural skies, bokeh, aurora, sakura, marble, landscapes)
// - AI Die-Cut Sticker generator (custom illustrated stickers with extruded vinyl border)
// - AI Photo Colorizer (semantic sky/foliage/portrait priors + luminance-guided OKLab propagation)
// - AI Old Photo Restore (automatic morphological scratch/dust removal + cast recovery)
import { h, button, section, notice, segmented } from '../helpers.js';
import { toast } from '../../ui/dom.js';
import { findLayer, createLayer } from '../../core/doc.js';
import { makeCanvas } from '../../core/assets.js';
import {
  aiOutpaintExpand,
  aiGenerateBackgroundCanvas,
  aiMakeStickerCanvas,
  aiColorizePhoto,
  aiRestoreOldPhoto,
} from '../../core/local-ai.js';
import { aiStatus, sourceCanvasForAi } from '../ai-util.js';
import { runLocalAi } from '../../ui/consent.js';
import { isFullBleed } from '../transform.js';

const TARGETS = [['wide16', 'Wider 16:9', 16 / 9], ['wide32', 'Wider 3:2', 3 / 2], ['square', 'Square', 1], ['tall45', 'Taller 4:5', 4 / 5], ['tall916', 'Taller 9:16', 9 / 16]];
const BG_IDEAS = ['Dreamy pink sunset clouds', 'Golden party bokeh lights', 'Midnight aurora galaxy stars', 'Soft pastel sakura blossoms', 'Mint watercolor marble'];
const STICKER_IDEAS = ['Cute corgi party hat', 'Pink birthday cupcake', 'Golden crown', 'Happy sunflower', 'Pastel love heart'];
const S = { target: 'wide16', prompt: '', bgPrompt: 'Dreamy pink sunset clouds', stickerPrompt: 'Cute corgi party hat' };

function expandable(ctx, l) {
  const src = ctx.assets.get(l.assetId), c = l.crop || {};
  if (!src) return 'The photo is not loaded.';
  if (!isFullBleed(ctx.editor.doc, l)) return 'Expand works on a photo that fills the whole canvas. Resize or crop the design so the photo covers it first.';
  if (l.rotation || l.flipX || l.flipY || l.straighten) return 'Expand needs an unrotated, unflipped photo. Reset rotation, flips and straighten first.';
  if ((c.x || 0) > 0.001 || (c.y || 0) > 0.001 || (c.w ?? 1) < 0.999 || (c.h ?? 1) < 0.999) return 'Expand needs the whole photo to be showing. Reset the crop first.';
  return '';
}

async function expandLocal(ctx, l) {
  const why = expandable(ctx, l);
  if (why) { toast(why, { type: 'error', timeout: 7000 }); return; }
  const src = ctx.assets.get(l.assetId), target = TARGETS.find((t) => t[0] === S.target)[2], a = src.width / src.height;
  if (Math.abs(target - a) < 0.01) { toast('The photo already has that shape. Pick another one.'); return; }

  await runLocalAi('Expanding photo (Inbuilt AI)', async (setStage) => {
    setStage('Synthesising seamless horizon & edge continuation…');
    const prep = sourceCanvasForAi(ctx, l, { maxSide: 1600, maxPixels: 2_600_000 });
    const w = prep.width, hh = prep.height;
    let left = 0, right = 0, up = 0, down = 0;
    if (target > a) { const add = Math.min(1400, (hh * target - w) / 2); left = right = Math.round(add); }
    else { const add = Math.min(1400, (w / target - hh) / 2); up = down = Math.round(add); }

    const img = prep.ctx2d.getImageData(0, 0, w, hh);
    const res = aiOutpaintExpand(img, { left, right, up, down, prompt: S.prompt.trim() });
    const outC = makeCanvas(res.width, res.height);
    outC.getContext('2d').putImageData(new ImageData(res.data, res.width, res.height), 0, 0);
    const made = await ctx.assets.addCanvas(outC, 'image', 'image/png');

    const k = w / src.width, s = l.w / src.width, f = s / k, nw = made.width * f, nh = made.height * f;
    ctx.editor.mutate((d) => {
      const L = findLayer(d, l.id);
      for (const o of d.layers) if (o.id !== L.id && o.type !== 'frame') { o.x += left * f; o.y += up * f; }
      Object.assign(L, { assetId: made.id, srcW: made.width, srcH: made.height, crop: { x: 0, y: 0, w: 1, h: 1 }, w: nw, h: nh, x: nw / 2, y: nh / 2, maskId: null, cutout: false, regions: [] });
      d.width = Math.round(nw); d.height = Math.round(nh); d.physical = null;
      for (const o of d.layers) if (o.type === 'frame') Object.assign(o, { w: d.width, h: d.height, x: d.width / 2, y: d.height / 2 });
    }, { label: 'Expand photo (Inbuilt AI)' });
    ctx.refresh();
    toast('Photo expanded locally with Inbuilt AI. Undo restores the original size.', { type: 'success', timeout: 6500 });
  });
}

async function makeBackgroundLocal(ctx) {
  const text = S.bgPrompt.trim();
  if (text.length < 2) { toast('Describe the background you want first.'); return; }
  await runLocalAi('Generating scene background (Inbuilt AI)', async (setStage) => {
    setStage('Rendering procedural atmosphere & lighting…');
    const d = ctx.editor.doc;
    const scale = Math.min(1, 1400 / Math.max(d.width, d.height));
    const bw = Math.max(64, Math.round(d.width * scale)), bh = Math.max(64, Math.round(d.height * scale));
    const c = aiGenerateBackgroundCanvas(bw, bh, text);
    const made = await ctx.assets.addCanvas(c, 'image', 'image/png');
    ctx.editor.setBackground({ type: 'asset', assetId: made.id, fit: 'cover' });
    toast('Inbuilt AI background generated on your device. Undo removes it.', { type: 'success', timeout: 5500 });
  });
}

async function createStickerLocal(ctx) {
  const text = S.stickerPrompt.trim();
  if (text.length < 2) { toast('Describe the sticker you want first.'); return; }
  await runLocalAi('Creating die-cut sticker (Inbuilt AI)', async (setStage) => {
    setStage('Synthesising sticker artwork & die-cut vinyl border…');
    const c = aiMakeStickerCanvas(512, text);
    const made = await ctx.assets.addCanvas(c, 'image', 'image/png');
    const d = ctx.editor.doc, s = Math.round(Math.min(d.width, d.height) * 0.34);
    const layer = createLayer('image', {
      assetId: made.id, srcW: made.width, srcH: made.height,
      x: d.width / 2, y: d.height / 2, w: s, h: s,
      shadow: { x: 0, y: Math.round(s * 0.03), blur: Math.round(s * 0.05), color: 'rgba(0,0,0,0.28)' },
      name: 'AI sticker: ' + text.slice(0, 24),
    });
    ctx.editor.addLayer(layer);
    ctx.refresh();
    toast('Inbuilt AI die-cut sticker added! Drag to move or resize.', { type: 'success', timeout: 5500 });
  });
}

async function transformPhotoLocal(ctx, l, fn, title, doneMsg) {
  if (!l) { toast('Add a photo first.'); return; }
  await runLocalAi(title, async (setStage) => {
    setStage('Processing pixels locally on this device…');
    const prep = sourceCanvasForAi(ctx, l, { maxSide: 1800, maxPixels: 3_200_000 });
    const img = prep.ctx2d.getImageData(0, 0, prep.width, prep.height);
    fn(img);
    prep.ctx2d.putImageData(img, 0, 0);
    const made = await ctx.assets.addCanvas(prep.canvas, 'image', 'image/png');
    ctx.editor.replaceSource(l.id, made, { keepMask: true });
    ctx.refresh();
    toast(doneMsg, { type: 'success', timeout: 6500 });
  });
}

function ideaChips(items, onPick) {
  return h('div', { class: 'chips', style: { marginBottom: '8px' } },
    items.map((txt) => h('button', { type: 'button', class: 'chip', style: { fontSize: '11.5px', padding: '4px 10px' }, onClick: () => onPick(txt) }, txt)));
}

export default {
  id: 'aistudio', label: 'AI Studio', title: 'AI Studio', icon: 'sparkle', group: 'AI', selectionAware: true,
  help: '100% inbuilt on-device AI tools — zero API keys, zero accounts, and zero photo uploads.',
  panel(ctx) {
    const l = ctx.photo({ select: true });
    const blocked = l ? expandable(ctx, l) : 'Add a photo first.';
    const bgIn = h('input', { class: 'input', type: 'text', maxlength: 300, value: S.bgPrompt, placeholder: 'e.g. dreamy pink sunset clouds', onInput: (e) => { S.bgPrompt = e.target.value; } });
    const stkIn = h('input', { class: 'input', type: 'text', maxlength: 200, value: S.stickerPrompt, placeholder: 'e.g. cute corgi party hat', onInput: (e) => { S.stickerPrompt = e.target.value; } });

    return h('div', {},
      section('Expand photo · Outpaint',
        aiStatus(),
        segmented({ label: 'New shape', options: TARGETS.map(([value, label]) => ({ value, label })), value: S.target, onChange: (v) => { S.target = v; ctx.refresh(); } }),
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Atmosphere hint (optional)'),
          h('input', { class: 'input', type: 'text', maxlength: 200, value: S.prompt, placeholder: 'e.g. soft clouds, golden bokeh', onInput: (e) => { S.prompt = e.target.value; } })),
        blocked ? notice(blocked, 'info') : null,
        button({ label: 'Expand with AI', icon: 'sparkle', variant: 'primary', disabled: !!blocked, onClick: () => expandLocal(ctx, l) })),

      section('AI scene background',
        aiStatus(),
        ideaChips(BG_IDEAS, (txt) => { S.bgPrompt = txt; bgIn.value = txt; }),
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Describe the scene'), bgIn),
        button({ label: 'Create background', icon: 'sparkle', variant: 'primary', onClick: () => makeBackgroundLocal(ctx) })),

      section('AI custom die-cut sticker',
        aiStatus(),
        ideaChips(STICKER_IDEAS, (txt) => { S.stickerPrompt = txt; stkIn.value = txt; }),
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Describe the sticker'), stkIn),
        button({ label: 'Create AI sticker', icon: 'sparkle', onClick: () => createStickerLocal(ctx) })),

      section('Colorize black & white',
        aiStatus(),
        h('p', { class: 'field-hint' }, 'Applies semantic sky, foliage and portrait chrominance priors guided by original photo edges.'),
        button({ label: 'Colorize with AI', icon: 'palette', disabled: !l, title: !l ? 'Add a photo first' : undefined,
          onClick: () => transformPhotoLocal(ctx, l, (img) => aiColorizePhoto(img), 'Colorizing photo (Inbuilt AI)', 'Photo colorized locally with Inbuilt AI. Undo brings the original back.') })),

      section('Old photo restore',
        aiStatus(),
        h('p', { class: 'field-hint' }, 'Detects and heals scan dust/scratches and neutralizes faded vintage yellow cast.'),
        button({ label: 'Restore with AI', icon: 'wand', disabled: !l, title: !l ? 'Add a photo first' : undefined,
          onClick: () => transformPhotoLocal(ctx, l, (img) => aiRestoreOldPhoto(img), 'Restoring photo (Inbuilt AI)', 'Dust, scratches and faded cast restored locally. Undo brings the original back.') })),

      notice('Every AI tool above runs locally inside your browser with zero external API keys or uploads.', 'info'));
  },
};
