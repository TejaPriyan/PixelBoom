// Pure pixel pipeline - no DOM. Works on { width, height, data: Uint8ClampedArray } (RGBA, straight alpha).
// Used by the editor renderer, the batch tool and the Node tests.

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export const ADJUST_DEFS = [
  { key: 'exposure', label: 'Exposure', min: -100, max: 100, group: 'Light' },
  { key: 'brightness', label: 'Brightness', min: -100, max: 100, group: 'Light' },
  { key: 'contrast', label: 'Contrast', min: -100, max: 100, group: 'Light' },
  { key: 'highlights', label: 'Highlights', min: -100, max: 100, group: 'Light' },
  { key: 'shadows', label: 'Shadows', min: -100, max: 100, group: 'Light' },
  { key: 'saturation', label: 'Saturation', min: -100, max: 100, group: 'Color' },
  { key: 'vibrance', label: 'Vibrance', min: -100, max: 100, group: 'Color' },
  { key: 'temperature', label: 'Temperature', min: -100, max: 100, group: 'Color' },
  { key: 'tint', label: 'Tint', min: -100, max: 100, group: 'Color' },
  { key: 'sharpness', label: 'Sharpness', min: 0, max: 100, group: 'Detail' },
  { key: 'clarity', label: 'Clarity', min: -100, max: 100, group: 'Detail' },
  { key: 'dehaze', label: 'Dehaze', min: 0, max: 100, group: 'Detail' },
  { key: 'denoise', label: 'Denoise', min: 0, max: 100, group: 'Detail' },
  { key: 'smooth', label: 'Soften', min: 0, max: 100, group: 'Detail' },
  { key: 'blur', label: 'Blur', min: 0, max: 100, group: 'Effects' },
  { key: 'vignette', label: 'Vignette', min: -100, max: 100, group: 'Effects' },
  { key: 'grain', label: 'Grain', min: 0, max: 100, group: 'Effects' },
];
export const DEFAULT_ADJUST = Object.freeze(Object.fromEntries(ADJUST_DEFS.map((d) => [d.key, 0])));
export const normalizeAdjust = (a) => ({ ...DEFAULT_ADJUST, ...(a || {}) });
export const isNeutralAdjust = (a) => ADJUST_DEFS.every((d) => !(a && a[d.key]));

export const CURVE_CHANNELS = ['rgb', 'r', 'g', 'b'];
export const HSL_CHANNELS = [
  { id: 'red', label: 'Red', hue: 0, hex: '#e84855' },
  { id: 'orange', label: 'Orange', hue: 30, hex: '#f28b30' },
  { id: 'yellow', label: 'Yellow', hue: 60, hex: '#f2c94c' },
  { id: 'green', label: 'Green', hue: 120, hex: '#2fbf71' },
  { id: 'aqua', label: 'Aqua', hue: 180, hex: '#2ec4b6' },
  { id: 'blue', label: 'Blue', hue: 225, hex: '#3b82f6' },
  { id: 'purple', label: 'Purple', hue: 275, hex: '#8b5cf6' },
  { id: 'magenta', label: 'Magenta', hue: 320, hex: '#ec4899' },
];

export function isNeutralCurves(curves) {
  if (!curves || typeof curves !== 'object') return true;
  for (const ch of CURVE_CHANNELS) {
    const pts = curves[ch];
    if (!Array.isArray(pts) || pts.length < 2) continue;
    for (const p of pts) if (Math.abs((Number(p?.[1]) || 0) - (Number(p?.[0]) || 0)) > 1e-4) return false;
  }
  return true;
}

// Fritsch-Carlson monotone cubic Hermite spline -> 256-entry LUT (smooth, C1, never overshoots).
export function buildCurveLut(points) {
  const lut = new Uint8ClampedArray(256);
  if (!Array.isArray(points) || points.length < 2) {
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }
  const sorted = points
    .map((p) => [clamp(Number(p?.[0]) || 0, 0, 1), clamp(Number(p?.[1]) || 0, 0, 1)])
    .sort((a, b) => a[0] - b[0]);
  const pts = [];
  for (const p of sorted) {
    if (pts.length && Math.abs(p[0] - pts[pts.length - 1][0]) < 1e-4) pts[pts.length - 1] = p;
    else pts.push(p);
  }
  const n = pts.length;
  if (n < 2) { lut.fill(Math.round(pts[0][1] * 255)); return lut; }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const dx = new Float64Array(n - 1), d = new Float64Array(n - 1), m = new Float64Array(n);
  for (let i = 0; i < n - 1; i++) { dx[i] = xs[i + 1] - xs[i]; d[i] = (ys[i + 1] - ys[i]) / dx[i]; }
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) * 0.5;
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(d[i]) < 1e-9) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s2 = a * a + b * b;
    if (s2 > 9) { const tau = 3 / Math.sqrt(s2); m[i] = tau * a * d[i]; m[i + 1] = tau * b * d[i]; }
  }
  let seg = 0;
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    if (x <= xs[0]) { lut[i] = Math.round(ys[0] * 255); continue; }
    if (x >= xs[n - 1]) { lut[i] = Math.round(ys[n - 1] * 255); continue; }
    while (seg < n - 2 && x > xs[seg + 1]) seg++;
    const h = dx[seg], t = (x - xs[seg]) / h, t2 = t * t, t3 = t2 * t;
    const y = (2 * t3 - 3 * t2 + 1) * ys[seg] + (t3 - 2 * t2 + t) * h * m[seg] + (-2 * t3 + 3 * t2) * ys[seg + 1] + (t3 - t2) * h * m[seg + 1];
    lut[i] = Math.round(clamp(y, 0, 1) * 255);
  }
  return lut;
}

