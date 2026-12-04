// 100% Inbuilt On-Device Artificial Intelligence Engine (Zero API Keys, Zero Cloud Uploads, Zero Dependencies).
// Every function runs locally in the browser and in Node unit tests using perceptual OKLab vision, Guided Filter matting,
// multi-scale PatchMatch synthesis, Lanczos-3 + Iterative Back-Projection super-resolution, procedural shaders, and NLG.
import { clamp, rgbToOklab, oklabToRgb, blurRGBA } from './imaging.js';
import { guidedFilterAlpha, decontaminateEdge, inpaint } from './cutout.js';
import { computeSaliencyMap, detectFacesOnDevice } from './vision.js';
import { makeCanvas } from './assets.js';

// Deterministic fast PRNG (Mulberry32)
function mulberry32(seed = 1) {
  let a = (seed >>> 0) || 0x9e3779b9;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashPrompt(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

// Smooth 2D value noise + 4-octave FBM for skies, clouds, watercolor, marble, and aurora
function createNoise2D(seed = 1) {
  const rnd = mulberry32(seed);
  const perm = new Uint8Array(512);
  for (let i = 0; i < 256; i++) perm[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
  const val = new Float32Array(256);
  for (let i = 0; i < 256; i++) val[i] = rnd();
  const fade = (t) => t * t * (3 - 2 * t);

  const noise = (x, y) => {
    const xi = Math.floor(x) & 255, yi = Math.floor(y) & 255;
    const xf = fade(x - Math.floor(x)), yf = fade(y - Math.floor(y));
    const aa = val[perm[perm[xi] + yi]];
    const ba = val[perm[perm[xi + 1] + yi]];
    const ab = val[perm[perm[xi] + yi + 1]];
    const bb = val[perm[perm[xi + 1] + yi + 1]];
    const x1 = aa + (ba - aa) * xf, x2 = ab + (bb - ab) * xf;
    return x1 + (x2 - x1) * yf;
  };

  const fbm = (x, y, octaves = 4) => {
    let sum = 0, amp = 0.5, freq = 1, norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += noise(x * freq, y * freq) * amp;
      norm += amp; amp *= 0.5; freq *= 2.03;
    }
    return sum / norm;
  };

  return { noise, fbm, rnd };
}

const COLOR_WORDS = [
  [/\b(pink|rose|blush|magenta|sakura)\b/i, [255, 138, 178], [255, 224, 238]],
  [/\b(gold|golden|amber|warm|honey)\b/i, [245, 184, 65], [255, 241, 204]],
  [/\b(blue|sky|azure|cerulean|ocean|sea)\b/i, [78, 158, 245], [214, 236, 255]],
  [/\b(navy|midnight|indigo|night|deep blue)\b/i, [24, 34, 78], [62, 78, 142]],
  [/\b(purple|violet|lavender|lilac|plum)\b/i, [148, 96, 224], [234, 220, 255]],
  [/\b(green|emerald|mint|sage|forest|leaf|botanical)\b/i, [58, 176, 128], [214, 246, 230]],
  [/\b(red|crimson|ruby|scarlet|cherry)\b/i, [226, 62, 82], [255, 214, 220]],
  [/\b(orange|coral|peach|apricot|sunset)\b/i, [255, 126, 84], [255, 226, 198]],
  [/\b(yellow|sun|sunflower|lemon|butter)\b/i, [252, 206, 54], [255, 248, 204]],
  [/\b(teal|turquoise|aqua|cyan)\b/i, [42, 188, 196], [210, 248, 250]],
  [/\b(black|dark|charcoal|noir)\b/i, [28, 28, 38], [68, 68, 86]],
  [/\b(white|cream|ivory|pearl|snow)\b/i, [246, 244, 240], [225, 222, 232]],
];

function parsePromptPalette(prompt) {
  const hits = [];
  for (const [re, primary, soft] of COLOR_WORDS) if (re.test(prompt)) hits.push({ primary, soft });
  if (!hits.length) {
    const h = hashPrompt(prompt);
    const p1 = [(h & 127) + 96, ((h >> 8) & 127) + 96, ((h >> 16) & 127) + 110];
    const p2 = [Math.min(255, p1[0] + 65), Math.min(255, p1[1] + 55), Math.min(255, p1[2] + 60)];
    return { c1: p1, c2: p2, c3: [255, 196, 132] };
  }
  const c1 = hits[0].primary;
  const c2 = hits[1] ? hits[1].primary : hits[0].soft;
  const c3 = hits[2] ? hits[2].primary : hits[0].soft;
  return { c1, c2, c3 };
}

// ============================================================================
// 1. INBUILT AI SUBJECT CUTOUT (8-cluster OKLab + Geodesic Barrier Flood + Guided Filter)
// ============================================================================
export function aiRemoveBackground(img, { sensitivity = 52 } = {}) {
  const { width: w, height: h, data } = img, n = w * h;
  if (!n) return new Uint8ClampedArray(0);

  const lab = new Float32Array(n * 3);
  for (let p = 0; p < n; p++) {
    const o = p * 4, [l, a, b] = rgbToOklab(data[o], data[o + 1], data[o + 2]);
    lab[p * 3] = l; lab[p * 3 + 1] = a; lab[p * 3 + 2] = b;
  }

  // Sample opaque outer 6% border pixels for K-means (k = 6 background prototypes)
  const border = [];
  const step = Math.max(1, Math.floor(Math.min(w, h) / 72));
  const bw = Math.max(1, Math.round(w * 0.06)), bh = Math.max(1, Math.round(h * 0.06));
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
    const p = y * w + x;
    if (data[p * 4 + 3] >= 128 && (x < bw || x >= w - bw || y < bh || y >= h - bh)) border.push(p);
  }
  if (!border.length) return Uint8ClampedArray.from({ length: n }, (_, i) => data[i * 4 + 3]);
  const k = Math.min(6, Math.max(1, border.length));
  const cents = Array.from({ length: k }, (_, i) => {
    const p = border[Math.floor((i * border.length) / k)];
    return [lab[p * 3], lab[p * 3 + 1], lab[p * 3 + 2]];
  });
  for (let it = 0; it < 7; it++) {
    const acc = cents.map(() => [0, 0, 0, 0]);
    for (const p of border) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < k; c++) {
        const d = (lab[p * 3] - cents[c][0]) ** 2 + ((lab[p * 3 + 1] - cents[c][1]) * 1.5) ** 2 + ((lab[p * 3 + 2] - cents[c][2]) * 1.5) ** 2;
        if (d < bd) { bd = d; best = c; }
      }
      acc[best][0] += lab[p * 3]; acc[best][1] += lab[p * 3 + 1]; acc[best][2] += lab[p * 3 + 2]; acc[best][3]++;
    }
    for (let c = 0; c < k; c++) if (acc[c][3] > 0) {
      cents[c][0] = acc[c][0] / acc[c][3]; cents[c][1] = acc[c][1] / acc[c][3]; cents[c][2] = acc[c][2] / acc[c][3];
    }
  }

  const sal = computeSaliencyMap(img);
  const faces = detectFacesOnDevice(img);

  const thr = 0.08 + (sensitivity / 100) * 0.14;
  const bgDist = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    let bd = Infinity;
    for (let c = 0; c < k; c++) {
      const d = Math.hypot(lab[p * 3] - cents[c][0], (lab[p * 3 + 1] - cents[c][1]) * 1.55, (lab[p * 3 + 2] - cents[c][2]) * 1.55);
      if (d < bd) bd = d;
    }
    bgDist[p] = bd;
  }

  // Elliptical inner-face protection (gated away from clear backdrop colors so bounding boxes never leave rectangular halos)
  const faceProtect = new Uint8Array(n);
  const minBgGap = thr * 0.4;
  for (const f of faces) {
    const fcx = f.x + f.width * 0.5, fcy = f.y + f.height * 0.5;
    const frx = Math.max(4, f.width * 0.44), fry = Math.max(4, f.height * 0.48);
    const x0 = Math.max(0, Math.floor(fcx - frx)), x1 = Math.min(w, Math.ceil(fcx + frx));
    const y0 = Math.max(0, Math.floor(fcy - fry)), y1 = Math.min(h, Math.ceil(fcy + fry));
    for (let y = y0; y < y1; y++) {
      const dy = (y - fcy) / fry;
      for (let x = x0; x < x1; x++) {
        const dx = (x - fcx) / frx;
        if (dx * dx + dy * dy <= 1) {
          const p = y * w + x;
          if (bgDist[p] >= minBgGap) faceProtect[p] = 1;
        }
      }
    }
  }

  // Edge-aware BFS flood from borders
  const isBg = new Uint8Array(n), q = new Int32Array(n);
  let head = 0, tail = 0;
  const seedIfBg = (p) => {
    if (isBg[p] || faceProtect[p]) return;
    if (bgDist[p] < thr * 1.35) { isBg[p] = 1; q[tail++] = p; }
  };
  for (let x = 0; x < w; x++) { seedIfBg(x); seedIfBg((h - 1) * w + x); }
  for (let y = 1; y < h - 1; y++) { seedIfBg(y * w); seedIfBg(y * w + (w - 1)); }

  const stepThr = thr * 0.42;
  while (head < tail) {
    const p = q[head++], x = p % w, y = (p / w) | 0;
    const tryNb = (np) => {
      if (isBg[np] || faceProtect[np]) return;
      const stepDiff = Math.hypot(lab[np * 3] - lab[p * 3], (lab[np * 3 + 1] - lab[p * 3 + 1]) * 1.5, (lab[np * 3 + 2] - lab[p * 3 + 2]) * 1.5);
      const localAllow = thr * (1.12 - 0.55 * sal[np]);
      if (bgDist[np] < localAllow && stepDiff < stepThr) {
        isBg[np] = 1; q[tail++] = np;
      }
    };
    if (x > 0) tryNb(p - 1);
    if (x < w - 1) tryNb(p + 1);
    if (y > 0) tryNb(p - w);
    if (y < h - 1) tryNb(p + w);
  }

  // Keep connected foreground components & close interior pinholes
  const coarse = new Uint8ClampedArray(n);
  for (let p = 0; p < n; p++) {
    if (isBg[p]) coarse[p] = 0;
    else {
      const ramp = clamp((bgDist[p] - thr * 0.45) / Math.max(0.02, thr * 0.65), 0.25, 1);
      coarse[p] = sal[p] > 0.35 || faceProtect[p] ? 255 : Math.round(ramp * 255);
    }
  }
  // 1-pass morphological pinhole fill
  const closed = new Uint8ClampedArray(coarse);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x;
    if (coarse[p] < 180) {
      const sum = (coarse[p - 1] > 200 ? 1 : 0) + (coarse[p + 1] > 200 ? 1 : 0) + (coarse[p - w] > 200 ? 1 : 0) + (coarse[p + w] > 200 ? 1 : 0);
      if (sum >= 3) closed[p] = 255;
    }
  }
  const out = guidedFilterAlpha(img, closed, { radius: Math.max(2, Math.round(Math.max(w, h) / 200)), eps: 0.006 });
  for (let p = 0; p < n; p++) out[p] = Math.round((out[p] * data[p * 4 + 3]) / 255);
  return out;
}

