// 100% on-device computer vision & perceptual smart tools (no network, no API keys, pure RGBA maths so it runs in browser & Node tests):
// - Saliency & focal-point detection (smart auto-crop for collages and social sizes)
// - Automatic foreground subject cutout (border OKLab clustering + saliency guard + Guided Filter alpha)
// - Cross-browser face candidate finder & text/plate privacy region detector
// - Reference photo perceptual OKLab colour-grade transfer
// - Monocular depth-cue estimation for realistic depth bokeh
import { clamp, rgbToOklab, oklabToRgb, blurRGBA } from './imaging.js';
import { guidedFilterAlpha } from './cutout.js';
import { coverCrop } from './doc.js';

// Compute normalized [0..1] saliency map combining border-background OKLab contrast, global uniqueness, Sobel edges, and mild centre prior.
export function computeSaliencyMap(img) {
  const { width: w, height: h, data } = img, n = w * h;
  if (!n) return new Float32Array(0);
  const L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
  let mL = 0, mA = 0, mB = 0, bL = 0, bA = 0, bB = 0, bCnt = 0;
  const bw = Math.max(1, Math.round(w * 0.07)), bh = Math.max(1, Math.round(h * 0.07));
  for (let y = 0; y < h; y++) {
    const onY = y < bh || y >= h - bh;
    for (let x = 0; x < w; x++) {
      const p = y * w + x, o = p * 4;
      const [l, a, b] = rgbToOklab(data[o], data[o + 1], data[o + 2]);
      L[p] = l; A[p] = a; B[p] = b;
      mL += l; mA += a; mB += b;
      if (onY || x < bw || x >= w - bw) { bL += l; bA += a; bB += b; bCnt++; }
    }
  }
  mL /= n; mA /= n; mB /= n;
  if (bCnt > 0) { bL /= bCnt; bA /= bCnt; bB /= bCnt; } else { bL = mL; bA = mA; bB = mB; }

  const sal = new Float32Array(n);
  let maxS = 1e-6;
  for (let y = 0; y < h; y++) {
    const ny = (y + 0.5) / h - 0.5;
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (data[p * 4 + 3] < 32) { sal[p] = 0; continue; }
      const nx = (x + 0.5) / w - 0.5;
      const dBorder = Math.hypot(L[p] - bL, (A[p] - bA) * 1.6, (B[p] - bB) * 1.6);
      const dGlobal = Math.hypot(L[p] - mL, (A[p] - mA) * 1.4, (B[p] - mB) * 1.4);
      // Local gradient cue
      const lxp = L[y * w + Math.min(w - 1, x + 1)], lxm = L[y * w + Math.max(0, x - 1)];
      const lyp = L[Math.min(h - 1, y + 1) * w + x], lym = L[Math.max(0, y - 1) * w + x];
      const grad = Math.hypot(lxp - lxm, lyp - lym);
      const center = Math.exp(-(nx * nx + ny * ny) * 2.2);
      const s = (dBorder * 0.62 + dGlobal * 0.25 + grad * 0.35) * (0.45 + 0.55 * center);
      sal[p] = s;
      if (s > maxS) maxS = s;
    }
  }
  for (let i = 0; i < n; i++) sal[i] = clamp(sal[i] / maxS, 0, 1);
  return sal;
}

