// Elements: shapes, stickers and emoji. Selecting one of them shows its colours, outline and shadow here.
import { h, icon, button, slider, colorField, toggle, section, layerCommon, shadowEditor, strokeEditor, live } from '../helpers.js';
import { miniCanvas } from '../mini.js';
import { STICKERS, STICKER_CATEGORIES, EMOJI, stickerSvg } from '../../data/stickers.js';
import { renderQrCanvas } from '../../core/qr.js';
import { toast } from '../../ui/dom.js';
import { BRAND } from '../../config.js';

const SHAPES = [['rect', 'Rectangle'], ['ellipse', 'Circle'], ['triangle', 'Triangle'], ['star', 'Star'], ['heart', 'Heart'], ['polygon', 'Polygon'], ['blob', 'Blob'], ['line', 'Line'], ['arrow', 'Arrow']];
const svgUrl = (id) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(stickerSvg(id).svg);
let stickerCat = 'All';
const Q = { text: '', fg: '#2b2250', bg: '#ffffff', badge: '♥' };

function shapeEditor(ctx, l) {
  const lv = live(ctx, l.id, 'Shape');
  return h('div', {},
    section('Fill', colorField({ label: 'Colour', value: l.fill, onInput: (v) => lv.input({ fill: v }), onChange: lv.done }),
      toggle({ label: 'Gradient', checked: !!l.fill2, onChange: (v) => { ctx.editor.update(l.id, { fill2: v ? '#ffc233' : null }, { label: 'Gradient' }); ctx.refresh(); } }),
      l.fill2 ? h('div', {}, colorField({ label: 'Second colour', value: l.fill2, onInput: (v) => lv.input({ fill2: v }), onChange: lv.done }), slider({ label: 'Angle', value: l.gradAngle, min: 0, max: 360, unit: '°', onInput: (v) => lv.input({ gradAngle: v }), onChange: lv.done })) : null),
    section('Shape', l.shape === 'rect' ? slider({ label: 'Rounded corners', value: Math.round(l.radius), min: 0, max: Math.round(Math.min(l.w, l.h) / 2), defaultValue: 0, onInput: (v) => lv.input({ radius: v }), onChange: lv.done }) : null,
      l.shape === 'star' || l.shape === 'polygon' ? slider({ label: l.shape === 'star' ? 'Points' : 'Sides', value: l.points, min: l.shape === 'star' ? 3 : 3, max: 12, onInput: (v) => lv.input({ points: v }), onChange: lv.done }) : null,
      l.shape !== 'line' ? strokeEditor(ctx, l, 'stroke', 'Outline', { max: Math.max(4, Math.round(Math.min(l.w, l.h) / 8)), def: '#2b2250' }) : null, shadowEditor(ctx, l)),
    h('details', { class: 'grp-details' }, h('summary', {}, 'Position & layer'), layerCommon(ctx, l)));
}
function stickerEditor(ctx, l) {
  const lv = live(ctx, l.id, 'Sticker'), s = STICKERS[l.stickerId], slots = l.emoji ? 0 : (s?.defaults.length || 0);
  const cur = (i) => l.colors?.[i] || s.defaults[i];
  const fields = Array.from({ length: slots }, (_, i) => colorField({ label: slots > 1 ? `Colour ${i + 1}` : 'Colour', value: cur(i), onInput: (v) => lv.input((x) => ({ colors: s.defaults.map((d, k) => (k === i ? v : x.colors?.[k] || d)) })), onChange: lv.done }));
  return h('div', {}, slots ? section('Colours', ...fields, button({ label: 'Reset colours', icon: 'rotate', cls: 'btn-sm', onClick: () => { ctx.editor.update(l.id, { colors: [] }, { label: 'Reset colours' }); ctx.refresh(); } })) : section('Emoji', h('p', { class: 'field-hint' }, 'Emoji look slightly different on each device, so exports may differ from the preview on another computer.')),
    section('Effects', shadowEditor(ctx, l)), h('details', { class: 'grp-details' }, h('summary', {}, 'Position & layer'), layerCommon(ctx, l)));
}

