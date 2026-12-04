// Editor model: the open design, selection, undo history, autosave and the common edit operations.
// UI code never touches history directly: it calls mutate()/commit() so every user-visible change is one undo step.
import { createLayer, addLayer, applyCollage, findLayer, removeLayer, duplicateLayer, moveLayer, docAssetIds, newDoc, coverCrop, fitContain, smartResize, validateDoc, uid, clone, layerIndex } from './doc.js';
import { createHistory } from './history.js';
import { rotatePoint, rad, aabb } from './geometry.js';
import { ensureFonts } from '../data/fonts.js';
import { makeCanvas, canvasToBlob } from './assets.js';

export function createEditor({ assets, renderer, store }) {
  let doc = newDoc(), selectedId = null, dirty = false, saveTimer = null, clip = null, saving = null, lastSavedJson = '';
  const history = createHistory(), listeners = {};
  const emit = (ev, data) => { for (const fn of listeners[ev] || []) { try { fn(data); } catch (e) { console.error(e); } } };

  // Keep text boxes exactly as tall as their text (top edge stays put).
  function refitText(l) {
    if (l.type !== 'text') return false;
    const h = renderer.fitTextHeight(l); if (Math.abs(h - l.h) < 0.5) return false;
    const [dx, dy] = rotatePoint(0, (h - l.h) / 2, rad(l.rotation || 0)); l.x += dx; l.y += dy; l.h = h; return true;
  }
  function textFontsThen(l) { if (l.type !== 'text' || typeof document === 'undefined') return; ensureFonts([{ font: l.font, weight: l.weight, italic: l.italic }]).then(() => { if (refitText(l)) { ed.touch(); } else emit('change', {}); }).catch(() => {}); }

  const ed = {
    on(ev, fn) { (listeners[ev] ||= []).push(fn); return () => { listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn); }; },
    get doc() { return doc; }, get history() { return history; }, get dirty() { return dirty; },
    get selectedId() { return selectedId; }, get selected() { return selectedId ? findLayer(doc, selectedId) : null; },
    get clipboard() { return clip; },

    load(d, { select = null } = {}) { clearTimeout(saveTimer); doc = d; history.reset(doc); selectedId = select; dirty = false; lastSavedJson = JSON.stringify(doc); doc.layers.forEach(textFontsThen); emit('load'); emit('select', selectedId); emit('history'); emit('change', { structural: true }); },
    select(id) { if (id && !findLayer(doc, id)) id = null; if (id !== selectedId) { selectedId = id; emit('select', id); } },
    touch(info = {}) { dirty = true; emit('change', info); },
    commit(label = 'Edit', coalesce = null) {
      for (const l of doc.layers) refitText(l);
      const pushed = history.push(doc, label, coalesce); dirty = true; emit('change', { structural: true }); if (pushed) { emit('history'); ed.scheduleSave(); }
    },
    mutate(fn, { label = 'Edit', coalesce = null, commit = true } = {}) {
      fn(doc); for (const l of doc.layers) if (l.type === 'text') refitText(l);
      if (commit) ed.commit(label, coalesce); else ed.touch();
    },
    update(id, patch, opts = {}) { ed.mutate((d) => { const l = findLayer(d, id); if (l) Object.assign(l, typeof patch === 'function' ? patch(l) : patch); }, opts); const l = findLayer(doc, id); if (l?.type === 'text' && (patch.font || patch.weight || patch.italic)) textFontsThen(l); },
    undo() { const r = history.undo(); if (!r) return false; ed._restore(r.snapshot); return true; },
    redo() { const r = history.redo(); if (!r) return false; ed._restore(r.snapshot); return true; },
    _restore(snap) { doc = snap; if (selectedId && !findLayer(doc, selectedId)) { selectedId = null; emit('select', null); } dirty = true; emit('history'); emit('restore'); emit('change', { structural: true }); ed.scheduleSave(); },

    // ---- adding things
    addLayer(layer, { select = true, index } = {}) { ed.mutate((d) => addLayer(d, layer, index), { label: 'Add ' + (layer.name || layer.type).toLowerCase() }); if (select) ed.select(layer.id); textFontsThen(layer); return layer; },
    addText(props = {}) {
      const W = doc.width, size = props.size || Math.round(Math.max(W, doc.height) * 0.06);
      const l = createLayer('text', { text: 'Your text', size, w: Math.round(W * 0.7), x: W / 2, y: doc.height / 2, color: '#2b2250', ...props });
      l.h = renderer.fitTextHeight(l); return ed.addLayer(l);
    },
    addShape(shape, props = {}) { const s = Math.round(Math.min(doc.width, doc.height) * 0.28); return ed.addLayer(createLayer('shape', { shape, x: doc.width / 2, y: doc.height / 2, w: shape === 'line' ? s * 1.6 : s, h: shape === 'line' ? Math.max(6, s * 0.06) : shape === 'arrow' ? s * 0.7 : s, ...props })); },
    addSticker(stickerId, props = {}) { const s = Math.round(Math.min(doc.width, doc.height) * 0.26); return ed.addLayer(createLayer('sticker', { stickerId, x: doc.width / 2, y: doc.height / 2, w: s, h: s, ...props })); },
    addEmoji(emoji) { const s = Math.round(Math.min(doc.width, doc.height) * 0.2); return ed.addLayer(createLayer('sticker', { emoji, x: doc.width / 2, y: doc.height / 2, w: s, h: s, name: 'Emoji ' + emoji })); },
    setFrame(frameId, props = {}) {
      ed.mutate((d) => { const t = Math.round(Math.min(d.width, d.height) * 0.045); let f = d.layers.find((l) => l.type === 'frame'); if (!f) { f = createLayer('frame', { x: d.width / 2, y: d.height / 2, w: d.width, h: d.height, thickness: t }); addLayer(d, f); } Object.assign(f, { frameId, w: d.width, h: d.height, x: d.width / 2, y: d.height / 2, ...props }); }, { label: 'Frame', coalesce: 'frame' });
    },
    removeFrame() { ed.mutate((d) => { d.layers = d.layers.filter((l) => l.type !== 'frame'); }, { label: 'Remove frame' }); },
    // Add a decoded photo as a new layer, fitted inside the canvas.
    addPhoto(info, { fill = false, name } = {}) {
      const W = doc.width, H = doc.height;
      const f = fill ? { w: W, h: H } : fitContain(info.width, info.height, W * 0.86, H * 0.86);
      const crop = fill ? coverCrop(info.width, info.height, W, H) : { x: 0, y: 0, w: 1, h: 1 };
      const l = createLayer('image', { assetId: info.id, srcW: info.width, srcH: info.height, x: W / 2, y: H / 2, w: f.w, h: f.h, crop, name: name || 'Photo' });
      return ed.addLayer(l, { index: fill ? 0 : undefined });
    },
    // Put a photo into an existing photo spot or replace a layer's photo.
    setPhoto(layerId, info) {
      ed.mutate((d) => {
        const l = findLayer(d, layerId); if (!l || l.type !== 'image') return;
        const slot = l.placeholder || l.slot; Object.assign(l, { assetId: info.id, srcW: info.width, srcH: info.height, placeholder: false, maskId: null, cutout: false, straighten: 0, regions: [], focus: null });
        if (slot) l.crop = coverCrop(info.width, info.height, l.w, l.h); else { l.crop = { x: 0, y: 0, w: 1, h: 1 }; const k = Math.sqrt((l.w * l.h) / (info.width * info.height)); l.w = info.width * k; l.h = info.height * k; }
        l.name = l.name && !/^Photo( spot| \d+)?$/.test(l.name) ? l.name : 'Photo';
      }, { label: 'Replace photo' });
    },
    // Swap a layer's source pixels for a new asset (AI result) without losing the edits, crop or position.
    replaceSource(layerId, info, { keepMask = false, resetCrop = false, maskId } = {}) {
      ed.mutate((d) => {
        const l = findLayer(d, layerId); if (!l) return;
        const bleed = l.w >= d.width * 0.97 && l.h >= d.height * 0.97 && Math.abs(l.x - d.width / 2) < 3 && Math.abs(l.y - d.height / 2) < 3 && !l.rotation;
        Object.assign(l, { assetId: info.id, srcW: info.width, srcH: info.height });
        if (resetCrop) { l.crop = { x: 0, y: 0, w: 1, h: 1 }; l.straighten = 0; }
        const visAspect = (info.width * (l.crop?.w || 1)) / Math.max(1e-6, info.height * (l.crop?.h || 1));
        if (!l.slot && !bleed && Math.abs(visAspect - l.w / l.h) > 1e-3) {
          const area = l.w * l.h, nw = Math.sqrt(area * visAspect);
          l.w = nw; l.h = area / nw;
        }
        if (maskId !== undefined) l.maskId = maskId;
        else if (!keepMask) { l.maskId = null; l.cutout = false; }
      }, { label: 'Update photo' });
    },
    remove(id = selectedId) { if (!id) return; ed.mutate((d) => removeLayer(d, id), { label: 'Delete' }); if (selectedId === id) ed.select(null); },
    duplicate(id = selectedId) { let c = null; ed.mutate((d) => { c = duplicateLayer(d, id); }, { label: 'Duplicate' }); if (c) ed.select(c.id); return c; },
    move(id, where) { ed.mutate((d) => moveLayer(d, id, where), { label: 'Reorder' }); },
    reorderTo(id, toIndex) { ed.mutate((d) => { const i = layerIndex(d, id); if (i < 0) return; const [l] = d.layers.splice(i, 1); d.layers.splice(Math.max(0, Math.min(d.layers.length, toIndex)), 0, l); }, { label: 'Reorder' }); },
    toggle(id, key) { ed.mutate((d) => { const l = findLayer(d, id); if (l) l[key] = !l[key]; }, { label: key === 'visible' ? 'Show/hide' : 'Lock/unlock' }); if (key === 'visible' && selectedId === id && findLayer(doc, id) && !findLayer(doc, id).visible) { /* keep selection so it can be re-shown */ } },
    flip(id, axis) { ed.mutate((d) => { const l = findLayer(d, id); if (l) l[axis === 'x' ? 'flipX' : 'flipY'] = !l[axis === 'x' ? 'flipX' : 'flipY']; }, { label: 'Flip' }); },
    rotateBy(id, deg) { ed.mutate((d) => { const l = findLayer(d, id); if (l) { l.rotation = ((((l.rotation || 0) + deg + 180) % 360) + 360) % 360 - 180; } }, { label: 'Rotate' }); },
    align(id, how) {
      ed.mutate((d) => { const l = findLayer(d, id); if (!l) return; const b = aabb(l); const dx = how === 'left' ? -b.x0 : how === 'right' ? d.width - b.x1 : how === 'center' ? d.width / 2 - b.cx : 0; const dy = how === 'top' ? -b.y0 : how === 'bottom' ? d.height - b.y1 : how === 'middle' ? d.height / 2 - b.cy : 0; l.x += dx; l.y += dy; }, { label: 'Align' });
    },
    scaleLayer(id, factor, { label = 'Resize item', coalesce = null, commit = true, minSize = 16 } = {}) {
      const k = Number(factor);
      if (!Number.isFinite(k) || k <= 0) return;
      ed.mutate((d) => {
        const l = findLayer(d, id);
        if (!l || l.locked || l.type === 'frame') return;
        const maxSide = Math.max(d.width, d.height) * 6;
        const clamped = Math.max(minSize / Math.max(1, Math.min(l.w, l.h)), Math.min(maxSide / Math.max(1, l.w, l.h), k));
        l.w = Math.max(minSize, l.w * clamped);
        l.h = Math.max(minSize, l.h * clamped);
        if (l.type === 'text') {
          l.size = Math.max(6, l.size * clamped);
          l.letterSpacing = (l.letterSpacing || 0) * clamped;
        }
        if (l.radius) l.radius = Math.min(Math.min(l.w, l.h) / 2, l.radius * clamped);
      }, { label, coalesce, commit });
    },
    setLayerSize(id, nw, nh, { keepAspect = true, commit = true, coalesce = null, label = 'Resize item', minSize = 16 } = {}) {
      ed.mutate((d) => {
        const l = findLayer(d, id);
        if (!l || l.locked || l.type === 'frame') return;
        const maxSide = Math.max(d.width, d.height) * 6;
        const prevW = l.w, prevH = l.h, ar = prevW / Math.max(1, prevH);
        let w = Number.isFinite(nw) && nw > 0 ? Math.min(maxSide, Math.max(minSize, nw)) : prevW;
        let h = Number.isFinite(nh) && nh > 0 ? Math.min(maxSide, Math.max(minSize, nh)) : prevH;
        if (keepAspect) {
          if (Number.isFinite(nw) && nw > 0 && !(Number.isFinite(nh) && nh > 0 && Math.abs(nh - prevH) > 0.5)) {
            h = Math.max(minSize, w / ar);
          } else if (Number.isFinite(nh) && nh > 0) {
            w = Math.max(minSize, h * ar);
          }
        }
        const scaleW = w / Math.max(1, prevW);
        l.w = w; l.h = h;
        if (l.type === 'text') {
          l.size = Math.max(6, l.size * scaleW);
          l.letterSpacing = (l.letterSpacing || 0) * scaleW;
        }
      }, { label, coalesce, commit });
    },
    fitLayerToCanvas(id, mode = 'fit') {
      ed.mutate((d) => {
        const l = findLayer(d, id);
        if (!l || l.locked || l.type === 'frame') return;
        if (mode === 'fill') {
          l.x = d.width / 2; l.y = d.height / 2; l.w = d.width; l.h = d.height;
          if (l.type === 'image' && !l.placeholder && !l.slot && l.srcW > 0 && l.srcH > 0) {
            l.crop = coverCrop(l.srcW, l.srcH, d.width, d.height);
          }
          return;
        }
        const frac = mode === 'small' ? 0.42 : mode === 'medium' ? 0.68 : 0.92;
        const f = fitContain(l.w, l.h, d.width * frac, d.height * frac);
        const k = f.w / Math.max(1, l.w);
        l.x = d.width / 2; l.y = d.height / 2; l.w = Math.max(16, f.w); l.h = Math.max(16, f.h);
        if (l.type === 'text') { l.size = Math.max(6, l.size * k); l.letterSpacing = (l.letterSpacing || 0) * k; }
      }, { label: mode === 'fill' ? 'Fill canvas' : 'Resize item' });
    },
    copy() { const l = ed.selected; clip = l ? clone(l) : null; return !!clip; },
    paste() { if (!clip) return null; const c = clone(clip); c.id = uid(); c.x += 30; c.y += 30; c.locked = false; clip.x += 30; clip.y += 30; return ed.addLayer(c); },
    setBackground(patch) { ed.mutate((d) => { d.background = { ...d.background, ...patch }; }, { label: 'Background', coalesce: 'bg' }); },
    rename(name) { ed.mutate((d) => { d.name = String(name).slice(0, 80) || 'Untitled design'; }, { label: 'Rename', coalesce: 'rename' }); },
    // Change the canvas size, adapting the layout (Smart Resize) or just changing the paper.
    resizeCanvas(w, h, { smart = true, mode = 'fit', physical = null } = {}) {
      ed.mutate((d) => {
        const k = Math.sqrt((w * h) / (d.width * d.height));
        if (smart) { const r = smartResize(d, w, h, { mode }); Object.assign(d, { width: r.width, height: r.height, layers: r.layers, physical, background: r.background }); } else { d.width = Math.round(w); d.height = Math.round(h); d.physical = physical; }
        // a collage is re-tiled to the new shape (its spacing scales with the canvas) instead of just being scaled
        if (d.meta?.collage && d.layers.some((l) => l.type === 'image' && /^cell:\d+$/.test(l.slot || ''))) applyCollage(d, d.meta.collage, { gap: Math.round((d.meta.collageGap ?? 16) * (smart ? k : 1)), radius: Math.round((d.meta.collageRadius ?? 0) * (smart ? k : 1)) });
      }, { label: 'Resize canvas' });
    },

    // ---- persistence
    scheduleSave(delay = 1500) { clearTimeout(saveTimer); saveTimer = setTimeout(() => { ed.save().catch(() => {}); }, delay); },
    async makeThumb(width = 360) {
      const k = width / doc.width, c = makeCanvas(width, Math.max(1, Math.round(doc.height * k))), g = c.getContext('2d');
      if (doc.background.type !== 'transparent') { g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); }
      await renderer.prepare(doc).catch(() => {}); renderer.renderDoc(g, doc, { scale: k, quality: 'draft' });
      return canvasToBlob(c, doc.background.type === 'transparent' ? 'image/png' : 'image/jpeg', 0.82);
    },
    async save({ force = false } = {}) {
      if (!store) return false;
      if (saving) { await saving.catch(() => {}); }
      const json = JSON.stringify(doc); if (!force && json === lastSavedJson && !dirty) return true;
      saving = (async () => { await assets.persistIds(docAssetIds(doc)); await store.saveProject(doc, await ed.makeThumb().catch(() => null)); lastSavedJson = json; dirty = false; emit('saved', { at: Date.now() }); })();
      try { await saving; return true; } finally { saving = null; }
    },
    // Called when opening a saved design: load photos from the store and report any that are gone.
    async prepareAssets(d) { const ids = docAssetIds(d); return assets.ensure(ids); },
  };
  return ed;
}
