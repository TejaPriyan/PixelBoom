// "New design" dialog: pick a ready-made size (social, print) or type a custom one, then open a blank canvas in the editor.
import { h, openDialog, field, segmented, colorField, toast } from './dom.js';
import { SIZES, newDoc } from '../core/doc.js';
import { BRAND } from '../config.js';

export function openNewDesign(app, { onlyGroup = null, title = 'New design', defaultSize = 'ig-square', background, kind = 'design', after } = {}) {
  let sel = SIZES.find((s) => s.id === defaultSize) || SIZES[0], custom = { w: 1080, h: 1080 }, bg = background || '#ffffff';
  const groups = [...new Set(SIZES.map((s) => s.group))].filter((g) => !onlyGroup || g === onlyGroup);
  const list = h('div', { class: 'size-list' });
  const wIn = h('input', { class: 'input', type: 'number', min: 16, max: 8192, value: custom.w, 'aria-label': 'Width in pixels' });
  const hIn = h('input', { class: 'input', type: 'number', min: 16, max: 8192, value: custom.h, 'aria-label': 'Height in pixels' });
  const paint = () => {
    list.replaceChildren(...groups.flatMap((g) => [h('div', { class: 'panel-sec-title' }, g), h('div', { class: 'chips' }, SIZES.filter((s) => s.group === g).map((s) => h('button', { type: 'button', class: `chip ${sel?.id === s.id ? 'is-on' : ''}`, onClick: () => { sel = s; paint(); } }, `${s.label} · ${s.w}×${s.h}`)))]));
  };
  paint();
  const body = h('div', {}, list,
    h('div', { class: 'panel-sec-title', style: { marginTop: '16px' } }, 'Custom size (pixels)'),
    h('div', { class: 'row' }, wIn, h('span', {}, '×'), hIn, h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => { sel = null; paint(); } }, 'Use custom')),
    h('div', { style: { marginTop: '14px' } }, colorField({ label: 'Background', value: bg, onChange: (v) => { bg = v; }, onInput: (v) => { bg = v; } })));
  const d = openDialog({ title, size: 'md', body, actions: [{ label: 'Cancel', value: 'cancel' }, { label: 'Create', primary: true, value: 'ok', icon: 'plus' }] });
  d.closed.then(async (v) => {
    if (v !== 'ok') return;
    const W = sel ? sel.w : Math.round(Number(wIn.value)), H = sel ? sel.h : Math.round(Number(hIn.value));
    if (!(W >= 16 && W <= 8192 && H >= 16 && H <= 8192)) return toast('Choose a width and height between 16 and 8192 pixels.', { type: 'error' });
    const doc = newDoc({ width: W, height: H, name: sel ? sel.label : 'Custom design', kind, physical: sel?.physical, background: { type: 'color', color: bg } });
    if (after) after(doc); await app.openDoc(doc);
  });
  void BRAND; return d;
}