export function buildComposedCurveLuts(curves) {
  if (isNeutralCurves(curves)) return null;
  const rgb = buildCurveLut(curves.rgb), r = buildCurveLut(curves.r), g = buildCurveLut(curves.g), b = buildCurveLut(curves.b);
  const outR = new Uint8ClampedArray(256), outG = new Uint8ClampedArray(256), outB = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) { outR[i] = rgb[r[i]]; outG[i] = rgb[g[i]]; outB[i] = rgb[b[i]]; }
  return { r: outR, g: outG, b: outB };
}

export function isNeutralHsl(hsl) {
  if (!hsl || typeof hsl !== 'object') return true;
  for (const ch of HSL_CHANNELS) {
    const v = hsl[ch.id];
    if (v && (v.h || v.s || v.l)) return false;
  }
  return true;
}

// Smooth raised-cosine 360° lookup tables for per-hue H/S/L deltas (normalized to -1..1).
export function buildHslLuts(hsl) {
  const dH = new Float32Array(360), dS = new Float32Array(360), dL = new Float32Array(360);
  if (isNeutralHsl(hsl)) return { dH, dS, dL };
  const bands = HSL_CHANNELS.map((c) => {
    const v = hsl[c.id] || {};
    return { hue: c.hue, h: clamp(Number(v.h) || 0, -100, 100) / 100, s: clamp(Number(v.s) || 0, -100, 100) / 100, l: clamp(Number(v.l) || 0, -100, 100) / 100 };
  });
  const n = bands.length;
  for (let deg = 0; deg < 360; deg++) {
    let i = n - 1;
    for (let k = 0; k < n; k++) if (deg >= bands[k].hue) i = k; else break;
    const j = (i + 1) % n;
    const a = bands[i], b = bands[j];
    const span = j === 0 ? 360 - a.hue : b.hue - a.hue;
    const t = span > 0 ? (deg - a.hue) / span : 0;
    const wb = 0.5 * (1 - Math.cos(Math.PI * t)), wa = 1 - wb;
    dH[deg] = a.h * wa + b.h * wb;
    dS[deg] = a.s * wa + b.s * wb;
    dL[deg] = a.l * wa + b.l * wb;
  }
  return { dH, dS, dL };
}

