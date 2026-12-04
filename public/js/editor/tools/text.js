// Text: add styled text, then edit words, font, size, colour, outline, shadow, curve and background.
import { h, icon, button, slider, segmented, colorField, toggle, section, layerCommon, shadowEditor, strokeEditor, live } from '../helpers.js';
import { FONTS, FONT_MAP, fontStack } from '../../data/fonts.js';

const frac = (ctx, f) => Math.round(Math.min(ctx.editor.doc.width, ctx.editor.doc.height) * f);
const STYLES = [
  { name: 'Headline', make: (c) => ({ text: 'Your headline', font: 'Archivo Black', weight: 400, size: frac(c, 0.09), color: '#2b2250' }) },
  { name: 'Subtitle', make: (c) => ({ text: 'A friendly subtitle', font: 'Poppins', weight: 500, size: frac(c, 0.045), color: '#4a3d78' }) },
  { name: 'Elegant', make: (c) => ({ text: 'Elegant words', font: 'Lora', italic: true, weight: 500, size: frac(c, 0.075), color: '#5b2ea6' }) },
  { name: 'Poster', make: (c) => ({ text: 'BIG POSTER', font: 'Anton', weight: 400, size: frac(c, 0.12), color: '#ffffff', stroke: { w: frac(c, 0.008), color: '#2b2250' }, uppercase: true }) },
  { name: 'Label', make: (c) => ({ text: 'New', font: 'Poppins', weight: 700, size: frac(c, 0.05), color: '#ffffff', bg: { color: '#ff6b8b', pad: frac(c, 0.022), radius: frac(c, 0.04) }, w: frac(c, 0.3) }) },
  { name: 'Soft shadow', make: (c) => ({ text: 'Soft shadow', font: 'Montserrat', weight: 800, size: frac(c, 0.08), color: '#ffffff', shadow: { x: 0, y: frac(c, 0.008), blur: frac(c, 0.02), color: 'rgba(0,0,0,0.4)' } }) },
  { name: 'Playful', make: (c) => ({ text: 'Have fun!', font: 'Comic Relief', weight: 700, size: frac(c, 0.08), color: '#ff6b8b', stroke: { w: frac(c, 0.006), color: '#ffffff' } }) },
  { name: 'Curved', make: (c) => ({ text: 'Curved text', font: 'Poppins', weight: 700, size: frac(c, 0.07), color: '#2b2250', curve: 60 }) },
];

function addPanel(ctx) {
  const others = ctx.editor.doc.layers.filter((l) => l.type === 'text');
  return h('div', {},
    section('Add text', h('div', { class: 'grid-2' }, STYLES.map((s) => h('button', { type: 'button', class: 'thumb-btn text-style', onClick: () => { ctx.focusText = true; ctx.editor.addText(s.make(ctx)); }, style: { fontFamily: fontStack(s.make(ctx).font), fontWeight: s.make(ctx).weight, fontStyle: s.make(ctx).italic ? 'italic' : 'normal' } }, h('b', { class: 'ts-sample' }, s.name), h('span', {}, 'Tap to add'))))),
    others.length ? section('Text in this design', h('div', { class: 'stack' }, [...others].reverse().map((l) => button({ label: (l.text || 'Text').replace(/\s+/g, ' ').slice(0, 34), icon: 'text', cls: 'btn-sm', onClick: () => ctx.editor.select(l.id) })))) : null);
}