// On-device automatic subject cutout: models border colours in OKLab, floods connected background while protecting salient interior,
// closes small subject pinholes, and snaps edges to real image contours with Guided Filter.
export function autoCutoutOnDevice(img, { sensitivity = 50 } = {}) {
  const { width: w, height: h, data } = img, n = w * h;
  if (!n) return new Uint8ClampedArray(0);
  const lab = new Float32Array(n * 3);
  for (let p = 0; p < n; p++) {
    const o = p * 4, [l, a, b] = rgbToOklab(data[o], data[o + 1], data[o + 2]);
    lab[p * 3] = l; lab[p * 3 + 1] = a; lab[p * 3 + 2] = b;
  }

  // Collect border samples and cluster into 4 background prototypes
  const border = [];
  const step = Math.max(1, Math.floor(Math.min(w, h) / 60));
  const m = Math.max(1, Math.round(Math.min(w, h) * 0.05));
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
    if (x < m || x >= w - m || y < m || y >= h - m) border.push(y * w + x);
  }
  const k = Math.min(4, Math.max(1, border.length));
  const cents = Array.from({ length: k }, (_, i) => {
    const p = border[Math.floor((i * border.length) / k)];
    return [lab[p * 3], lab[p * 3 + 1], lab[p * 3 + 2]];
  });
  for (let it = 0; it < 6; it++) {
    const acc = cents.map(() => [0, 0, 0, 0]);
    for (const p of border) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < k; c++) {
        const d = (lab[p * 3] - cents[c][0]) ** 2 + (lab[p * 3 + 1] - cents[c][1]) ** 2 + (lab[p * 3 + 2] - cents[c][2]) ** 2;
        if (d < bd) { bd = d; best = c; }
      }
      acc[best][0] += lab[p * 3]; acc[best][1] += lab[p * 3 + 1]; acc[best][2] += lab[p * 3 + 2]; acc[best][3]++;
    }
    for (let c = 0; c < k; c++) if (acc[c][3] > 0) { cents[c][0] = acc[c][0] / acc[c][3]; cents[c][1] = acc[c][1] / acc[c][3]; cents[c][2] = acc[c][2] / acc[c][3]; }
  }

  const sal = computeSaliencyMap(img);
  const thr = (0.09 + (sensitivity / 100) * 0.16) ** 2;
  const isBgLike = (p) => {
    if (data[p * 4 + 3] < 16) return true;
    let bd = Infinity;
    for (let c = 0; c < k; c++) {
      const dl = lab[p * 3] - cents[c][0], da = (lab[p * 3 + 1] - cents[c][1]) * 1.45, db = (lab[p * 3 + 2] - cents[c][2]) * 1.45;
      const d = dl * dl + da * da + db * db;
      if (d < bd) bd = d;
    }
    // High-saliency central subject pixels resist background flood
    const guard = sal[p] > 0.62 ? 0.42 : sal[p] > 0.42 ? 0.72 : 1;
    return bd <= thr * guard;
  };

  // Flood-fill background starting from all 4 image edges
  const bg = new Uint8Array(n), stack = new Int32Array(n);
  let top = 0;
  const push = (p) => { if (!bg[p] && isBgLike(p)) { bg[p] = 1; stack[top++] = p; } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 1; y < h - 1; y++) { push(y * w); push(y * w + (w - 1)); }
  while (top > 0) {
    const p = stack[--top], x = p % w, y = (p / w) | 0;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (y > 0) push(p - w);
    if (y < h - 1) push(p + w);
  }

  // Convert to coarse alpha and close 1px pinholes inside foreground
  const coarse = new Uint8ClampedArray(n);
  for (let p = 0; p < n; p++) coarse[p] = bg[p] ? 0 : 255;
  const closed = coarse.slice();
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x;
    const sum = (coarse[p - 1] > 0) + (coarse[p + 1] > 0) + (coarse[p - w] > 0) + (coarse[p + w] > 0);
    if (!coarse[p] && sum >= 3) closed[p] = 255;
    else if (coarse[p] && sum <= 1) closed[p] = 0;
  }

  return guidedFilterAlpha(img, closed, { radius: Math.max(2, Math.round(Math.max(w, h) / 220)), eps: 0.008 });
}

