import test from 'node:test';
import assert from 'node:assert/strict';
import { runLook } from '../public/js/core/batchjob.js';

const W = 24, H = 16;
const make = (fn) => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const [r, g, b] = fn(x, y), i = (y * W + x) * 4; data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255; }
  return data;
};
const colourful = () => make((x, y) => [40 + x * 8, 200 - y * 9, 90 + ((x * y) % 100)]);
const dark = () => make((x, y) => [10 + (x % 6) * 4, 12 + (y % 5) * 4, 14 + ((x + y) % 7) * 3]);
const run = (data, opts) => { const buf = data.slice().buffer; return runLook({ width: W, height: H, buffer: buf, ...opts }); };
const bytes = (r) => new Uint8ClampedArray(r.buffer);
const mean = (d, c) => { let s = 0, n = 0; for (let i = c; i < d.length; i += 4) { s += d[i]; n++; } return s / n; };

test('a neutral look returns the same pixels', () => {
  const src = colourful(), out = bytes(run(src, {}));
  assert.deepEqual(Array.from(out), Array.from(src));
});

test('Mono makes every pixel grey and keeps full opacity', () => {
  const out = bytes(run(colourful(), { filter: 'mono' }));
  for (let i = 0; i < out.length; i += 4) { assert.ok(Math.abs(out[i] - out[i + 1]) <= 1 && Math.abs(out[i + 1] - out[i + 2]) <= 1, `pixel ${i / 4} is not grey`); assert.equal(out[i + 3], 255); }
});

test('filter strength 0 leaves the photo as it was; 100 changes it', () => {
  const src = colourful();
  assert.deepEqual(Array.from(bytes(run(src, { filter: 'mono', filterAmount: 0 }))), Array.from(src));
  assert.notDeepEqual(Array.from(bytes(run(src, { filter: 'mono', filterAmount: 100 }))), Array.from(src));
});

test('adjustments are applied: brighter exposure raises the average, the input list is not changed', () => {
  const src = colourful(), adjust = { exposure: 40 }, out = bytes(run(src, { adjust }));
  assert.ok(mean(out, 1) > mean(src, 1) + 5);
  assert.deepEqual(adjust, { exposure: 40 });
});

test('auto enhance lifts a dark photo and reports what it used, per photo', () => {
  const src = dark(), r = run(src, { auto: true });
  assert.ok(mean(bytes(r), 1) > mean(src, 1) + 8, 'dark photo should get brighter');
  assert.ok(r.adjust.exposure > 0 || r.adjust.brightness > 0 || r.adjust.shadows > 0, 'it should say how it brightened');
  const other = run(colourful(), { auto: true });
  assert.notDeepEqual(other.adjust, r.adjust, 'different photos get different corrections');
});

test('auto enhance adds to the chosen adjustments and stays inside -100..100', () => {
  const r = run(dark(), { auto: true, adjust: { exposure: 95 } });
  assert.ok(r.adjust.exposure <= 100 && r.adjust.exposure >= -100);
});

test('same input and seed give the same output (grain is repeatable)', () => {
  const a = bytes(run(colourful(), { adjust: { grain: 60 }, seed: 7 })), b = bytes(run(colourful(), { adjust: { grain: 60 }, seed: 7 }));
  assert.deepEqual(Array.from(a), Array.from(b));
});