export const FILTER_CATEGORIES = ['Basic', 'Black & White', 'Vintage', 'Cinematic', 'Portrait', 'Pastel', 'Food', 'Travel', 'Duotone'];
export const FILTERS = [
  { id: 'none', name: 'Original', cat: 'Basic' },
  { id: 'vivid', name: 'Vivid', cat: 'Basic', adjust: { contrast: 12, saturation: 28, sharpness: 10 } },
  { id: 'fresh', name: 'Fresh', cat: 'Basic', adjust: { brightness: 6, saturation: 12, temperature: -8, shadows: 12 } },
  { id: 'warm', name: 'Warm', cat: 'Basic', adjust: { temperature: 26, saturation: 8, contrast: 4 } },
  { id: 'cool', name: 'Cool', cat: 'Basic', adjust: { temperature: -26, tint: -4, contrast: 4 } },
  { id: 'mono', name: 'Mono', cat: 'Black & White', gray: 1, adjust: { contrast: 8 } },
  { id: 'noir', name: 'Noir', cat: 'Black & White', gray: 1, grayMix: [0.5, 0.4, 0.1], adjust: { contrast: 38, shadows: -10, vignette: -45, grain: 14 } },
  { id: 'silver', name: 'Silver', cat: 'Black & White', gray: 1, fade: 0.35, adjust: { contrast: -6, brightness: 4 } },
  { id: 'filmbw', name: 'Film B&W', cat: 'Black & White', gray: 1, adjust: { contrast: 14, grain: 32, vignette: -18 } },
  { id: 'sepia', name: 'Sepia', cat: 'Vintage', sepia: 0.9, adjust: { contrast: 6, vignette: -20 } },
  { id: 'vintage', name: 'Vintage', cat: 'Vintage', fade: 0.5, adjust: { temperature: 16, saturation: -18, contrast: -6, vignette: -30, grain: 16 } },
  { id: 'polaroid', name: 'Polaroid', cat: 'Vintage', fade: 0.4, split: { shadow: [40, 90, 110], highlight: [255, 214, 170], strength: 0.55 }, adjust: { saturation: -8, brightness: 6, grain: 12 } },
  { id: 'cinema', name: 'Teal & Orange', cat: 'Cinematic', split: { shadow: [20, 110, 130], highlight: [255, 170, 90], strength: 0.85 }, adjust: { contrast: 18, saturation: 6 } },
  { id: 'moody', name: 'Moody', cat: 'Cinematic', split: { shadow: [10, 50, 70], highlight: [210, 190, 160], strength: 0.45 }, adjust: { exposure: -14, contrast: 22, saturation: -22, highlights: -18, vignette: -40 } },
  { id: 'dusk', name: 'Dusk', cat: 'Cinematic', split: { shadow: [60, 40, 110], highlight: [255, 150, 120], strength: 0.7 }, adjust: { contrast: 12, saturation: 8, exposure: -6 } },
  { id: 'softskin', name: 'Soft Skin', cat: 'Portrait', adjust: { smooth: 45, brightness: 5, temperature: 6, saturation: -4, shadows: 10 } },
  { id: 'glow', name: 'Glow', cat: 'Portrait', adjust: { brightness: 10, contrast: -8, shadows: 18, smooth: 25, saturation: 6, temperature: 6 } },
  { id: 'natural', name: 'Natural Pop', cat: 'Portrait', adjust: { contrast: 10, saturation: 10, sharpness: 14, clarity: 10 } },
  { id: 'pastel', name: 'Pastel', cat: 'Pastel', fade: 0.35, adjust: { brightness: 14, saturation: -20, contrast: -14, shadows: 20 } },
  { id: 'candy', name: 'Cotton Candy', cat: 'Pastel', fade: 0.3, split: { shadow: [150, 120, 200], highlight: [255, 200, 220], strength: 0.6 }, adjust: { brightness: 12, saturation: -8, contrast: -10 } },
  { id: 'mint', name: 'Mint', cat: 'Pastel', fade: 0.3, adjust: { brightness: 10, tint: -14, temperature: -10, saturation: -12, contrast: -8 } },
  { id: 'tasty', name: 'Tasty', cat: 'Food', adjust: { temperature: 14, saturation: 26, contrast: 14, shadows: 8, sharpness: 18 } },
  { id: 'crisp', name: 'Crisp', cat: 'Food', adjust: { brightness: 8, contrast: 16, saturation: 14, clarity: 24, temperature: -4 } },
  { id: 'golden', name: 'Golden Hour', cat: 'Travel', adjust: { temperature: 34, saturation: 16, contrast: 8, highlights: -10, vignette: -20 } },
  { id: 'lagoon', name: 'Blue Lagoon', cat: 'Travel', adjust: { temperature: -22, saturation: 24, contrast: 10, tint: -6 } },
  { id: 'duoplum', name: 'Plum', cat: 'Duotone', duotone: { shadow: [40, 12, 70], highlight: [255, 190, 160] }, adjust: { contrast: 6 } },
  { id: 'duoocean', name: 'Ocean', cat: 'Duotone', duotone: { shadow: [8, 28, 70], highlight: [120, 230, 230] }, adjust: { contrast: 6 } },
  { id: 'duosun', name: 'Sunrise', cat: 'Duotone', duotone: { shadow: [90, 10, 50], highlight: [255, 220, 90] }, adjust: { contrast: 6 } },
];
export const FILTER_MAP = Object.fromEntries(FILTERS.map((f) => [f.id, f]));

// ---------- helpers ----------
export function hasTransparency(d) { for (let i = 3; i < d.length; i += 4) if (d[i] < 255) return true; return false; }
export function premultiply(d) {
  for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; if (a === 255) continue; const k = a / 255; d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; }
}
export function unpremultiply(d) {
  for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; if (a === 255 || a === 0) continue; const k = 255 / a; d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; }
}

// Separable box blur with clamp-to-edge; blurs all four channels in place.
function blurLine(src, dst, w, h, r, horizontal) {
  const n = horizontal ? w : h, lines = horizontal ? h : w;
  const stride = horizontal ? 4 : w * 4, lineStride = horizontal ? w * 4 : 4, div = 2 * r + 1;
  for (let l = 0; l < lines; l++) {
    const o = l * lineStride;
    let s0 = src[o] * (r + 1), s1 = src[o + 1] * (r + 1), s2 = src[o + 2] * (r + 1), s3 = src[o + 3] * (r + 1);
    for (let k = 1; k <= r; k++) { const x = o + Math.min(k, n - 1) * stride; s0 += src[x]; s1 += src[x + 1]; s2 += src[x + 2]; s3 += src[x + 3]; }
    for (let i = 0; i < n; i++) {
      const d = o + i * stride;
      dst[d] = s0 / div; dst[d + 1] = s1 / div; dst[d + 2] = s2 / div; dst[d + 3] = s3 / div;
      const add = o + Math.min(i + r + 1, n - 1) * stride, sub = o + Math.max(i - r, 0) * stride;
      s0 += src[add] - src[sub]; s1 += src[add + 1] - src[sub + 1]; s2 += src[add + 2] - src[sub + 2]; s3 += src[add + 3] - src[sub + 3];
    }
  }
}
export function blurRGBA(data, w, h, radius, passes = 2) {
  const r = Math.max(0, Math.round(radius));
  if (r < 1) return data;
  const tmp = new Uint8ClampedArray(data.length);
  for (let p = 0; p < passes; p++) { blurLine(data, tmp, w, h, r, true); blurLine(tmp, data, w, h, r, false); }
  return data;
}
export function softenMask(alpha, w, h, radius) {
  const t = new Uint8ClampedArray(alpha.length * 4);
  for (let i = 0; i < alpha.length; i++) { const v = alpha[i]; t[i * 4] = v; t[i * 4 + 1] = v; t[i * 4 + 2] = v; t[i * 4 + 3] = 255; }
  blurRGBA(t, w, h, radius, 2);
  const out = new Uint8ClampedArray(alpha.length);
  for (let i = 0; i < out.length; i++) out[i] = t[i * 4];
  return out;
}

