import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPipeline, blurRGBA, extractPalette, suggestAutoEnhance, hexToRgb, rgbToHex,
  FILTERS, FILTER_MAP, ADJUST_DEFS, DEFAULT_ADJUST, isNeutralAdjust, hasAdjustments, lumaHistogram,
  rgbHistogram, buildCurveLut, isNeutralCurves, HSL_CHANNELS, buildHslLuts, isNeutralHsl,
  rgbToOklab, oklabToRgb, contrastRatio, wcagGrade,
} from '../public/js/core/imaging.js';

const solid = (w, h, [r, g, b, a = 255]) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a; }
  return { width: w, height: h, data };
};
const gradient = (w, h) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, v = Math.round((x / (w - 1)) * 255);
    data[i] = v; data[i + 1] = (v * 0.8) | 0; data[i + 2] = 255 - v; data[i + 3] = 255;
  }
  return { width: w, height: h, data };
};
const mean = (img, c) => { let s = 0, n = 0; for (let i = c; i < img.data.length; i += 4) { s += img.data[i]; n++; } return s / n; };
const clone = (img) => ({ width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) });

test('neutral settings leave pixels untouched', () => {
  const a = gradient(32, 16), b = clone(a);
  applyPipeline(b, { adjust: { ...DEFAULT_ADJUST }, filter: 'none' });
  assert.deepEqual(Array.from(b.data), Array.from(a.data));
  assert.equal(hasAdjustments({ adjust: DEFAULT_ADJUST, filter: 'none' }), false);
  assert.equal(isNeutralAdjust({}), true);
});

test('every adjustment slider changes the picture', () => {
  for (const d of ADJUST_DEFS) {
    const src = gradient(48, 32), out = clone(src);
    // Use a textured image so spatial effects (blur/sharpen/denoise) have something to act on.
    for (let i = 0; i < out.data.length; i += 4) { const n = ((i / 4) * 2654435761 >>> 0) % 40; out.data[i] = Math.min(255, src.data[i] + n); }
    const ref = clone(out);
    applyPipeline(out, { adjust: { [d.key]: d.max > 0 ? Math.round(d.max * 0.8) : 0 } });
    let diff = 0; for (let i = 0; i < out.data.length; i++) diff += Math.abs(out.data[i] - ref.data[i]);
    assert.ok(diff > 0, `${d.key} had no effect`);
  }
});

test('brightness, exposure and contrast move values in the right direction', () => {
  const grey = solid(8, 8, [120, 120, 120]);
  const up = clone(grey); applyPipeline(up, { adjust: { brightness: 40 } });
  const down = clone(grey); applyPipeline(down, { adjust: { brightness: -40 } });
  assert.ok(mean(up, 0) > 120 && mean(down, 0) < 120);
  const ex = clone(grey); applyPipeline(ex, { adjust: { exposure: 50 } });
  assert.ok(mean(ex, 0) > 140);
  const light = solid(8, 8, [180, 180, 180]), hi = clone(light);
  applyPipeline(hi, { adjust: { contrast: 60 } });
  assert.ok(mean(hi, 0) > 180, 'contrast pushes light tones lighter');
});

test('temperature warms/cools and saturation -100 gives gray', () => {
  const grey = solid(4, 4, [128, 128, 128]);
  const warm = clone(grey); applyPipeline(warm, { adjust: { temperature: 60 } });
  assert.ok(mean(warm, 0) > mean(warm, 2), 'warm: red > blue');
  const cool = clone(grey); applyPipeline(cool, { adjust: { temperature: -60 } });
  assert.ok(mean(cool, 2) > mean(cool, 0), 'cool: blue > red');
  const col = solid(4, 4, [220, 60, 30]); applyPipeline(col, { adjust: { saturation: -100 } });
  assert.ok(Math.abs(col.data[0] - col.data[1]) < 2 && Math.abs(col.data[1] - col.data[2]) < 2);
});

test('shadows lift dark tones and highlights pull bright tones down', () => {
  const dark = solid(4, 4, [30, 30, 30]); applyPipeline(dark, { adjust: { shadows: 80 } });
  assert.ok(dark.data[0] > 30);
  const bright = solid(4, 4, [230, 230, 230]); applyPipeline(bright, { adjust: { highlights: -80 } });
  assert.ok(bright.data[0] < 230);
});