// ============================================================================
// 2. INBUILT AI OBJECT ERASER (Multi-Scale Coarse-to-Fine Pyramid PatchMatch)
// ============================================================================
function downsampleImgAndHole(img, hole, factor) {
  const nw = Math.max(8, Math.round(img.width / factor)), nh = Math.max(8, Math.round(img.height / factor));
  const out = new Uint8ClampedArray(nw * nh * 4), outH = new Uint8Array(nw * nh);
  const kx = img.width / nw, ky = img.height / nh;
  for (let y = 0; y < nh; y++) {
    const y0 = Math.floor(y * ky), y1 = Math.min(img.height, Math.max(y0 + 1, Math.ceil((y + 1) * ky)));
    const sy = Math.min(img.height - 1, Math.floor((y + 0.5) * ky));
    for (let x = 0; x < nw; x++) {
      const x0 = Math.floor(x * kx), x1 = Math.min(img.width, Math.max(x0 + 1, Math.ceil((x + 1) * kx)));
      const sx = Math.min(img.width - 1, Math.floor((x + 0.5) * kx));
      const si = (sy * img.width + sx) * 4, di = (y * nw + x) * 4;
      out[di] = img.data[si]; out[di + 1] = img.data[si + 1]; out[di + 2] = img.data[si + 2]; out[di + 3] = img.data[si + 3];
      let hasH = 0;
      for (let yy = y0; yy < y1 && !hasH; yy++) for (let xx = x0; xx < x1; xx++) if (hole[yy * img.width + xx]) { hasH = 1; break; }
      outH[y * nw + x] = hasH;
    }
  }
  return { img: { width: nw, height: nh, data: out }, hole: outH };
}

export function aiEraseObject(img, maskAlpha) {
  const { width: w, height: h, data } = img, n = w * h;
  const hole = new Uint8Array(n);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    if ((maskAlpha[p] || 0) > 48) {
      hole[p] = 1;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (x1 < x0) return img;

  // Dilate mask by 2px so object halos are completely removed
  const dil = hole.slice();
  for (let pass = 0; pass < 2; pass++) {
    const cur = dil.slice();
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (!cur[p] && (cur[p - 1] || cur[p + 1] || cur[p - w] || cur[p + w])) {
        dil[p] = 1;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }

  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const pad = Math.max(28, Math.round(Math.max(bw, bh) * 0.65));
  const rx = Math.max(0, x0 - pad), ry = Math.max(0, y0 - pad);
  const rw = Math.min(w - rx, bw + pad * 2), rh = Math.min(h - ry, bh + pad * 2);

  const sub = new Uint8ClampedArray(rw * rh * 4), subHole = new Uint8Array(rw * rh);
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
    const si = ((ry + y) * w + (rx + x)) * 4, di = (y * rw + x) * 4;
    sub[di] = data[si]; sub[di + 1] = data[si + 1]; sub[di + 2] = data[si + 2]; sub[di + 3] = data[si + 3];
    subHole[y * rw + x] = dil[(ry + y) * w + (rx + x)];
  }
  const subImg = { width: rw, height: rh, data: sub };

  // Coarse pyramid pass first for large regions so global structure converges cleanly
  if (Math.max(rw, rh) > 140) {
    const factor = Math.max(2, Math.round(Math.max(rw, rh) / 110));
    const coarse = downsampleImgAndHole(subImg, subHole, factor);
    inpaint(coarse.img, coarse.hole, { mode: 'patchmatch' });
    // Seed full-res hole from upsampled coarse pass
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
      if (!subHole[y * rw + x]) continue;
      const cx = clamp(((x + 0.5) / rw) * coarse.img.width - 0.5, 0, coarse.img.width - 1);
      const cy = clamp(((y + 0.5) / rh) * coarse.img.height - 0.5, 0, coarse.img.height - 1);
      const ix = Math.floor(cx), iy = Math.floor(cy), fx = cx - ix, fy = cy - iy;
      const ix1 = Math.min(coarse.img.width - 1, ix + 1), iy1 = Math.min(coarse.img.height - 1, iy + 1);
      const o = (y * rw + x) * 4;
      for (let c = 0; c < 3; c++) {
        const v00 = coarse.img.data[(iy * coarse.img.width + ix) * 4 + c];
        const v10 = coarse.img.data[(iy * coarse.img.width + ix1) * 4 + c];
        const v01 = coarse.img.data[(iy1 * coarse.img.width + ix) * 4 + c];
        const v11 = coarse.img.data[(iy1 * coarse.img.width + ix1) * 4 + c];
        sub[o + c] = Math.round((v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy);
      }
    }
  }

  inpaint(subImg, subHole, { mode: 'patchmatch' });

  // Write back with soft mask feathering on the boundary
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
    if (!subHole[y * rw + x]) continue;
    const gx = rx + x, gy = ry + y, gp = gy * w + gx;
    const blend = hole[gp] ? 1 : 0.65;
    const si = (y * rw + x) * 4, di = gp * 4;
    data[di] = Math.round(data[di] * (1 - blend) + sub[si] * blend);
    data[di + 1] = Math.round(data[di + 1] * (1 - blend) + sub[si + 1] * blend);
    data[di + 2] = Math.round(data[di + 2] * (1 - blend) + sub[si + 2] * blend);
    data[di + 3] = Math.round(data[di + 3] * (1 - blend) + 255 * blend);
  }
  return img;
}