function unsharp(data, w, h, radius, amount, passes) {
  if (!amount) return;
  const b = new Uint8ClampedArray(data); blurRGBA(b, w, h, radius, passes);
  for (let i = 0; i < data.length; i += 4) {
    data[i] += (data[i] - b[i]) * amount; data[i + 1] += (data[i + 1] - b[i + 1]) * amount; data[i + 2] += (data[i + 2] - b[i + 2]) * amount;
  }
}

// Adaptive smoothing: pulls flat, noisy areas toward a blurred copy and leaves strong edges alone.
function edgeAwareSmooth(data, w, h, radius, thr, strength) {
  const b = new Uint8ClampedArray(data); blurRGBA(b, w, h, radius, 2);
  for (let i = 0; i < data.length; i += 4) {
    const dr = data[i] - b[i], dg = data[i + 1] - b[i + 1], db = data[i + 2] - b[i + 2];
    let k = 1 - (Math.abs(dr) + Math.abs(dg) + Math.abs(db)) / (3 * thr);
    if (k <= 0) continue;
    k = k * k * strength;
    data[i] -= dr * k; data[i + 1] -= dg * k; data[i + 2] -= db * k;
  }
}

function vignette(data, w, h, v) {
  const cx = (w - 1) / 2, cy = (h - 1) / 2, dark = v < 0, a = Math.abs(v);
  for (let y = 0; y < h; y++) {
    const ny = (y - cy) / cy;
    for (let x = 0; x < w; x++) {
      const nx = (x - cx) / cx, f = sstep(0.35, 1.05, Math.sqrt(nx * nx + ny * ny) / 1.4142);
      if (f <= 0) continue;
      const i = (y * w + x) * 4;
      if (dark) { const k = 1 - a * 0.85 * f; data[i] *= k; data[i + 1] *= k; data[i + 2] *= k; }
      else { const k = a * 0.7 * f; data[i] += (255 - data[i]) * k; data[i + 1] += (255 - data[i + 1]) * k; data[i + 2] += (255 - data[i + 2]) * k; }
    }
  }
}

let NOISE = null;
function noiseTile(seed) {
  if (NOISE && NOISE.seed === seed) return NOISE.t;
  let s = (seed * 2654435761) >>> 0; const t = new Float32Array(256 * 256);
  for (let i = 0; i < t.length; i++) { s = (s + 0x6d2b79f5) >>> 0; let z = s; z = Math.imul(z ^ (z >>> 15), z | 1); z ^= z + Math.imul(z ^ (z >>> 7), z | 61); t[i] = ((((z ^ (z >>> 14)) >>> 0) / 4294967296) - 0.5) * 2; }
  NOISE = { seed, t }; return t;
}
function grain(data, w, h, amount, seed) {
  const t = noiseTile(seed), gs = Math.max(1, Math.round(Math.max(w, h) / 1100)), amp = amount * 42;
  for (let y = 0; y < h; y++) {
    const row = (((y / gs) | 0) & 255) * 256;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, l = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 255;
      const n = t[row + (((x / gs) | 0) & 255)] * amp * (1 - Math.pow(Math.abs(2 * l - 1), 2) * 0.7);
      data[i] += n; data[i + 1] += n; data[i + 2] += n;
    }
  }
}