test('filters: black & white is gray, sepia is warm, duotone maps to its endpoints', () => {
  const mono = gradient(16, 4); applyPipeline(mono, { filter: 'mono' });
  for (let i = 0; i < mono.data.length; i += 4) assert.ok(Math.abs(mono.data[i] - mono.data[i + 1]) <= 1 && Math.abs(mono.data[i + 1] - mono.data[i + 2]) <= 1);
  const sep = solid(4, 4, [128, 128, 128]); applyPipeline(sep, { filter: { sepia: 1 } });
  assert.ok(sep.data[0] > sep.data[2]);
  const black = solid(2, 2, [0, 0, 0]); applyPipeline(black, { filter: 'duoplum', adjust: {}, filterAmount: 100 });
  assert.ok(Math.abs(black.data[0] - 40) < 12 && Math.abs(black.data[2] - 70) < 14, 'dark pixels land near the shadow colour');
});

test('filter strength interpolates between original and full effect', () => {
  const src = solid(4, 4, [200, 80, 40]);
  const full = clone(src); applyPipeline(full, { filter: 'mono', filterAmount: 100 });
  const half = clone(src); applyPipeline(half, { filter: 'mono', filterAmount: 50 });
  const zero = clone(src); applyPipeline(zero, { filter: 'mono', filterAmount: 0 });
  assert.deepEqual(Array.from(zero.data), Array.from(src.data));
  assert.ok(Math.abs(half.data[0] - src.data[0]) < Math.abs(full.data[0] - src.data[0]));
  assert.ok(Math.abs(half.data[0] - src.data[0]) > 0);
});

test('every filter in the catalogue runs without NaN and keeps alpha', () => {
  assert.ok(FILTERS.length >= 24);
  for (const f of FILTERS) {
    const img = gradient(24, 24); img.data[3] = 100;
    applyPipeline(img, { filter: f.id });
    for (let i = 0; i < img.data.length; i++) assert.ok(Number.isFinite(img.data[i]), `${f.id} produced a non-finite value`);
    assert.equal(img.data[3], 100, `${f.id} changed alpha`);
    assert.ok(FILTER_MAP[f.id] === f);
  }
});

test('blur averages neighbours; sharpness raises edge contrast', () => {
  const img = solid(21, 1, [0, 0, 0]); for (let i = 10 * 4; i < 11 * 4; i += 4) { img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; }
  blurRGBA(img.data, 21, 1, 3, 2);
  assert.ok(img.data[10 * 4] < 255 && img.data[10 * 4] > 0 && img.data[7 * 4] > 0);
  const e = solid(16, 4, [90, 90, 90]); for (let y = 0; y < 4; y++) for (let x = 8; x < 16; x++) { const i = (y * 16 + x) * 4; e.data[i] = e.data[i + 1] = e.data[i + 2] = 170; }
  const s = clone(e); applyPipeline(s, { adjust: { sharpness: 100 } });
  assert.ok(s.data[(1 * 16 + 9) * 4] >= e.data[(1 * 16 + 9) * 4], 'bright side gets overshoot');
  assert.ok(s.data[(1 * 16 + 6) * 4] <= e.data[(1 * 16 + 6) * 4], 'dark side gets undershoot');
});

test('denoise reduces noise energy in a flat area but keeps a hard edge', () => {
  const w = 40, h = 40, img = solid(w, h, [100, 100, 100]); let s = 12345;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, base = x < 20 ? 60 : 200, n = (rnd() - 0.5) * 16; img.data[i] = img.data[i + 1] = img.data[i + 2] = base + n; }
  const variance = (im, x0, x1) => { const v = []; for (let y = 2; y < h - 2; y++) for (let x = x0; x < x1; x++) v.push(im.data[(y * w + x) * 4]); const m = v.reduce((a, b) => a + b, 0) / v.length; return v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length; };
  const before = variance(img, 3, 15), out = clone(img); applyPipeline(out, { adjust: { denoise: 100 } });
  assert.ok(variance(out, 3, 15) < before * 0.7, 'noise reduced');
  assert.ok(out.data[(20 * w + 25) * 4] - out.data[(20 * w + 14) * 4] > 90, 'edge preserved');
});

test('vignette darkens corners but not the centre; negative values darken, positive lighten', () => {
  const img = solid(40, 40, [128, 128, 128]); applyPipeline(img, { adjust: { vignette: -100 } });
  assert.ok(img.data[(20 * 40 + 20) * 4] >= 126);
  assert.ok(img.data[0] < 90);
  const l = solid(40, 40, [128, 128, 128]); applyPipeline(l, { adjust: { vignette: 100 } });
  assert.ok(l.data[0] > 150);
});

