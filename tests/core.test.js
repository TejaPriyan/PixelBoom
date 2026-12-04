import test from 'node:test';
import assert from 'node:assert/strict';
import {
  newDoc, createLayer, validateDoc, sanitizeLayer, moveLayer, duplicateLayer, removeLayer, addLayer, docAssetIds, smartResize, applyCollage,
  COLLAGE_LAYOUTS, SIZES, cleanColor, coverCrop, MAX_LAYERS, clone, findLayer,
} from '../public/js/core/doc.js';
import { createHistory } from '../public/js/core/history.js';
import { createEditor } from '../public/js/core/editor.js';
import {
  hitLayer, corners, aabb, pickLayer, handlePoints, resizeFromHandle, angleToPoint, snapBox, snapTargets, maxRectInRotated, rectInsideRotated, fitRectInRotated, toLocal, toCanvas, normAngle,
} from '../public/js/core/geometry.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} !~ ${b}`);

// ------------------------------------------------------------------ document model
test('createLayer fills defaults for each layer type and rejects unknown ones', () => {
  for (const t of ['image', 'text', 'shape', 'sticker', 'frame']) { const l = createLayer(t); assert.equal(l.type, t); assert.ok(l.id && l.name !== undefined); assert.equal(l.opacity, 1); assert.equal(l.visible, true); }
  assert.throws(() => createLayer('video'));
  const a = createLayer('text'), b = createLayer('text'); assert.notEqual(a.id, b.id);
  a.shadow = { x: 1 }; assert.equal(createLayer('text').shadow, null, 'defaults are not shared between layers');
});

test('newDoc + SIZES: sensible presets', () => {
  const d = newDoc({ width: 1080, height: 1350 }); assert.equal(d.width, 1080); assert.equal(d.layers.length, 0); assert.equal(d.background.type, 'color');
  assert.ok(SIZES.length >= 12 && SIZES.every((s) => s.w > 0 && s.h > 0 && s.id && s.label));
  assert.ok(SIZES.filter((s) => s.physical).every((s) => Math.abs(s.w / s.h - s.physical.w / s.physical.h) < 0.02), 'print presets match their physical aspect');
});

test('validateDoc sanitises hostile or broken input', () => {
  assert.throws(() => validateDoc(null)); assert.throws(() => validateDoc('x')); assert.throws(() => validateDoc({ v: 99 }));
  const evil = {
    v: 1, id: '../../x', name: 'n'.repeat(500), width: 1e9, height: -5,
    background: { type: 'color', color: 'red; background:url(//evil)' },
    layers: [
      { type: 'sticker', stickerId: 'a"><script>', colors: ['#ff0000', '"><svg onload=alert(1)>', 'url(x)'], x: 'NaN', w: 'abc', opacity: 9 },
      { type: 'text', text: 'x'.repeat(100000), size: 1e9, color: 'javascript:1', font: 'f'.repeat(500) },
      { type: 'image', assetId: '../../etc/passwd', crop: { x: -4, y: 9, w: 0, h: 99 }, adjust: { brightness: 9999, evil: 1 }, filter: { id: 'nope', amount: 500 }, regions: new Array(500).fill({ x: 0, y: 0, w: 1, h: 1 }) },
      { type: 'script' }, null, 5,
    ],
  };
  const d = validateDoc(evil);
  assert.ok(d.width <= 8192 && d.height >= 16); assert.equal(d.id.includes('/'), false); assert.ok(d.name.length <= 80);
  assert.equal(d.background.color, '#ffffff', 'bad colour falls back');
  assert.equal(d.layers.length, 3);
  const [s, t, i] = d.layers;
  assert.equal(s.stickerId, 'balloon'); assert.deepEqual(s.colors, ['#ff0000', '#ff6b8b', '#ff6b8b']); assert.equal(s.opacity, 1); assert.ok(Number.isFinite(s.x) && Number.isFinite(s.w));
  assert.ok(t.text.length <= 5000 && t.size <= 3000 && t.color.startsWith('#') && t.font.length <= 60);
  assert.equal(i.assetId, null); assert.equal(i.crop.w >= 0.001, true); assert.ok(i.crop.y <= 1); assert.equal(i.adjust.brightness, 100); assert.ok(!('evil' in i.adjust)); assert.equal(i.filter.id, 'none'); assert.equal(i.filter.amount, 100); assert.equal(i.regions.length, 100);
});