// Background / focus effects. mode: 'radial' | 'linear' | 'subject' (needs maskAlpha at the image size).
function applyFocus(data, w, h, fc, maskAlpha) {
  const longest = Math.max(w, h), blurAmt = fc.blur ?? 60, desat = (fc.desaturate || 0) / 100, dim = (fc.dim || 0) / 100;
  const bg = new Uint8ClampedArray(data);
  if (blurAmt > 0) blurRGBA(bg, w, h, Math.max(1, Math.round((blurAmt / 100) * longest * 0.03)), 3);
  let m = null;
  if (fc.mode === 'subject') { if (!maskAlpha) return; m = softenMask(maskAlpha, w, h, Math.max(1, Math.round(longest / 400))); }
  const cx = fc.cx ?? 0.5, cy = fc.cy ?? 0.5, rx = Math.max(0.02, fc.rx ?? 0.3), ry = Math.max(0.02, fc.ry ?? 0.3), f = clamp(fc.feather ?? 0.3, 0.02, 1);
  const ang = ((fc.angle || 0) * Math.PI) / 180, ca = Math.cos(ang), sa = Math.sin(ang), linear = fc.mode === 'linear';
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4, p = y * w + x;
      let wt;
      if (m) wt = m[p] / 255;
      else {
        const dx = x / w - cx, dy = y / h - cy;
        const d = linear ? Math.abs(dx * ca + dy * sa) / ry : Math.sqrt((dx / rx) * (dx / rx) + (dy / ry) * (dy / ry));
        wt = 1 - sstep(1 - f, 1 + f, d);
      }
      if (wt >= 0.999) continue;
      let r = bg[o], g = bg[o + 1], b = bg[o + 2];
      if (desat) { const yv = 0.299 * r + 0.587 * g + 0.114 * b; r += (yv - r) * desat; g += (yv - g) * desat; b += (yv - b) * desat; }
      if (dim) { const k = 1 - dim * 0.6; r *= k; g *= k; b *= k; }
      data[o] = r + (data[o] - r) * wt; data[o + 1] = g + (data[o + 1] - g) * wt; data[o + 2] = b + (data[o + 2] - b) * wt;
    }
  }
}

function applyDehaze(data, w, h, amount) {
  if (!amount) return;
  const veil = new Uint8ClampedArray(data);
  blurRGBA(veil, w, h, Math.max(4, Math.round(Math.max(w, h) / 45)), 2);
  const k = amount * 0.65, boost = amount * 0.22, air = 235;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const localMin = Math.min(veil[i], veil[i + 1], veil[i + 2]);
    const t = clamp(1 - k * (localMin / 255) * 0.85, 0.35, 1);
    const invT = 1 / t, shift = air * (1 - t);
    data[i] = (data[i] - shift) * invT + (data[i] - veil[i]) * boost;
    data[i + 1] = (data[i + 1] - shift) * invT + (data[i + 1] - veil[i + 1]) * boost;
    data[i + 2] = (data[i + 2] - shift) * invT + (data[i + 2] - veil[i + 2]) * boost;
  }
}