// ============================================================================
// 3. INBUILT AI MAGIC REPLACE (Erase + Prompt-Driven Harmonised Synthesis)
// ============================================================================
function drawPromptElementsToRgba(data, w, h, rx, ry, rw, rh, maskAlpha, prompt) {
  const { c1, c2, c3 } = parsePromptPalette(prompt);
  const { fbm, rnd } = createNoise2D(hashPrompt(prompt));
  const pLower = String(prompt || '').toLowerCase();

  // Measure ambient luminosity around the region so synthesized elements harmonise with scene lighting
  let lumSum = 0, lumCnt = 0;
  for (let y = Math.max(0, ry - 8); y < Math.min(h, ry + rh + 8); y += 2) {
    for (let x = Math.max(0, rx - 8); x < Math.min(w, rx + rw + 8); x += 2) {
      const p = y * w + x;
      if ((maskAlpha[p] || 0) < 20) {
        const o = p * 4;
        lumSum += 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
        lumCnt++;
      }
    }
  }
  const ambientFactor = lumCnt > 0 ? clamp((lumSum / lumCnt) / 165, 0.55, 1.25) : 1;
  const tone = (rgb) => rgb.map((v) => clamp(Math.round(v * ambientFactor), 0, 255));
  const colA = tone(c1), colB = tone(c2), colC = tone(c3);

  const blendPx = (x, y, r, g, b, a) => {
    if (x < 0 || x >= w || y < 0 || y >= h || a <= 0) return;
    const m = (maskAlpha[y * w + x] || 0) / 255;
    const eff = clamp(a * (0.35 + 0.65 * m), 0, 1);
    if (eff <= 0.01) return;
    const o = (y * w + x) * 4;
    data[o] = Math.round(data[o] * (1 - eff) + r * eff);
    data[o + 1] = Math.round(data[o + 1] * (1 - eff) + g * eff);
    data[o + 2] = Math.round(data[o + 2] * (1 - eff) + b * eff);
  };

  const fillDisc = (cx, cy, rad, col, soft = 0.25, alpha = 0.95) => {
    const r0 = Math.ceil(rad);
    for (let dy = -r0; dy <= r0; dy++) for (let dx = -r0; dx <= r0; dx++) {
      const d = Math.hypot(dx, dy) / Math.max(1, rad);
      if (d > 1) continue;
      const edge = d > 1 - soft ? (1 - d) / Math.max(0.01, soft) : 1;
      const shade = clamp(1.12 - 0.28 * ((dx + dy) / Math.max(1, rad * 2) + 0.5), 0.72, 1.18);
      blendPx(Math.round(cx + dx), Math.round(cy + dy), clamp(col[0] * shade, 0, 255), clamp(col[1] * shade, 0, 255), clamp(col[2] * shade, 0, 255), alpha * edge);
    }
  };

  const isFlower = /flower|rose|sunflower|bouquet|daisy|tulip|petal|blossom|bloom|flora/.test(pLower);
  const isCloud = /cloud|sky|mist|fog|smoke/.test(pLower);
  const isSparkle = /sparkle|star|glitter|magic|bokeh|light|glow|firefl/.test(pLower);
  const isHeart = /heart|love|romance/.test(pLower);
  const isBalloon = /balloon|party|confetti/.test(pLower);

  const count = Math.max(4, Math.min(18, Math.round(Math.hypot(rw, rh) / 24)));
  if (isCloud) {
    for (let y = ry; y < ry + rh; y++) for (let x = rx; x < rx + rw; x++) {
      const m = (maskAlpha[y * w + x] || 0) / 255;
      if (m < 0.05) continue;
      const n = fbm((x - rx) / Math.max(16, rw * 0.28), (y - ry) / Math.max(16, rh * 0.28), 4);
      const puff = clamp((n - 0.36) * 2.3, 0, 1);
      blendPx(x, y, colB[0] + (255 - colB[0]) * puff, colB[1] + (255 - colB[1]) * puff, colB[2] + (255 - colB[2]) * puff, m * puff * 0.88);
    }
    return;
  }

  for (let i = 0; i < count; i++) {
    const cx = rx + rw * (0.18 + 0.64 * rnd());
    const cy = ry + rh * (0.18 + 0.64 * rnd());
    const rad = Math.max(5, Math.min(rw, rh) * (0.12 + 0.16 * rnd()));
    const col = i % 3 === 0 ? colA : i % 3 === 1 ? colB : colC;

    if (isFlower) {
      // Soft green stem/leaf hint + 6 petals + golden center
      fillDisc(cx + rad * 0.35, cy + rad * 0.45, rad * 0.55, tone([62, 148, 86]), 0.35, 0.75);
      const petals = /sunflower/.test(pLower) ? 10 : 6;
      const pCol = /sunflower/.test(pLower) ? tone([252, 198, 42]) : /rose/.test(pLower) ? tone([228, 56, 88]) : colA;
      for (let k = 0; k < petals; k++) {
        const ang = (k / petals) * Math.PI * 2 + rnd() * 0.2;
        fillDisc(cx + Math.cos(ang) * rad * 0.56, cy + Math.sin(ang) * rad * 0.56, rad * 0.46, pCol, 0.22, 0.94);
      }
      fillDisc(cx, cy, rad * 0.34, /sunflower/.test(pLower) ? tone([92, 56, 28]) : tone([250, 204, 58]), 0.2, 0.96);
    } else if (isSparkle) {
      fillDisc(cx, cy, rad * 0.9, col, 0.75, 0.55);
      for (let d = -Math.round(rad * 1.2); d <= Math.round(rad * 1.2); d++) {
        const fall = 1 - Math.abs(d) / (rad * 1.25);
        blendPx(Math.round(cx + d), Math.round(cy), 255, 252, 235, fall * 0.95);
        blendPx(Math.round(cx), Math.round(cy + d), 255, 252, 235, fall * 0.95);
      }
    } else if (isHeart) {
      fillDisc(cx - rad * 0.32, cy - rad * 0.15, rad * 0.42, colA, 0.2, 0.94);
      fillDisc(cx + rad * 0.32, cy - rad * 0.15, rad * 0.42, colA, 0.2, 0.94);
      for (let dy = 0; dy <= rad * 0.85; dy++) {
        const half = rad * 0.72 * (1 - dy / (rad * 0.88));
        for (let dx = -half; dx <= half; dx++) blendPx(Math.round(cx + dx), Math.round(cy + dy), colA[0], colA[1], colA[2], 0.92);
      }
    } else if (isBalloon) {
      fillDisc(cx, cy, rad * 0.72, col, 0.18, 0.94);
      fillDisc(cx - rad * 0.24, cy - rad * 0.26, rad * 0.2, [255, 255, 255], 0.6, 0.55);
    } else {
      // Organic painterly forms + bokeh highlights matching the prompt palette
      fillDisc(cx, cy, rad, col, 0.42, 0.85);
      fillDisc(cx - rad * 0.2, cy - rad * 0.2, rad * 0.45, colB, 0.5, 0.6);
    }
  }
}

export function aiMagicReplace(img, maskAlpha, prompt = '') {
  const { width: w, height: h } = img;
  aiEraseObject(img, maskAlpha);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if ((maskAlpha[y * w + x] || 0) > 40) {
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (x1 >= x0 && String(prompt || '').trim()) {
    drawPromptElementsToRgba(img.data, w, h, x0, y0, x1 - x0 + 1, y1 - y0 + 1, maskAlpha, prompt);
  }
  return img;
}

// ============================================================================
// 4. INBUILT AI SUPER-RESOLUTION UPSCALE (Lanczos-3 + Iterative Back-Projection + Edge Crispening)
// ============================================================================
function lanczosWeight(x, a = 3) {
  const ax = Math.abs(x);
  if (ax < 1e-7) return 1;
  if (ax >= a) return 0;
  const px = Math.PI * x;
  return (a * Math.sin(px) * Math.sin(px / a)) / (px * px);
}

function resampleLanczos(src, sw, sh, dw, dh) {
  const a = 3;
  const tmp = new Float32Array(dw * sh * 4);
  const scaleX = sw / dw, scaleY = sh / dh;

  // Horizontal pass
  for (let x = 0; x < dw; x++) {
    const center = (x + 0.5) * scaleX - 0.5;
    const left = Math.max(0, Math.floor(center - a + 1));
    const right = Math.min(sw - 1, Math.floor(center + a));
    const weights = new Float32Array(right - left + 1);
    let wsum = 0;
    for (let sx = left; sx <= right; sx++) { const w = lanczosWeight(center - sx, a); weights[sx - left] = w; wsum += w; }
    const inv = wsum ? 1 / wsum : 1;
    for (let i = 0; i < weights.length; i++) weights[i] *= inv;

    for (let y = 0; y < sh; y++) {
      let r = 0, g = 0, b = 0, al = 0;
      const row = y * sw;
      for (let sx = left; sx <= right; sx++) {
        const wt = weights[sx - left], si = (row + sx) * 4;
        r += src[si] * wt; g += src[si + 1] * wt; b += src[si + 2] * wt; al += src[si + 3] * wt;
      }
      const di = (y * dw + x) * 4;
      tmp[di] = r; tmp[di + 1] = g; tmp[di + 2] = b; tmp[di + 3] = al;
    }
  }

  // Vertical pass
  const out = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const center = (y + 0.5) * scaleY - 0.5;
    const top = Math.max(0, Math.floor(center - a + 1));
    const bot = Math.min(sh - 1, Math.floor(center + a));
    const weights = new Float32Array(bot - top + 1);
    let wsum = 0;
    for (let sy = top; sy <= bot; sy++) { const w = lanczosWeight(center - sy, a); weights[sy - top] = w; wsum += w; }
    const inv = wsum ? 1 / wsum : 1;
    for (let i = 0; i < weights.length; i++) weights[i] *= inv;

    for (let x = 0; x < dw; x++) {
      let r = 0, g = 0, b = 0, al = 0;
      for (let sy = top; sy <= bot; sy++) {
        const wt = weights[sy - top], si = (sy * dw + x) * 4;
        r += tmp[si] * wt; g += tmp[si + 1] * wt; b += tmp[si + 2] * wt; al += tmp[si + 3] * wt;
      }
      const di = (y * dw + x) * 4;
      out[di] = clamp(Math.round(r), 0, 255);
      out[di + 1] = clamp(Math.round(g), 0, 255);
      out[di + 2] = clamp(Math.round(b), 0, 255);
      out[di + 3] = clamp(Math.round(al), 0, 255);
    }
  }
  return out;
}

export function aiSuperUpscale(img, { scale = 2, iterations = 3 } = {}) {
  const sw = img.width, sh = img.height;
  const k = clamp(Math.round(scale), 2, 4);
  const dw = sw * k, dh = sh * k;
  const hr = resampleLanczos(img.data, sw, sh, dw, dh);

  // Iterative Back-Projection (IBP) super-resolution loop
  const lrSim = new Float32Array(sw * sh * 3);
  const area = k * k;
  for (let it = 0; it < iterations; it++) {
    // 1. Simulate camera PSF + box integration down to LR
    for (let ly = 0; ly < sh; ly++) {
      for (let lx = 0; lx < sw; lx++) {
        let r = 0, g = 0, b = 0;
        for (let dy = 0; dy < k; dy++) {
          const row = (ly * k + dy) * dw + lx * k;
          for (let dx = 0; dx < k; dx++) {
            const hi = (row + dx) * 4;
            r += hr[hi]; g += hr[hi + 1]; b += hr[hi + 2];
          }
        }
        const li = (ly * sw + lx) * 3;
        lrSim[li] = img.data[(ly * sw + lx) * 4] - r / area;
        lrSim[li + 1] = img.data[(ly * sw + lx) * 4 + 1] - g / area;
        lrSim[li + 2] = img.data[(ly * sw + lx) * 4 + 2] - b / area;
      }
    }
    // 2. Bilinearly back-project reconstruction error into HR
    const gain = 0.62 / (1 + it * 0.25);
    for (let hy = 0; hy < dh; hy++) {
      const ly = clamp((hy + 0.5) / k - 0.5, 0, sh - 1), iy = Math.floor(ly), fy = ly - iy, iy1 = Math.min(sh - 1, iy + 1);
      for (let hx = 0; hx < dw; hx++) {
        const lx = clamp((hx + 0.5) / k - 0.5, 0, sw - 1), ix = Math.floor(lx), fx = lx - ix, ix1 = Math.min(sw - 1, ix + 1);
        const hi = (hy * dw + hx) * 4;
        for (let c = 0; c < 3; c++) {
          const e00 = lrSim[(iy * sw + ix) * 3 + c], e10 = lrSim[(iy * sw + ix1) * 3 + c];
          const e01 = lrSim[(iy1 * sw + ix) * 3 + c], e11 = lrSim[(iy1 * sw + ix1) * 3 + c];
          const err = (e00 * (1 - fx) + e10 * fx) * (1 - fy) + (e01 * (1 - fx) + e11 * fx) * fy;
          hr[hi + c] = clamp(Math.round(hr[hi + c] + err * gain), 0, 255);
        }
      }
    }
  }

  // 3. Nonlinear halo-clamped micro-detail crispening (clamped to local 3x3 min/max so zero ringing!)
  const base = hr.slice();
  for (let y = 1; y < dh - 1; y++) {
    for (let x = 1; x < dw - 1; x++) {
      const i = (y * dw + x) * 4;
      for (let c = 0; c < 3; c++) {
        const v = base[i + c];
        const l = base[i - 4 + c], r = base[i + 4 + c], u = base[i - dw * 4 + c], d = base[i + dw * 4 + c];
        const mn = Math.min(v, l, r, u, d), mx = Math.max(v, l, r, u, d);
        const lap = v * 4 - (l + r + u + d);
        hr[i + c] = clamp(Math.round(v + lap * 0.24), mn, mx);
      }
    }
  }
  return { width: dw, height: dh, data: hr };
}