export default {
  id: 'elements', label: 'Elements', title: 'Shapes & stickers', icon: 'shapes', group: 'Add', help: null,
  panel(ctx) {
    const sel = ctx.editor.selected, kids = [];
    if (sel?.type === 'shape') kids.push(shapeEditor(ctx, sel)); else if (sel?.type === 'sticker') kids.push(stickerEditor(ctx, sel));
    const pal = ctx.editor.doc.meta?.palette?.[0] || BRAND.colors.accent;
    kids.push(section(sel?.type === 'shape' || sel?.type === 'sticker' ? 'Add another' : 'Shapes', h('div', { class: 'grid-3' }, SHAPES.map(([k, label]) => h('button', { type: 'button', class: 'thumb-btn', title: `Add ${label.toLowerCase()}`, onClick: () => ctx.editor.addShape(k, { fill: k === 'line' ? '#2b2250' : pal }) }, miniCanvas(ctx, { size: 72, layers: [['shape', { shape: k, fill: '#7a3cc9', w: k === 'line' ? 60 : 54, h: k === 'line' ? 9 : k === 'arrow' ? 34 : 54 }]] }), h('span', {}, label))))));
    const cats = ['All', ...STICKER_CATEGORIES], grid = h('div', { class: 'grid-4' }), chips = h('div', { class: 'chips', style: { marginBottom: '8px' } });
    const paint = () => {
      chips.replaceChildren(...cats.map((c) => h('button', { type: 'button', class: `chip ${c === stickerCat ? 'is-on' : ''}`, onClick: () => { stickerCat = c; paint(); } }, c)));
      grid.replaceChildren(...Object.entries(STICKERS).filter(([, s]) => stickerCat === 'All' || s.cat === stickerCat).map(([id, s]) => h('button', { type: 'button', class: 'thumb-btn', title: s.label, onClick: () => ctx.editor.addSticker(id) }, h('img', { src: svgUrl(id), alt: s.label, width: 56, height: 56, style: { objectFit: 'contain' } }))));
    };
    paint();
    const addQr = async () => {
      try {
        const txt = (Q.text || '').trim() || 'PixelBloom Studio';
        const canvas = renderQrCanvas(txt, { pixelSize: 560, fg: Q.fg, bg: Q.bg, rounded: true, badgeText: Q.badge });
        const info = await ctx.assets.addCanvas(canvas, 'image', 'image/png');
        const d = ctx.editor.doc, s = Math.round(Math.min(d.width, d.height) * 0.28);
        ctx.editor.addPhoto({ ...info, width: s, height: s }, { name: 'QR code' });
        toast('QR code stamp added (generated on this device).', { type: 'success' });
      } catch (e) { toast(e.message || 'Could not create QR code.', { type: 'error' }); }
    };
    const qrSec = section('QR code stamp · on this device',
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Link, song or secret note'),
        h('input', { class: 'input', type: 'text', maxlength: 200, value: Q.text, placeholder: 'Paste a link or short message…', onInput: (e) => { Q.text = e.target.value; } })),
      colorField({ label: 'QR colour', value: Q.fg, onInput: (v) => { Q.fg = v; }, onChange: (v) => { Q.fg = v; } }),
      h('div', { class: 'chips', style: { marginBottom: '8px' } },
        [['', 'No icon'], ['♥', '♥ Heart'], ['🎂', '🎂 Cake'], ['🎵', '🎵 Song'], ['★', '★ Star']].map(([val, lbl]) => h('button', {
          type: 'button', class: `chip ${Q.badge === val ? 'is-on' : ''}`,
          onClick: () => { Q.badge = val; ctx.refresh(); },
        }, lbl))),
      button({ label: 'Add QR stamp', icon: 'plus', cls: 'btn-sm', variant: 'soft', onClick: addQr }),
    );
    kids.push(section('Stickers', chips, grid), qrSec, section('Emoji', h('div', { class: 'emoji-grid' }, EMOJI.map((e) => h('button', { type: 'button', class: 'emoji-btn', 'aria-label': `Add ${e}`, onClick: () => ctx.editor.addEmoji(e) }, e)))));
    return h('div', {}, ...kids);
  },
};
void icon;