const GRAY_MIX = [0.299, 0.587, 0.114];
function colorPass(data, p, f, amt, curves, hsl) {
  const exGain = Math.pow(2, (p.exposure / 100) * 2), br = (p.brightness / 100) * 0.3, ct = p.contrast / 100;
  const cf = ct >= 0 ? 1 + ct * 1.1 : 1 + ct * 0.85, doTone = exGain !== 1 || br !== 0 || cf !== 1;
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) {
    let v = i / 255;
    if (exGain !== 1) v = Math.pow(Math.pow(v, 2.2) * exGain, 1 / 2.2);
    v = (v + br - 0.5) * cf + 0.5; lut[i] = Math.round(clamp(v, 0, 1) * 255);
  }
  const t = p.temperature / 100, ti = p.tint / 100, doWB = t !== 0 || ti !== 0;
  const gr = 1 + t * 0.2 + ti * 0.06, gg = 1 - ti * 0.14, gb = 1 - t * 0.2 + ti * 0.06;
  const sh = p.shadows / 100, hi = p.highlights / 100, doSH = sh !== 0 || hi !== 0;
  const sat = 1 + p.saturation / 100, doSat = p.saturation !== 0;
  const vib = (p.vibrance || 0) / 100, doVib = vib !== 0;
  const curveLuts = buildComposedCurveLuts(curves);
  const doHsl = !isNeutralHsl(hsl), hslLuts = doHsl ? buildHslLuts(hsl) : null;
  if (!doTone && !doWB && !doSH && !doSat && !doVib && !curveLuts && !doHsl && !f) return;
  const mix = f && f.grayMix ? f.grayMix : GRAY_MIX;
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i], g = data[i + 1], b = data[i + 2];
    if (doTone) { r = lut[r]; g = lut[g]; b = lut[b]; }
    if (doWB) { r *= gr; g *= gg; b *= gb; }
    if (doSH) {
      let l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; l = l > 1 ? 1 : l < 0 ? 0 : l;
      const d = (sh * 0.42 * (1 - l) * (1 - l) + hi * 0.38 * l * l) * 255; r += d; g += d; b += d;
    }
    if (curveLuts) {
      r = curveLuts.r[clamp(Math.round(r), 0, 255)];
      g = curveLuts.g[clamp(Math.round(g), 0, 255)];
      b = curveLuts.b[clamp(Math.round(b), 0, 255)];
    }
    if (doSat) { const y = 0.299 * r + 0.587 * g + 0.114 * b; r = y + (r - y) * sat; g = y + (g - y) * sat; b = y + (b - y) * sat; }
    if (doVib) {
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), avg = (r + g + b) / 3;
      const satCur = mx > 0 ? (mx - mn) / mx : 0;
      const skin = vib > 0 && r > g && g > b ? clamp(1 - ((r - g) / 255) * 0.7, 0.45, 1) : 1;
      const amtV = vib * (1 - satCur) * skin * 0.85;
      r += (r - avg) * amtV; g += (g - avg) * amtV; b += (b - avg) * amtV;
    }
    if (doHsl) {
      const r0 = clamp(r, 0, 255) / 255, g0 = clamp(g, 0, 255) / 255, b0 = clamp(b, 0, 255) / 255;
      const mx = Math.max(r0, g0, b0), mn = Math.min(r0, g0, b0), ch = mx - mn;
      if (ch > 0.004) {
        let h = mx === r0 ? ((g0 - b0) / ch + (g0 < b0 ? 6 : 0)) : mx === g0 ? ((b0 - r0) / ch + 2) : ((r0 - g0) / ch + 4);
        h *= 60;
        const hi0 = ((Math.round(h) % 360) + 360) % 360;
        const dh = hslLuts.dH[hi0], ds = hslLuts.dS[hi0], dl = hslLuts.dL[hi0];
        if (dh || ds || dl) {
          const w = ch / (ch + 0.04);
          let l = (mx + mn) * 0.5;
          let s = l > 0.5 ? ch / (2 - mx - mn) : ch / (mx + mn);
          let nh = (h + dh * 30 * w) % 360; if (nh < 0) nh += 360;
          const dsW = ds * w;
          s = clamp(dsW >= 0 ? s + (1 - s) * dsW * 0.75 : s * (1 + dsW), 0, 1);
          l = clamp(l + dl * 0.25 * s * w, 0, 1);
          const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((nh / 60) % 2) - 1)), m = l - c * 0.5;
          let rr, gg, bb;
          if (nh < 60) { rr = c; gg = x; bb = 0; }
          else if (nh < 120) { rr = x; gg = c; bb = 0; }
          else if (nh < 180) { rr = 0; gg = c; bb = x; }
          else if (nh < 240) { rr = 0; gg = x; bb = c; }
          else if (nh < 300) { rr = x; gg = 0; bb = c; }
          else { rr = c; gg = 0; bb = x; }
          r = (rr + m) * 255; g = (gg + m) * 255; b = (bb + m) * 255;
        }
      }
    }
    if (f) {
      if (f.gray) { const y = mix[0] * r + mix[1] * g + mix[2] * b, k = f.gray * amt; r += (y - r) * k; g += (y - g) * k; b += (y - b) * k; }
      if (f.sepia) {
        const k = f.sepia * amt, sr = 0.393 * r + 0.769 * g + 0.189 * b, sg = 0.349 * r + 0.686 * g + 0.168 * b, sb = 0.272 * r + 0.534 * g + 0.131 * b;
        r += (sr - r) * k; g += (sg - g) * k; b += (sb - b) * k;
      }
      if (f.duotone) {
        const y = clamp((0.299 * r + 0.587 * g + 0.114 * b) / 255, 0, 1), s = f.duotone.shadow, hh = f.duotone.highlight;
        r += (s[0] + (hh[0] - s[0]) * y - r) * amt; g += (s[1] + (hh[1] - s[1]) * y - g) * amt; b += (s[2] + (hh[2] - s[2]) * y - b) * amt;
      }
      if (f.split) {
        const l = clamp((0.299 * r + 0.587 * g + 0.114 * b) / 255, 0, 1), s = f.split, k = s.strength * amt * 0.55;
        const tr = s.shadow[0] + (s.highlight[0] - s.shadow[0]) * l - 128, tg = s.shadow[1] + (s.highlight[1] - s.shadow[1]) * l - 128, tb = s.shadow[2] + (s.highlight[2] - s.shadow[2]) * l - 128;
        const o = 0.299 * tr + 0.587 * tg + 0.114 * tb; r += (tr - o) * k; g += (tg - o) * k; b += (tb - o) * k;
      }
      if (f.fade) { const lift = f.fade * amt * 38, k = 1 - lift / 255; r = lift + r * k; g = lift + g * k; b = lift + b * k; }
    }
    data[i] = r; data[i + 1] = g; data[i + 2] = b;
  }
}

export function hasAdjustments(opts = {}) {
  const f = opts.filter && opts.filter !== 'none' && (opts.filterAmount ?? 100) > 0;
  return !!(f || !isNeutralAdjust(opts.adjust) || !isNeutralCurves(opts.curves) || !isNeutralHsl(opts.hsl) || opts.focus);
}