test('validateDoc keeps a good document intact (round trip) and makes layer ids unique', () => {
  const d = newDoc({ width: 800, height: 600, name: 'Card' });
  const t = createLayer('text', { text: 'Happy Birthday', x: 400, y: 300, w: 500, h: 100, curve: 30, stroke: { w: 4, color: '#112233' }, shadow: { x: 2, y: 3, blur: 6, color: 'rgba(0,0,0,0.4)' } });
  const im = createLayer('image', { assetId: 'a1', maskId: 'm1', cutout: true, srcW: 100, srcH: 50, adjust: { contrast: 20 }, filter: { id: 'vivid', amount: 70 }, focus: { mode: 'subject', blur: 40 } });
  d.layers.push(t, im, { ...clone(t) });
  const v = validateDoc(JSON.parse(JSON.stringify(d)));
  assert.equal(new Set(v.layers.map((l) => l.id)).size, 3, 'duplicate ids are repaired');
  assert.deepEqual(v.layers[0].shadow, t.shadow); assert.equal(v.layers[0].curve, 30);
  assert.equal(v.layers[1].cutout, true); assert.equal(v.layers[1].filter.id, 'vivid'); assert.equal(v.layers[1].focus.mode, 'subject');
  assert.equal(validateDoc({ layers: [{ type: 'image', cutout: true }] }).layers[0].cutout, false, 'cutout without a mask is dropped');
});

test('layer list operations: move, duplicate, remove, add, cap', () => {
  const d = newDoc(); const a = createLayer('shape'), b = createLayer('shape'), c = createLayer('shape'); [a, b, c].forEach((l) => addLayer(d, l));
  assert.deepEqual(d.layers.map((l) => l.id), [a.id, b.id, c.id]);
  assert.equal(moveLayer(d, a.id, 'up'), true); assert.deepEqual(d.layers.map((l) => l.id), [b.id, a.id, c.id]);
  assert.equal(moveLayer(d, c.id, 'up'), false, 'already on top');
  moveLayer(d, c.id, 'bottom'); assert.equal(d.layers[0].id, c.id); moveLayer(d, c.id, 'top'); assert.equal(d.layers[2].id, c.id);
  const dup = duplicateLayer(d, b.id); assert.notEqual(dup.id, b.id); assert.equal(dup.x, b.x + 28); assert.equal(d.layers[d.layers.indexOf(findLayer(d, b.id)) + 1].id, dup.id);
  assert.equal(removeLayer(d, dup.id).id, dup.id); assert.equal(removeLayer(d, 'nope'), null);
  for (let i = d.layers.length; i < MAX_LAYERS; i++) addLayer(d, createLayer('shape'));
  assert.throws(() => addLayer(d, createLayer('shape'))); assert.equal(duplicateLayer(d, a.id), null);
});

test('docAssetIds lists every referenced asset', () => {
  const d = newDoc(); d.background = { type: 'asset', assetId: 'bg1' };
  d.layers.push(createLayer('image', { assetId: 'a1', maskId: 'm1' }), createLayer('image', { assetId: 'a2' }), createLayer('text'));
  assert.deepEqual([...docAssetIds(d)].sort(), ['a1', 'a2', 'bg1', 'm1']);
});

test('coverCrop fills the box without distortion', () => {
  const c = coverCrop(2000, 1000, 100, 100); near(c.w, 0.5); near(c.h, 1); near(c.x, 0.25);
  const t = coverCrop(1000, 2000, 100, 100); near(t.h, 0.5); near(t.w, 1);
  const same = coverCrop(400, 300, 800, 600); near(same.w, 1); near(same.h, 1);
});

test('cleanColor accepts hex/rgb(a) only', () => {
  for (const ok of ['#fff', '#ffcc00', '#ffcc0080', 'rgb(1,2,3)', 'rgba(0, 0, 0, 0.5)']) assert.equal(cleanColor(ok), ok);
  for (const bad of ['red', 'url(x)', '#12', 'rgb(1,2)', '', null, 5, '#ggg']) assert.equal(cleanColor(bad, '#000000'), '#000000');
});