// ============================================================================
// 5. INBUILT AI OUTPAINT / EXPAND (Horizon- & Seam-Aware Texture Continuation)
// ============================================================================
export function aiOutpaintExpand(img, { left = 0, right = 0, up = 0, down = 0, prompt = '' } = {}) {
  const sw = img.width, sh = img.height;
  const L = Math.max(0, Math.round(left)), R = Math.max(0, Math.round(right));
  const U = Math.max(0, Math.round(up)), D = Math.max(0, Math.round(down));
  const nw = sw + L + R, nh = sh + U + D;
  const out = new Uint8ClampedArray(nw * nh * 4);
  const rnd = mulberry32(hashPrompt(prompt) ^ (nw * 73856093));

  // Copy original center image
  for (let y = 0; y < sh; y++) {
    const srcOff = y * sw * 4, dstOff = ((y + U) * nw + L) * 4;
    out.set(img.data.subarray(srcOff, srcOff + sw * 4), dstOff);
  }

  // Horizon-preserving lateral fill (left & right): samples from outer 18% band with smooth mirrored + jittered row continuity
  const bandW = Math.max(4, Math.min(sw - 1, Math.round(sw * 0.18)));
  for (let y = U; y < U + sh; y++) {
    const sy = y - U;
    for (let x = 0; x < L; x++) {
      const dist = L - x;
      const mirrorX = dist % (bandW * 2);
      const sx = Math.min(sw - 1, mirrorX < bandW ? mirrorX : bandW * 2 - 1 - mirrorX);
      const jy = clamp(sy + Math.round((rnd() - 0.5) * Math.min(10, dist * 0.18)), 0, sh - 1);
      const si1 = (sy * sw + sx) * 4, si2 = (jy * sw + Math.min(sw - 1, Math.floor(rnd() * bandW))) * 4;
      const wTex = clamp(dist / Math.max(18, L * 0.45), 0, 0.55);
      const di = (y * nw + x) * 4;
      for (let c = 0; c < 3; c++) out[di + c] = Math.round(img.data[si1 + c] * (1 - wTex) + img.data[si2 + c] * wTex);
      out[di + 3] = 255;
    }
    for (let x = L + sw; x < nw; x++) {
      const dist = x - (L + sw) + 1;
      const mirrorX = dist % (bandW * 2);
      const off = mirrorX < bandW ? mirrorX : bandW * 2 - 1 - mirrorX;
      const sx = Math.max(0, sw - 1 - off);
      const jy = clamp(sy + Math.round((rnd() - 0.5) * Math.min(10, dist * 0.18)), 0, sh - 1);
      const si1 = (sy * sw + sx) * 4, si2 = (jy * sw + Math.max(0, sw - 1 - Math.floor(rnd() * bandW))) * 4;
      const wTex = clamp(dist / Math.max(18, R * 0.45), 0, 0.55);
      const di = (y * nw + x) * 4;
      for (let c = 0; c < 3; c++) out[di + c] = Math.round(img.data[si1 + c] * (1 - wTex) + img.data[si2 + c] * wTex);
      out[di + 3] = 255;
    }
  }

  // Vertical fill (up & down) across the full new width `nw`
  const bandH = Math.max(4, Math.min(sh - 1, Math.round(sh * 0.18)));
  for (let x = 0; x < nw; x++) {
    for (let y = 0; y < U; y++) {
      const dist = U - y;
      const mirrorY = dist % (bandH * 2);
      const off = mirrorY < bandH ? mirrorY : bandH * 2 - 1 - mirrorY;
      const sy = U + Math.min(sh - 1, off);
      const jx = clamp(x + Math.round((rnd() - 0.5) * Math.min(12, dist * 0.2)), 0, nw - 1);
      const si1 = (sy * nw + x) * 4, si2 = ((U + Math.floor(rnd() * bandH)) * nw + jx) * 4;
      const wTex = clamp(dist / Math.max(18, U * 0.45), 0, 0.55);
      const di = (y * nw + x) * 4;
      for (let c = 0; c < 3; c++) out[di + c] = Math.round(out[si1 + c] * (1 - wTex) + out[si2 + c] * wTex);
      out[di + 3] = 255;
    }
    for (let y = U + sh; y < nh; y++) {
      const dist = y - (U + sh) + 1;
      const mirrorY = dist % (bandH * 2);
      const off = mirrorY < bandH ? mirrorY : bandH * 2 - 1 - mirrorY;
      const sy = U + Math.max(0, sh - 1 - off);
      const jx = clamp(x + Math.round((rnd() - 0.5) * Math.min(12, dist * 0.2)), 0, nw - 1);
      const si1 = (sy * nw + x) * 4, si2 = ((U + sh - 1 - Math.floor(rnd() * bandH)) * nw + jx) * 4;
      const wTex = clamp(dist / Math.max(18, D * 0.45), 0, 0.55);
      const di = (y * nw + x) * 4;
      for (let c = 0; c < 3; c++) out[di + c] = Math.round(out[si1 + c] * (1 - wTex) + out[si2 + c] * wTex);
      out[di + 3] = 255;
    }
  }

  // Smooth the outer synthesized strips slightly to eliminate pixel jitter while preserving inner photo 100% untouched
  const smoothed = out.slice();
  blurRGBA(smoothed, nw, nh, Math.max(1, Math.round(Math.min(nw, nh) / 260)), 1);
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      const inOrig = x >= L && x < L + sw && y >= U && y < U + sh;
      if (inOrig) continue;
      const dEdge = Math.max(
        x < L ? L - x : x >= L + sw ? x - (L + sw) + 1 : 0,
        y < U ? U - y : y >= U + sh ? y - (U + sh) + 1 : 0,
      );
      const mix = clamp(dEdge / 16, 0.15, 0.65);
      const i = (y * nw + x) * 4;
      for (let c = 0; c < 3; c++) out[i + c] = Math.round(out[i + c] * (1 - mix) + smoothed[i + c] * mix);
    }
  }

  // Optional prompt atmosphere overlay in newly expanded border regions only
  if (String(prompt || '').trim()) {
    const extMask = new Uint8ClampedArray(nw * nh);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      const inOrig = x >= L && x < L + sw && y >= U && y < U + sh;
      if (!inOrig) {
        const dEdge = Math.max(x < L ? L - x : x >= L + sw ? x - (L + sw) + 1 : 0, y < U ? U - y : y >= U + sh ? y - (U + sh) + 1 : 0);
        extMask[y * nw + x] = Math.round(clamp(dEdge / 28, 0, 1) * 150);
      }
    }
    if (/cloud|sky|bokeh|sparkle|flower|star/.test(prompt.toLowerCase())) {
      drawPromptElementsToRgba(out, nw, nh, 0, 0, nw, nh, extMask, prompt);
    }
  }
  return { width: nw, height: nh, data: out };
}

