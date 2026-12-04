import test from 'node:test';
import assert from 'node:assert/strict';
import { floodSelect, selectionToAlpha, combineAlpha, guidedFilterAlpha, decontaminateEdge, inpaint } from '../public/js/core/cutout.js';

// A 20×10 picture: left half blue "sky", right half red "object", plus a blue patch inside the object.
function scene() {
  const w = 20, h = 10, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, red = x >= 10, patch = x >= 14 && x < 17 && y >= 3 && y < 6; data.set(red && !patch ? [210, 40, 40, 255] : [40, 90, 210, 255], i); }
  return { width: w, height: h, data };
}

test('floodSelect picks the connected background only', () => {
  const img = scene(), sel = floodSelect(img, 2, 5, 20, true);
  assert.equal(sel[5 * 20 + 2], 1); assert.equal(sel[5 * 20 + 12], 0);
  assert.equal(sel[4 * 20 + 15], 0, 'the blue patch is enclosed by red, so a contiguous pick leaves it');
});

test('floodSelect with contiguous off takes the same colour everywhere', () => {
  const sel = floodSelect(scene(), 2, 5, 20, false);
  assert.equal(sel[4 * 20 + 15], 1);
});

test('tolerance 0 still selects the exact colour and a high tolerance selects more', () => {
  const img = scene(); const exact = floodSelect(img, 2, 5, 0, true).reduce((a, b) => a + b, 0), wide = floodSelect(img, 2, 5, 100, true).reduce((a, b) => a + b, 0);
  assert.ok(exact >= 100 && wide > exact);
});

test('selectionToAlpha keeps 255 for the subject, 0 for the background, and softens the edge', () => {
  const img = scene(), sel = floodSelect(img, 2, 5, 20, true), a = selectionToAlpha(sel, 20, 10, { soft: 1, shrink: 0 });
  assert.equal(a[5 * 20 + 0], 0); assert.equal(a[5 * 20 + 19], 255);
  const edge = a[5 * 20 + 9]; assert.ok(edge > 0 && edge < 255, 'edge pixel is partly transparent: ' + edge);
});

test('shrink pulls the matte edge into the subject', () => {
  const sel = floodSelect(scene(), 2, 5, 20, true), plain = selectionToAlpha(sel, 20, 10, { soft: 0, shrink: 0 }), shrunk = selectionToAlpha(sel, 20, 10, { soft: 0, shrink: 2 });
  assert.equal(plain[5 * 20 + 10], 255); assert.equal(shrunk[5 * 20 + 10], 0);
});

test('combineAlpha keeps the smaller alpha', () => {
  assert.deepEqual([...combineAlpha(Uint8ClampedArray.from([255, 0, 200]), Uint8ClampedArray.from([100, 255, 255]))], [100, 0, 200]);
});

test('inpaint fills a hole from its surroundings and leaves the rest alone', () => {
  const w = 16, h = 16, data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) data.set([100, 150, 200, 255], i * 4);
  const hole = new Uint8Array(w * h); for (let y = 6; y < 10; y++) for (let x = 6; x < 10; x++) { hole[y * w + x] = 1; data.set([255, 0, 255, 255], (y * w + x) * 4); }
  inpaint({ width: w, height: h, data }, hole);
  const px = (x, y) => [...data.slice((y * w + x) * 4, (y * w + x) * 4 + 4)];
  assert.deepEqual(px(7, 7), [100, 150, 200, 255]); assert.deepEqual(px(0, 0), [100, 150, 200, 255]);
});

test('PatchMatch inpaint reconstructs repeating texture better than smooth fill and is deterministic', () => {
  const w = 48, h = 48;
  const makeStriped = () => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const bright = (x % 8) < 4;
      data.set(bright ? [220, 210, 190, 255] : [40, 50, 65, 255], (y * w + x) * 4);
    }
    return { width: w, height: h, data };
  };
  const truth = makeStriped(), hole = new Uint8Array(w * h);
  for (let y = 18; y < 30; y++) for (let x = 18; x < 30; x++) hole[y * w + x] = 1;
  const corrupt = (im) => { for (let p = 0; p < w * h; p++) if (hole[p]) im.data.set([255, 0, 255, 255], p * 4); return im; };
  const pm1 = corrupt(makeStriped()), pm2 = corrupt(makeStriped()), sm = corrupt(makeStriped());
  inpaint(pm1, hole, { mode: 'patchmatch', seed: 13 });
  inpaint(pm2, hole, { mode: 'patchmatch', seed: 13 });
  inpaint(sm, hole, { mode: 'smooth' });
  assert.deepEqual([...pm1.data], [...pm2.data], 'deterministic for a given seed');
  const mae = (im) => { let s = 0, n = 0; for (let p = 0; p < w * h; p++) if (hole[p]) { s += Math.abs(im.data[p * 4] - truth.data[p * 4]); n++; } return s / n; };
  assert.ok(mae(pm1) < mae(sm) * 0.65, `PatchMatch MAE (${mae(pm1).toFixed(1)}) should beat smooth (${mae(sm).toFixed(1)})`);
  assert.deepEqual([...pm1.data.slice(0, 4)], [...truth.data.slice(0, 4)], 'non-hole pixels untouched');
});

test('guidedFilterAlpha sharpens coarse mask edges along image contours', () => {
  const w = 32, h = 16, data = new Uint8ClampedArray(w * h * 4), coarse = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fg = x >= 16;
    data.set(fg ? [230, 230, 230, 255] : [20, 20, 20, 255], (y * w + x) * 4);
    // Coarse mask is misaligned by 2px into the dark background
    coarse[y * w + x] = x >= 14 ? 255 : 0;
  }
  const refined = guidedFilterAlpha({ width: w, height: h, data }, coarse, { radius: 4, eps: 0.005 });
  assert.ok(refined[8 * w + 14] < 120, 'spilled background pixel pulled down toward 0: ' + refined[8 * w + 14]);
  assert.ok(refined[8 * w + 17] > 200, 'subject interior kept high: ' + refined[8 * w + 17]);
});

test('decontaminateEdge removes green background spill on semi-transparent red edges', () => {
  const w = 24, h = 12, data = new Uint8ClampedArray(w * h * 4), alpha = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    if (x >= 12) { data.set([220, 30, 30, 255], p * 4); alpha[p] = 255; }
    else if (x >= 10) { data.set([80, 210, 60, 255], p * 4); alpha[p] = 110; } // green-spilled edge
    else { data.set([20, 220, 20, 255], p * 4); alpha[p] = 0; }
  }
  decontaminateEdge({ width: w, height: h, data }, alpha, { radius: 4, strength: 1 });
  const edge = (6 * w + 11) * 4;
  assert.ok(data[edge] > data[edge + 1], `edge shifted toward red foreground (${data[edge]}, ${data[edge + 1]})`);
  assert.deepEqual([...data.slice((6 * w + 18) * 4, (6 * w + 18) * 4 + 3)], [220, 30, 30], 'opaque interior unchanged');
  assert.deepEqual([...data.slice((6 * w + 2) * 4, (6 * w + 2) * 4 + 3)], [20, 220, 20], 'transparent background unchanged');
});