test('smartResize keeps layout relationships and full-bleed layers full-bleed', () => {
  const d = newDoc({ width: 1000, height: 1000 });
  d.layers.push(createLayer('shape', { x: 500, y: 500, w: 1000, h: 1000, fill: '#eee' }));
  d.layers.push(createLayer('text', { x: 500, y: 200, w: 800, h: 120, size: 100, letterSpacing: 4 }));
  d.layers.push(createLayer('sticker', { x: 250, y: 750, w: 200, h: 200 }));
  d.layers.push(createLayer('image', { assetId: 'a', srcW: 2000, srcH: 1000, x: 500, y: 500, w: 1000, h: 1000, crop: { x: 0.25, y: 0, w: 0.5, h: 1 } }));
  const r = smartResize(d, 1080, 1920);
  assert.equal(r.width, 1080); assert.equal(r.height, 1920);
  const [bg, txt, st, img] = r.layers;
  assert.deepEqual([bg.x, bg.y, bg.w, bg.h], [540, 960, 1080, 1920], 'full-bleed shape fills the new canvas');
  near(txt.size, 108); assert.ok(Math.abs(txt.x - 540) < 1e-6, 'centred text stays centred'); assert.ok(txt.y > 200 && txt.y < 960, 'text stays in the upper part');
  near(st.w, 216); near(st.w, st.h); assert.ok(st.x < 540 && st.y > 960, 'sticker stays bottom-left');
  assert.deepEqual([img.w, img.h], [1080, 1920]); near((img.crop.w * 2000) / (img.crop.h * 1000), 1080 / 1920, 0.01);
  assert.equal(d.width, 1000, 'original untouched');
  const wide = smartResize(d, 2000, 1000, { mode: 'fit' }); near(wide.layers[2].w, 200); const str = smartResize(d, 2000, 1000, { mode: 'stretch' }); near(str.layers[2].w, 400); near(str.layers[2].h, 200);
});

test('applyCollage builds cells inside the canvas, keeps photos when switching layout, respects gap', () => {
  const d = newDoc({ width: 1000, height: 1000 });
  for (const lay of COLLAGE_LAYOUTS) {
    const x = clone(d); applyCollage(x, lay.id, { gap: 20, radius: 12 });
    const cells = x.layers.filter((l) => /^cell:/.test(l.slot)); assert.equal(cells.length, lay.cells.length, lay.id);
    for (const c of cells) { assert.ok(c.x - c.w / 2 >= 19.9 && c.x + c.w / 2 <= 980.1 && c.y - c.h / 2 >= 19.9 && c.y + c.h / 2 <= 980.1, `${lay.id} cell inside margins`); assert.equal(c.radius, 12); assert.ok(c.placeholder); }
    for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) { const a = cells[i], b = cells[j]; const ox = Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2), oy = Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2); assert.ok(ox <= 0.01 || oy <= 0.01, `${lay.id}: cells ${i},${j} overlap`); }
  }
  applyCollage(d, 'quad', { gap: 10 }); const first = d.layers.find((l) => l.slot === 'cell:0'); first.assetId = 'photo1'; first.srcW = 4000; first.srcH = 3000; first.placeholder = false;
  d.layers.unshift(createLayer('shape', { name: 'bg' })); d.layers.push(createLayer('text', { text: 'Title' }));
  applyCollage(d, 'duo-h', { gap: 10 });
  assert.equal(d.layers.filter((l) => /^cell:/.test(l.slot)).length, 2); assert.equal(d.layers[0].name, 'bg'); assert.equal(d.layers.at(-1).type, 'text', 'other layers stay in place');
  const kept = d.layers.find((l) => l.slot === 'cell:0'); assert.equal(kept.assetId, 'photo1'); assert.ok(kept.crop.w <= 1 && kept.crop.h <= 1);
  assert.equal(d.meta.collage, 'duo-h');
  assert.throws(() => applyCollage(d, 'nope'));
});