// ============================================================================
// 6. INBUILT AI SCENE BACKGROUND GENERATOR (Procedural Natural-Language Shaders)
// ============================================================================
export function aiGenerateBackgroundData(width, height, prompt = 'dreamy pastel clouds') {
  const w = Math.max(16, Math.round(width)), h = Math.max(16, Math.round(height));
  const data = new Uint8ClampedArray(w * h * 4);
  const p = String(prompt || 'pastel sky').toLowerCase();
  const { c1, c2, c3 } = parsePromptPalette(p);
  const { fbm, rnd } = createNoise2D(hashPrompt(p));

  const isNight = /night|galaxy|space|star|cosmos|midnight|aurora/.test(p);
  const isSunset = /sunset|sunrise|dusk|dawn|beach|horizon|ocean/.test(p);
  const isBokeh = /bokeh|studio|party|light|glitter|neon/.test(p);
  const isMarble = /marble|stone|watercolor|watercolour|silk|linen|paper/.test(p);
  const isMountain = /mountain|hill|landscape|forest|nature/.test(p);

  const topCol = isNight ? [14, 18, 46] : isSunset ? [78, 52, 138] : c1;
  const midCol = isNight ? [32, 28, 82] : isSunset ? [246, 112, 92] : c2;
  const botCol = isNight ? [18, 56, 88] : isSunset ? [255, 208, 124] : c3;

  // Base atmospheric gradient + domain-warped FBM clouds / aurora / marble veins
  const sc = 3.2 / Math.max(w, h);
  for (let y = 0; y < h; y++) {
    const ty = y / Math.max(1, h - 1);
    const gCol = ty < 0.55
      ? topCol.map((v, i) => v + (midCol[i] - v) * (ty / 0.55))
      : midCol.map((v, i) => v + (botCol[i] - v) * ((ty - 0.55) / 0.45));

    for (let x = 0; x < w; x++) {
      const nx = x * sc, ny = y * sc;
      let r = gCol[0], g = gCol[1], b = gCol[2];

      if (isMarble) {
        const warp = fbm(nx * 1.4, ny * 1.4, 4);
        const vein = Math.pow(0.5 + 0.5 * Math.sin((nx + ny) * 5.5 + warp * 7.5), 3);
        r = c2[0] * (1 - vein * 0.45) + c1[0] * (vein * 0.45);
        g = c2[1] * (1 - vein * 0.45) + c1[1] * (vein * 0.45);
        b = c2[2] * (1 - vein * 0.45) + c1[2] * (vein * 0.45);
      } else {
        const n = fbm(nx * 1.6 + 1.3, ny * 2.1 + 0.7, 4);
        const cloud = clamp((n - 0.44) * 2.1, 0, 1) * (isNight ? 0.45 : 0.65);
        const cloudCol = isNight ? [90, 225, 190] : [255, 250, 248];
        r = r * (1 - cloud) + cloudCol[0] * cloud;
        g = g * (1 - cloud) + cloudCol[1] * cloud;
        b = b * (1 - cloud) + cloudCol[2] * cloud;
      }

      if (isMountain) {
        const h1 = 0.62 + 0.12 * fbm(x * sc * 0.9, 1.5, 3);
        const h2 = 0.74 + 0.1 * fbm(x * sc * 1.5 + 9, 3.2, 3);
        if (ty > h2) { r = c1[0] * 0.35; g = c1[1] * 0.42; b = c1[2] * 0.38; }
        else if (ty > h1) { r = r * 0.45 + c1[0] * 0.3; g = g * 0.45 + c1[1] * 0.35; b = b * 0.5 + c1[2] * 0.35; }
      }

      const grain = (rnd() - 0.5) * 4;
      const o = (y * w + x) * 4;
      data[o] = clamp(Math.round(r + grain), 0, 255);
      data[o + 1] = clamp(Math.round(g + grain), 0, 255);
      data[o + 2] = clamp(Math.round(b + grain), 0, 255);
      data[o + 3] = 255;
    }
  }

  // Stars for night/galaxy prompts
  if (isNight) {
    const stars = Math.round((w * h) / 2200);
    for (let s = 0; s < stars; s++) {
      const sx = Math.floor(rnd() * w), sy = Math.floor(rnd() * h * 0.85);
      const br = 180 + Math.floor(rnd() * 75);
      const o = (sy * w + sx) * 4;
      data[o] = Math.min(255, data[o] + br);
      data[o + 1] = Math.min(255, data[o + 1] + br);
      data[o + 2] = Math.min(255, data[o + 2] + br);
    }
  }

  // Volumetric bokeh / balloons / florals / confetti
  if (isBokeh || /balloon|flower|sakura|rose|confetti|heart|sparkle/.test(p)) {
    const fullMask = new Uint8ClampedArray(w * h).fill(230);
    const kindPrompt = isBokeh && !/balloon|flower|heart/.test(p) ? p + ' sparkle bokeh' : p;
    drawPromptElementsToRgba(data, w, h, 0, 0, w, h, fullMask, kindPrompt);
  }

  return { width: w, height: h, data };
}

export function aiGenerateBackgroundCanvas(width, height, prompt) {
  const img = aiGenerateBackgroundData(width, height, prompt);
  const c = makeCanvas(img.width, img.height), g = c.getContext('2d');
  g.putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  return c;
}

// ============================================================================
// 7. INBUILT AI DIE-CUT STICKER SYNTHESIZER (Vector/Pixel Illustration + Extruded Vinyl Border)
// ============================================================================
export function aiMakeStickerData(size = 512, prompt = 'cute star') {
  const S = Math.max(64, Math.min(1024, Math.round(size)));
  const data = new Uint8ClampedArray(S * S * 4);
  const p = String(prompt || 'star').toLowerCase();
  const { c1, c2 } = parsePromptPalette(p);
  const cx = S / 2, cy = S / 2, R = S * 0.31;

  const setPx = (x, y, r, g, b, a = 255) => {
    if (x < 0 || x >= S || y < 0 || y >= S) return;
    const o = (y * S + x) * 4;
    const sa = a / 255, da = data[o + 3] / 255, outA = sa + da * (1 - sa);
    if (outA <= 0) return;
    data[o] = Math.round((r * sa + data[o] * da * (1 - sa)) / outA);
    data[o + 1] = Math.round((g * sa + data[o + 1] * da * (1 - sa)) / outA);
    data[o + 2] = Math.round((b * sa + data[o + 2] * da * (1 - sa)) / outA);
    data[o + 3] = Math.round(outA * 255);
  };

  const disc = (ox, oy, rad, col) => {
    const r0 = Math.ceil(rad);
    for (let dy = -r0; dy <= r0; dy++) for (let dx = -r0; dx <= r0; dx++) {
      const d = Math.hypot(dx, dy);
      if (d > rad + 0.8) continue;
      const aa = clamp(rad + 0.8 - d, 0, 1);
      const shade = clamp(1.12 - 0.24 * ((dx + dy) / Math.max(1, rad * 2) + 0.5), 0.78, 1.15);
      setPx(Math.round(ox + dx), Math.round(oy + dy), clamp(col[0] * shade, 0, 255), clamp(col[1] * shade, 0, 255), clamp(col[2] * shade, 0, 255), Math.round(aa * 255));
    }
  };

  const tri = (x1, y1, x2, y2, x3, y3, col) => {
    const minX = Math.max(0, Math.floor(Math.min(x1, x2, x3))), maxX = Math.min(S - 1, Math.ceil(Math.max(x1, x2, x3)));
    const minY = Math.max(0, Math.floor(Math.min(y1, y2, y3))), maxY = Math.min(S - 1, Math.ceil(Math.max(y1, y2, y3)));
    const area = (x2 - x1) * (y3 - y1) - (x3 - x1) * (y2 - y1);
    if (Math.abs(area) < 1) return;
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      const w1 = ((x2 - x) * (y3 - y) - (x3 - x) * (y2 - y)) / area;
      const w2 = ((x3 - x) * (y1 - y) - (x1 - x) * (y3 - y)) / area;
      const w3 = 1 - w1 - w2;
      if (w1 >= 0 && w2 >= 0 && w3 >= 0) setPx(x, y, col[0], col[1], col[2], 255);
    }
  };

  const drawCuteFace = (fy) => {
    disc(cx - R * 0.28, fy, R * 0.085, [36, 28, 48]);
    disc(cx + R * 0.28, fy, R * 0.085, [36, 28, 48]);
    disc(cx - R * 0.31, fy - R * 0.03, R * 0.03, [255, 255, 255]);
    disc(cx + R * 0.25, fy - R * 0.03, R * 0.03, [255, 255, 255]);
    disc(cx - R * 0.44, fy + R * 0.14, R * 0.1, [255, 138, 168]);
    disc(cx + R * 0.44, fy + R * 0.14, R * 0.1, [255, 138, 168]);
    disc(cx, fy + R * 0.1, R * 0.06, [64, 42, 58]);
  };

  if (/cat|kitty|kitten/.test(p)) {
    const fur = /black/.test(p) ? [58, 56, 72] : /orange|ginger|gold/.test(p) ? [246, 164, 76] : c1;
    tri(cx - R * 0.78, cy - R * 0.15, cx - R * 0.58, cy - R * 0.98, cx - R * 0.12, cy - R * 0.52, fur);
    tri(cx + R * 0.78, cy - R * 0.15, cx + R * 0.58, cy - R * 0.98, cx + R * 0.12, cy - R * 0.52, fur);
    disc(cx, cy + R * 0.05, R * 0.82, fur);
    drawCuteFace(cy + R * 0.05);
  } else if (/dog|corgi|puppy|pup/.test(p)) {
    const fur = /corgi/.test(p) ? [238, 158, 76] : c1;
    tri(cx - R * 0.85, cy - R * 0.1, cx - R * 0.72, cy - R * 1.02, cx - R * 0.18, cy - R * 0.48, fur);
    tri(cx + R * 0.85, cy - R * 0.1, cx + R * 0.72, cy - R * 1.02, cx + R * 0.18, cy - R * 0.48, fur);
    disc(cx, cy + R * 0.08, R * 0.82, fur);
    disc(cx, cy + R * 0.22, R * 0.36, [252, 246, 238]);
    drawCuteFace(cy + R * 0.04);
  } else if (/cupcake|cake|muffin|dessert/.test(p)) {
    tri(cx - R * 0.68, cy + R * 0.08, cx + R * 0.68, cy + R * 0.08, cx + R * 0.46, cy + R * 0.92, [218, 154, 96]);
    tri(cx - R * 0.68, cy + R * 0.08, cx + R * 0.46, cy + R * 0.92, cx - R * 0.46, cy + R * 0.92, [206, 142, 84]);
    disc(cx - R * 0.35, cy, R * 0.42, c1);
    disc(cx + R * 0.35, cy, R * 0.42, c1);
    disc(cx, cy - R * 0.22, R * 0.52, c2);
    disc(cx, cy - R * 0.72, R * 0.16, [232, 52, 78]);
  } else if (/heart|love/.test(p)) {
    const hc = /gold/.test(p) ? [246, 188, 58] : /pink|rose/.test(p) ? [255, 96, 146] : [236, 62, 98];
    disc(cx - R * 0.42, cy - R * 0.22, R * 0.52, hc);
    disc(cx + R * 0.42, cy - R * 0.22, R * 0.52, hc);
    tri(cx - R * 0.91, cy - R * 0.04, cx + R * 0.91, cy - R * 0.04, cx, cy + R * 0.96, hc);
  } else if (/flower|sunflower|rose|daisy|bloom/.test(p)) {
    const petals = /sunflower/.test(p) ? 10 : 7;
    const pc = /sunflower/.test(p) ? [252, 198, 44] : c1;
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * Math.PI * 2;
      disc(cx + Math.cos(a) * R * 0.56, cy + Math.sin(a) * R * 0.56, R * 0.42, pc);
    }
    disc(cx, cy, R * 0.38, /sunflower/.test(p) ? [96, 58, 32] : [252, 208, 64]);
    drawCuteFace(cy);
  } else if (/crown|king|queen|royal/.test(p)) {
    const gc = [248, 194, 52];
    tri(cx - R * 0.85, cy + R * 0.55, cx - R * 0.85, cy - R * 0.45, cx - R * 0.2, cy + R * 0.55, gc);
    tri(cx - R * 0.55, cy + R * 0.55, cx, cy - R * 0.68, cx + R * 0.55, cy + R * 0.55, gc);
    tri(cx + R * 0.2, cy + R * 0.55, cx + R * 0.85, cy - R * 0.45, cx + R * 0.85, cy + R * 0.55, gc);
    disc(cx, cy - R * 0.68, R * 0.11, c1);
    disc(cx - R * 0.85, cy - R * 0.45, R * 0.1, c2);
    disc(cx + R * 0.85, cy - R * 0.45, R * 0.1, c2);
  } else {
    // 5-point star / emblem badge with happy expression
    const pts = 5;
    for (let i = 0; i < pts; i++) {
      const a = (i / pts) * Math.PI * 2 - Math.PI / 2;
      const aL = a - Math.PI / pts, aR = a + Math.PI / pts;
      tri(
        cx + Math.cos(a) * R * 1.05, cy + Math.sin(a) * R * 1.05,
        cx + Math.cos(aL) * R * 0.48, cy + Math.sin(aL) * R * 0.48,
        cx + Math.cos(aR) * R * 0.48, cy + Math.sin(aR) * R * 0.48,
        c1,
      );
    }
    disc(cx, cy, R * 0.52, c1);
    drawCuteFace(cy + R * 0.02);
  }

  // Optional party hat modifier!
  if (/hat|party|birthday/.test(p)) {
    tri(cx - R * 0.34, cy - R * 0.62, cx + R * 0.34, cy - R * 0.62, cx, cy - R * 1.24, c2);
    disc(cx, cy - R * 1.24, R * 0.11, [255, 212, 64]);
  }

  // Extrude crisp white die-cut vinyl border around alpha silhouette
  const borderR = Math.max(4, Math.round(S * 0.036));
  const origAlpha = new Uint8Array(S * S);
  for (let i = 0; i < S * S; i++) origAlpha[i] = data[i * 4 + 3];

  // Separable distance transform (Meijster/squared-EDT) for exact circular die-cut rim
  const INF = 1e9, dt1 = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    let dist = INF;
    for (let x = 0; x < S; x++) { dist = origAlpha[y * S + x] > 40 ? 0 : dist + 1; dt1[y * S + x] = dist * dist; }
    dist = INF;
    for (let x = S - 1; x >= 0; x--) { dist = origAlpha[y * S + x] > 40 ? 0 : dist + 1; if (dist * dist < dt1[y * S + x]) dt1[y * S + x] = dist * dist; }
  }
  const out = new Uint8ClampedArray(S * S * 4);
  for (let x = 0; x < S; x++) {
    for (let y = 0; y < S; y++) {
      let best = INF;
      const yMin = Math.max(0, y - borderR - 2), yMax = Math.min(S - 1, y + borderR + 2);
      for (let ny = yMin; ny <= yMax; ny++) {
        const d2 = dt1[ny * S + x] + (ny - y) * (ny - y);
        if (d2 < best) best = d2;
      }
      const d = Math.sqrt(best);
      if (d <= borderR + 1) {
        const rimAlpha = clamp(borderR + 1 - d, 0, 1);
        const o = (y * S + x) * 4;
        const fgA = data[o + 3] / 255;
        const outA = fgA + rimAlpha * (1 - fgA);
        out[o] = Math.round((data[o] * fgA + 255 * rimAlpha * (1 - fgA)) / Math.max(1e-5, outA));
        out[o + 1] = Math.round((data[o + 1] * fgA + 255 * rimAlpha * (1 - fgA)) / Math.max(1e-5, outA));
        out[o + 2] = Math.round((data[o + 2] * fgA + 255 * rimAlpha * (1 - fgA)) / Math.max(1e-5, outA));
        out[o + 3] = Math.round(outA * 255);
      }
    }
  }
  return { width: S, height: S, data: out };
}

