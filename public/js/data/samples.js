// Algorithmic high-resolution AI-generated sample photos + an interactive multi-layer Studio Showcase project.
// Works 100% locally in both the browser (Canvas) and Node scripts (RGBA pixel buffers).
import { clamp } from '../core/imaging.js';
import { newDoc, createLayer } from '../core/doc.js';
import { makeCanvas } from '../core/assets.js';
import { renderQrCanvas } from '../core/qr.js';
import { aiMakeStickerData, aiMakeStickerCanvas } from '../core/local-ai.js';

function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s |= 0; s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNoise(seed) {
  const rnd = makeRng(seed), perm = new Uint8Array(512), val = new Float32Array(256);
  for (let i = 0; i < 256; i++) { perm[i] = i; val[i] = rnd(); }
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
  const fade = (t) => t * t * (3 - 2 * t);
  const n2 = (x, y) => {
    const xi = Math.floor(x) & 255, yi = Math.floor(y) & 255;
    const xf = fade(x - Math.floor(x)), yf = fade(y - Math.floor(y));
    const aa = val[perm[perm[xi] + yi]], ba = val[perm[perm[xi + 1] + yi]];
    const ab = val[perm[perm[xi] + yi + 1]], bb = val[perm[perm[xi + 1] + yi + 1]];
    return aa + (ba - aa) * xf + (ab - aa + (aa - ba - ab + bb) * xf) * yf;
  };
  const fbm = (x, y, oct = 4) => {
    let s = 0, a = 0.5, f = 1, k = 0;
    for (let o = 0; o < oct; o++) { s += n2(x * f, y * f) * a; k += a; a *= 0.5; f *= 2.02; }
    return s / k;
  };
  return { fbm, rnd };
}

const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function blendPx(data, w, h, x, y, r, g, b, a) {
  if (x < 0 || x >= w || y < 0 || y >= h || a <= 0) return;
  const o = (y * w + x) * 4, k = clamp(a, 0, 1);
  data[o] = Math.round(data[o] * (1 - k) + r * k);
  data[o + 1] = Math.round(data[o + 1] * (1 - k) + g * k);
  data[o + 2] = Math.round(data[o + 2] * (1 - k) + b * k);
  data[o + 3] = 255;
}

function drawGlowDisc(data, w, h, cx, cy, rad, col, alpha = 1, soft = 0.4) {
  const r0 = Math.ceil(rad), x0 = Math.max(0, Math.floor(cx - r0)), x1 = Math.min(w - 1, Math.ceil(cx + r0));
  const y0 = Math.max(0, Math.floor(cy - r0)), y1 = Math.min(h - 1, Math.ceil(cy + r0));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d = Math.hypot(x - cx, y - cy) / Math.max(1, rad);
    if (d > 1) continue;
    const edge = d > 1 - soft ? (1 - d) / Math.max(0.01, soft) : 1;
    blendPx(data, w, h, x, y, col[0], col[1], col[2], alpha * edge);
  }
}

export const SAMPLES = [
  { id: 'golden-alps', title: 'Golden Alps Sunrise', subtitle: 'Mountains, mirror lake & sunset clouds', w: 960, h: 640 },
  { id: 'sakura-twilight', title: 'Sakura Twilight Garden', subtitle: 'Dusk lanterns, moon & cherry blossoms', w: 720, h: 900 },
  { id: 'vintage-harbour', title: 'Vintage Harbour (B&W)', subtitle: 'Classic monochrome ready to colorize', w: 900, h: 600 },
  { id: 'cyber-neon', title: 'Neon Prism Horizon', subtitle: 'Retrowave sun & glowing peaks', w: 960, h: 640 },
  { id: 'studio-terrarium', title: 'Botanical Vase (Cutout Ready)', subtitle: 'Clean studio backdrop for 1-click AI cutout', w: 720, h: 720 },
];