// ------------------------------------------------------------------ history
test('history: undo/redo, branching, limit, labels', () => {
  const h = createHistory({ limit: 5 }); h.reset({ n: 0 });
  assert.equal(h.canUndo, false); assert.equal(h.undo(), null);
  h.push({ n: 1 }, 'one'); h.push({ n: 2 }, 'two'); assert.equal(h.undoLabel, 'two');
  assert.deepEqual(h.undo().snapshot, { n: 1 }); assert.equal(h.canRedo, true); assert.equal(h.redoLabel, 'two');
  assert.deepEqual(h.redo().snapshot, { n: 2 }); assert.equal(h.redo(), null);
  h.undo(); h.push({ n: 9 }, 'nine'); assert.equal(h.canRedo, false, 'new edit drops the redo branch'); assert.deepEqual(h.current(), { n: 9 });
  for (let i = 10; i < 30; i++) h.push({ n: i }); assert.ok(h.size <= 5);
  let undone = 0; while (h.undo()) undone++; assert.equal(undone, 4);
  assert.equal(h.push({ n: 1 }) && h.push({ n: 1 }), false, 'identical snapshots are not new steps');
});

test('history: coalescing merges slider drags into one step within the time window', () => {
  let t = 0; const h = createHistory({ now: () => t, coalesceMs: 500 }); h.reset({ v: 0 });
  h.push({ v: 1 }, 'adjust', 'adj'); t += 100; h.push({ v: 2 }, 'adjust', 'adj'); t += 100; h.push({ v: 3 }, 'adjust', 'adj');
  assert.equal(h.size, 2, 'one step after the initial state');
  assert.deepEqual(h.undo().snapshot, { v: 0 }); assert.equal(h.undo(), null);
  h.redo(); t += 2000; h.push({ v: 4 }, 'adjust', 'adj'); assert.equal(h.size, 3, 'outside the window starts a new step');
  t += 10; h.push({ v: 5 }, 'other', 'other-key'); assert.equal(h.size, 4, 'different key is a new step');
});

// ------------------------------------------------------------------ geometry
test('local/canvas transforms are inverses and hit testing honours rotation', () => {
  const l = { x: 300, y: 200, w: 200, h: 100, rotation: 30 };
  const [lx, ly] = toLocal(l, 350, 260); const [cx, cy] = toCanvas(l, lx, ly); near(cx, 350); near(cy, 260);
  assert.equal(hitLayer(l, 300, 200), true); assert.equal(hitLayer(l, 500, 200), false);
  const [ex, ey] = toCanvas(l, 99, 0); assert.equal(hitLayer(l, ex, ey), true); const [fx, fy] = toCanvas(l, 101, 0); assert.equal(hitLayer(l, fx, fy), false); assert.equal(hitLayer(l, fx, fy, 3), true);
  const sq = { x: 0, y: 0, w: 100, h: 100, rotation: 45 }, b = aabb(sq); near(b.w, 141.421356, 1e-4); near(b.cx, 0);
  assert.equal(corners({ x: 0, y: 0, w: 10, h: 10, rotation: 0 }).length, 4);
});

test('pickLayer returns the top-most hit, skips hidden/frames, optionally skips locked', () => {
  const a = { id: 'a', type: 'shape', x: 50, y: 50, w: 100, h: 100, rotation: 0, visible: true, locked: false };
  const b = { id: 'b', type: 'shape', x: 60, y: 60, w: 100, h: 100, rotation: 0, visible: true, locked: false };
  const f = { id: 'f', type: 'frame', x: 50, y: 50, w: 400, h: 400, rotation: 0, visible: true };
  assert.equal(pickLayer([a, b, f], 55, 55).id, 'b'); b.visible = false; assert.equal(pickLayer([a, b, f], 55, 55).id, 'a');
  a.locked = true; assert.equal(pickLayer([a, b, f], 55, 55, { includeLocked: false }), null); assert.equal(pickLayer([a, b], 900, 900), null);
});

