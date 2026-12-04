// Background: the canvas behind everything - colour, gradient, pattern, your own photo, or transparent (PNG export keeps it see-through).
import { h, icon, button, slider, segmented, colorField, section, notice } from '../helpers.js';
import { miniCanvas } from '../mini.js';
import { PATTERNS } from '../../core/render.js';
import { extractPalette } from '../../core/imaging.js';
import { visibleSample } from '../photo-data.js';

const GRADIENTS = [['#7a3cc9', '#ff6b8b'], ['#4fc3f7', '#e8d9ff'], ['#ffc233', '#ff6b8b'], ['#2fbf9b', '#4fc3f7'], ['#1d1a3a', '#5b2ea6'], ['#ffd6e7', '#fff0c9'], ['#ff9a5c', '#ff6b8b'], ['#14532d', '#2fbf9b']];

export default {
  id: 'background', label: 'Background', title: 'Background', icon: 'palette', group: 'Add', help: 'Sets what shows behind your photos and text.',
  panel(ctx) {
    const ed = ctx.editor, d = ed.doc, bg = d.background, set = (p, label) => { ed.setBackground(p); void label; };
    const type = segmented({ label: 'Background type', options: [{ value: 'color', label: 'Colour' }, { value: 'gradient', label: 'Gradient' }, { value: 'pattern', label: 'Pattern' }, { value: 'asset', label: 'Photo' }, { value: 'transparent', label: 'None' }], value: bg.type,
      onChange: (v) => { set(v === 'pattern' ? { type: v, patternId: bg.patternId || 'dots' } : { type: v }); ctx.refresh(); } });
    const body = [];
    const photo = ctx.photo(); let swatches = null;
    if (photo) { const img = visibleSample(ctx, photo, 200); if (img) { const pal = extractPalette(img, 6); swatches = h('div', {}, h('div', { class: 'field-label', style: { marginBottom: '6px' } }, 'Colours from your photo'), h('div', { class: 'palette-row' }, pal.map((c) => h('button', { type: 'button', class: 'pal', style: { background: c.hex }, title: c.hex, 'aria-label': `Use ${c.hex}`, onClick: () => { set(bg.type === 'gradient' ? { color: c.hex } : { type: bg.type === 'pattern' ? 'pattern' : 'color', color: c.hex }); ctx.refresh(); } })))); } }
    if (bg.type === 'color' || bg.type === 'pattern') body.push(colorField({ label: bg.type === 'pattern' ? 'Base colour' : 'Colour', value: bg.color, onInput: (v) => ed.mutate((x) => { x.background.color = v; }, { commit: false }), onChange: () => ed.commit('Background') }));
    if (bg.type === 'gradient') {
      body.push(colorField({ label: 'Colour 1', value: bg.color, onInput: (v) => ed.mutate((x) => { x.background.color = v; }, { commit: false }), onChange: () => ed.commit('Background') }), colorField({ label: 'Colour 2', value: bg.color2, onInput: (v) => ed.mutate((x) => { x.background.color2 = v; }, { commit: false }), onChange: () => ed.commit('Background') }),
        slider({ label: 'Angle', value: bg.angle ?? 135, min: 0, max: 360, unit: '°', onInput: (v) => ed.mutate((x) => { x.background.angle = v; }, { commit: false }), onChange: () => ed.commit('Background') }),
        h('div', { class: 'field-label' }, 'Presets'), h('div', { class: 'palette-row' }, GRADIENTS.map(([a, b]) => h('button', { type: 'button', class: 'pal', style: { background: `linear-gradient(135deg, ${a}, ${b})` }, 'aria-label': `Gradient ${a} to ${b}`, onClick: () => { set({ color: a, color2: b }); ctx.refresh(); } }))));
    }
    if (bg.type === 'pattern') {
      body.push(colorField({ label: 'Pattern colour', value: bg.patternColor || '#ffffff', onInput: (v) => ed.mutate((x) => { x.background.patternColor = v; }, { commit: false }), onChange: () => ed.commit('Background') }),
        h('div', { class: 'grid-4', style: { marginTop: '8px' } }, PATTERNS.map((p) => h('button', { type: 'button', class: `thumb-btn ${bg.patternId === p.id ? 'is-on' : ''}`, title: p.name, onClick: () => { set({ patternId: p.id }); ctx.refresh(); } }, miniCanvas(ctx, { size: 60, bg: { type: 'pattern', color: bg.color, patternId: p.id, patternColor: bg.patternColor || '#ffffff' } })))));
    }
    if (bg.type === 'asset') {
      body.push(h('div', { class: 'stack' }, button({ label: bg.assetId ? 'Choose a different photo' : 'Choose a photo', icon: 'image', variant: 'primary', onClick: async () => { const infos = await ctx.app.pickPhotos(); if (infos[0]) { set({ type: 'asset', assetId: infos[0].id }); ctx.refresh(); } } }), h('p', { class: 'field-hint' }, 'The photo fills the whole canvas (the edges are trimmed to fit).')));
    }
    if (bg.type === 'transparent') body.push(notice('The background is see-through. Export as PNG or WebP and choose “Keep transparency” to save it that way. JPEG fills it with white.', 'info'));
    return h('div', {}, section('', type), section('', ...body), swatches ? section('', swatches) : null);
  },
};
void icon;