test('grain is deterministic for a seed and differs between seeds', () => {
  const a = solid(32, 32, [128, 128, 128]), b = clone(a), c = clone(a);
  applyPipeline(a, { adjust: { grain: 80 }, seed: 5 }); applyPipeline(b, { adjust: { grain: 80 }, seed: 5 }); applyPipeline(c, { adjust: { grain: 80 }, seed: 6 });
  assert.deepEqual(Array.from(a.data), Array.from(b.data));
  assert.notDeepEqual(Array.from(a.data), Array.from(c.data));
});

test('transparent pixels stay transparent through spatial effects (no dark fringes)', () => {
  const w = 24, h = 24, img = solid(w, h, [255, 255, 255, 255]);
  for (let y = 0; y < h; y++) for (let x = 12; x < w; x++) { const i = (y * w + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 0; img.data[i + 3] = 0; }
  applyPipeline(img, { adjust: { blur: 40, sharpness: 50 } });
  for (let y = 0; y < h; y++) for (let x = 0; x < 6; x++) { const i = (y * w + x) * 4; assert.ok(img.data[i] > 245, 'opaque interior stays white'); }
});

test('focus: radial keeps the centre sharp and blurs the surround; subject mode respects a mask', () => {
  const w = 60, h = 60, mk = () => { const im = solid(w, h, [0, 0, 0]); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((x + y) % 2 === 0) { const i = (y * w + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = 255; } return im; };
  const rad = mk(); applyPipeline(rad, { focus: { mode: 'radial', blur: 80, cx: 0.5, cy: 0.5, rx: 0.2, ry: 0.2, feather: 0.2 } });
  const centre = rad.data[(30 * w + 30) * 4], corner = rad.data[(2 * w + 2) * 4], ref = mk();
  assert.equal(centre, ref.data[(30 * w + 30) * 4], 'centre untouched');
  assert.ok(Math.abs(corner - 128) < 60, 'corner blurred toward mid-grey');
  const maskAlpha = new Uint8ClampedArray(w * h); for (let y = 15; y < 45; y++) for (let x = 15; x < 45; x++) maskAlpha[y * w + x] = 255;
  const subj = mk(); applyPipeline(subj, { focus: { mode: 'subject', blur: 80 }, maskAlpha });
  assert.ok(Math.abs(subj.data[(30 * w + 30) * 4] - ref.data[(30 * w + 30) * 4]) < 4, 'subject area stays sharp');
  assert.ok(Math.abs(subj.data[(2 * w + 2) * 4] - 128) < 60, 'background blurred');
});

test('palette extraction finds the dominant colours with shares that sum to 1', () => {
  const img = solid(60, 40, [220, 40, 40]);
  for (let y = 0; y < 40; y++) for (let x = 40; x < 60; x++) { const i = (y * 60 + x) * 4; img.data[i] = 30; img.data[i + 1] = 60; img.data[i + 2] = 200; }
  const pal = extractPalette(img, 4);
  assert.ok(pal.length >= 2);
  assert.ok(pal[0].share > pal[1].share);
  assert.ok(pal[0].rgb[0] > 200 && pal[0].rgb[2] < 80, 'dominant colour is red');
  assert.ok(Math.abs(pal.reduce((a, c) => a + c.share, 0) - 1) < 1e-6);
  assert.match(pal[0].hex, /^#[0-9a-f]{6}$/);
});

test('palette extraction ignores transparent pixels and handles empty images', () => {
  assert.deepEqual(extractPalette(solid(8, 8, [10, 10, 10, 0]), 5), []);
  assert.deepEqual(extractPalette({ width: 0, height: 0, data: new Uint8ClampedArray(0) }, 5), []);
});

test('auto enhance brightens dark photos, darkens bright ones and is bounded', () => {
  const dark = solid(16, 16, [40, 40, 40]), bright = solid(16, 16, [225, 225, 225]);
  assert.ok(suggestAutoEnhance(dark).exposure > 10);
  assert.ok(suggestAutoEnhance(bright).exposure < -10);
  for (const v of Object.values(suggestAutoEnhance(gradient(32, 8)))) assert.ok(Math.abs(v) <= 100);
  assert.deepEqual(suggestAutoEnhance(solid(4, 4, [0, 0, 0, 0])), {});
  assert.equal(lumaHistogram(solid(4, 4, [10, 10, 10])).n, 16);
});

test('auto enhance really moves dark and bright photos toward the middle and leaves balanced ones alone', () => {
  const textured = (base, amp) => {
    const w = 48, h = 32, data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, t = Math.sin(x * 0.45) * Math.cos(y * 0.6);
      data[i] = base + amp * t; data[i + 1] = base + amp * Math.sin(x * 0.3 + y * 0.2); data[i + 2] = base - amp * 0.5 * t; data[i + 3] = 255;
    }
    return { width: w, height: h, data };
  };
  const lumaMean = (img) => { const { hist, n } = lumaHistogram(img); let m = 0; for (let i = 0; i < 256; i++) m += (i / 255) * hist[i]; return m / n; };
  const lumaSpread = (img) => { const { hist, n } = lumaHistogram(img); const pct = (q) => { let a = 0; for (let i = 0; i < 256; i++) { a += hist[i]; if (a >= q * n) return i / 255; } return 1; }; return pct(0.98) - pct(0.02); };
  const enhanced = (img) => { const out = clone(img); applyPipeline(out, { adjust: suggestAutoEnhance(img) }); return out; };
  for (const [base, amp] of [[20, 12], [45, 25], [70, 30]]) {
    const src = textured(base, amp), before = lumaMean(src), after = lumaMean(enhanced(src));
    assert.ok(after > before + 0.04, `dark photo (${base}) should get clearly brighter: ${before.toFixed(3)} -> ${after.toFixed(3)}`);
  }
  for (const [base, amp] of [[240, 10], [225, 20]]) {
    const src = textured(base, amp), before = lumaMean(src), after = lumaMean(enhanced(src));
    assert.ok(after < before - 0.03, `bright photo (${base}) should get darker: ${before.toFixed(3)} -> ${after.toFixed(3)}`);
  }
  const balanced = textured(118, 70);
  assert.ok(Math.abs(lumaMean(enhanced(balanced)) - lumaMean(balanced)) < 0.1, 'a balanced photo is left roughly where it was');
  const flat = textured(128, 8);
  assert.ok(lumaSpread(enhanced(flat)) > lumaSpread(flat), 'a flat mid-tone photo gets more contrast');
});

test('hex helpers round-trip and reject junk', () => {
  assert.equal(rgbToHex(255, 128, 0), '#ff8000');
  assert.deepEqual(hexToRgb('#f80'), [255, 136, 0]);
  assert.deepEqual(hexToRgb('ff8000'), [255, 128, 0]);
  assert.equal(hexToRgb('nope'), null);
});

test('vibrance boosts muted colours more than saturated ones and leaves greys neutral', () => {
  const muted = solid(4, 4, [110, 130, 155]);
  const vivid = solid(4, 4, [20, 100, 240]);
  const grey = solid(4, 4, [128, 128, 128]);
  applyPipeline(muted, { adjust: { vibrance: 80 } });
  applyPipeline(vivid, { adjust: { vibrance: 80 } });
  applyPipeline(grey, { adjust: { vibrance: 80 } });
  const deltaMuted = (muted.data[2] - muted.data[0]) - (155 - 110);
  const deltaVivid = (vivid.data[2] - vivid.data[0]) - (240 - 20);
  assert.ok(deltaMuted > deltaVivid && deltaMuted > 10, `muted boost (${deltaMuted}) > vivid boost (${deltaVivid})`);
  assert.deepEqual([...grey.data.slice(0, 3)], [128, 128, 128]);
});

test('dehaze restores contrast on hazy low-contrast scenes', () => {
  const w = 48, h = 32, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, v = 165 + Math.round(Math.sin(x * 0.4) * 20);
    data[i] = v; data[i + 1] = v + 4; data[i + 2] = v + 8; data[i + 3] = 255;
  }
  const img = { width: w, height: h, data }, before = clone(img);
  applyPipeline(img, { adjust: { dehaze: 70 } });
  const range = (im) => { let lo = 255, hi = 0; for (let i = 0; i < im.data.length; i += 4) { lo = Math.min(lo, im.data[i]); hi = Math.max(hi, im.data[i]); } return hi - lo; };
  assert.ok(range(img) > range(before) + 10, 'dehaze expands tonal range');
});

test('tone curves: Fritsch-Carlson spline is monotonic, exact at points, and applies per-channel', () => {
  const id = buildCurveLut([[0, 0], [1, 1]]);
  for (let i = 0; i < 256; i++) assert.equal(id[i], i);
  const scurve = buildCurveLut([[0, 0], [0.25, 0.15], [0.75, 0.85], [1, 1]]);
  for (let i = 1; i < 256; i++) assert.ok(scurve[i] >= scurve[i - 1], `monotone at ${i}: ${scurve[i - 1]} -> ${scurve[i]}`);
  assert.ok(Math.abs(scurve[64] - Math.round(0.15 * 255)) <= 2);
  assert.ok(Math.abs(scurve[191] - Math.round(0.85 * 255)) <= 2);
  assert.equal(isNeutralCurves({ rgb: [[0, 0], [1, 1]] }), true);
  assert.equal(isNeutralCurves({ r: [[0, 0], [0.5, 0.7], [1, 1]] }), false);
  assert.equal(hasAdjustments({ curves: { r: [[0, 0], [0.5, 0.75], [1, 1]] } }), true);
  const mid = solid(4, 4, [128, 128, 128]);
  applyPipeline(mid, { curves: { r: [[0, 0], [0.5, 0.8], [1, 1]] } });
  assert.ok(mid.data[0] > 190 && Math.abs(mid.data[1] - 128) <= 1 && Math.abs(mid.data[2] - 128) <= 1);
});

test('HSL 8-channel mixer shifts target hue band without affecting distant hues or neutral grey', () => {
  assert.equal(HSL_CHANNELS.length, 8);
  assert.equal(isNeutralHsl({ red: { h: 0, s: 0, l: 0 } }), true);
  const luts = buildHslLuts({ red: { h: 100, s: 0, l: 0 } });
  assert.ok(luts.dH[0] > 0.99 && Math.abs(luts.dH[225]) < 0.01);
  const red = solid(4, 4, [220, 40, 40]), blue = solid(4, 4, [40, 90, 220]), grey = solid(4, 4, [128, 128, 128]);
  const hsl = { red: { h: 80, s: 0, l: 0 } };
  applyPipeline(red, { hsl }); applyPipeline(blue, { hsl }); applyPipeline(grey, { hsl });
  assert.ok(red.data[1] > 100, 'red shifted toward orange/yellow');
  assert.ok(Math.abs(blue.data[0] - 40) <= 2 && Math.abs(blue.data[2] - 220) <= 2, 'blue untouched by red HSL');
  assert.deepEqual([...grey.data.slice(0, 3)], [128, 128, 128], 'grey stays neutral');
});

test('rgbHistogram tracks RGB/Luma bins and clipping fractions, ignoring alpha', () => {
  const img = { width: 4, height: 1, data: new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 100, 150, 200, 255, 0, 0, 0, 0]) };
  const h = rgbHistogram(img);
  assert.equal(h.n, 3); assert.equal(h.r[100], 1); assert.equal(h.g[150], 1); assert.equal(h.b[200], 1);
  assert.ok(Math.abs(h.clipLow - 1 / 3) < 1e-6 && Math.abs(h.clipHigh - 1 / 3) < 1e-6);
});

