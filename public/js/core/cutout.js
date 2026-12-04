// On-device cutout helpers (no AI): pick a background by colour, soften its edge, and fill small holes. Pure functions on RGBA pixels, so they run (and are tested) anywhere.

// Which pixels look like the one at (sx, sy)? Returns a Uint8Array, 1 = background. tol is 0..100.
// contiguous = true selects only the connected area around the point (like a paint bucket); false selects the colour everywhere.
export function floodSelect(img, sx, sy, tol = 20, contiguous = true) {
  const { width: w, height: h, data } = img, out = new Uint8Array(w * h); if (!w || !h) return out;
  sx = Math.min(w - 1, Math.max(0, Math.round(sx))); sy = Math.min(h - 1, Math.max(0, Math.round(sy)));
  let r = 0, g = 0, b = 0, n = 0; // the seed colour is the average of a small window, so one noisy pixel does not decide
  for (let y = Math.max(0, sy - 2); y <= Math.min(h - 1, sy + 2); y++) for (let x = Math.max(0, sx - 2); x <= Math.min(w - 1, sx + 2); x++) { const i = (y * w + x) * 4; r += data[i]; g += data[i + 1]; b += data[i + 2]; n++; }
  r /= n; g /= n; b /= n;
  const T = (tol * 3.4) ** 2, match = (p) => { const i = p * 4; if (data[i + 3] < 16) return true; const dr = data[i] - r, dg = data[i + 1] - g, db = data[i + 2] - b; return dr * dr + dg * dg + db * db <= T; };
  if (!contiguous) { for (let p = 0; p < w * h; p++) out[p] = match(p) ? 1 : 0; return out; }
  const stack = new Int32Array(w * h); let top = 0, start = sy * w + sx; stack[top++] = start; out[start] = 1;
  while (top) {
    const p = stack[--top], x = p % w, y = (p / w) | 0;
    if (x > 0 && !out[p - 1] && match(p - 1)) { out[p - 1] = 1; stack[top++] = p - 1; }
    if (x < w - 1 && !out[p + 1] && match(p + 1)) { out[p + 1] = 1; stack[top++] = p + 1; }
    if (y > 0 && !out[p - w] && match(p - w)) { out[p - w] = 1; stack[top++] = p - w; }
    if (y < h - 1 && !out[p + w] && match(p + w)) { out[p + w] = 1; stack[top++] = p + w; }
  }
  return out;
}

function boxBlur(a, w, h, r) { // separable box blur on a Float32Array, edges clamp
  if (r < 1) return a; const tmp = new Float32Array(a.length), out = new Float32Array(a.length), k = 2 * r + 1;
  for (let y = 0; y < h; y++) { let acc = 0; for (let x = -r; x <= r; x++) acc += a[y * w + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { tmp[y * w + x] = acc / k; acc += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let acc = 0; for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { out[y * w + x] = acc / k; acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; } }
  return out;
}

// Turns a selection (1 = remove) into an alpha matte (255 = keep). shrink pulls the edge inwards to hide a coloured fringe; soft feathers it.
export function selectionToAlpha(sel, w, h, { soft = 1, shrink = 0 } = {}) {
  let a = new Float32Array(w * h); for (let i = 0; i < a.length; i++) a[i] = sel[i] ? 0 : 255;
  for (let s = 0; s < Math.round(shrink); s++) { // one pixel of erosion per step (4-neighbour minimum)
    const b = a.slice(); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = y * w + x; let m = a[p]; if (x > 0 && a[p - 1] < m) m = a[p - 1]; if (x < w - 1 && a[p + 1] < m) m = a[p + 1]; if (y > 0 && a[p - w] < m) m = a[p - w]; if (y < h - 1 && a[p + w] < m) m = a[p + w]; b[p] = m; } a = b;
  }
  a = boxBlur(boxBlur(a, w, h, Math.round(soft)), w, h, Math.round(soft));
  const out = new Uint8ClampedArray(w * h); for (let i = 0; i < out.length; i++) out[i] = a[i]; return out;
}

// Keep only what both mattes keep (so repeated clicks remove more and more).
export function combineAlpha(a, b) { const out = new Uint8ClampedArray(a.length); for (let i = 0; i < out.length; i++) out[i] = Math.min(a[i], b[i]); return out; }

// Edge-aware He-Sun-Tang Guided Image Filter: aligns a coarse alpha matte tightly to luminance edges in `img`.
export function guidedFilterAlpha(img, alpha, { radius = 4, eps = 0.01 } = {}) {
  const { width: w, height: h, data } = img, n = w * h, r = Math.max(1, Math.round(radius));
  if (!n) return new Uint8ClampedArray(0);
  const I = new Float32Array(n), P = new Float32Array(n), II = new Float32Array(n), IP = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4, g = (0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]) / 255, p = alpha[i] / 255;
    I[i] = g; P[i] = p; II[i] = g * g; IP[i] = g * p;
  }
  const meanI = boxBlur(I, w, h, r), meanP = boxBlur(P, w, h, r), corrI = boxBlur(II, w, h, r), corrIP = boxBlur(IP, w, h, r);
  const a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const varI = Math.max(0, corrI[i] - meanI[i] * meanI[i]);
    const covIP = corrIP[i] - meanI[i] * meanP[i];
    a[i] = covIP / (varI + eps);
    b[i] = meanP[i] - a[i] * meanI[i];
  }
  const meanA = boxBlur(a, w, h, r), meanB = boxBlur(b, w, h, r), out = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) {
    const q = meanA[i] * I[i] + meanB[i];
    out[i] = q <= 0 ? 0 : q >= 1 ? 255 : Math.round(q * 255);
  }
  return out;
}