// Connected-components helper on a binary grid `mask` (gw × gh).
function connectedBoxes(mask, gw, gh, minCells = 2) {
  const seen = new Uint8Array(gw * gh), stack = new Int32Array(gw * gh), boxes = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || seen[i]) continue;
    let top = 0, x0 = gw, y0 = gh, x1 = -1, y1 = -1, area = 0;
    seen[i] = 1; stack[top++] = i;
    while (top > 0) {
      const p = stack[--top], x = p % gw, y = (p / gw) | 0;
      area++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1], [x - 1, y - 1], [x + 1, y - 1], [x - 1, y + 1], [x + 1, y + 1]]) {
        if (nx >= 0 && nx < gw && ny >= 0 && ny < gh) {
          const q = ny * gw + nx;
          if (mask[q] && !seen[q]) { seen[q] = 1; stack[top++] = q; }
        }
      }
    }
    if (area >= minCells) boxes.push({ x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1, area });
  }
  return boxes;
}

// Cross-browser on-device face candidate finder (works without window.FaceDetector):
// Uses skin-chrominance clustering (YCbCr + RGB ratios across diverse skin tones) validated by internal eye/brow detail variance & oval aspect ratio.
export function detectFacesOnDevice(img) {
  const { width: w, height: h, data } = img;
  if (w < 24 || h < 24) return [];
  const cell = Math.max(2, Math.round(Math.max(w, h) / 96));
  const gw = Math.max(4, Math.floor(w / cell)), gh = Math.max(4, Math.floor(h / cell));
  const skin = new Uint8Array(gw * gh), lum = new Float32Array(gw * gh);

  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      let sr = 0, sg = 0, sb = 0, cnt = 0;
      const px0 = gx * cell, py0 = gy * cell;
      for (let dy = 0; dy < cell; dy += Math.max(1, cell >> 1)) {
        for (let dx = 0; dx < cell; dx += Math.max(1, cell >> 1)) {
          const o = ((py0 + dy) * w + (px0 + dx)) * 4;
          if (data[o + 3] < 128) continue;
          sr += data[o]; sg += data[o + 1]; sb += data[o + 2]; cnt++;
        }
      }
      if (!cnt) continue;
      const r = sr / cnt, g = sg / cnt, b = sb / cnt;
      const yv = 0.299 * r + 0.587 * g + 0.114 * b;
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      lum[gy * gw + gx] = yv;
      // Inclusive YCbCr + warm R>B skin envelope covering light, medium, olive, and deep skin tones
      if (yv > 28 && yv < 245 && cr >= 131 && cr <= 178 && cb >= 75 && cb <= 132 && r > b * 1.05 && r >= g * 0.92) {
        skin[gy * gw + gx] = 1;
      }
    }
  }

  const raw = connectedBoxes(skin, gw, gh, 6);
  const out = [];
  for (const b of raw) {
    const ar = b.w / b.h, fill = b.area / (b.w * b.h);
    if (ar < 0.48 || ar > 1.55 || fill < 0.38) continue;
    if (b.w * cell < Math.min(w, h) * 0.05 || b.w * cell > w * 0.85 || b.h * cell > h * 0.85) continue;
    // Check internal luminance contrast in the upper half (eyes/brows/hairline vs cheeks) so flat beige walls are ignored
    let minL = 255, maxL = 0;
    const uy1 = b.y0 + Math.max(1, Math.ceil(b.h * 0.65));
    for (let yy = b.y0; yy < uy1; yy++) for (let xx = b.x0; xx < b.x0 + b.w; xx++) {
      const v = lum[yy * gw + xx];
      if (v < minL) minL = v;
      if (v > maxL) maxL = v;
    }
    if (maxL - minL < 14) continue;
    // Cap tall neck/torso extensions to head aspect (~1.22)
    const fh = Math.min(b.h, Math.round(b.w * 1.28));
    out.push({ x: b.x0 * cell, y: b.y0 * cell, width: b.w * cell, height: fh * cell });
  }
  return out.slice(0, 24);
}