export function aiMakeStickerCanvas(size = 512, prompt = 'cute star') {
  const img = aiMakeStickerData(size, prompt);
  const c = makeCanvas(img.width, img.height), g = c.getContext('2d');
  g.putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  // If prompt contains quoted text or badge words not matching known critters, stamp clean bold caption on ribbon
  const words = String(prompt || '').trim();
  if (words && !/cat|kitty|dog|corgi|puppy|cupcake|cake|heart|love|flower|sunflower|rose|crown|star/.test(words.toLowerCase())) {
    const label = words.slice(0, 14).toUpperCase();
    g.save();
    g.font = `800 ${Math.round(size * 0.11)}px Poppins, system-ui, sans-serif`;
    const tw = Math.min(size * 0.82, g.measureText(label).width + size * 0.12);
    const bh = size * 0.18, bx = (size - tw) / 2, by = size * 0.66;
    g.beginPath();
    if (g.roundRect) g.roundRect(bx, by, tw, bh, bh / 2); else g.rect(bx, by, tw, bh);
    // White vinyl halo outside the pill border so it blends seamlessly with the sticker die-cut rim
    g.strokeStyle = '#ffffff';
    g.lineWidth = Math.max(8, size * 0.056);
    g.stroke();
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#2b2250';
    g.lineWidth = Math.max(3, size * 0.014);
    g.fill(); g.stroke();
    g.fillStyle = '#2b2250';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(label, size / 2, by + bh / 2, tw - size * 0.08);
    g.restore();
  }
  return c;
}

// ============================================================================
// 8. INBUILT AI PHOTO COLORIZER (Spatial-Semantic Priors + Luminance-Guided OKLab Propagation)
// ============================================================================
export function aiColorizePhoto(img, { strength = 1 } = {}) {
  const { width: w, height: h, data } = img, n = w * h;
  if (!n) return img;
  const L = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const o = p * 4;
    L[p] = rgbToOklab(data[o], data[o + 1], data[o + 2])[0];
  }

  // Detect portrait/head candidates (for monochrome photos, look for oval mid-luminance regions in upper-central frame)
  const rawChromaA = new Uint8ClampedArray(n), rawChromaB = new Uint8ClampedArray(n);
  const toByte = (v) => clamp(Math.round((v + 0.2) * (255 / 0.4)), 0, 255);
  const fromByte = (b) => (b / 255) * 0.4 - 0.2;

  for (let y = 0; y < h; y++) {
    const ny = y / Math.max(1, h - 1);
    for (let x = 0; x < w; x++) {
      const nx = x / Math.max(1, w - 1);
      const p = y * w + x, l = L[p];

      // Local 3x3 texture roughness
      const lxm = L[y * w + Math.max(0, x - 1)], lxp = L[y * w + Math.min(w - 1, x + 1)];
      const lym = L[Math.max(0, y - 1) * w + x], lyp = L[Math.min(h - 1, y + 1) * w + x];
      const tex = Math.abs(l - lxm) + Math.abs(l - lxp) + Math.abs(l - lym) + Math.abs(l - lyp);

      // Semantic prior weights:
      // 1. Sky / upper atmosphere: upper 48%, bright-to-mid luminance, smooth low texture -> cool azure (-a, -b)
      const skyW = clamp((0.52 - ny) * 2.2, 0, 1) * clamp((l - 0.52) * 3.0, 0, 1) * clamp(1 - tex * 9, 0, 1);
      // 2. Botanical / foliage / ground texture: lower-mid frame, mid luminance, rich high-frequency texture -> natural green (-a, +b)
      const vegW = clamp((ny - 0.28) * 1.8, 0, 1) * clamp(1 - Math.abs(l - 0.46) * 3.2, 0, 1) * clamp(tex * 7.5 - 0.12, 0, 1);
      // 3. Central portrait / warm subject prior: smooth midtones near center -> warm lifelike tone (+a, +b)
      const radial = Math.hypot(nx - 0.5, (ny - 0.44) * 1.15);
      const subjW = clamp(1 - radial * 2.1, 0, 1) * clamp(1 - Math.abs(l - 0.64) * 3.2, 0, 1) * clamp(1 - tex * 6, 0, 1);

      // Base Planckian daylight curve (cool deep shadows, warm sunlit mid-highlights, neutral speculars)
      const shadowCool = clamp((0.38 - l) * 2.2, 0, 1);
      const sunWarm = Math.sin(clamp(l, 0.1, 0.95) * Math.PI) * 0.65;

      let ca = sunWarm * 0.014 - shadowCool * 0.01;
      let cb = sunWarm * 0.036 - shadowCool * 0.028;

      ca = ca * (1 - skyW) + (-0.018) * skyW;
      cb = cb * (1 - skyW) + (-0.068) * skyW;

      ca = ca * (1 - vegW * 0.75) + (-0.042) * (vegW * 0.75);
      cb = cb * (1 - vegW * 0.75) + 0.052 * (vegW * 0.75);

      ca = ca * (1 - subjW * 0.8) + 0.034 * (subjW * 0.8);
      cb = cb * (1 - subjW * 0.8) + 0.048 * (subjW * 0.8);

      // Taper chroma near pure black & pure white so highlights/blacks never clip weirdly
      const gamutGuard = Math.sin(clamp(l, 0.02, 0.98) * Math.PI);
      rawChromaA[p] = toByte(ca * gamutGuard * strength);
      rawChromaB[p] = toByte(cb * gamutGuard * strength);
    }
  }

  // Edge-aware luminance-guided chrominance propagation so colors snap crisply to real boundaries!
  const rad = Math.max(4, Math.round(Math.max(w, h) / 48));
  const guiA = guidedFilterAlpha(img, rawChromaA, { radius: rad, eps: 0.004 });
  const guiB = guidedFilterAlpha(img, rawChromaB, { radius: rad, eps: 0.004 });

  for (let p = 0; p < n; p++) {
    const o = p * 4;
    if (data[o + 3] === 0) continue;
    const [r, g, b] = oklabToRgb(L[p], fromByte(guiA[p]), fromByte(guiB[p]));
    data[o] = r; data[o + 1] = g; data[o + 2] = b;
  }
  return img;
}

