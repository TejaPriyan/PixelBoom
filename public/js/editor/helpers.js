// Small building blocks shared by the tool panels.
import { h, icon, button, slider, segmented, colorField, toggle, emptyState, section, selectField, notice, iconButton } from '../ui/dom.js';
import { BLEND_MODES } from '../core/doc.js';

// Slider drags change the design live without history entries; releasing the slider records ONE undo step.
export const live = (ctx, id, label) => ({ input: (p) => ctx.editor.update(id, p, { label, commit: false }), done: () => ctx.editor.commit(label) });

// Shown by photo tools when there is no photo to work on.
export function needPhoto(ctx, text = 'Add a photo to use this tool.') {
  return emptyState({ icon: 'image', title: 'No photo selected', text, action: button({ label: 'Add a photo', icon: 'image', variant: 'primary', onClick: () => ctx.addPhotos() }) });
}
// Run build(layer) for the photo this tool should edit (selecting it if needed), or show the empty state.
export function withPhoto(ctx, build, text) {
  const l = ctx.photo({ select: true }); return l ? build(l) : needPhoto(ctx, text);
}

// Drop shadow editor for any layer that has a `shadow` property.
export function shadowEditor(ctx, l, label = 'Shadow') {
  const lv = live(ctx, l.id, label), box = h('div', { class: 'stack' });
  const on = toggle({ label, checked: !!l.shadow, onChange: (v) => { ctx.editor.update(l.id, { shadow: v ? { x: 0, y: Math.round(Math.min(l.w, l.h) * 0.04), blur: Math.round(Math.min(l.w, l.h) * 0.06), color: 'rgba(0,0,0,0.3)' } : null }, { label }); paint(); } });
  const paint = () => { const s = ctx.editor.doc.layers.find((x) => x.id === l.id)?.shadow; box.replaceChildren(); if (!s) return;
    const max = Math.max(20, Math.round(Math.max(l.w, l.h) * 0.25));
    box.append(slider({ label: 'Blur', value: s.blur, min: 0, max, onInput: (v) => lv.input((x) => ({ shadow: { ...x.shadow, blur: v } })), onChange: lv.done }),
      slider({ label: 'Distance', value: Math.round(Math.hypot(s.x, s.y)), min: 0, max, onInput: (v) => lv.input((x) => ({ shadow: { ...x.shadow, x: 0, y: v } })), onChange: lv.done }),
      slider({ label: 'Strength', value: Math.round((Number((/[\d.]+\)$/.exec(s.color) || [0, 0.3])[0].toString().replace(')', '')) || 0.3) * 100), min: 5, max: 100, onInput: (v) => lv.input((x) => ({ shadow: { ...x.shadow, color: `rgba(0,0,0,${(v / 100).toFixed(2)})` } })), onChange: lv.done })); };
  paint(); return h('div', {}, on, box);
}

// Outline/border editor for `key` = 'stroke' | 'border' (an object {w, color} or null).
export function strokeEditor(ctx, l, key, label = 'Outline', { max = 60, def = '#ffffff' } = {}) {
  const lv = live(ctx, l.id, label), box = h('div', { class: 'stack' });
  const on = toggle({ label, checked: !!l[key], onChange: (v) => { ctx.editor.update(l.id, { [key]: v ? { w: Math.max(2, Math.round(max / 5)), color: def } : null }, { label }); paint(); } });
  const paint = () => { const s = ctx.editor.doc.layers.find((x) => x.id === l.id)?.[key]; box.replaceChildren(); if (!s) return;
    box.append(slider({ label: 'Thickness', value: Math.round(s.w), min: 1, max, onInput: (v) => lv.input((x) => ({ [key]: { ...x[key], w: v } })), onChange: lv.done }),
      colorField({ label: 'Colour', value: s.color, onInput: (v) => lv.input((x) => ({ [key]: { ...x[key], color: v } })), onChange: lv.done })); };
  paint(); return h('div', {}, on, box);
}

// Opacity, blend, rotation, alignment, flip, order: things every layer has.
export function layerCommon(ctx, l) {
  const lv = live(ctx, l.id, 'Layer'), ed = ctx.editor;
  const rot = slider({ label: 'Rotation', value: Math.round(l.rotation || 0), min: -180, max: 180, unit: '°', defaultValue: 0, onInput: (v) => lv.input({ rotation: v }), onChange: lv.done });
  const op = slider({ label: 'Opacity', value: Math.round(l.opacity * 100), min: 0, max: 100, unit: '%', defaultValue: 100, onInput: (v) => lv.input({ opacity: v / 100 }), onChange: lv.done });
  const blend = selectField({ label: 'Blend mode', options: Object.entries(BLEND_MODES).map(([value, label]) => ({ value, label })), value: l.blend, onChange: (v) => ed.update(l.id, { blend: v }, { label: 'Blend' }) });
  const al = (how, ic, t) => h('button', { type: 'button', class: 'icon-btn', title: t, 'aria-label': t, onClick: () => ed.align(l.id, how) }, icon(ic, 18));
  const ordr = (where, label) => button({ label, variant: 'ghost', cls: 'btn-sm', onClick: () => ed.move(l.id, where) });
  return h('div', {}, section('Appearance', op, blend), section('Position', rot,
    h('div', { class: 'row', role: 'group', 'aria-label': 'Align on canvas' }, al('left', 'alignLeft', 'Align left'), al('center', 'alignCenter', 'Centre horizontally'), al('right', 'alignRight', 'Align right'), al('top', 'chevUp', 'Align top'), al('middle', 'fit', 'Centre vertically'), al('bottom', 'chevDown', 'Align bottom'), h('button', { type: 'button', class: 'icon-btn', title: 'Flip horizontally', 'aria-label': 'Flip horizontally', onClick: () => ed.flip(l.id, 'x') }, icon('flip', 18))),
    h('div', { class: 'row', style: { marginTop: '8px' } }, ordr('top', 'To front'), ordr('up', 'Forward'), ordr('down', 'Backward'), ordr('bottom', 'To back'))));
}

export { h, icon, button, slider, segmented, colorField, toggle, emptyState, section, selectField, notice, iconButton };