// Foreground colour decontamination: pulls semi-transparent edge pixels toward nearby opaque subject colours to remove coloured fringes.
export function decontaminateEdge(img, alpha, { radius = 4, strength = 0.7 } = {}) {
  const { width: w, height: h, data } = img, n = w * h, r = Math.max(1, Math.round(radius));
  if (!n || strength <= 0) return img;
  const wR = new Float32Array(n), wG = new Float32Array(n), wB = new Float32Array(n), wS = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (alpha[i] >= 235) { const o = i * 4; wR[i] = data[o]; wG[i] = data[o + 1]; wB[i] = data[o + 2]; wS[i] = 1; }
  }
  const bR = boxBlur(boxBlur(wR, w, h, r), w, h, r);
  const bG = boxBlur(boxBlur(wG, w, h, r), w, h, r);
  const bB = boxBlur(boxBlur(wB, w, h, r), w, h, r);
  const bS = boxBlur(boxBlur(wS, w, h, r), w, h, r);
  for (let i = 0; i < n; i++) {
    const a = alpha[i];
    if (a <= 4 || a >= 245 || bS[i] < 1e-4) continue;
    const k = Math.min(1, (1 - a / 255) * strength * 1.45), o = i * 4;
    const fr = bR[i] / bS[i], fg = bG[i] / bS[i], fb = bB[i] / bS[i];
    data[o] += (fr - data[o]) * k;
    data[o + 1] += (fg - data[o + 1]) * k;
    data[o + 2] += (fb - data[o + 2]) * k;
  }
  return img;
}

function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function pushPullFill(data, hole, w, h) {
  const levels = [{ w, h, rgb: new Float32Array(w * h * 3), wt: new Float32Array(w * h) }];
  for (let p = 0; p < w * h; p++) if (!hole[p]) { levels[0].rgb.set([data[p * 4], data[p * 4 + 1], data[p * 4 + 2]], p * 3); levels[0].wt[p] = 1; }
  while (levels[levels.length - 1].w > 1 || levels[levels.length - 1].h > 1) { // pull: average known pixels into coarser levels
    const f = levels[levels.length - 1], cw = Math.max(1, (f.w + 1) >> 1), ch = Math.max(1, (f.h + 1) >> 1), c = { w: cw, h: ch, rgb: new Float32Array(cw * ch * 3), wt: new Float32Array(cw * ch) };
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { let sr = 0, sg = 0, sb = 0, sw = 0, cnt = 0; for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) { const fx = x * 2 + dx, fy = y * 2 + dy; if (fx >= f.w || fy >= f.h) continue; const q = fy * f.w + fx, wt = f.wt[q]; cnt++; if (wt > 0) { sr += f.rgb[q * 3] * wt; sg += f.rgb[q * 3 + 1] * wt; sb += f.rgb[q * 3 + 2] * wt; sw += wt; } } const o = y * cw + x; if (sw > 0) { c.rgb[o * 3] = sr / sw; c.rgb[o * 3 + 1] = sg / sw; c.rgb[o * 3 + 2] = sb / sw; c.wt[o] = Math.min(1, sw / cnt); } }
    levels.push(c);
  }
  for (let l = levels.length - 2; l >= 0; l--) { // push: fill unknown pixels from the coarser level, nearest-neighbour blended by weight
    const f = levels[l], c = levels[l + 1];
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) { const q = y * f.w + x, wt = f.wt[q]; if (wt >= 1) continue; const cx = Math.min(c.w - 1, x >> 1), cy = Math.min(c.h - 1, y >> 1), o = cy * c.w + cx; for (let k = 0; k < 3; k++) f.rgb[q * 3 + k] = f.rgb[q * 3 + k] * wt + c.rgb[o * 3 + k] * (1 - wt); f.wt[q] = 1; }
  }
  return levels[0].rgb;
}

