// "Design" tool: the default. With nothing selected it shows canvas info and quick adds; with something selected, that item's settings.
import { h, icon, button, slider, section, notice, layerCommon, shadowEditor, strokeEditor, live } from '../helpers.js';
import { createLayer } from '../../core/doc.js';
import { SAMPLES, renderSampleCanvas } from '../../data/samples.js';

const quick = (ctx, ic, label, fn) => h('button', { type: 'button', class: 'thumb-btn', onClick: fn }, icon(ic, 24), h('span', {}, label));
let lockRatio = true;

function docPanel(ctx) {
  const d = ctx.editor.doc;
  const topPhoto = [...d.layers].reverse().find((l) => l.type === 'image' && l.visible);
  return h('div', {},
    topPhoto ? section('Photo in this design',
      h('div', { class: 'row' },
        button({ label: 'Select photo to resize / edit', icon: 'pointer', variant: 'primary', cls: 'btn-sm grow', onClick: () => ctx.editor.select(topPhoto.id) }),
      ),
      h('div', { class: 'grid-3', style: { marginTop: '8px' } },
        quick(ctx, 'sliders', 'Adjust', () => ctx.setTool('adjust')),
        quick(ctx, 'filters', 'Filters', () => ctx.setTool('filters')),
        quick(ctx, 'crop', 'Crop', () => ctx.setTool('crop')),
      ),
    ) : null,
    section('Canvas', h('div', { class: 'row' }, h('strong', {}, `${d.width} × ${d.height} px`), d.physical ? h('span', { class: 'field-hint' }, `prints at ${d.physical.w} × ${d.physical.h} in`) : null, h('span', { class: 'grow' }), button({ label: 'Change size', icon: 'resize', cls: 'btn-sm', onClick: () => ctx.setTool('resize') }))),
    section('Add to your design', h('div', { class: 'grid-3' },
      quick(ctx, 'image', 'Photo', () => ctx.addPhotos()), quick(ctx, 'text', 'Text', () => ctx.editor.addText()), quick(ctx, 'shapes', 'Shapes', () => ctx.setTool('elements')),
      quick(ctx, 'smile', 'Stickers', () => ctx.setTool('elements')), quick(ctx, 'frame', 'Frame', () => ctx.setTool('frames')), quick(ctx, 'palette', 'Background', () => ctx.setTool('background')))),
    section('Generated sample photos',
      h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } }, SAMPLES.map((s) => button({
        label: s.title, cls: 'btn-sm',
        onClick: async () => {
          const info = await ctx.assets.addCanvas(renderSampleCanvas(s.id, 1), 'image', 'image/png');
          const ed = ctx.editor, d = ed.doc;
          const layer = createLayer('image', {
            assetId: info.id, srcW: info.width, srcH: info.height,
            x: d.width / 2, y: d.height / 2, w: info.width, h: info.height, name: s.title,
          });
          ed.addLayer(layer);
          ed.fitLayerToCanvas(layer.id, 'medium');
          ed.select(layer.id);
          ctx.refresh();
          ctx.hint(`Added ${s.title} — click −/+ or Fit to resize`);
        },
      }))),
    ),
    section('Tips', h('ul', { class: 'tips' }, h('li', {}, 'Click any photo or item to resize it (+ / −, slider, or Fit/Fill) and open quick edits.'), h('li', {}, 'Drag corner handles to resize freely, or the round handle to rotate.'), h('li', {}, 'Double-click text to edit words. Double-click a photo to crop it.'), h('li', {}, 'Everything runs locally on your device with Inbuilt AI — zero uploads.'))));
}

function sizeSection(ctx, l) {
  const ed = ctx.editor, d = ed.doc;
  if (l.locked || l.type === 'frame') return null;
  const baseScale = Math.max(10, Math.min(200, Math.round((Math.max(l.w / d.width, l.h / d.height)) * 100)));
  const wIn = h('input', { class: 'input', type: 'number', min: 16, max: Math.max(d.width, d.height) * 6, value: Math.round(l.w), 'aria-label': 'Item width in pixels',
    onChange: () => { ed.setLayerSize(l.id, Number(wIn.value), null, { keepAspect: lockRatio, label: 'Resize item' }); ctx.refresh(); } });
  const hIn = h('input', { class: 'input', type: 'number', min: 16, max: Math.max(d.width, d.height) * 6, value: Math.round(l.h), 'aria-label': 'Item height in pixels',
    onChange: () => { ed.setLayerSize(l.id, null, Number(hIn.value), { keepAspect: lockRatio, label: 'Resize item' }); ctx.refresh(); } });
  const scaleSl = slider({
    label: 'Scale on canvas', value: baseScale, min: 10, max: 200, unit: '%', defaultValue: 100,
    onInput: (pct) => {
      const cur = ed.doc.layers.find((x) => x.id === l.id);
      if (!cur) return;
      const curFrac = Math.max(cur.w / d.width, cur.h / d.height);
      const k = (pct / 100) / Math.max(0.05, curFrac);
      ed.scaleLayer(l.id, k, { label: 'Resize item', coalesce: 'scaleSlider', commit: false });
      const updated = ed.doc.layers.find((x) => x.id === l.id);
      if (updated) { wIn.value = String(Math.round(updated.w)); hIn.value = String(Math.round(updated.h)); }
    },
    onChange: () => { ed.commit('Resize item'); ctx.refresh(); },
  });
  const stepBtn = (label, factor, ic) => button({
    label, icon: ic, cls: 'btn-sm grow',
    onClick: () => { ed.scaleLayer(l.id, factor, { label: factor < 1 ? 'Make smaller' : 'Make larger' }); ctx.refresh(); },
  });
  const fitBtn = (label, mode) => button({
    label, cls: 'btn-sm grow', variant: mode === 'fit' ? 'soft' : 'ghost',
    onClick: () => { ed.fitLayerToCanvas(l.id, mode); ctx.refresh(); },
  });
  return section('Size & fit',
    h('div', { class: 'row' }, stepBtn('−25%', 0.75, 'zoomOut'), stepBtn('−10%', 0.9, undefined), stepBtn('+10%', 1.1, undefined), stepBtn('+25%', 1.25, 'zoomIn')),
    h('div', { class: 'row', style: { marginTop: '6px' } }, fitBtn('Small', 'small'), fitBtn('Medium', 'medium'), fitBtn('Fit', 'fit'), l.type === 'image' ? fitBtn('Fill', 'fill') : null),
    h('div', { style: { marginTop: '8px' } }, scaleSl),
    h('div', { class: 'row', style: { marginTop: '4px' } },
      h('label', { class: 'field grow' }, h('span', { class: 'field-label' }, 'Width (px)'), wIn),
      h('label', { class: 'field grow' }, h('span', { class: 'field-label' }, 'Height (px)'), hIn),
    ),
    button({ label: lockRatio ? 'Proportions locked' : 'Free proportions', icon: lockRatio ? 'lock' : 'unlock', cls: 'btn-sm', onClick: () => { lockRatio = !lockRatio; ctx.refresh(); ctx.hint(lockRatio ? 'Width and height scale together' : 'Width and height resize independently'); } }),
  );
}