// ============================================================================
// 9. INBUILT AI OLD PHOTO RESTORE (Automatic Scratch/Dust Detection + Inpaint + Cast Neutralizer)
// ============================================================================
export function aiRestoreOldPhoto(img) {
  const { width: w, height: h, data } = img, n = w * h;
  if (w < 8 || h < 8) return img;

  // 1. Detect narrow high-contrast dust specks & scan scratches using 5x5 smooth reference comparison
  const smooth = new Uint8ClampedArray(data);
  blurRGBA(smooth, w, h, 2, 2);
  const defect = new Uint8Array(n);
  let defectCount = 0;

  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const p = y * w + x, o = p * 4;
      if (data[o + 3] < 128) continue;
      if (data[(p - 2) * 4 + 3] < 128 || data[(p + 2) * 4 + 3] < 128 || data[(p - w * 2) * 4 + 3] < 128 || data[(p + w * 2) * 4 + 3] < 128) continue;
      const lum = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
      const sLum = 0.299 * smooth[o] + 0.587 * smooth[o + 1] + 0.114 * smooth[o + 2];
      const diff = Math.abs(lum - sLum);
      if (diff < 34) continue;
      // Check that the outlier is narrow along X or Y (a thin scratch or dust speck, not a broad object edge)
      const lx0 = 0.299 * data[(p - 2) * 4] + 0.587 * data[(p - 2) * 4 + 1] + 0.114 * data[(p - 2) * 4 + 2];
      const lx1 = 0.299 * data[(p + 2) * 4] + 0.587 * data[(p + 2) * 4 + 1] + 0.114 * data[(p + 2) * 4 + 2];
      const ly0 = 0.299 * data[(p - w * 2) * 4] + 0.587 * data[(p - w * 2) * 4 + 1] + 0.114 * data[(p - w * 2) * 4 + 2];
      const ly1 = 0.299 * data[(p + w * 2) * 4] + 0.587 * data[(p + w * 2) * 4 + 1] + 0.114 * data[(p + w * 2) * 4 + 2];
      const thinX = Math.abs(lum - lx0) > 28 && Math.abs(lum - lx1) > 28 && Math.abs(lx0 - lx1) < 26;
      const thinY = Math.abs(lum - ly0) > 28 && Math.abs(lum - ly1) > 28 && Math.abs(ly0 - ly1) < 26;
      if (thinX || thinY) { defect[p] = 1; defectCount++; }
    }
  }

  if (defectCount > 0 && defectCount < n * 0.18) {
    inpaint(img, defect, { mode: 'smooth' });
  }

  // 2. Recover faded black/white point & gently neutralize aged yellow/sepia cast
  const histR = new Uint32Array(256), histG = new Uint32Array(256), histB = new Uint32Array(256);
  let valid = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    histR[data[i]]++; histG[data[i + 1]]++; histB[data[i + 2]]++; valid++;
  }
  if (valid > 32) {
    const pct = (hist, q) => {
      const target = valid * q; let s = 0;
      for (let i = 0; i < 256; i++) { s += hist[i]; if (s >= target) return i; }
      return 255;
    };
    const rLo = pct(histR, 0.01), rHi = Math.max(rLo + 40, pct(histR, 0.99));
    const gLo = pct(histG, 0.01), gHi = Math.max(gLo + 40, pct(histG, 0.99));
    const bLo = pct(histB, 0.01), bHi = Math.max(bLo + 40, pct(histB, 0.99));
    // Blend 65% per-channel auto-levels (removes yellow paper fade) + 35% luminance-locked stretch
    const lLo = (rLo + gLo + bLo) / 3, lHi = (rHi + gHi + bHi) / 3;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      const nr = ((data[i] - rLo) * 255) / (rHi - rLo);
      const ng = ((data[i + 1] - gLo) * 255) / (gHi - gLo);
      const nb = ((data[i + 2] - bLo) * 255) / (bHi - bLo);
      const lr = ((data[i] - lLo) * 255) / (lHi - lLo);
      const lg = ((data[i + 1] - lLo) * 255) / (lHi - lLo);
      const lb = ((data[i + 2] - lLo) * 255) / (lHi - lLo);
      data[i] = clamp(Math.round(nr * 0.62 + lr * 0.38), 0, 255);
      data[i + 1] = clamp(Math.round(ng * 0.62 + lg * 0.38), 0, 255);
      data[i + 2] = clamp(Math.round(nb * 0.62 + lb * 0.38), 0, 255);
    }
  }
  return img;
}

// ============================================================================
// 10. INBUILT AI PORTRAIT RETOUCH (Skin-Selective Frequency Separation)
// ============================================================================
export function aiPortraitRetouch(img, { amount = 65 } = {}) {
  const { width: w, height: h, data } = img;
  if (w < 16 || h < 16) return img;
  const k = clamp(amount / 100, 0, 1);
  const radLow = Math.max(3, Math.round(Math.min(w, h) / 75));
  const radFine = Math.max(1, Math.round(radLow * 0.32));
  const low = new Uint8ClampedArray(data), fine = new Uint8ClampedArray(data);
  blurRGBA(low, w, h, radLow, 2);
  blurRGBA(fine, w, h, radFine, 1);

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 64) continue;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const yv = 0.299 * r + 0.587 * g + 0.114 * b;
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    if (yv > 28 && yv < 246 && cr >= 130 && cr <= 180 && cb >= 74 && cb <= 134 && r > b) {
      // Frequency separation: replace blotchy mid-band (`fine - low`) while keeping fine pore texture (`orig - fine`)!
      for (let c = 0; c < 3; c++) {
        const pore = data[i + c] - fine[i + c];
        const smoothBase = low[i + c] + pore * 0.85;
        data[i + c] = clamp(Math.round(data[i + c] * (1 - k * 0.72) + smoothBase * (k * 0.72)), 0, 255);
      }
    }
  }
  return img;
}