export function renderSamplePixels(id, scale = 1) {
  const meta = SAMPLES.find((s) => s.id === id) || SAMPLES[0];
  const w = Math.max(64, Math.round(meta.w * scale)), h = Math.max(64, Math.round(meta.h * scale));
  const data = new Uint8ClampedArray(w * h * 4);
  const { fbm, rnd } = makeNoise(id.length * 919 + id.charCodeAt(0) * 131);

  if (id === 'golden-alps') {
    const sunX = w * 0.62, sunY = h * 0.34, sunR = Math.min(w, h) * 0.09;
    // Precompute mountain ridgelines (above lake horizon at 0.63*h)
    const horizon = Math.round(h * 0.64);
    const farY = new Float32Array(w), midY = new Float32Array(w), nearY = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      const u = x / w;
      farY[x] = horizon - h * (0.26 + 0.14 * Math.sin(u * 4.2) + 0.11 * fbm(u * 6.5, 1.2, 4));
      midY[x] = horizon - h * (0.16 + 0.1 * Math.cos(u * 5.8 + 1) + 0.08 * fbm(u * 9.5 + 3, 2.7, 4));
      nearY[x] = horizon - h * (0.05 + 0.05 * fbm(u * 16 + 7, 4.1, 3));
    }
    for (let y = 0; y < h; y++) {
      const ny = y / (h - 1);
      for (let x = 0; x < w; x++) {
        const nx = x / (w - 1);
        let col;
        if (y < horizon) {
          const skyT = y / horizon;
          const top = skyT < 0.55 ? lerp3([44, 30, 88], [164, 68, 128], skyT / 0.55) : lerp3([164, 68, 128], [255, 186, 108], (skyT - 0.55) / 0.45);
          const cl = clamp((fbm(nx * 4.5 + 1, skyT * 3.8, 4) - 0.46) * 2.4, 0, 1);
          col = lerp3(top, [255, 224, 188], cl * 0.52);

          // Sun disc + golden bloom
          const sd = Math.hypot(x - sunX, y - sunY);
          const halo = Math.exp(-(sd * sd) / (sunR * sunR * 9)) * 0.72;
          col = lerp3(col, [255, 240, 178], halo);
          if (sd < sunR) col = lerp3(col, [255, 252, 225], clamp(1 - sd / sunR + 0.35, 0, 1));

          // Layered mountains with golden sunlit snow rim & aerial haze
          if (y >= nearY[x]) {
            const trees = Math.sin(x * 0.32) * 3 + fbm(nx * 24, 9, 2) * 8;
            col = y >= nearY[x] + trees * 0.35 ? [22, 20, 38] : col;
          } else if (y >= midY[x]) {
            const shade = clamp((y - midY[x]) / (h * 0.14), 0, 1);
            const snow = clamp(1 - shade * 5, 0, 1) * 0.55;
            col = lerp3([72, 46, 98], [46, 32, 72], shade);
            col = lerp3(col, [255, 198, 158], snow * (0.4 + 0.6 * clamp(1 - Math.abs(nx - 0.62) * 1.4, 0, 1)));
          } else if (y >= farY[x]) {
            const shade = clamp((y - farY[x]) / (h * 0.2), 0, 1);
            col = lerp3([136, 86, 134], [94, 58, 108], shade);
          }
        } else {
          // Mirror alpine lake with water ripples reflecting sky, mountains & sun pillar
          const mirrorY = clamp(Math.round(horizon - (y - horizon) + Math.sin(y * 0.65 + nx * 18) * 3.5), 0, horizon - 1);
          const mOff = (mirrorY * w + x) * 4;
          const mCol = data[mOff + 3] ? [data[mOff], data[mOff + 1], data[mOff + 2]] : [180, 110, 130];
          const ripple = 0.88 + 0.12 * Math.sin(y * 1.4 + fbm(nx * 14, ny * 22, 2) * 6);
          const sunBar = Math.exp(-Math.pow((x - sunX) / (sunR * (0.6 + (y - horizon) / (h * 0.28))), 2)) * 0.55;
          col = lerp3([mCol[0] * 0.82 * ripple, mCol[1] * 0.86 * ripple, Math.min(255, mCol[2] * 0.96 * ripple + 12)], [255, 212, 138], sunBar);
        }
        const o = (y * w + x) * 4;
        data[o] = clamp(Math.round(col[0]), 0, 255);
        data[o + 1] = clamp(Math.round(col[1]), 0, 255);
        data[o + 2] = clamp(Math.round(col[2]), 0, 255);
        data[o + 3] = 255;
      }
    }
    return { width: w, height: h, data };
  }

  if (id === 'sakura-twilight') {
    for (let y = 0; y < h; y++) {
      const ty = y / (h - 1);
      const base = ty < 0.55 ? lerp3([24, 20, 62], [116, 52, 122], ty / 0.55) : lerp3([116, 52, 122], [244, 146, 178], (ty - 0.55) / 0.45);
      for (let x = 0; x < w; x++) {
        const nx = x / w;
        const glow = clamp((fbm(nx * 3.5, ty * 3.5, 4) - 0.42) * 1.9, 0, 1) * 0.28;
        const c = lerp3(base, [255, 208, 226], glow);
        const o = (y * w + x) * 4;
        data[o] = Math.round(c[0]); data[o + 1] = Math.round(c[1]); data[o + 2] = Math.round(c[2]); data[o + 3] = 255;
      }
    }
    // Twinkling stars in upper twilight sky
    for (let i = 0; i < 90; i++) {
      drawGlowDisc(data, w, h, rnd() * w, rnd() * h * 0.52, 1.2 + rnd() * 1.6, [255, 250, 240], 0.5 + rnd() * 0.4, 0.7);
    }
    // Glowing moon top right
    drawGlowDisc(data, w, h, w * 0.76, h * 0.2, Math.min(w, h) * 0.14, [255, 232, 198], 0.28, 0.85);
    drawGlowDisc(data, w, h, w * 0.76, h * 0.2, Math.min(w, h) * 0.068, [255, 248, 232], 0.96, 0.08);
    // Warm golden bokeh lanterns + floating sakura blossoms
    for (let i = 0; i < 16; i++) {
      const lx = w * (0.1 + 0.8 * rnd()), ly = h * (0.35 + 0.58 * rnd()), lr = Math.min(w, h) * (0.04 + 0.06 * rnd());
      drawGlowDisc(data, w, h, lx, ly, lr, i % 3 ? [255, 194, 108] : [255, 142, 184], 0.28, 0.75);
      drawGlowDisc(data, w, h, lx, ly, lr * 0.35, [255, 242, 206], 0.55, 0.4);
    }
    for (let i = 0; i < 42; i++) {
      const px = rnd() * w, py = h * (0.08 + 0.84 * rnd()), pr = Math.max(4, Math.min(w, h) * (0.012 + 0.016 * rnd()));
      const pc = i % 2 ? [255, 198, 222] : [255, 152, 192];
      drawGlowDisc(data, w, h, px, py, pr, pc, 0.86, 0.3);
      drawGlowDisc(data, w, h, px, py, pr * 0.3, [255, 238, 182], 0.9, 0.3);
    }
    return { width: w, height: h, data };
  }

  if (id === 'vintage-harbour') {
    const horizon = Math.round(h * 0.54);
    for (let y = 0; y < h; y++) {
      const ny = y / (h - 1);
      for (let x = 0; x < w; x++) {
        const nx = x / (w - 1);
        let l = y < horizon
          ? 228 - (y / horizon) * 44 + (fbm(nx * 4.5, ny * 4, 4) - 0.5) * 42
          : 152 - ((y - horizon) / (h - horizon)) * 68 + Math.sin(y * 0.9 + nx * 16) * 8;
        // Distant headland + harbour pier + sailboat silhouettes
        const hillY = horizon - h * (0.08 + 0.06 * fbm(nx * 5, 2, 3));
        if (y >= hillY && y < horizon && nx > 0.42) l = 76 + (y - hillY) * 0.4;
        if (y >= horizon - 6 && y <= horizon + 12 && nx < 0.36) l = 48; // dark pier
        // Classic crisp triangular sails centered around x=0.58
        const sdx = nx - 0.56, sdy = (horizon - y) / h;
        if (sdy > 0.02 && sdy < 0.3 && Math.abs(sdx) < (0.3 - sdy) * 0.28) l = sdx > 0 ? 236 : 212;
        if (Math.abs(y - horizon) < h * 0.025 && Math.abs(nx - 0.56) < 0.085) l = 38; // hull
        // Subtle aged vignette & silver grain
        const d = Math.hypot((nx - 0.5) * 1.1, (ny - 0.5) * 1.1);
        l *= clamp(1 - Math.max(0, d - 0.35) * 0.45, 0.62, 1);
        l += (rnd() - 0.5) * 8;
        const v = clamp(Math.round(l), 0, 255), o = (y * w + x) * 4;
        data[o] = v; data[o + 1] = v; data[o + 2] = v; data[o + 3] = 255;
      }
    }
    return { width: w, height: h, data };
  }

  if (id === 'cyber-neon') {
    const horizon = Math.round(h * 0.58), sunX = w * 0.5, sunY = h * 0.46, sunR = Math.min(w, h) * 0.22;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const nx = x / (w - 1), ny = y / (h - 1);
        let col;
        if (y < horizon) {
          const t = y / horizon;
          col = t < 0.6 ? lerp3([18, 12, 48], [118, 28, 138], t / 0.6) : lerp3([118, 28, 138], [255, 82, 148], (t - 0.6) / 0.4);
          const sd = Math.hypot(x - sunX, y - sunY);
          if (sd < sunR) {
            const stripe = y > sunY && ((y - sunY) % Math.max(8, Math.round(h * 0.03))) < Math.max(2, Math.round(h * 0.01));
            if (!stripe) col = lerp3([255, 232, 92], [255, 68, 142], clamp((y - (sunY - sunR)) / (sunR * 2), 0, 1));
          }
          // Twin prism mountain ridges
          const pk = horizon - h * (0.14 * Math.abs(Math.sin(nx * Math.PI * 2.5)) + 0.06 * fbm(nx * 10, 1, 3));
          if (y >= pk) col = lerp3([32, 18, 66], [248, 86, 178], Math.exp(-Math.abs(y - pk) * 0.35) * 0.75);
        } else {
          // Glowing cyan perspective ground grid
          const dz = Math.max(0.03, (y - horizon) / (h - horizon));
          const gx = Math.abs(((nx - 0.5) / dz * 2.2) % 1), gz = Math.abs((1 / dz * 0.4) % 1);
          const line = gx < 0.06 || gx > 0.94 || gz < 0.09 || gz > 0.91;
          col = line ? lerp3([255, 92, 208], [62, 236, 255], clamp(dz, 0, 1)) : lerp3([26, 12, 54], [14, 18, 46], dz);
        }
        const o = (y * w + x) * 4;
        data[o] = clamp(Math.round(col[0]), 0, 255);
        data[o + 1] = clamp(Math.round(col[1]), 0, 255);
        data[o + 2] = clamp(Math.round(col[2]), 0, 255);
        data[o + 3] = 255;
      }
    }
    return { width: w, height: h, data };
  }

  // studio-terrarium (clean alabaster studio backdrop for testing 1-click AI Cutout!)
  for (let y = 0; y < h; y++) {
    const ny = y / (h - 1);
    const bg = lerp3([242, 246, 252], [220, 229, 244], ny);
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      data[o] = Math.round(bg[0]); data[o + 1] = Math.round(bg[1]); data[o + 2] = Math.round(bg[2]); data[o + 3] = 255;
    }
  }
  const cx = w / 2, potTop = h * 0.56, potBot = h * 0.84, potW = w * 0.19;
  // Soft studio contact shadow
  for (let y = Math.round(potBot - 12); y <= Math.round(potBot + 18); y++) for (let x = Math.round(cx - potW * 1.15); x <= Math.round(cx + potW * 1.15); x++) {
    const dx = (x - cx) / (potW * 1.1), dy = (y - potBot - 2) / 14;
    const d = dx * dx + dy * dy;
    if (d < 1) blendPx(data, w, h, x, y, 165, 178, 205, (1 - d) * 0.42);
  }
  // Terracotta geometric pot
  for (let y = Math.round(potTop); y <= Math.round(potBot); y++) {
    const t = (y - potTop) / (potBot - potTop);
    const half = potW * (1 - t * 0.28);
    for (let x = Math.round(cx - half); x <= Math.round(cx + half); x++) {
      const lx = (x - cx) / half;
      const shade = 1.12 - lx * 0.22 - t * 0.16;
      const o = (y * w + x) * 4;
      data[o] = clamp(Math.round(216 * shade), 0, 255);
      data[o + 1] = clamp(Math.round(108 * shade), 0, 255);
      data[o + 2] = clamp(Math.round(74 * shade), 0, 255);
      data[o + 3] = 255;
    }
  }
  // Lush green monstera / botanical leaves & coral blossoms
  const leaves = [[-0.14, -0.1, 0.13, [46, 152, 98]], [0.14, -0.09, 0.125, [54, 168, 108]], [-0.05, -0.22, 0.14, [62, 182, 118]], [0.07, -0.2, 0.12, [42, 138, 88]], [0, -0.08, 0.11, [74, 194, 128]]];
  for (const [ox, oy, lr, lc] of leaves) {
    drawGlowDisc(data, w, h, cx + w * ox, potTop + h * oy, w * lr, lc, 0.98, 0.12);
  }
  drawGlowDisc(data, w, h, cx - w * 0.08, potTop - h * 0.18, w * 0.055, [255, 108, 146], 0.98, 0.15);
  drawGlowDisc(data, w, h, cx + w * 0.09, potTop - h * 0.15, w * 0.048, [255, 198, 72], 0.98, 0.15);
  return { width: w, height: h, data };
}