// Fill the pixels marked in `hole` (1 = fill). Default `mode: 'patchmatch'` uses push-pull initialisation followed by
// deterministic PatchMatch texture synthesis so surrounding textures (grass, grain, stripes, skin) continue naturally.
export function inpaint(img, hole, { mode = 'patchmatch', patchSize = 7, iterations = 4, seed = 13 } = {}) {
  const { width: w, height: h, data } = img;
  if (!w || !h) return img;
  let hx0 = w, hy0 = h, hx1 = -1, hy1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (hole[y * w + x]) { if (x < hx0) hx0 = x; if (x > hx1) hx1 = x; if (y < hy0) hy0 = y; if (y > hy1) hy1 = y; }
  if (hx1 < 0) return img;

  const work = pushPullFill(data, hole, w, h);
  if (mode === 'smooth' || w < 3 || h < 3) {
    for (let p = 0; p < w * h; p++) if (hole[p]) { data[p * 4] = work[p * 3]; data[p * 4 + 1] = work[p * 3 + 1]; data[p * 4 + 2] = work[p * 3 + 2]; data[p * 4 + 3] = 255; }
    return img;
  }

  // 2D prefix sum of `hole` to find valid source patch centres in O(W*H).
  const sat = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) { row += hole[y * w + x] ? 1 : 0; sat[(y + 1) * (w + 1) + (x + 1)] = sat[y * (w + 1) + (x + 1)] + row; }
  }
  const holeCount = (x0, y0, x1, y1) => sat[(y1 + 1) * (w + 1) + (x1 + 1)] - sat[y0 * (w + 1) + (x1 + 1)] - sat[(y1 + 1) * (w + 1) + x0] + sat[y0 * (w + 1) + x0];

  // Pick largest odd patch size (starting from `patchSize`, falling back to 5, then 3) that has known source patches.
  let ps = 0, half = 0, valid = null, sources = null;
  for (const cand of [patchSize | 1, 5, 3]) {
    if (cand < 3 || cand > Math.min(w, h)) continue;
    const hf = cand >> 1, v = new Uint8Array(w * h), list = [];
    for (let y = hf; y < h - hf; y++) for (let x = hf; x < w - hf; x++) {
      if (holeCount(x - hf, y - hf, x + hf, y + hf) === 0) { v[y * w + x] = 1; list.push(y * w + x); }
    }
    if (list.length > 0) { ps = cand; half = hf; valid = v; sources = list; break; }
  }
  if (!sources) {
    for (let p = 0; p < w * h; p++) if (hole[p]) { data[p * 4] = work[p * 3]; data[p * 4 + 1] = work[p * 3 + 1]; data[p * 4 + 2] = work[p * 3 + 2]; data[p * 4 + 3] = 255; }
    return img;
  }

  const tx0 = Math.max(half, hx0 - half), ty0 = Math.max(half, hy0 - half);
  const tx1 = Math.min(w - 1 - half, hx1 + half), ty1 = Math.min(h - 1 - half, hy1 + half);
  const tw = tx1 - tx0 + 1, th = ty1 - ty0 + 1;
  if (tw <= 0 || th <= 0) {
    for (let p = 0; p < w * h; p++) if (hole[p]) { data[p * 4] = work[p * 3]; data[p * 4 + 1] = work[p * 3 + 1]; data[p * 4 + 2] = work[p * 3 + 2]; data[p * 4 + 3] = 255; }
    return img;
  }

  const rnd = mulberry32(seed);
  const nnx = new Int32Array(tw * th), nny = new Int32Array(tw * th), nnd = new Float32Array(tw * th);
  const patchDist = (tx, ty, sx, sy) => {
    let err = 0;
    for (let dy = -half; dy <= half; dy++) {
      const trow = (ty + dy) * w, srow = (sy + dy) * w;
      for (let dx = -half; dx <= half; dx++) {
        const tp = trow + tx + dx, sp = srow + sx + dx, wt = hole[tp] ? 1 : 2;
        const dr = work[tp * 3] - work[sp * 3], dg = work[tp * 3 + 1] - work[sp * 3 + 1], db = work[tp * 3 + 2] - work[sp * 3 + 2];
        err += (dr * dr + dg * dg + db * db) * wt;
      }
    }
    return err;
  };

  for (let ly = 0; ly < th; ly++) for (let lx = 0; lx < tw; lx++) {
    const idx = ly * tw + lx, pick = sources[Math.floor(rnd() * sources.length)];
    const sx = pick % w, sy = (pick / w) | 0;
    nnx[idx] = sx; nny[idx] = sy; nnd[idx] = patchDist(tx0 + lx, ty0 + ly, sx, sy);
  }

  const accR = new Float32Array(w * h), accG = new Float32Array(w * h), accB = new Float32Array(w * h), accW = new Float32Array(w * h);
  const maxRad = Math.max(w, h) * 0.5, scaleNorm = ps * ps * 600;

  for (let it = 0; it < iterations; it++) {
    const rev = (it & 1) === 1;
    const ys = rev ? th - 1 : 0, ye = rev ? -1 : th, yd = rev ? -1 : 1;
    const xs = rev ? tw - 1 : 0, xe = rev ? -1 : tw, xd = rev ? -1 : 1;
    for (let ly = ys; ly !== ye; ly += yd) {
      const ty = ty0 + ly;
      for (let lx = xs; lx !== xe; lx += xd) {
        const tx = tx0 + lx, idx = ly * tw + lx;
        let bx = nnx[idx], by = nny[idx], bd = patchDist(tx, ty, bx, by);
        const tryCand = (cx, cy) => {
          if (cx < half || cx >= w - half || cy < half || cy >= h - half || !valid[cy * w + cx]) return;
          const d = patchDist(tx, ty, cx, cy);
          if (d < bd) { bd = d; bx = cx; by = cy; }
        };
        // Propagation from already-visited neighbours
        const nlx = lx - xd, nly = ly - yd;
        if (nlx >= 0 && nlx < tw) tryCand(nnx[ly * tw + nlx] + xd, nny[ly * tw + nlx]);
        if (nly >= 0 && nly < th) tryCand(nnx[nly * tw + lx], nny[nly * tw + lx] + yd);
        // Exponentially decaying random search
        for (let rad = maxRad; rad >= 2; rad *= 0.5) {
          tryCand(Math.round(bx + (rnd() * 2 - 1) * rad), Math.round(by + (rnd() * 2 - 1) * rad));
        }
        nnx[idx] = bx; nny[idx] = by; nnd[idx] = bd;
      }
    }
    // Reconstruct hole pixels by similarity-weighted overlapping patch voting
    accR.fill(0); accG.fill(0); accB.fill(0); accW.fill(0);
    for (let ly = 0; ly < th; ly++) {
      const ty = ty0 + ly;
      for (let lx = 0; lx < tw; lx++) {
        const tx = tx0 + lx, idx = ly * tw + lx, sx = nnx[idx], sy = nny[idx];
        const wt = 1 / (1 + nnd[idx] / scaleNorm);
        for (let dy = -half; dy <= half; dy++) {
          const trow = (ty + dy) * w, srow = (sy + dy) * w;
          for (let dx = -half; dx <= half; dx++) {
            const tp = trow + tx + dx;
            if (!hole[tp]) continue;
            const sp = srow + sx + dx;
            accR[tp] += work[sp * 3] * wt; accG[tp] += work[sp * 3 + 1] * wt; accB[tp] += work[sp * 3 + 2] * wt; accW[tp] += wt;
          }
        }
      }
    }
    for (let y = hy0; y <= hy1; y++) for (let x = hx0; x <= hx1; x++) {
      const p = y * w + x;
      if (hole[p] && accW[p] > 0) { work[p * 3] = accR[p] / accW[p]; work[p * 3 + 1] = accG[p] / accW[p]; work[p * 3 + 2] = accB[p] / accW[p]; }
    }
  }

  for (let y = hy0; y <= hy1; y++) for (let x = hx0; x <= hx1; x++) {
    const p = y * w + x;
    if (hole[p]) { data[p * 4] = work[p * 3]; data[p * 4 + 1] = work[p * 3 + 1]; data[p * 4 + 2] = work[p * 3 + 2]; data[p * 4 + 3] = 255; }
  }
  return img;
}