test('resizeFromHandle: anchor stays fixed, aspect lock works, rotation is respected', () => {
  const s = { x: 200, y: 200, w: 100, h: 50, rotation: 0 };
  let r = resizeFromHandle(s, 'se', 350, 275); near(r.w, 200); near(r.h, 100); near(r.x, 250 + 0); near(r.y, 225 + 0);
  assert.ok(Math.abs(r.x - r.w / 2 - 150) < 1e-6 && Math.abs(r.y - r.h / 2 - 175) < 1e-6, 'top-left corner did not move');
  r = resizeFromHandle(s, 'se', 350, 275, { keepAspect: true }); near(r.w / r.h, 2);
  r = resizeFromHandle(s, 'e', 400, 999); near(r.h, 50, 1e-9); near(r.w, 250);
  r = resizeFromHandle(s, 'w', 10, 0); near(r.x + r.w / 2, 250, 1e-6);
  r = resizeFromHandle(s, 'nw', 249, 224, { minSize: 8 }); assert.ok(r.w >= 8 && r.h >= 8);
  const rot = { x: 0, y: 0, w: 100, h: 100, rotation: 90 }; const tl = toCanvas(rot, -50, -50);
  const p = toCanvas(rot, 100, 100); r = resizeFromHandle(rot, 'se', p[0], p[1]); near(r.w, 150); near(r.h, 150);
  const after = { ...rot, ...r }; const [ax, ay] = toCanvas(after, -after.w / 2, -after.h / 2); near(ax, tl[0], 1e-6); near(ay, tl[1], 1e-6);
  r = resizeFromHandle(s, 'se', 300, 250, { fromCenter: true }); near(r.x, 200); near(r.w, 200);
});

test('angleToPoint: rotate handle angles, snapping', () => {
  const l = { x: 0, y: 0 }; near(angleToPoint(l, 0, -100), 0); near(angleToPoint(l, 100, 0), 90); near(angleToPoint(l, 0, 100), 180);
  near(angleToPoint(l, 100, -50, { snap: true }) % 15, 0); near(angleToPoint(l, 3, -100), 0, 3);
  near(normAngle(190), -170); near(normAngle(-190), 170); near(normAngle(360), 0);
  const hp = handlePoints({ x: 100, y: 100, w: 50, h: 50, rotation: 0 }); near(hp.rot[0], 100); assert.ok(hp.rot[1] < 75);
});

test('snapBox aligns to canvas centre/edges and other layers within the threshold only', () => {
  const targets = snapTargets(1000, 1000, [{ id: 'o', visible: true, type: 'shape', x: 800, y: 300, w: 100, h: 100, rotation: 0 }], 'me');
  const box = { x0: 400, x1: 596, cx: 498, y0: 100, y1: 200, cy: 150 };
  let r = snapBox(box, 0, 0, targets, 6); near(r.dx, 2); assert.equal(r.guides.x, 500); assert.equal(r.guides.y, null);
  r = snapBox(box, 0, 0, targets, 1); near(r.dx, 0); assert.equal(r.guides.x, null);
  r = snapBox({ x0: 0, x1: 50, cx: 25, y0: 0, y1: 50, cy: 25 }, -4, -3, targets, 6); near(r.dx, 0 - -4 + -4 + 0, 1e-9); assert.equal(r.guides.x, 0);
  assert.equal(snapTargets(10, 10, [{ id: 'me', visible: true, type: 'shape', x: 1, y: 1, w: 1, h: 1, rotation: 0 }], 'me').x.length, 3, 'own edges are not targets');
});

test('straighten maths: inscribed rects stay inside the rotated image', () => {
  for (const [W, H, ang, ar] of [[1200, 800, 5, 1.5], [1200, 800, 20, 1], [800, 1200, -12, 0.5], [1000, 1000, 45, 1], [1600, 900, 30, 16 / 9]]) {
    const r = maxRectInRotated(W, H, ang, ar); near(r.w / r.h, ar, 1e-9);
    assert.ok(rectInsideRotated({ x: W / 2 - r.w / 2, y: H / 2 - r.h / 2, w: r.w, h: r.h }, W, H, ang), `${W}x${H}@${ang} fits`);
    const g = { x: W / 2 - (r.w * 1.02) / 2, y: H / 2 - (r.h * 1.02) / 2, w: r.w * 1.02, h: r.h * 1.02 }; if (ang) assert.equal(rectInsideRotated(g, W, H, ang), false, 'and it is maximal');
  }
  near(maxRectInRotated(1200, 800, 0, 1.5).w, 1200);
  const big = { x: 0, y: 0, w: 1200, h: 800 }; const f = fitRectInRotated(big, 1200, 800, 10);
  assert.ok(rectInsideRotated(f, 1200, 800, 10)); assert.ok(f.w < 1200 && f.w > 900);
  const off = { x: 1000, y: 700, w: 400, h: 300 }, g2 = fitRectInRotated(off, 1200, 800, 15); assert.ok(rectInsideRotated(g2, 1200, 800, 15));
  assert.deepEqual(fitRectInRotated({ x: 100, y: 100, w: 200, h: 100 }, 1200, 800, 0), { x: 100, y: 100, w: 200, h: 100 });
});

