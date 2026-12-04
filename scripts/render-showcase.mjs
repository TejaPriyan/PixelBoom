// Generates raw sample photos and runs multi-step Inbuilt AI & Studio edits directly on disk into ../showcase/ (zero network, zero browser required).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makePng } from '../tests/e2e/png.mjs';
import { renderSamplePixels } from '../public/js/data/samples.js';
import { applyPipeline } from '../public/js/core/imaging.js';
import { aiColorizePhoto, aiRestoreOldPhoto, aiRemoveBackground, aiMakeStickerData } from '../public/js/core/local-ai.js';
import { estimateDepthMap } from '../public/js/core/vision.js';
import { encodeQr } from '../public/js/core/qr.js';
import { buildInteractiveCardHtml } from '../public/js/core/card-export.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'showcase');

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function cloneImg(img) {
  return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) };
}

function makeImg(w, h, r = 0, g = 0, b = 0, a = 255) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a;
  }
  return { width: w, height: h, data };
}

function resizeCoverBilinear(src, tw, th) {
  const sw = src.width, sh = src.height, sd = src.data;
  const out = new Uint8ClampedArray(tw * th * 4);
  const scale = Math.max(tw / sw, th / sh);
  const cw = tw / scale, ch = th / scale;
  const ox = (sw - cw) * 0.5, oy = (sh - ch) * 0.5;
  for (let y = 0; y < th; y++) {
    const fy = clamp(oy + (y + 0.5) * (ch / th) - 0.5, 0, sh - 1);
    const y0 = Math.floor(fy), y1 = Math.min(sh - 1, y0 + 1), wy = fy - y0;
    for (let x = 0; x < tw; x++) {
      const fx = clamp(ox + (x + 0.5) * (cw / tw) - 0.5, 0, sw - 1);
      const x0 = Math.floor(fx), x1 = Math.min(sw - 1, x0 + 1), wx = fx - x0;
      const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
      const w00 = (1 - wx) * (1 - wy), w10 = wx * (1 - wy), w01 = (1 - wx) * wy, w11 = wx * wy;
      const o = (y * tw + x) * 4;
      for (let c = 0; c < 4; c++) {
        out[o + c] = Math.round(sd[i00 + c] * w00 + sd[i10 + c] * w10 + sd[i01 + c] * w01 + sd[i11 + c] * w11);
      }
    }
  }
  return { width: tw, height: th, data: out };
}

function resizeContainBilinear(src, tw, th) {
  const sw = src.width, sh = src.height, sd = src.data;
  const out = new Uint8ClampedArray(tw * th * 4);
  for (let y = 0; y < th; y++) {
    const fy = clamp(((y + 0.5) / th) * sh - 0.5, 0, sh - 1);
    const y0 = Math.floor(fy), y1 = Math.min(sh - 1, y0 + 1), wy = fy - y0;
    for (let x = 0; x < tw; x++) {
      const fx = clamp(((x + 0.5) / tw) * sw - 0.5, 0, sw - 1);
      const x0 = Math.floor(fx), x1 = Math.min(sw - 1, x0 + 1), wx = fx - x0;
      const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
      const w00 = (1 - wx) * (1 - wy), w10 = wx * (1 - wy), w01 = (1 - wx) * wy, w11 = wx * wy;
      const o = (y * tw + x) * 4;
      for (let c = 0; c < 4; c++) {
        out[o + c] = Math.round(sd[i00 + c] * w00 + sd[i10 + c] * w10 + sd[i01 + c] * w01 + sd[i11 + c] * w11);
      }
    }
  }
  return { width: tw, height: th, data: out };
}