test('OKLab round-trips accurately, WCAG contrast grades work, and palette assigns semantic roles', () => {
  for (const [r, g, b] of [[0, 0, 0], [255, 255, 255], [220, 40, 40], [40, 180, 120], [50, 80, 230], [128, 128, 128]]) {
    const [L, a, bb] = rgbToOklab(r, g, b);
    const [r2, g2, b2] = oklabToRgb(L, a, bb);
    assert.ok(Math.abs(r - r2) <= 1 && Math.abs(g - g2) <= 1 && Math.abs(b - b2) <= 1, `${r},${g},${b} -> ${r2},${g2},${b2}`);
  }
  assert.ok(Math.abs(contrastRatio('#000000', '#ffffff') - 21) < 1e-4);
  assert.equal(wcagGrade(21), 'AAA'); assert.equal(wcagGrade(5), 'AA'); assert.equal(wcagGrade(3.5), 'AA Large'); assert.equal(wcagGrade(2), 'Low');
  const img = solid(40, 20, [220, 40, 40]);
  for (let y = 0; y < 20; y++) for (let x = 30; x < 40; x++) { const i = (y * 40 + x) * 4; img.data[i] = 30; img.data[i + 1] = 180; img.data[i + 2] = 220; }
  const pal = extractPalette(img, 4);
  assert.equal(pal[0].role, 'Dominant');
  assert.ok(pal.every((c) => Array.isArray(c.oklab) && c.role));
});