export function renderSampleCanvas(id, scale = 1) {
  const img = renderSamplePixels(id, scale);
  const c = makeCanvas(img.width, img.height);
  c.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  return c;
}

export async function openGeneratedSample(app, sampleId) {
  const meta = SAMPLES.find((s) => s.id === sampleId) || SAMPLES[0];
  const info = await app.assets.addCanvas(renderSampleCanvas(meta.id, 1), 'image', 'image/png');
  const doc = app.photoDoc(info, meta.title);
  await app.openDoc(doc, { select: doc.layers[0].id });
}

// Opens a complete multi-layer Showcase edit demonstrating Resize, Filters, Curves, Photo-Text, AI Sticker, QR Stamp & Retro Date Stamp!
export async function openShowcaseEdit(app) {
  const [alps, neon] = await Promise.all([
    app.assets.addCanvas(renderSampleCanvas('golden-alps', 1), 'image', 'image/png'),
    app.assets.addCanvas(renderSampleCanvas('cyber-neon', 0.7), 'image', 'image/png'),
  ]);
  const sakura = await app.assets.addCanvas(renderSampleCanvas('sakura-twilight', 0.8), 'image', 'image/png');
  const sticker = await app.assets.addCanvas(aiMakeStickerCanvas(400, 'cute corgi party hat'), 'image', 'image/png');
  const qr = await app.assets.addCanvas(renderQrCanvas('PixelBloom Studio 2026 - 100% Local AI', { pixelSize: 420, fg: '#2b2250', bg: '#ffffff', rounded: true, badgeText: '★' }), 'image', 'image/png');

  const W = 1080, H = 1350;
  const hero = createLayer('image', {
    assetId: alps.id, srcW: alps.width, srcH: alps.height,
    x: W / 2, y: Math.round(H * 0.44), w: 840, h: 560,
    radius: 28,
    border: { w: 14, color: '#ffffff' },
    shadow: { x: 0, y: 20, blur: 42, color: 'rgba(20,12,48,0.45)' },
    filter: { id: 'warm', amount: 65 },
    adjust: { vibrance: 32, clarity: 16, contrast: 8 },
    curves: { rgb: [[0, 0], [0.25, 0.21], [0.75, 0.81], [1, 1]] },
    name: 'Hero Photo (click to resize)',
  });
  const title = createLayer('text', {
    text: 'PIXELBLOOM', font: 'Archivo Black', weight: 400, size: 112, w: 940,
    x: W / 2, y: 148, color: '#ffffff', fillAssetId: neon.id,
    stroke: { w: 5, color: '#ffffff' },
    shadow: { x: 0, y: 8, blur: 20, color: 'rgba(20,10,45,0.48)' },
    name: 'Photo-filled headline',
  });
  const sub = createLayer('text', {
    text: 'Golden Hour Alps · Click the photo to resize or edit', font: 'Poppins', weight: 600, size: 28, w: 860,
    x: W / 2, y: 985, color: '#ffffff',
    shadow: { x: 0, y: 3, blur: 10, color: 'rgba(18,10,42,0.55)' },
    name: 'Subtitle',
  });
  const stkLayer = createLayer('image', {
    assetId: sticker.id, srcW: sticker.width, srcH: sticker.height,
    x: 205, y: 1165, w: 230, h: 230, rotation: -8,
    shadow: { x: 0, y: 10, blur: 20, color: 'rgba(20,12,48,0.38)' },
    name: 'AI Corgi Sticker',
  });
  const qrLayer = createLayer('image', {
    assetId: qr.id, srcW: qr.width, srcH: qr.height,
    x: 890, y: 1165, w: 180, h: 180, radius: 18,
    shadow: { x: 0, y: 10, blur: 22, color: 'rgba(20,12,48,0.35)' },
    name: 'QR Code Stamp',
  });
  const dateStamp = createLayer('text', {
    text: "'26 12 04", font: 'Montserrat', weight: 700, size: 32, w: 240, align: 'right',
    x: 910, y: 745, color: '#ff9836', letterSpacing: 4,
    shadow: { x: 0, y: 0, blur: 12, color: 'rgba(255,100,20,0.8)' },
    name: 'Retro date stamp',
  });
  const frame = createLayer('frame', {
    frameId: 'corners', x: W / 2, y: H / 2, w: W, h: H, thickness: 28, color: '#ffffff', color2: '#ffc233',
    name: 'Gallery corners',
  });

  const doc = newDoc({
    width: W, height: H, name: 'Studio Showcase 2026', kind: 'design',
    background: { type: 'asset', assetId: sakura.id, color: '#24184a', color2: '#ff8da6', angle: 135, fit: 'cover' },
    layers: [hero, title, sub, stkLayer, qrLayer, dateStamp, frame],
  });
  await app.openDoc(doc, { select: hero.id });
}

void aiMakeStickerData;