function roundedRectMaskDist(lx, ly, w, h, r) {
  const hx = w / 2 - r, hy = h / 2 - r;
  const dx = Math.abs(lx - w / 2) - hx;
  const dy = Math.abs(ly - h / 2) - hy;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function compositeOver(dst, src, dx, dy, opacity = 1) {
  const dw = dst.width, dh = dst.height, dd = dst.data;
  const sw = src.width, sh = src.height, sd = src.data;
  const x0 = Math.max(0, Math.round(dx)), y0 = Math.max(0, Math.round(dy));
  const x1 = Math.min(dw, Math.round(dx) + sw), y1 = Math.min(dh, Math.round(dy) + sh);
  for (let y = y0; y < y1; y++) {
    const sy = y - Math.round(dy);
    for (let x = x0; x < x1; x++) {
      const sx = x - Math.round(dx);
      const so = (sy * sw + sx) * 4;
      const sa = (sd[so + 3] / 255) * opacity;
      if (sa <= 0) continue;
      const doff = (y * dw + x) * 4;
      const inv = 1 - sa;
      dd[doff] = Math.round(sd[so] * sa + dd[doff] * inv);
      dd[doff + 1] = Math.round(sd[so + 1] * sa + dd[doff + 1] * inv);
      dd[doff + 2] = Math.round(sd[so + 2] * sa + dd[doff + 2] * inv);
      dd[doff + 3] = Math.round((sa + (dd[doff + 3] / 255) * inv) * 255);
    }
  }
}

function drawFramedPhoto(dst, photo, cx, cy, w, h, { radius = 20, borderW = 12, borderRgb = [255, 255, 255], shadowBlur = 26, shadowY = 16, shadowAlpha = 0.42 } = {}) {
  const scaled = resizeCoverBilinear(photo, w, h);
  const fw = w + borderW * 2, fh = h + borderW * 2, fr = radius + borderW;
  const ox = Math.round(cx - fw / 2), oy = Math.round(cy - fh / 2);
  const margin = shadowBlur + 12;
  const yStart = Math.max(0, oy - margin), yEnd = Math.min(dst.height - 1, oy + fh + margin + shadowY);
  const xStart = Math.max(0, ox - margin), xEnd = Math.min(dst.width - 1, ox + fw + margin);
  for (let y = yStart; y <= yEnd; y++) {
    for (let x = xStart; x <= xEnd; x++) {
      const sDist = roundedRectMaskDist(x - ox, y - (oy + shadowY), fw, fh, fr);
      if (sDist < shadowBlur) {
        const s = clamp(1 - Math.max(0, sDist) / shadowBlur, 0, 1);
        const a = s * s * shadowAlpha;
        const doff = (y * dst.width + x) * 4;
        dst.data[doff] = Math.round(dst.data[doff] * (1 - a) + 18 * a);
        dst.data[doff + 1] = Math.round(dst.data[doff + 1] * (1 - a) + 10 * a);
        dst.data[doff + 2] = Math.round(dst.data[doff + 2] * (1 - a) + 38 * a);
      }
      const fDist = roundedRectMaskDist(x - ox, y - oy, fw, fh, fr);
      if (fDist <= 0.7) {
        const fA = clamp(0.7 - fDist, 0, 1);
        const ix = x - ox - borderW, iy = y - oy - borderW;
        let pr = borderRgb[0], pg = borderRgb[1], pb = borderRgb[2];
        if (ix >= 0 && ix < w && iy >= 0 && iy < h) {
          const iDist = roundedRectMaskDist(ix, iy, w, h, radius);
          if (iDist <= 0.5) {
            const pA = clamp(0.5 - iDist, 0, 1);
            const so = (iy * w + ix) * 4;
            pr = Math.round(borderRgb[0] * (1 - pA) + scaled.data[so] * pA);
            pg = Math.round(borderRgb[1] * (1 - pA) + scaled.data[so + 1] * pA);
            pb = Math.round(borderRgb[2] * (1 - pA) + scaled.data[so + 2] * pA);
          }
        }
        const doff = (y * dst.width + x) * 4;
        dst.data[doff] = Math.round(dst.data[doff] * (1 - fA) + pr * fA);
        dst.data[doff + 1] = Math.round(dst.data[doff + 1] * (1 - fA) + pg * fA);
        dst.data[doff + 2] = Math.round(dst.data[doff + 2] * (1 - fA) + pb * fA);
      }
    }
  }
}

function drawCutoutShadow(dst, cutout, dx, dy, ox = 0, oy = 14, alpha = 0.35) {
  const sw = cutout.width, sh = cutout.height, sd = cutout.data;
  const dw = dst.width, dh = dst.height, dd = dst.data;
  const rx = Math.round(dx + ox), ry = Math.round(dy + oy);
  for (let y = 0; y < sh; y++) {
    const ty = ry + y;
    if (ty < 0 || ty >= dh) continue;
    for (let x = 0; x < sw; x++) {
      const tx = rx + x;
      if (tx < 0 || tx >= dw) continue;
      const sa = (sd[(y * sw + x) * 4 + 3] / 255) * alpha;
      if (sa <= 0.01) continue;
      const doff = (ty * dw + tx) * 4;
      dd[doff] = Math.round(dd[doff] * (1 - sa) + 20 * sa);
      dd[doff + 1] = Math.round(dd[doff + 1] * (1 - sa) + 12 * sa);
      dd[doff + 2] = Math.round(dd[doff + 2] * (1 - sa) + 38 * sa);
    }
  }
}

function drawQrStamp(text, pixelSize = 180) {
  const { size, modules } = encodeQr(text);
  const img = makeImg(pixelSize, pixelSize, 255, 255, 255, 0);
  const quiet = 2, total = size + quiet * 2;
  const cell = pixelSize / total;
  for (let y = 0; y < pixelSize; y++) {
    for (let x = 0; x < pixelSize; x++) {
      const dist = roundedRectMaskDist(x, y, pixelSize, pixelSize, Math.round(pixelSize * 0.08));
      if (dist > 0.7) continue;
      const edgeA = clamp(0.7 - dist, 0, 1);
      const o = (y * pixelSize + x) * 4;
      let r = 255, g = 255, b = 255;
      const mr = Math.floor(y / cell) - quiet, mc = Math.floor(x / cell) - quiet;
      if (mr >= 0 && mr < size && mc >= 0 && mc < size && modules[mr * size + mc]) {
        r = 43; g = 34; b = 80;
      } else if (dist > -3.5) {
        r = 225; g = 216; b = 242;
      }
      img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b;
      img.data[o + 3] = Math.round(edgeA * 255);
    }
  }
  return img;
}

function drawCornerBrackets(dst, inset = 36, len = 44, thick = 4, rgb = [255, 244, 214]) {
  const w = dst.width, h = dst.height;
  const plot = (x, y) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const o = (y * w + x) * 4;
    dst.data[o] = rgb[0]; dst.data[o + 1] = rgb[1]; dst.data[o + 2] = rgb[2];
  };
  const seg = (x0, y0, x1, y1) => {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) {
      for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) plot(x, y);
    }
  };
  // Top-left, Top-right, Bottom-left, Bottom-right
  seg(inset, inset, inset + len, inset + thick);
  seg(inset, inset, inset + thick, inset + len);
  seg(w - inset - len, inset, w - inset, inset + thick);
  seg(w - inset - thick, inset, w - inset, inset + len);
  seg(inset, h - inset - thick, inset + len, h - inset);
  seg(inset, h - inset - len, inset + thick, h - inset);
  seg(w - inset - len, h - inset - thick, w - inset, h - inset);
  seg(w - inset - thick, h - inset - len, w - inset, h - inset);
}