// On-device detector for high-contrast text lines, number plates, badges, and QR/barcodes (horizontal stroke-density clustering).
export function detectSensitiveRegions(img) {
  const { width: w, height: h, data } = img;
  if (w < 32 || h < 24) return [];
  const cell = Math.max(3, Math.round(Math.max(w, h) / 110));
  const gw = Math.max(4, Math.floor(w / cell)), gh = Math.max(4, Math.floor(h / cell));
  const stroke = new Float32Array(gw * gh);

  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      let diff = 0, cnt = 0;
      const px0 = gx * cell, py0 = gy * cell;
      for (let dy = 0; dy < cell; dy++) {
        const row = (py0 + dy) * w;
        for (let dx = 1; dx < cell; dx++) {
          const i1 = (row + px0 + dx) * 4, i0 = i1 - 4;
          const l1 = 0.299 * data[i1] + 0.587 * data[i1 + 1] + 0.114 * data[i1 + 2];
          const l0 = 0.299 * data[i0] + 0.587 * data[i0 + 1] + 0.114 * data[i0 + 2];
          if (Math.abs(l1 - l0) > 28) diff++;
          cnt++;
        }
      }
      stroke[gy * gw + gx] = cnt ? diff / cnt : 0;
    }
  }

  // Horizontal morphological closing so letters merge into word / plate strips
  const bin = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const s = stroke[gy * gw + gx];
    const nb = (gx > 0 ? stroke[gy * gw + gx - 1] : 0) + (gx < gw - 1 ? stroke[gy * gw + gx + 1] : 0);
    if (s > 0.24 || (s > 0.12 && nb > 0.42)) bin[gy * gw + gx] = 1;
  }

  return connectedBoxes(bin, gw, gh, 3)
    .filter((b) => {
      const ar = b.w / b.h;
      const pw = b.w * cell, ph = b.h * cell;
      return ar >= 1.5 && pw >= w * 0.05 && pw <= w * 0.9 && ph >= 8 && ph <= h * 0.35;
    })
    .map((b) => ({ x: b.x0 * cell, y: b.y0 * cell, width: b.w * cell, height: b.h * cell }))
    .slice(0, 24);
}

// Find normalized [0..1, 0..1] subject focal point combining saliency + detected face centres.
export function findFocalPoint(img) {
  const { width: w, height: h } = img;
  if (!w || !h) return { x: 0.5, y: 0.5 };
  const faces = detectFacesOnDevice(img);
  if (faces.length) {
    let sx = 0, sy = 0, sw = 0;
    for (const f of faces) {
      const area = f.width * f.height;
      sx += ((f.x + f.width * 0.5) / w) * area;
      sy += ((f.y + f.height * 0.45) / h) * area;
      sw += area;
    }
    if (sw > 0) return { x: clamp(sx / sw, 0.1, 0.9), y: clamp(sy / sw, 0.1, 0.9) };
  }
  const sal = computeSaliencyMap(img);
  let sx = 0, sy = 0, sw = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = sal[y * w + x];
    if (v < 0.35) continue;
    const wt = v * v;
    sx += ((x + 0.5) / w) * wt;
    sy += ((y + 0.5) / h) * wt;
    sw += wt;
  }
  return sw > 1e-5 ? { x: clamp(sx / sw, 0.1, 0.9), y: clamp(sy / sw, 0.1, 0.9) } : { x: 0.5, y: 0.5 };
}

// Saliency-centred cover crop (normalised { x, y, w, h }) that frames subjects/faces instead of blind centre-cropping.
export function smartCoverCrop(sampleImg, sw, sh, bw, bh) {
  const base = coverCrop(sw, sh, bw, bh);
  if (!sampleImg || (base.w >= 0.999 && base.h >= 0.999)) return base;
  const fp = findFocalPoint(sampleImg);
  return {
    x: clamp(fp.x - base.w / 2, 0, 1 - base.w),
    y: clamp(fp.y - base.h / 2, 0, 1 - base.h),
    w: base.w,
    h: base.h,
  };
}

