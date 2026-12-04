// Canvas size and Smart Resize: re-fit the whole design to another size. This is a layout adaptation (positions and sizes are scaled, full-width photos are re-cropped); it is not AI and does not invent new picture content.
import { h, button, segmented, section, notice, toggle } from '../helpers.js';
import { toast } from '../../ui/dom.js';
import { SIZES } from '../../core/doc.js';

const KEEP = { smart: true, mode: 'fit' }; // remembered while the editor is open
const MAX_SIDE = 8192, MAX_PIXELS = 50e6;

export default {
  id: 'resize', label: 'Resize', title: 'Canvas size', icon: 'resize', group: 'Layout',
  help: 'Change the size of your design. Smart Resize moves and scales everything so it still looks right.',
  panel(ctx) {
    const ed = ctx.editor, d = ed.doc; let w = d.width, hh = d.height;
    const apply = (nw, nh, label, physical = null) => {
      nw = Math.round(Number(nw)); nh = Math.round(Number(nh));
      if (!Number.isFinite(nw) || !Number.isFinite(nh) || nw < 16 || nh < 16) { toast('Enter a width and height of at least 16 px.', { type: 'error' }); return; }
      if (nw > MAX_SIDE || nh > MAX_SIDE || nw * nh > MAX_PIXELS) { toast(`That is too large for a browser. Keep each side under ${MAX_SIDE} px and the total under 50 megapixels.`, { type: 'error' }); return; }
      ed.resizeCanvas(nw, nh, { smart: KEEP.smart, mode: KEEP.mode, physical }); ctx.refresh(); ctx.hint(`${label || 'Canvas'}: ${nw} × ${nh} px`);
    };
    const wIn = h('input', { class: 'input', type: 'number', min: 16, max: MAX_SIDE, value: w, 'aria-label': 'Width in pixels', onInput: (e) => { w = Number(e.target.value); } });
    const hIn = h('input', { class: 'input', type: 'number', min: 16, max: MAX_SIDE, value: hh, 'aria-label': 'Height in pixels', onInput: (e) => { hh = Number(e.target.value); } });
    const swap = () => { [w, hh] = [hh, w]; wIn.value = w; hIn.value = hh; };
    const groups = ['Social', 'Print'].map((g) => section(g === 'Social' ? 'Social media' : 'Print', h('div', { class: 'size-list stack' }, SIZES.filter((s) => s.group === g).map((s) =>
      h('button', { type: 'button', class: `size-opt ${s.w === d.width && s.h === d.height ? 'is-on' : ''}`, onClick: () => apply(s.w, s.h, s.label, s.physical ? { ...s.physical } : null) }, h('strong', {}, s.label), h('small', {}, `${s.w} × ${s.h} px${s.physical ? ` · ${s.physical.w}×${s.physical.h} in` : ''}`))))));
    return h('div', {},
      h('p', { class: 'field-hint' }, `Now ${d.width} × ${d.height} px`),
      section('How to resize',
        toggle({ label: 'Smart Resize', hint: KEEP.smart ? 'Everything is moved and scaled to fit the new shape.' : 'Only the canvas changes. Layers stay where they are.', checked: KEEP.smart, onChange: (v) => { KEEP.smart = v; ctx.refresh(); } }),
        KEEP.smart ? segmented({ label: 'Smart Resize mode', options: [{ value: 'fit', label: 'Keep proportions' }, { value: 'fill', label: 'Fill' }, { value: 'stretch', label: 'Stretch' }], value: KEEP.mode, onChange: (v) => { KEEP.mode = v; } }) : null),
      section('Custom size', h('div', { class: 'row' }, h('label', { class: 'field grow' }, h('span', { class: 'field-label' }, 'Width'), wIn), button({ label: 'Swap', icon: 'rotate', cls: 'btn-sm', title: 'Swap width and height', onClick: swap }), h('label', { class: 'field grow' }, h('span', { class: 'field-label' }, 'Height'), hIn)),
        h('div', { style: { marginTop: '8px' } }, button({ label: 'Apply size', icon: 'resize', variant: 'primary', onClick: () => apply(w, hh) }))),
      ...groups,
      notice('Resizing changes the canvas, not the quality of your photos. It never adds detail. For sharper enlargements use Enhance when an upscaling service is connected.', 'info'));
  },
};