async function savePng(filename, img, dir = OUT_DIR) {
  const buf = makePng(img.width, img.height, (x, y) => {
    const o = (y * img.width + x) * 4;
    return [img.data[o], img.data[o + 1], img.data[o + 2], img.data[o + 3]];
  });
  const outPath = path.join(dir, filename);
  await fs.writeFile(outPath, buf);
  return { outPath, bytes: buf.length };
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });

  // 1. Generate raw algorithmic samples
  const alpsRaw = renderSamplePixels('golden-alps', 0.8);
  const vintageRaw = renderSamplePixels('vintage-harbour', 0.8);
  const terrariumRaw = renderSamplePixels('studio-terrarium', 0.75);
  const sakuraRaw = renderSamplePixels('sakura-twilight', 0.8);

  await savePng('01-golden-alps-raw.png', alpsRaw);
  await savePng('02-vintage-harbour-bw-raw.png', vintageRaw);
  await savePng('03-studio-terrarium-raw.png', terrariumRaw);

  // 2. Edit 1: AI Old-Photo Restore + AI Colorizer + Curves S-Curve (50/50 split comparison)
  const colorized = cloneImg(vintageRaw);
  aiRestoreOldPhoto(colorized);
  aiColorizePhoto(colorized, { strength: 1 });
  applyPipeline(colorized, {
    adjust: { vibrance: 28, contrast: 8, clarity: 14 },
    curves: { rgb: [[0, 0], [0.24, 0.21], [0.76, 0.81], [1, 1]] },
  });
  const split = cloneImg(vintageRaw);
  const midX = Math.floor(split.width / 2), midY = Math.floor(split.height / 2);
  for (let y = 0; y < split.height; y++) {
    for (let x = 0; x < split.width; x++) {
      const o = (y * split.width + x) * 4;
      if (x >= midX) {
        split.data[o] = colorized.data[o];
        split.data[o + 1] = colorized.data[o + 1];
        split.data[o + 2] = colorized.data[o + 2];
      }
      if (Math.abs(x - midX) <= 2) {
        split.data[o] = 255; split.data[o + 1] = 255; split.data[o + 2] = 255;
      }
      if (Math.abs(x - midX) + Math.abs(y - midY) <= 14) {
        const edge = Math.abs(x - midX) + Math.abs(y - midY) > 10;
        split.data[o] = edge ? 58 : 255;
        split.data[o + 1] = edge ? 46 : 255;
        split.data[o + 2] = edge ? 102 : 255;
      }
    }
  }
  await savePng('edit-01-vintage-colorized-split.png', split);

  // 3. Extract AI Cutout on Studio Terrarium + Generate AI Sticker & QR
  const cutMask = aiRemoveBackground(terrariumRaw, { sensitivity: 54 });
  const terrCutout = cloneImg(terrariumRaw);
  for (let p = 0; p < cutMask.length; p++) terrCutout.data[p * 4 + 3] = cutMask[p];

  const sticker = aiMakeStickerData(200, 'cute corgi party hat');
  const qr = drawQrStamp('PixelBloom Studio 2026 - 100% Local AI', 164);

  // 4. Edit 2: AI Cutout + Dusk Backdrop Poster showing large + small resized botanical cutout & Alps card
  const poster2 = resizeCoverBilinear(alpsRaw, 900, 1120);
  applyPipeline(poster2, {
    adjust: { temperature: -16, contrast: 14, shadows: 18, clarity: 12 },
    focus: { mode: 'radial', cx: 0.45, cy: 0.5, rx: 0.42, ry: 0.44, blur: 68, dim: 18 },
  });
  const bigCut = resizeContainBilinear(terrCutout, 460, 575);
  const smallCut = resizeContainBilinear(terrCutout, 190, 238);
  drawFramedPhoto(poster2, resizeCoverBilinear(sakuraRaw, 420, 290), 265, 310, 420, 290, { radius: 18, borderW: 10 });
  drawCutoutShadow(poster2, bigCut, 390, 390);
  compositeOver(poster2, bigCut, 390, 390);
  // Floating miniature "Made smaller" cutout preview on white card at bottom-left
  const miniCard = makeImg(230, 270, 255, 255, 255, 255);
  drawFramedPhoto(poster2, miniCard, 175, 895, 210, 250, { radius: 20, borderW: 4, shadowBlur: 18, shadowY: 10 });
  compositeOver(poster2, smallCut, 80, 775);
  compositeOver(poster2, sticker, 675, 48);
  compositeOver(poster2, qr, 690, 912);
  drawCornerBrackets(poster2, 28, 38, 4, [255, 255, 255]);
  await savePng('edit-02-terrarium-cutout-poster.png', poster2);

  // 5. Edit 3: Full Studio Showcase Poster (Depth-blurred Sakura Twilight + Warm Graded Resized Alps + Terrarium Cutout + Corgi AI Sticker + QR Stamp)
  const showcase = resizeCoverBilinear(sakuraRaw, 900, 1125);
  const depthMask = estimateDepthMap(showcase);
  applyPipeline(showcase, {
    focus: { mode: 'subject', blur: 60, dim: 12 },
    maskAlpha: depthMask,
  });
  const alpsGraded = cloneImg(alpsRaw);
  applyPipeline(alpsGraded, {
    filter: 'warm',
    filterAmount: 60,
    adjust: { vibrance: 32, clarity: 16, contrast: 8 },
    curves: { rgb: [[0, 0], [0.25, 0.21], [0.75, 0.81], [1, 1]] },
  });
  drawFramedPhoto(showcase, alpsGraded, 450, 465, 680, 453, { radius: 24, borderW: 12, shadowBlur: 28, shadowY: 16 });
  const cornerCut = resizeContainBilinear(terrCutout, 256, 320);
  drawCutoutShadow(showcase, cornerCut, 48, 765);
  compositeOver(showcase, cornerCut, 48, 765);
  compositeOver(showcase, sticker, 665, 58);
  compositeOver(showcase, qr, 688, 914);
  drawCornerBrackets(showcase, 32, 42, 4, [255, 245, 224]);
  await savePng('edit-03-sakura-showcase-composite.png', showcase);

  // 6. Edit 4: Offline Living Envelope HTML Card wrapping Edit 3
  const showcaseBuf = await fs.readFile(path.join(OUT_DIR, 'edit-03-sakura-showcase-composite.png'));
  const html = buildInteractiveCardHtml({
    title: 'PixelBloom Studio Showcase Card',
    cardDataUrl: `data:image/png;base64,${showcaseBuf.toString('base64')}`,
    insideHeading: 'Crafted 100% Locally',
    insideMessage: 'Resized Hero Golden Alps, AI Depth-Blurred Sakura Twilight backdrop, AI Terrarium cutout, Corgi sticker and local QR code.',
    sender: 'PixelBloom Studio',
    accent: '#7a3cc9',
    scratchSecret: 'Zero API Keys - Pure Inbuilt AI',
  });
  await fs.writeFile(path.join(OUT_DIR, 'edit-04-living-card.html'), html, 'utf8');

  // 7. Social Open Graph / Twitter preview card (1200x630) in public/og-card.png
  const og = resizeCoverBilinear(sakuraRaw, 1200, 630);
  applyPipeline(og, { focus: { mode: 'radial', cx: 0.5, cy: 0.5, rx: 0.45, ry: 0.45, blur: 55, dim: 18 } });
  drawFramedPhoto(og, alpsGraded, 345, 315, 510, 340, { radius: 22, borderW: 12, shadowBlur: 26, shadowY: 14 });
  drawFramedPhoto(og, split, 875, 295, 430, 286, { radius: 18, borderW: 10, shadowBlur: 22, shadowY: 12 });
  const ogCut = resizeContainBilinear(terrCutout, 180, 225);
  drawCutoutShadow(og, ogCut, 965, 372);
  compositeOver(og, ogCut, 965, 372);
  compositeOver(og, resizeContainBilinear(sticker, 148, 148), 1018, 34);
  drawCornerBrackets(og, 26, 36, 4, [255, 245, 224]);
  await savePng('og-card.png', og, path.join(ROOT, 'public'));

  console.log(`Rendered showcase outputs to ${OUT_DIR}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