// Mutates img.data and returns img. opts: { adjust, filter (id|object), filterAmount 0-100, curves, hsl, focus, maskAlpha, seed }
export function applyPipeline(img, opts = {}) {
  const { width: w, height: h, data } = img;
  const filter = typeof opts.filter === 'string' ? FILTER_MAP[opts.filter] : opts.filter || null;
  const amt = clamp(opts.filterAmount ?? 100, 0, 100) / 100;
  const p = { ...DEFAULT_ADJUST, ...(opts.adjust || {}) };
  const f = filter && amt > 0 ? filter : null;
  if (f && f.adjust) for (const k in f.adjust) p[k] = (p[k] || 0) + f.adjust[k] * amt;
  const longest = Math.max(w, h);
  colorPass(data, p, f, amt, opts.curves, opts.hsl);
  const spatial = p.denoise > 0 || p.smooth > 0 || p.blur > 0 || p.clarity !== 0 || p.dehaze > 0 || p.sharpness > 0 || opts.focus;
  const transparent = spatial && hasTransparency(data);
  if (transparent) premultiply(data);
  if (p.denoise > 0) edgeAwareSmooth(data, w, h, Math.max(1, Math.round(longest / 1100)), 12 + 30 * (p.denoise / 100), p.denoise / 100);
  if (p.smooth > 0) edgeAwareSmooth(data, w, h, Math.max(2, Math.round(longest / 450)), 26 + 22 * (p.smooth / 100), Math.min(0.9, p.smooth / 100));
  if (p.blur > 0) blurRGBA(data, w, h, Math.max(1, Math.round((p.blur / 100) * longest * 0.02)), 3);
  if (p.dehaze > 0) applyDehaze(data, w, h, p.dehaze / 100);
  if (p.clarity) unsharp(data, w, h, Math.max(4, Math.round(longest / 70)), (p.clarity / 100) * 0.7, 2);
  if (p.sharpness > 0) unsharp(data, w, h, Math.max(1, Math.round(longest / 900)), (p.sharpness / 100) * 1.4, 2);
  if (opts.focus) applyFocus(data, w, h, opts.focus, opts.maskAlpha);
  if (transparent) unpremultiply(data);
  if (p.vignette) vignette(data, w, h, p.vignette / 100);
  if (p.grain > 0) grain(data, w, h, p.grain / 100, opts.seed ?? 1);
  return img;
}

// ---------- analysis ----------
export const rgbToHex = (r, g, b) => '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
export const hexToRgb = (hex) => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex).trim()); if (!m) return null;
  let h = m[1]; if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};

export function lumaHistogram(img) {
  const hist = new Uint32Array(256), d = img.data; let n = 0;
  for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 128) continue; hist[Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2])]++; n++; }
  return { hist, n };
}

export function rgbHistogram(img) {
  const r = new Uint32Array(256), g = new Uint32Array(256), b = new Uint32Array(256), l = new Uint32Array(256), d = img.data;
  let n = 0, lo = 0, hi = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    const rv = d[i], gv = d[i + 1], bv = d[i + 2], lv = Math.round(0.299 * rv + 0.587 * gv + 0.114 * bv);
    r[rv]++; g[gv]++; b[bv]++; l[lv]++; n++;
    if (lv <= 2) lo++; if (lv >= 253) hi++;
  }
  return { r, g, b, l, n, clipLow: n ? lo / n : 0, clipHigh: n ? hi / n : 0 };
}

const srgbToLin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const linToSrgb = (v) => { v = clamp(v, 0, 1); return Math.round((v <= 0.0031308 ? 12.92 * v : 1.055 * (v ** (1 / 2.4)) - 0.055) * 255); };

export function rgbToOklab(r, g, b) {
  const lr = srgbToLin(r), lg = srgbToLin(g), lb = srgbToLin(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}
export function oklabToRgb(L, a, b) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
  const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
  return [
    linToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    linToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    linToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
  ];
}
const relLum = (rgb) => 0.2126 * srgbToLin(rgb[0]) + 0.7152 * srgbToLin(rgb[1]) + 0.0722 * srgbToLin(rgb[2]);
export function contrastRatio(hexA, hexB) {
  const a = Array.isArray(hexA) ? hexA : hexToRgb(hexA), b = Array.isArray(hexB) ? hexB : hexToRgb(hexB);
  if (!a || !b) return 1;
  const la = relLum(a), lb = relLum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
export function wcagGrade(ratio) { return ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'AA Large' : 'Low'; }

// Heuristic "auto enhance": returns adjust values (a starting point the user can tweak).
export function suggestAutoEnhance(img) {
  const { hist, n } = lumaHistogram(img); if (!n) return {};
  const pct = (q) => { let acc = 0; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= q * n) return i / 255; } return 1; };
  let mean = 0; for (let i = 0; i < 256; i++) mean += (i / 255) * hist[i]; mean /= n;
  const p2 = pct(0.02), p98 = pct(0.98);
  const gain = Math.pow(0.46 / clamp(mean, 0.05, 0.95), 2.2);
  const exposure = Math.round(clamp((Math.log2(gain) / 2) * 100 * 0.7, -40, 50));
  // Work out where the photo will sit after that exposure change (the same curve colorPass uses), because the other
  // suggestions depend on it: contrast pivots on mid-grey, so adding it to a dark photo would only crush it further.
  const exGain = Math.pow(2, (exposure / 100) * 2), lift = (v) => Math.pow(Math.pow(v, 2.2) * exGain, 1 / 2.2);
  let mean2 = 0; for (let i = 0; i < 256; i++) mean2 += clamp(lift(i / 255), 0, 1) * hist[i]; mean2 /= n;
  const lo = clamp(lift(p2), 0, 1), hi = clamp(lift(p98), 0, 1), spread = hi - lo;
  const midtone = clamp(1 - Math.abs(mean2 - 0.5) / 0.22, 0, 1); // 1 when the photo sits mid-grey, 0 when it is clearly dark or bright
  const wantContrast = (0.86 - spread) * 90, contrast = wantContrast > 0 ? wantContrast * midtone : wantContrast;
  // Dark photos still need their shadows opened up (exposure alone is capped); bright ones need their highlights eased.
  const shadows = Math.max(clamp((0.38 - mean2) * 150, 0, 50), lo < 0.06 ? 14 : 0);
  const highlights = -Math.max(clamp((mean2 - 0.62) * 150, 0, 40), hi > 0.97 ? 12 : 0);
  return {
    exposure,
    contrast: Math.round(clamp(contrast, -10, 35)),
    shadows: Math.round(shadows),
    highlights: Math.round(highlights) || 0,
    saturation: 10,
    sharpness: 12,
  };
}