function editPanel(ctx, l) {
  const ed = ctx.editor, lv = live(ctx, l.id, 'Text'), font = FONT_MAP[l.font] || FONTS[0], d = ed.doc;
  const ta = h('textarea', { class: 'input', rows: 3, maxlength: 2000, 'aria-label': 'Text', value: l.text, spellcheck: 'true' });
  ta.addEventListener('input', () => ed.update(l.id, { text: ta.value }, { label: 'Edit text', coalesce: 'text' }));
  if (ctx.focusText) { ctx.focusText = false; setTimeout(() => { ta.focus(); ta.select(); }, 60); }
  const weights = font.weights, bold = weights.length > 1 ? weights[weights.length - 1] : weights[0], reg = weights.length > 1 ? (weights.includes(400) ? 400 : weights[0]) : weights[0];
  const fonts = h('div', { class: 'font-list', role: 'listbox', 'aria-label': 'Font' }, FONTS.map((f) => h('button', { type: 'button', role: 'option', 'aria-selected': String(f.id === l.font), class: `font-opt ${f.id === l.font ? 'is-on' : ''}`, style: { fontFamily: fontStack(f.id), fontWeight: f.weights.includes(700) ? 700 : f.weights[0] }, onClick: () => { const w = f.weights.includes(l.weight) ? l.weight : f.weights.includes(700) ? 700 : f.weights[0]; ed.update(l.id, { font: f.id, weight: w, italic: f.italic ? l.italic : false }, { label: 'Font' }); ctx.refresh(); } }, h('span', {}, f.label), h('small', {}, f.style))));
  const styleRow = h('div', { class: 'row' },
    segmented({ label: 'Weight', options: [{ value: 'reg', label: 'Regular' }, { value: 'bold', label: 'Bold' }], value: l.weight >= 600 ? 'bold' : 'reg', onChange: (v) => { if (weights.length > 1) ed.update(l.id, { weight: v === 'bold' ? bold : reg }, { label: 'Weight' }); } }),
    toggle({ label: 'Italic', checked: l.italic, onChange: (v) => { if (font.italic) ed.update(l.id, { italic: v }, { label: 'Italic' }); else { ctx.hint(`${font.label} has no italic`); ctx.refresh(); } } }),
    toggle({ label: 'UPPERCASE', checked: l.uppercase, onChange: (v) => ed.update(l.id, { uppercase: v }, { label: 'Uppercase' }) }));
  const palette = d.meta?.palette?.length ? [...d.meta.palette, ...[]] : undefined;
  const maxSize = Math.round(Math.max(d.width, d.height) / 3);
  return h('div', {},
    section('Text', ta, h('p', { class: 'field-hint' }, 'Drag the text on the canvas to move it. Side handles change the line width; corner handles resize.')),
    section('Font', fonts, h('div', { style: { marginTop: '10px' } }, styleRow),
      slider({ label: 'Size', value: Math.round(l.size), min: 6, max: maxSize, unit: ' px', onInput: (v) => { const k = v / l.size; lv.input((x) => ({ size: v, letterSpacing: x.letterSpacing * k })); l = { ...l, size: v }; }, onChange: lv.done }),
      segmented({ label: 'Alignment', options: [{ value: 'left', icon: 'alignLeft', title: 'Align left' }, { value: 'center', icon: 'alignCenter', title: 'Centre' }, { value: 'right', icon: 'alignRight', title: 'Align right' }], value: l.align, onChange: (v) => ed.update(l.id, { align: v }, { label: 'Align' }) })),
    section('Colour & photo fill',
      colorField({ label: 'Text colour', value: l.color, swatches: palette ? [...palette, ...['#ffffff', '#2b2250', '#000000']] : undefined, onInput: (v) => lv.input({ color: v }), onChange: lv.done }),
      h('div', { class: 'row', style: { marginTop: '8px' } },
        button({ label: l.fillAssetId ? 'Change photo inside text' : 'Fill letters with photo…', icon: 'image', cls: 'btn-sm', onClick: async () => {
          const infos = await ctx.app.pickPhotos();
          if (infos[0]) { ed.update(l.id, { fillAssetId: infos[0].id }, { label: 'Photo-filled text' }); ctx.refresh(); }
        } }),
        l.fillAssetId ? button({ label: 'Remove photo fill', icon: 'x', cls: 'btn-sm', onClick: () => { ed.update(l.id, { fillAssetId: null }, { label: 'Solid text colour' }); ctx.refresh(); } }) : null,
      )),
    h('details', { class: 'grp-details', open: true }, h('summary', {}, 'Effects'),
      slider({ label: 'Curve', value: l.curve || 0, min: -100, max: 100, defaultValue: 0, onInput: (v) => lv.input({ curve: v }), onChange: lv.done }),
      strokeEditor(ctx, l, 'stroke', 'Outline', { max: Math.max(4, Math.round(l.size / 6)), def: '#2b2250' }), shadowEditor(ctx, l, 'Shadow'),
      toggle({ label: 'Background box', checked: !!l.bg, onChange: (v) => { ed.update(l.id, { bg: v ? { color: '#ffffff', pad: Math.round(l.size * 0.3), radius: Math.round(l.size * 0.3) } : null }, { label: 'Text background' }); ctx.refresh(); } }),
      l.bg ? h('div', { class: 'stack' }, colorField({ label: 'Box colour', value: l.bg.color, onInput: (v) => lv.input((x) => ({ bg: { ...x.bg, color: v } })), onChange: lv.done }), slider({ label: 'Padding', value: Math.round(l.bg.pad), min: 0, max: Math.round(l.size), onInput: (v) => lv.input((x) => ({ bg: { ...x.bg, pad: v } })), onChange: lv.done }), slider({ label: 'Corner radius', value: Math.round(l.bg.radius), min: 0, max: Math.round(l.size), onInput: (v) => lv.input((x) => ({ bg: { ...x.bg, radius: v } })), onChange: lv.done })) : null),
    h('details', { class: 'grp-details' }, h('summary', {}, 'Spacing'),
      slider({ label: 'Line height', value: Math.round(l.lineHeight * 100), min: 60, max: 250, unit: '%', defaultValue: 120, onInput: (v) => lv.input({ lineHeight: v / 100 }), onChange: lv.done }),
      slider({ label: 'Letter spacing', value: Math.round((l.letterSpacing / l.size) * 100), min: -10, max: 80, unit: '%', defaultValue: 0, onInput: (v) => lv.input((x) => ({ letterSpacing: (v / 100) * x.size })), onChange: lv.done }),
      slider({ label: 'Line width', value: Math.round((l.w / d.width) * 100), min: 5, max: 100, unit: '% of canvas', onInput: (v) => lv.input({ w: (v / 100) * d.width }), onChange: lv.done })),
    h('details', { class: 'grp-details' }, h('summary', {}, 'Position & layer'), layerCommon(ctx, l)),
    section('', h('div', { class: 'row' }, button({ label: 'Duplicate', icon: 'copy', cls: 'btn-sm', onClick: () => ed.duplicate() }), button({ label: 'Delete', icon: 'trash', cls: 'btn-sm', onClick: () => ed.remove(l.id) }), button({ label: 'Add another', icon: 'plus', cls: 'btn-sm', onClick: () => { ed.select(null); } }))));
}

export default {
  id: 'text', label: 'Text', title: 'Text', icon: 'text', group: 'Add', help: null,
  panel(ctx) { const l = ctx.editor.selected; return l && l.type === 'text' ? editPanel(ctx, l) : addPanel(ctx); },
};
void icon;