test('sanitizeLayer returns null for junk', () => { assert.equal(sanitizeLayer(null), null); assert.equal(sanitizeLayer({ type: 'x' }), null); assert.equal(sanitizeLayer([]), null); });

test('defaultName labels blob shapes and addPhoto / replaceSource handle fill and aspect changes', () => {
  assert.equal(createLayer('shape', { shape: 'blob' }).name, 'Blob');
  const ed = createEditor({ assets: { persistIds: async () => {}, ensure: async () => [] }, renderer: { fitTextHeight: () => 50, prepare: async () => {}, renderDoc: () => {} }, store: null });
  ed.load(newDoc({ width: 1000, height: 1000 }));

  const fitted = ed.addPhoto({ id: 'a1', width: 2000, height: 1000 }, { fill: false });
  assert.equal(fitted.w, 860); near(fitted.h, 430);
  assert.deepEqual(fitted.crop, { x: 0, y: 0, w: 1, h: 1 });

  const filled = ed.addPhoto({ id: 'a2', width: 2000, height: 1000 }, { fill: true });
  assert.equal(ed.doc.layers[0].id, filled.id, 'fill adds at bottom index');
  assert.deepEqual([filled.w, filled.h], [1000, 1000]);
  near(filled.crop.x, 0.25); near(filled.crop.w, 0.5); near(filled.crop.h, 1);

  const origArea = fitted.w * fitted.h;
  ed.update(fitted.id, { crop: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }, straighten: 7 }, { label: 'Crop' });
  ed.replaceSource(fitted.id, { id: 'a3', width: 600, height: 600 }, { keepMask: true, resetCrop: true });
  const updated = findLayer(ed.doc, fitted.id);
  assert.deepEqual(updated.crop, { x: 0, y: 0, w: 1, h: 1 });
  assert.equal(updated.straighten, 0);
  near(updated.w / updated.h, 1, 1e-3);
  near(updated.w * updated.h, origArea, 1e-3);

  const slotLayer = createLayer('image', { assetId: 's1', srcW: 1000, srcH: 1000, x: 500, y: 500, w: 300, h: 600, slot: 'cell:0' });
  ed.addLayer(slotLayer);
  ed.replaceSource(slotLayer.id, { id: 's2', width: 1200, height: 600 }, { resetCrop: true });
  assert.deepEqual([findLayer(ed.doc, slotLayer.id).w, findLayer(ed.doc, slotLayer.id).h], [300, 600]);
});

test('validateDoc round-trips curves, hsl, and fringe and strips junk values', () => {
  const good = validateDoc({
    layers: [{
      type: 'image', assetId: 'a1', maskId: 'm1', cutout: true, fringe: 65,
      curves: { rgb: [[0, 0], [0.5, 0.7], [1, 1]], r: [[0, 0], [1, 1]] },
      hsl: { red: { h: 25, s: -40, l: 10 }, blue: { h: 0, s: 0, l: 0 } },
    }],
  });
  const l = good.layers[0];
  assert.equal(l.fringe, 65);
  assert.deepEqual(l.curves, { rgb: [[0, 0], [0.5, 0.7], [1, 1]] });
  assert.deepEqual(l.hsl, { red: { h: 25, s: -40, l: 10 } });

  const bad = validateDoc({
    layers: [{
      type: 'image', fringe: 999,
      curves: { rgb: [[0, 0], [1, 1]], evil: [[0, 1], [1, 0]] },
      hsl: { red: { h: 500, s: -999, l: 'x' }, bogus: { h: 50, s: 50, l: 50 } },
    }],
  });
  const b = bad.layers[0];
  assert.equal(b.fringe, 100);
  assert.equal(b.curves, null);
  assert.deepEqual(b.hsl, { red: { h: 100, s: -100, l: 0 } });
});