function oklabStats(img) {
  const { data } = img;
  let n = 0, mL = 0, mA = 0, mB = 0, vL = 0, vA = 0, vB = 0;
  const step = Math.max(4, Math.floor(data.length / (4 * 16000)) * 4);
  for (let i = 0; i < data.length; i += step) {
    if (data[i + 3] < 128) continue;
    const [l, a, b] = rgbToOklab(data[i], data[i + 1], data[i + 2]);
    n++;
    const dL = l - mL, dA = a - mA, dB = b - mB;
    mL += dL / n; mA += dA / n; mB += dB / n;
    vL += dL * (l - mL); vA += dA * (a - mA); vB += dB * (b - mB);
  }
  if (n < 2) return { mL: 0.5, mA: 0, mB: 0, sL: 0.15, sA: 0.05, sB: 0.05 };
  return {
    mL, mA, mB,
    sL: Math.max(0.02, Math.sqrt(vL / n)),
    sA: Math.max(0.008, Math.sqrt(vA / n)),
    sB: Math.max(0.008, Math.sqrt(vB / n)),
  };
}

// Reinhard perceptual OKLab colour-grade transfer from `refImg` onto `targetImg` (mutates targetImg).
export function transferColorGrade(targetImg, refImg, { strength = 0.85, preserveLuma = 0.4 } = {}) {
  const { data } = targetImg;
  const stT = oklabStats(targetImg), stR = oklabStats(refImg);
  const k = clamp(strength, 0, 1), keepL = clamp(preserveLuma, 0, 1);
  const gainL = clamp(stR.sL / stT.sL, 0.55, 1.65);
  const gainA = clamp(stR.sA / stT.sA, 0.4, 2.4);
  const gainB = clamp(stR.sB / stT.sB, 0.4, 2.4);

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const [l, a, b] = rgbToOklab(data[i], data[i + 1], data[i + 2]);
    const mappedL = (l - stT.mL) * gainL + stR.mL;
    const nl = l * keepL + mappedL * (1 - keepL);
    const na = (a - stT.mA) * gainA + stR.mA;
    const nb = (b - stT.mB) * gainB + stR.mB;
    const [r, g, bb] = oklabToRgb(l + (nl - l) * k, a + (na - a) * k, b + (nb - b) * k);
    data[i] = r; data[i + 1] = g; data[i + 2] = bb;
  }
  return targetImg;
}

// Monocular depth-cue map (255 = near foreground, 0 = far background) combining sharpness/focus, saliency, warmth/haze, and ground-plane perspective,
// refined along real object boundaries with Guided Filter.
export function estimateDepthMap(img) {
  const { width: w, height: h, data } = img, n = w * h;
  if (!n) return new Uint8ClampedArray(0);
  const sal = computeSaliencyMap(img);
  const blurred = new Uint8ClampedArray(data);
  blurRGBA(blurred, w, h, Math.max(2, Math.round(Math.max(w, h) / 140)), 2);

  const coarse = new Uint8ClampedArray(n);
  for (let y = 0; y < h; y++) {
    const vPrior = y / Math.max(1, h - 1); // lower in frame = closer on ground plane
    for (let x = 0; x < w; x++) {
      const p = y * w + x, o = p * 4;
      const hf = (Math.abs(data[o] - blurred[o]) + Math.abs(data[o + 1] - blurred[o + 1]) + Math.abs(data[o + 2] - blurred[o + 2])) / (3 * 45);
      const mx = Math.max(data[o], data[o + 1], data[o + 2]), mn = Math.min(data[o], data[o + 1], data[o + 2]);
      const sat = mx > 0 ? (mx - mn) / mx : 0; // distant haze desaturates
      const d = clamp(sal[p] * 0.48 + clamp(hf, 0, 1) * 0.22 + vPrior * 0.2 + sat * 0.1, 0, 1);
      coarse[p] = Math.round(d * 255);
    }
  }
  return guidedFilterAlpha(img, coarse, { radius: Math.max(3, Math.round(Math.max(w, h) / 90)), eps: 0.01 });
}