// ============================================================================
// 11. INBUILT AI WISH WRITER (Context-Weaving Multilingual NLG Engine)
// ============================================================================
const NLG_PACKS = {
  en: {
    greet: {
      warm: ['Happy Birthday, {name}!', 'Wishing the happiest birthday to {name}!', 'To wonderful {name} on your birthday —', 'Warmest birthday wishes, {name}!'],
      funny: ['Happy level-up day, {name}!', 'Another year wiser (allegedly), {name}!', 'Sound the party alarms for {name}!', 'Happy Birthday, {name} — cake first, adulting never!'],
      heartfelt: ['Dearest {name}, happy birthday.', 'Celebrating you with a full heart today, {name}.', 'Happy Birthday to someone truly irreplaceable, {name}.', 'To {name}, who makes life brighter every single day:'],
      short: ['Happy Birthday, {name}!', 'Cheers to you, {name}!', 'HBD, {name}!', 'Your day, {name}!'],
      formal: ['Warmest wishes on your birthday, {name}.', 'Wishing you a joyful birthday, {name}.', 'Many happy returns of the day, {name}.', 'Congratulations on your birthday, {name}.'],
    },
    relLead: {
      friend: ['Having a friend like you turns ordinary days into stories worth keeping.', 'Thank you for every laugh, late-night chat, and steadfast moment of friendship.'],
      best_friend: ['Life is infinitely better with my best friend by my side.', 'Nobody gets me the way you do — thank you for being my constant person.'],
      partner: ['Every chapter with you is my favourite one yet.', 'Loving you and sharing this life with you is the greatest gift I know.'],
      mom: ['Your warmth, strength, and endless kindness hold our whole world together.', 'Thank you for every hug, wise word, and quiet sacrifice that shaped who I am.'],
      dad: ['Thank you for your steady guidance, generous heart, and timeless humour.', 'Looking up to you has always shown me what strength and kindness look like.'],
      sister: ['Growing up and walking through life with a sister like you is pure luck.', 'Part built-in confidante, part partner-in- mischief — I am so grateful you are my sister.'],
      brother: ['Through every season, I am proud and grateful to call you my brother.', 'From childhood adventures to everything ahead, having you as my brother means the world.'],
      child: ['Watching you grow into the remarkable person you are fills me with pride.', 'Keep dreaming boldly and shining in your own unmistakable way.'],
      colleague: ['Your creativity, calm energy, and generosity make every project better.', 'Working alongside you is a genuine pleasure every single week.'],
      default: ['Your kindness and spirit leave every room brighter than you found it.', 'May this new chapter greet you with open doors, peace, and genuine delight.'],
    },
    close: {
      warm: 'With lots of love,',
      funny: 'Save me the biggest slice,',
      heartfelt: 'With all my gratitude and love,',
      short: 'Cheers,',
      formal: 'With warm regards,',
    },
  },
  es: {
    greet: ['¡Feliz cumpleaños, {name}!', '¡Muchísimas felicidades, {name}!', 'Para {name} en tu gran día:'],
    lead: ['Que este nuevo año de vida te regale salud, alegría sincera y sueños cumplidos.', 'Celebrar tu vida es celebrar la luz y el cariño que compartes con todos.', 'Que cada día del año que comienza esté lleno de motivos para sonreír.'],
    mem: 'Todavía sonrío cada vez que recuerdo {memory}.',
    love: 'Que hoy abunden las cosas que más disfrutas, especialmente {loves}.',
    age: '¡Qué maravilla celebrar tus {age} años con tanta energía!',
    close: 'Con todo mi cariño,',
  },
  fr: {
    greet: ['Joyeux anniversaire, {name} !', 'Très bel anniversaire à toi, {name} !', 'Pour {name}, en cette belle journée :'],
    lead: ['Que cette nouvelle année t’apporte douceur, inspiration et mille bonheurs partagés.', 'Merci pour ta présence lumineuse et tous les beaux instants que tu sèmes autour de toi.', 'Je te souhaite une journée aussi rayonnante et généreuse que toi.'],
    mem: 'Je garde un souvenir précieux de {memory}.',
    love: 'Que ta journée soit remplie de tout ce que tu aimes, surtout {loves}.',
    age: 'Quel bonheur de fêter tes {age} ans aujourd’hui !',
    close: 'Avec toute mon affection,',
  },
  de: {
    greet: ['Alles Gute zum Geburtstag, {name}!', 'Herzlichen Glückwunsch, {name}!', 'Für {name} zu deinem Ehrentag:'],
    lead: ['Möge dein neues Lebensjahr voller Gesundheit, Leichtigkeit und wunderbarer Überraschungen sein.', 'Danke für deine Herzlichkeit und die vielen schönen Momente, die wir teilen.', 'Ich wünsche dir heute einen Tag voller Lachen, Wärme und guter Energie.'],
    mem: 'Ich denke immer noch so gern an {memory} zurück.',
    love: 'Hoffentlich ist dein Tag voll mit allem, was du liebst — besonders {loves}.',
    age: 'Auf wunderbare {age} Jahre und alles Schöne, das vor dir liegt!',
    close: 'Alles Liebe,',
  },
  pt: {
    greet: ['Feliz aniversário, {name}!', 'Muitas felicidades, {name}!', 'Para {name}, neste dia especial:'],
    lead: ['Que este novo ciclo traga saúde, paz, boas risadas e conquistas inesquecíveis.', 'Celebrar você é agradecer pela alegria genuína que você espalha por onde passa.', 'Desejo que cada dia deste novo ano seja iluminado e cheio de afeto.'],
    mem: 'Sempre sorrio ao lembrar de {memory}.',
    love: 'Que o dia de hoje tenha tudo o que você mais ama, principalmente {loves}.',
    age: 'Que alegria brindar aos seus {age} anos!',
    close: 'Com muito carinho,',
  },
  it: {
    greet: ['Buon compleanno, {name}!', 'Tantissimi auguri, {name}!', 'Per {name}, nel tuo giorno speciale:'],
    lead: ['Che questo nuovo anno ti porti serenità, entusiasmo e sogni che prendono forma.', 'Grazie per il calore e il sorriso autentico che regali a chi ti sta accanto.', 'Ti auguro una giornata luminosa, dolce e piena di meraviglia.'],
    mem: 'Porto sempre nel cuore il ricordo di {memory}.',
    love: 'Che oggi non manchi nulla di ciò che ami, soprattutto {loves}.',
    age: 'Felicissimi di festeggiare i tuoi splendidi {age} anni!',
    close: 'Con affetto,',
  },
  hi: {
    greet: ['जन्मदिन की हार्दिक शुभकामनाएँ, {name}!', 'जन्मदिन मुबारक हो, {name}!', 'प्यारे {name}, आपके खास दिन पर:'],
    lead: ['आने वाला हर दिन आपके जीवन में उत्तम स्वास्थ्य, सुकून और नई खुशियाँ लेकर आए।', 'आपकी मुस्कान और अपनापन हर पल को खास बना देते हैं।', 'ईश्वर करे यह नया वर्ष आपके सभी सपनों को नई उड़ान दे।'],
    mem: '{memory} की याद आज भी चेहरे पर मुस्कान ले आती है।',
    love: 'आज का दिन आपकी पसंदीदा चीज़ों, खासकर {loves}, से भरा रहे।',
    age: '{age}वें जन्मदिन के इस खास पड़ाव की ढेर सारी बधाई!',
    close: 'ढेर सारे स्नेह सहित,',
  },
};

export function aiWriteWishes({
  recipient = '', relationship = 'friend', tone = 'warm', language = 'en',
  length = 'medium', age = '', memory = '', loves = '', from = '', seed = 1,
} = {}) {
  const rnd = mulberry32(hashPrompt(`${recipient}|${relationship}|${tone}|${language}|${length}|${age}|${memory}|${loves}|${seed}`));
  const cleanName = String(recipient || '').trim();
  const cleanAge = /^\d{1,3}$/.test(String(age || '').trim()) ? String(Number(age)) : '';
  const cleanMem = String(memory || '').trim();
  const cleanLoves = String(loves || '').trim();
  const cleanFrom = String(from || '').trim();

  const fmtGreet = (tpl) => (cleanName ? tpl.replace('{name}', cleanName) : tpl.replace(/,?\s*\{name\}/g, '').replace(/\s+!/g, '!').trim());

  if (language !== 'en' && NLG_PACKS[language]) {
    const P = NLG_PACKS[language];
    return Array.from({ length: 4 }, (_, i) => {
      const greet = fmtGreet(P.greet[(i + Math.floor(rnd() * P.greet.length)) % P.greet.length]);
      const parts = [P.lead[i % P.lead.length]];
      if (cleanAge && length !== 'short') parts.push(P.age.replace('{age}', cleanAge));
      if (cleanMem && length === 'long') parts.push(P.mem.replace('{memory}', cleanMem));
      if (cleanLoves && length !== 'short') parts.push(P.love.replace('{loves}', cleanLoves));
      return { greeting: greet, body: parts.join(' '), closing: P.close, from: cleanFrom };
    });
  }

  const E = NLG_PACKS.en;
  const gBank = E.greet[tone] || E.greet.warm;
  const rBank = E.relLead[relationship] || E.relLead.default;
  const toneWishes = {
    warm: [
      'May the year ahead unfold with calm mornings, big laughs, and dreams coming within reach.',
      'Here is to sunny adventures, cosy evenings, and feeling deeply celebrated today.',
      'Wishing you fresh inspiration, vibrant health, and moments that make you pause and smile.',
      'May every week of this new year surprise you with something genuinely good.',
    ],
    funny: [
      'May your Wi-Fi stay fast, your cake slice be massive, and nobody sing off-key for too long.',
      'Scientists confirm calories do not exist on birthdays — celebrate accordingly!',
      'You are not getting older, you are increasing in vintage collector value.',
      'Here is to zero responsibilities today and maximum frosting-to-sponge ratio.',
    ],
    heartfelt: [
      'May you feel wrapped in the exact same warmth and generosity you give so freely to others.',
      'Thank you for being a steady light; may this year reward your heart in every quiet and joyful way.',
      'Every year you grow into someone even more inspiring — never forget how deeply appreciated you are.',
      'May peace, deep laughter, and love follow you into every single room this year.',
    ],
    short: [
      'Wishing you sunshine, cake, and your happiest year yet!',
      'May today bring nonstop smiles and everything you love.',
      'Big joy, bright moments, and the best year ahead!',
      'Celebrating you today and wishing you magic all year.',
    ],
    formal: [
      'Wishing you continued success, good health, and fulfilment throughout the coming year.',
      'May the year ahead bring rewarding milestones and memorable moments with those dearest to you.',
      'Sending sincere good wishes for a joyful celebration and a prosperous year ahead.',
      'May your birthday mark the start of an inspiring and deeply rewarding chapter.',
    ],
  }[tone] || [];

  return Array.from({ length: 4 }, (_, i) => {
    const greet = fmtGreet(gBank[i % gBank.length]);
    const parts = [];
    if (length === 'short') {
      parts.push(toneWishes[i % toneWishes.length]);
      if (cleanAge) parts.push(`Cheers to ${cleanAge}!`);
    } else {
      parts.push(rBank[i % rBank.length]);
      if (cleanAge) {
        parts.push(tone === 'funny'
          ? `Level ${cleanAge} unlocked — and honestly you make it look effortless.`
          : `Stepping into ${cleanAge} looks wonderful on you.`);
      }
      if (cleanMem && (length === 'long' || i % 2 === 0)) {
        parts.push(`Thinking about ${cleanMem} still brings an instant smile.`);
      }
      parts.push(toneWishes[(i + Math.floor(rnd() * 2)) % toneWishes.length]);
      if (cleanLoves && (length === 'long' || i % 2 === 1)) {
        parts.push(`May today be brimming with ${cleanLoves} and zero rush.`);
      }
    }
    return {
      greeting: greet,
      body: parts.join(' '),
      closing: E.close[tone] || E.close.warm,
      from: cleanFrom,
    };
  });
}

export { decontaminateEdge };