function layerPanel(ctx, l) {
  const ed = ctx.editor, lv = live(ctx, l.id, 'Edit'), kids = [];
  const nameIn = h('input', { class: 'input', value: l.name, maxlength: 60, 'aria-label': 'Layer name', onChange: () => ed.update(l.id, { name: nameIn.value.trim() || l.name }, { label: 'Rename' }) });
  kids.push(section(l.type === 'image' && l.placeholder ? 'Photo spot' : l.type[0].toUpperCase() + l.type.slice(1), nameIn));
  if (l.locked) kids.push(notice('This item is locked, so it can’t be moved or resized on the canvas. Unlock it from the toolbar or the Layers tab.', 'info'));
  kids.push(sizeSection(ctx, l));
  if (l.type === 'image' && (l.placeholder || !ctx.assets.get(l.assetId))) {
    kids.push(section('', h('div', { class: 'stack' }, button({ label: l.placeholder ? 'Add your photo' : 'Choose a photo for this spot', icon: 'image', variant: 'primary', cls: 'btn-block', onClick: () => ctx.pickPhotoFor(l.id) }), h('p', { class: 'field-hint' }, 'The photo is fitted to this spot. Drag it afterwards with the Crop tool to choose which part shows.'))));
  } else if (l.type === 'image') {
    kids.push(section('Edit this photo',
      h('div', { class: 'grid-3' },
        quick(ctx, 'sliders', 'Adjust', () => ctx.setTool('adjust')),
        quick(ctx, 'filters', 'Filters', () => ctx.setTool('filters')),
        quick(ctx, 'crop', 'Crop', () => ctx.setTool('crop')),
        quick(ctx, 'scissors', 'Cutout', () => ctx.setTool('cutout')),
        quick(ctx, 'wand', 'Enhance', () => ctx.setTool('enhance')),
        quick(ctx, 'sparkle', 'AI Studio', () => ctx.setTool('aistudio')),
      ),
      h('div', { class: 'row', style: { marginTop: '8px' } },
        button({ label: 'Focus bokeh', icon: 'camera', cls: 'btn-sm', onClick: () => ctx.setTool('effects') }),
        button({ label: 'Replace photo', icon: 'upload', cls: 'btn-sm', onClick: () => ctx.pickPhotoFor(l.id) }),
      )));
    kids.push(section('Shape & edges', slider({ label: 'Rounded corners', value: Math.round(l.radius || 0), min: 0, max: Math.round(Math.min(l.w, l.h) / 2), defaultValue: 0, onInput: (v) => lv.input({ radius: v }), onChange: () => lv.done() }), strokeEditor(ctx, l, 'border', 'Border', { max: Math.round(Math.min(l.w, l.h) / 10) || 20, def: '#ffffff' }), shadowEditor(ctx, l)));
  } else if (l.type === 'text') kids.push(section('', button({ label: 'Edit text & style', icon: 'text', variant: 'primary', cls: 'btn-block', onClick: () => ctx.setTool('text') })));
  else if (l.type === 'shape' || l.type === 'sticker') kids.push(section('', button({ label: l.type === 'shape' ? 'Edit shape colours' : 'Edit sticker', icon: 'shapes', variant: 'primary', cls: 'btn-block', onClick: () => ctx.setTool('elements') })));
  else if (l.type === 'frame') kids.push(section('', button({ label: 'Edit frame', icon: 'frame', variant: 'primary', cls: 'btn-block', onClick: () => ctx.setTool('frames') })));
  if (l.type !== 'frame') kids.push(layerCommon(ctx, l));
  kids.push(section('', h('div', { class: 'row' }, button({ label: 'Duplicate', icon: 'copy', cls: 'btn-sm', onClick: () => ed.duplicate() }), button({ label: l.visible ? 'Hide' : 'Show', icon: l.visible ? 'eyeOff' : 'eye', cls: 'btn-sm', onClick: () => ed.toggle(l.id, 'visible') }), button({ label: 'Delete', icon: 'trash', cls: 'btn-sm', onClick: () => ed.remove(l.id) }))));
  return h('div', {}, ...kids);
}

export default {
  id: 'select', label: 'Design', title: 'Design', icon: 'pointer', group: 'Design', help: null,
  panel(ctx) { const l = ctx.editor.selected; return l ? layerPanel(ctx, l) : docPanel(ctx); },
};
