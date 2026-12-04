import test from 'node:test';
import assert from 'node:assert/strict';
import { applyRegions } from '../public/js/core/regions.js';
import { boxToRegion } from '../public/js/editor/mask.js';

const checker = (w, h) => { const data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, v = (x + y) % 2 ? 255 : 0; data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255; } return { width: w, height: h, data }; };
const std = (img, x0, y0, x1, y1) => { const v = []; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) v.push(img.data[(y * img.width + x) * 4]); const m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length); };
const same = (a, b, x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * a.width + x) * 4; if (a.data[i] !== b.data[i]) return false; } return true; };

test('blur removes detail inside the region and leaves everything outside untouched', () => {
  const img = checker(80, 80), ref = checker(80, 80);
  applyRegions(img, [{ shape: 'rect', mode: 'blur', x: 0.25, y: 0.25, w: 0.5, h: 0.5, amount: 60 }]);
  assert.ok(std(ref, 22, 22, 58, 58) > 100); assert.ok(std(img, 22, 22, 58, 58) < 25, 'region is blurred');
  assert.ok(same(img, ref, 0, 0, 80, 19), 'above untouched'); assert.ok(same(img, ref, 0, 0, 19, 80), 'left untouched'); assert.ok(same(img, ref, 61, 0, 80, 80), 'right untouched'); assert.ok(same(img, ref, 0, 61, 80, 80), 'below untouched');
});

test('pixelate makes flat blocks; ellipse leaves the corners of its box alone', () => {
  const img = checker(100, 100), ref = checker(100, 100);
  applyRegions(img, [{ shape: 'ellipse', mode: 'pixelate', x: 0.2, y: 0.2, w: 0.6, h: 0.6, amount: 80 }]);
  assert.equal(img.data[(50 * 100 + 50) * 4], img.data[(50 * 100 + 51) * 4], 'neighbouring pixels in a block match');
  assert.ok(std(img, 40, 40, 60, 60) < 40);
  assert.equal(img.data[(21 * 100 + 21) * 4], ref.data[(21 * 100 + 21) * 4], 'box corner outside the ellipse unchanged');
});

test('privacy blur destroys readable structure (text-like pattern is unrecoverable by contrast)', () => {
  const w = 120, h = 60, img = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(255) };
  for (let y = 20; y < 40; y++) for (let x = 10; x < 110; x++) if (Math.floor(x / 4) % 2 === 0) { const i = (y * w + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 0; }
  const before = std(img, 10, 20, 110, 40); applyRegions(img, [{ shape: 'rect', mode: 'blur', x: 0.05, y: 0.25, w: 0.9, h: 0.5, amount: 100 }]);
  assert.ok(std(img, 10, 20, 110, 40) < before * 0.2);
  const px = img.data[(30 * w + 60) * 4]; assert.ok(px > 60 && px < 220, 'values collapse toward the mean');
});

test('handles tiny, off-image and empty regions and transparent pixels', () => {
  const img = checker(20, 20), ref = checker(20, 20);
  applyRegions(img, [{ x: -5, y: -5, w: 2, h: 2 }, { x: 0.5, y: 0.5, w: 0.0001, h: 0.0001 }, { x: 0.9, y: 0.9, w: 5, h: 5, mode: 'blur', amount: 50 }]);
  assert.ok(same(img, ref, 0, 0, 17, 17));
  applyRegions(img, undefined); applyRegions(img, []);
  const t = { width: 10, height: 10, data: new Uint8ClampedArray(400) }; for (let i = 0; i < 400; i += 4) { t.data[i] = 255; t.data[i + 3] = i < 200 ? 255 : 0; }
  applyRegions(t, [{ x: 0, y: 0, w: 1, h: 1, mode: 'blur', amount: 50 }]); for (let i = 0; i < 400; i++) assert.ok(Number.isFinite(t.data[i]));
});

test('boxToRegion encloses rotated/straightened face boxes and drops off-crop faces', () => {
  const src = { width: 1000, height: 1000 };
  const plain = { w: 1000, h: 1000, crop: { x: 0, y: 0, w: 1, h: 1 }, straighten: 0 };
  const r0 = boxToRegion(plain, src, { x: 400, y: 400, width: 200, height: 200 }, { padFrac: 0 });
  assert.ok(r0 && Math.abs(r0.x - 0.4) < 1e-6 && Math.abs(r0.y - 0.4) < 1e-6 && Math.abs(r0.w - 0.2) < 1e-6 && Math.abs(r0.h - 0.2) < 1e-6);

  const tilted = { w: 1000, h: 1000, crop: { x: 0, y: 0, w: 1, h: 1 }, straighten: 25 };
  const r1 = boxToRegion(tilted, src, { x: 200, y: 200, width: 200, height: 200 }, { padFrac: 0.1 });
  assert.ok(r1 && r1.w > 0.2 && r1.h > 0.2 && r1.x >= 0 && r1.y >= 0 && r1.x + r1.w <= 1 && r1.y + r1.h <= 1);

  const cropped = { w: 500, h: 500, crop: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, straighten: 0 };
  assert.equal(boxToRegion(cropped, src, { x: 50, y: 50, width: 100, height: 100 }), null);
});
