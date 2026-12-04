// Collage: choose a layout, set the spacing and corners, then drop photos into the spots. Double-tap a photo to choose which part shows.
import { h, button, slider, colorField, section, notice } from '../helpers.js';
import { confirmDialog, toast } from '../../ui/dom.js';
import { COLLAGE_LAYOUTS, COLLAGE_MAP, applyCollage } from '../../core/doc.js';
import { smartCoverCrop } from '../../core/vision.js';
import { sourceSample } from '../photo-data.js';

const isSpot = (l) => l.type === 'image' && /^cell:\d+$/.test(l.slot || '');
const spotsOf = (doc) => doc.layers.filter(isSpot).sort((a, b) => Number(a.slot.slice(5)) - Number(b.slot.slice(5)));

export default {
  id: 'collage', label: 'Collage', title: 'Collage', icon: 'grid', group: 'Layout',
  help: 'Pick a layout, then add photos. Photos fill the spots in order.',
  panel(ctx) {
    const ed = ctx.editor, d = ed.doc, cur = d.meta?.collage && COLLAGE_MAP[d.meta.collage] ? d.meta.collage : null, spots = spotsOf(d);
    let gap = d.meta?.collageGap ?? 16, radius = d.meta?.collageRadius ?? 0;

    const choose = async (id) => {
      if (id === cur) return; const next = COLLAGE_MAP[id], dropped = spots.slice(next.cells.length).filter((l) => !l.placeholder);
      if (dropped.length && !(await confirmDialog({ title: 'Fewer spots in this layout', message: `${dropped.length} photo${dropped.length > 1 ? 's' : ''} will be removed from the design because this layout has ${next.cells.length} spots. You can undo this.`, confirmLabel: 'Use this layout' }))) return;
      ed.mutate((x) => {
        if (!spotsOf(x).length) { // first time: bring the photos already in the design into the spots
          x.layers.filter((l) => l.type === 'image' && !l.placeholder && l.assetId && !l.cutout).slice(0, next.cells.length).forEach((l, i) => { l.slot = 'cell:' + i; });
        }
        applyCollage(x, id, { gap, radius });
      }, { label: 'Collage layout' });
      ctx.refresh();
    };
    const live = () => ed.mutate((x) => { if (x.meta?.collage) applyCollage(x, x.meta.collage, { gap, radius }); }, { label: 'Collage spacing', commit: false });
    const layouts = h('div', { class: 'layout-grid', role: 'group', 'aria-label': 'Collage layouts' }, COLLAGE_LAYOUTS.map((lo) => h('button', { type: 'button', class: `layout-btn ${lo.id === cur ? 'is-on' : ''}`, 'aria-pressed': String(lo.id === cur), title: `${lo.name} (${lo.cells.length} photos)`, onClick: () => choose(lo.id) },
      h('span', { class: 'lay', 'aria-hidden': 'true' }, lo.cells.map(([x, y, w, hh]) => h('i', { style: { left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: hh * 100 + '%' } }))), h('small', {}, lo.name))));

    const addAll = async () => {
      const empty = spotsOf(ed.doc).filter((l) => l.placeholder); if (!empty.length) { toast('All spots already have photos. Tap one to replace it.'); return; }
      const infos = await ctx.app.pickPhotos({ multiple: true }); if (!infos.length) return;
      const used = Math.min(infos.length, empty.length);
      ed.mutate((x) => { const free = spotsOf(x).filter((l) => l.placeholder); for (let i = 0; i < used; i++) { const l = free[i], info = infos[i]; const sample = sourceSample(ctx, { assetId: info.id }, 256); Object.assign(l, { assetId: info.id, srcW: info.width, srcH: info.height, placeholder: false, crop: smartCoverCrop(sample, info.width, info.height, l.w, l.h), name: 'Photo ' + (Number(l.slot.slice(5)) + 1) }); } }, { label: 'Add photos' });
      if (infos.length > used) toast(`${infos.length - used} photo${infos.length - used > 1 ? 's' : ''} did not fit. Choose a layout with more spots to use them.`, { type: 'info' });
      ctx.refresh();
    };
    const smartFrameAll = () => {
      const filled = spotsOf(ed.doc).filter((l) => !l.placeholder && l.assetId);
      if (!filled.length) { toast('Add photos to the collage spots first.'); return; }
      ed.mutate((x) => {
        for (const l of spotsOf(x)) {
          if (l.placeholder || !l.assetId) continue;
          const src = ctx.assets.get(l.assetId); if (!src) continue;
          const sample = sourceSample(ctx, l, 256);
          l.crop = smartCoverCrop(sample, src.width, src.height, l.w, l.h);
        }
      }, { label: 'Smart-frame collage' });
      ctx.hint('Centred each photo on its subject');
    };

    const spotList = h('div', { class: 'stack' }, spots.map((l, i) => h('div', { class: 'row' },
      button({ label: `Spot ${i + 1}`, cls: 'btn-sm grow', title: 'Select this spot', onClick: () => ed.select(l.id) }),
      button({ label: l.placeholder ? 'Add photo' : 'Replace', icon: 'image', cls: 'btn-sm', onClick: () => ctx.pickPhotoFor(l.id).then(() => ctx.refresh()) }),
      l.placeholder ? null : button({ label: 'Reposition', cls: 'btn-sm', title: 'Choose which part of the photo shows', onClick: () => { ed.select(l.id); ctx.setTool('crop'); } }))));

    const bg = d.background, bgColor = bg.type === 'color' ? bg.color : '#ffffff';
    return h('div', {},
      section('Layout', layouts),
      cur ? h('div', {},
        section('Photos',
          h('div', { class: 'row' },
            button({ label: 'Add photos…', icon: 'image', variant: 'primary', onClick: addAll }),
            button({ label: 'Smart-frame all', icon: 'wand', cls: 'btn-sm', title: 'Centre every collage cell on faces and salient subjects', onClick: smartFrameAll }),
          ),
          h('p', { class: 'field-hint', style: { marginTop: '6px' } }, 'Choose several at once. Smart framing centres subjects automatically.'), spotList),
        section('Spacing', slider({ label: 'Gap', value: gap, min: 0, max: 80, unit: ' px', defaultValue: 16, onInput: (v) => { gap = v; live(); }, onChange: () => ed.commit('Collage spacing') }),
          slider({ label: 'Rounded corners', value: radius, min: 0, max: 160, unit: ' px', defaultValue: 0, onInput: (v) => { radius = v; live(); }, onChange: () => ed.commit('Collage corners') }),
          colorField({ label: 'Background', value: bgColor, onInput: (v) => ed.mutate((x) => { x.background = { type: 'color', color: v }; }, { commit: false }), onChange: () => ed.commit('Background') })))
        : notice('Pick a layout above to start. Photos already in your design are placed into the spots.', 'info'));
  },
};