function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// Perceptual OKLab k-means++ on a sample of opaque pixels. Returns [{ hex, rgb, oklab, share, role }] sorted by share.
export function extractPalette(img, k = 6) {
  const { width: w, height: h, data } = img;
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 20000))), pts = [];
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
    const i = (y * w + x) * 4;
    if (data[i + 3] >= 128) { const lab = rgbToOklab(data[i], data[i + 1], data[i + 2]); pts.push(lab[0], lab[1], lab[2]); }
  }
  const n = pts.length / 3; if (n < 1) return [];
  k = Math.min(k, n); const rnd = mulberry32(7), cent = [];
  const first = Math.floor(rnd() * n); cent.push([pts[first * 3], pts[first * 3 + 1], pts[first * 3 + 2]]);
  while (cent.length < k) { // k-means++ seeding (deterministic)
    const dist = new Float64Array(n); let sum = 0;
    for (let i = 0; i < n; i++) { let best = Infinity; for (const c of cent) { const d = (pts[i * 3] - c[0]) ** 2 + (pts[i * 3 + 1] - c[1]) ** 2 + (pts[i * 3 + 2] - c[2]) ** 2; if (d < best) best = d; } dist[i] = best; sum += best; }
    if (sum === 0) break;
    let r = rnd() * sum, idx = 0; for (; idx < n - 1; idx++) { r -= dist[idx]; if (r <= 0) break; }
    cent.push([pts[idx * 3], pts[idx * 3 + 1], pts[idx * 3 + 2]]);
  }
  const assign = new Int32Array(n);
  for (let it = 0; it < 12; it++) {
    const acc = cent.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < cent.length; c++) { const d = (pts[i * 3] - cent[c][0]) ** 2 + (pts[i * 3 + 1] - cent[c][1]) ** 2 + (pts[i * 3 + 2] - cent[c][2]) ** 2; if (d < bd) { bd = d; best = c; } }
      assign[i] = best; const a = acc[best]; a[0] += pts[i * 3]; a[1] += pts[i * 3 + 1]; a[2] += pts[i * 3 + 2]; a[3]++;
    }
    cent.forEach((c, i) => { const a = acc[i]; if (a[3]) { c[0] = a[0] / a[3]; c[1] = a[1] / a[3]; c[2] = a[2] / a[3]; } });
  }
  const counts = new Array(cent.length).fill(0); for (let i = 0; i < n; i++) counts[assign[i]]++;
  const out = cent.map((lab, i) => ({ oklab: [...lab], rgb: oklabToRgb(lab[0], lab[1], lab[2]), share: counts[i] / n })).filter((c) => c.share > 0).sort((a, b) => b.share - a.share);
  const merged = []; // merge perceptually near-duplicate clusters in OKLab
  for (const c of out) {
    const m = merged.find((x) => Math.hypot(x.oklab[0] - c.oklab[0], x.oklab[1] - c.oklab[1], x.oklab[2] - c.oklab[2]) < 0.085);
    if (m) m.share += c.share; else merged.push({ ...c });
  }
  const list = merged.sort((a, b) => b.share - a.share).map((c) => ({ ...c, hex: rgbToHex(...c.rgb), role: '' }));
  if (list.length) {
    list[0].role = 'Dominant';
    const rest = list.slice(1);
    const vib = rest.reduce((best, c) => (!best || Math.hypot(c.oklab[1], c.oklab[2]) > Math.hypot(best.oklab[1], best.oklab[2]) ? c : best), null);
    if (vib && Math.hypot(vib.oklab[1], vib.oklab[2]) > 0.06) vib.role = 'Vibrant';
    const deep = rest.filter((c) => !c.role).reduce((best, c) => (!best || c.oklab[0] < best.oklab[0] ? c : best), null);
    if (deep && deep.oklab[0] < 0.45) deep.role = 'Deep';
    const light = rest.filter((c) => !c.role).reduce((best, c) => (!best || c.oklab[0] > best.oklab[0] ? c : best), null);
    if (light && light.oklab[0] > 0.72) light.role = 'Light';
    for (const c of rest) if (!c.role) c.role = Math.hypot(c.oklab[1], c.oklab[2]) < 0.05 ? 'Muted' : 'Accent';
  }
  return list;
}
