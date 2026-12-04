// Filters: one-tap looks with live thumbnails, strength slider, Style Recipes + shareable Recipe DNA codes,
// and on-device Reference Photo Colour Transfer (OKLab distribution matching).
import { h, button, slider, section, withPhoto, live } from '../helpers.js';
import { iconButton, promptDialog, toast, fill, pickFiles } from '../../ui/dom.js';
import { FILTERS, FILTER_CATEGORIES, applyPipeline } from '../../core/imaging.js';
import { transferColorGrade } from '../../core/vision.js';
import { encodeRecipeDna, decodeRecipeDna } from '../../core/recipe-dna.js';
import { baseCanvas } from '../photo-data.js';
import { makeCanvas, readImageFile } from '../../core/assets.js';

let refStrength = 85;

export default {
  id: 'filters', label: 'Filters', title: 'Filters', icon: 'filters', group: 'Photo',
  help: 'Tap a look to apply it, match a reference photo’s colour grade, or share looks as Recipe DNA codes.',
  panel(ctx) {
    return withPhoto(ctx, (l) => {
      let cat = 'All'; const lv = live(ctx, l.id, 'Filter');
      const base = baseCanvas(ctx, l, 120), grid = h('div', { class: 'grid-3 filter-grid' }), chips = h('div', { class: 'chips', style: { marginBottom: '10px' } });
      const cur = () => ctx.editor.doc.layers.find((x) => x.id === l.id)?.filter || { id: 'none', amount: 100 };
      const strength = slider({ label: 'Strength', value: cur().amount, min: 0, max: 100, unit: '%', defaultValue: 100, onInput: (v) => lv.input((x) => ({ filter: { ...x.filter, amount: v } })), onChange: lv.done });
      const tiles = new Map();
      const thumb = (f) => {
        const c = document.createElement('canvas'); c.width = base ? base.width : 120; c.height = base ? base.height : 80;
        if (base) { const t = makeCanvas(base.width, base.height), g = t.getContext('2d', { willReadFrequently: true }); g.drawImage(base, 0, 0); if (f.id !== 'none') { const img = g.getImageData(0, 0, t.width, t.height); applyPipeline(img, { filter: f.id, filterAmount: 100, seed: 3 }); g.putImageData(img, 0, 0); } c.getContext('2d').drawImage(t, 0, 0); }
        return c;
      };
      const mark = () => { for (const [id, b] of tiles) { const on = id === cur().id; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); } };
      const paintGrid = () => {
        tiles.clear();
        grid.replaceChildren(...FILTERS.filter((f) => cat === 'All' || f.cat === cat || f.id === 'none').map((f) => { const b = h('button', { type: 'button', class: 'thumb-btn', title: f.name, onClick: () => { ctx.editor.update(l.id, { filter: { id: f.id, amount: 100 } }, { label: 'Filter: ' + f.name }); strength.set(100); mark(); } }, thumb(f), h('span', {}, f.name)); tiles.set(f.id, b); return b; }));
        mark();
      };
      const paintChips = () => chips.replaceChildren(...['All', ...FILTER_CATEGORIES].map((c) => h('button', { type: 'button', class: `chip ${c === cat ? 'is-on' : ''}`, onClick: () => { cat = c; paintChips(); paintGrid(); } }, c)));
      paintChips(); paintGrid();

      // ---- Reference photo colour-grade transfer (on-device OKLab matching)
      const matchReference = async () => {
        const files = await pickFiles({ accept: 'image/*' }); if (!files[0]) return;
        try {
          const ref = await readImageFile(files[0]);
          const rw = Math.min(320, ref.width), rh = Math.max(1, Math.round((rw * ref.height) / ref.width));
          const rc = makeCanvas(rw, rh), rg = rc.getContext('2d', { willReadFrequently: true });
          rg.drawImage(ref.bitmap, 0, 0, rw, rh); ref.bitmap.close?.();
          const refData = rg.getImageData(0, 0, rw, rh);

          const src = ctx.assets.get(l.assetId); if (!src) return;
          const tk = Math.min(1, 2400 / Math.max(src.width, src.height));
          const tw = Math.max(1, Math.round(src.width * tk)), th = Math.max(1, Math.round(src.height * tk));
          const outC = makeCanvas(tw, th), og = outC.getContext('2d', { willReadFrequently: true });
          og.drawImage(src.bitmap, 0, 0, tw, th);
          const targetData = og.getImageData(0, 0, tw, th);
          transferColorGrade(targetData, refData, { strength: refStrength / 100, preserveLuma: 0.4 });
          og.putImageData(targetData, 0, 0);
          const made = await ctx.assets.addCanvas(outC, 'image', 'image/png');
          ctx.editor.replaceSource(l.id, made, { keepMask: true });
          ctx.refresh();
          toast('Matched colour mood from reference photo on your device (Undo restores original).', { type: 'success', timeout: 6000 });
        } catch (e) { toast('Could not match reference photo: ' + (e.message || e), { type: 'error' }); }
      };

      // ---- Style recipes + Recipe DNA codes
      const rec = h('div', { class: 'stack' });
      const copyDna = async (obj) => {
        const code = encodeRecipeDna(obj);
        try { await navigator.clipboard.writeText(code); toast('Recipe DNA code copied! Paste it anywhere to share this look.', { type: 'success' }); }
        catch { await promptDialog({ title: 'Copy Recipe DNA code', label: 'Share this code to transfer your look', value: code, confirmLabel: 'Done' }); }
      };
      const importDna = async () => {
        const raw = await promptDialog({ title: 'Import Recipe DNA', label: 'Paste a PB1:... Recipe DNA code', value: '', confirmLabel: 'Apply look', maxLength: 4000 });
        if (!raw) return;
        try {
          const r = decodeRecipeDna(raw);
          ctx.editor.update(l.id, { adjust: r.adjust, filter: r.filter, curves: r.curves, hsl: r.hsl }, { label: 'DNA: ' + r.name });
          ctx.refresh(); toast(`Applied “${r.name}” from Recipe DNA.`, { type: 'success' });
        } catch (e) { toast(e.message || 'Invalid Recipe DNA code.', { type: 'error' }); }
      };
      const paintRecipes = async () => {
        let list = []; try { list = await ctx.store.listPresets(); } catch { /* storage off */ }
        fill(rec, ...list.map((r) => h('div', { class: 'row' },
          button({ label: r.name, icon: 'sparkle', cls: 'btn-sm grow', title: 'Apply this recipe', onClick: () => { ctx.editor.update(l.id, { adjust: { ...r.adjust }, filter: { ...r.filter }, curves: r.curves ? JSON.parse(JSON.stringify(r.curves)) : null, hsl: r.hsl ? JSON.parse(JSON.stringify(r.hsl)) : null }, { label: 'Recipe: ' + r.name }); ctx.refresh(); } }),
          iconButton('copy', `Copy DNA code for ${r.name}`, () => copyDna(r)),
          iconButton('trash', `Delete recipe ${r.name}`, async () => { await ctx.store.deletePreset(r.id); paintRecipes(); }),
        )), list.length ? null : h('p', { class: 'field-hint' }, 'No recipes yet. Adjust a photo, then save the look to reuse it on other photos.'));
      };
      paintRecipes();
      const save = async () => { const name = await promptDialog({ title: 'Save style recipe', label: 'Recipe name', value: 'My look' }); if (!name) return; const x = ctx.editor.doc.layers.find((y) => y.id === l.id); await ctx.store.savePreset({ name, adjust: x.adjust, filter: x.filter, curves: x.curves || null, hsl: x.hsl || null }); toast('Recipe saved. Apply it to any photo from this panel.', { type: 'success' }); paintRecipes(); };

      return h('div', {},
        chips, grid,
        section('', strength),
        section('Match reference photo · on device',
          slider({ label: 'Transfer strength', value: refStrength, min: 20, max: 100, unit: '%', defaultValue: 85, onInput: (v) => { refStrength = v; } }),
          button({ label: 'Choose reference photo…', icon: 'palette', cls: 'btn-sm', variant: 'soft', onClick: matchReference }),
          h('p', { class: 'field-hint', style: { marginTop: '6px' } }, 'Transfers the colour mood of any movie frame or photo onto yours in OKLab space, locally.')),
        section('Style recipes & DNA', rec,
          h('div', { class: 'row', style: { marginTop: '8px' } },
            button({ label: 'Save current look as recipe', icon: 'plus', cls: 'btn-sm', onClick: save }),
            button({ label: 'Copy DNA', icon: 'copy', cls: 'btn-sm', title: 'Copy current look as a shareable PB1:... code', onClick: () => { const x = ctx.editor.doc.layers.find((y) => y.id === l.id) || l; copyDna({ name: ctx.editor.doc.name || 'Look', adjust: x.adjust, filter: x.filter, curves: x.curves, hsl: x.hsl }); } }),
            button({ label: 'Import DNA', icon: 'upload', cls: 'btn-sm', title: 'Paste a PB1:... Recipe DNA code', onClick: importDna }),
          )));
    });
  },
};
