import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSaliencyMap,
  autoCutoutOnDevice,
  detectFacesOnDevice,
  detectSensitiveRegions,
  findFocalPoint,
  smartCoverCrop,
  transferColorGrade,
  estimateDepthMap,
} from '../public/js/core/vision.js';
import {
  aiRemoveBackground,
  aiEraseObject,
  aiMagicReplace,
  aiSuperUpscale,
  aiOutpaintExpand,
  aiGenerateBackgroundData,
  aiMakeStickerData,
  aiColorizePhoto,
  aiRestoreOldPhoto,
  aiPortraitRetouch,
  aiWriteWishes,
} from '../public/js/core/local-ai.js';
import { encodeQr } from '../public/js/core/qr.js';
import { encodeRecipeDna, decodeRecipeDna } from '../public/js/core/recipe-dna.js';
import { newDoc, createLayer, findLayer, validateDoc, sanitizeLayer, docAssetIds, COLLAGE_LAYOUTS } from '../public/js/core/doc.js';
import { createEditor } from '../public/js/core/editor.js';
import { SAMPLES, renderSamplePixels } from '../public/js/data/samples.js';
import { buildInteractiveCardHtml, escHtml } from '../public/js/core/card-export.js';

function makeImg(w, h, fill = [240, 244, 250, 255]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = fill[0]; data[i + 1] = fill[1]; data[i + 2] = fill[2]; data[i + 3] = fill[3];
  }
  return { width: w, height: h, data };
}

function paintRect(img, x0, y0, rw, rh, rgba) {
  const { width: w, height: h, data } = img;
  for (let y = Math.max(0, y0); y < Math.min(h, y0 + rh); y++) {
    for (let x = Math.max(0, x0); x < Math.min(w, x0 + rw); x++) {
      const o = (y * w + x) * 4;
      data[o] = rgba[0]; data[o + 1] = rgba[1]; data[o + 2] = rgba[2]; data[o + 3] = rgba[3] ?? 255;
    }
  }
}

test('vision: saliency, autoCutoutOnDevice, focal point and smartCoverCrop isolate off-center subjects', () => {
  const img = makeImg(80, 60, [235, 240, 248, 255]);
  paintRect(img, 48, 16, 20, 28, [215, 32, 58, 255]);

  const sal = computeSaliencyMap(img);
  assert.equal(sal.length, 80 * 60);
  assert.ok(sal[30 * 80 + 58] > sal[5 * 80 + 5] + 0.35);

  const fp = findFocalPoint(img);
  assert.ok(fp.x > 0.58);

  const crop = smartCoverCrop(img, 80, 60, 100, 100);
  assert.ok(crop.x > 0.16);

  const centered = makeImg(72, 72, [235, 242, 250, 255]);
  paintRect(centered, 22, 20, 28, 32, [210, 45, 35, 255]);
  const alpha = autoCutoutOnDevice(centered);
  assert.ok(alpha[2 * 72 + 2] < 40);
  assert.ok(alpha[36 * 72 + 36] > 210);
});

test('vision: detectFacesOnDevice, detectSensitiveRegions, transferColorGrade and estimateDepthMap', () => {
  const portrait = makeImg(96, 96, [45, 85, 140, 255]);
  paintRect(portrait, 32, 24, 32, 38, [216, 162, 132, 255]);
  paintRect(portrait, 38, 34, 6, 4, [38, 28, 24, 255]);
  paintRect(portrait, 52, 34, 6, 4, [38, 28, 24, 255]);
  assert.ok(detectFacesOnDevice(portrait).length >= 1);

  const car = makeImg(120, 80, [110, 120, 135, 255]);
  paintRect(car, 30, 50, 60, 14, [248, 248, 248, 255]);
  for (let x = 34; x < 86; x += 4) paintRect(car, x, 52, 2, 10, [15, 15, 20, 255]);
  assert.ok(detectSensitiveRegions(car).length >= 1);

  const target = makeImg(32, 32, [90, 130, 200, 255]);
  const ref = makeImg(32, 32, [225, 145, 65, 255]);
  transferColorGrade(target, ref, { strength: 0.9, preserveLuma: 0.2 });
  assert.ok(target.data[0] > target.data[2]);

  const scene = makeImg(64, 64, [185, 195, 205, 255]);
  for (let y = 34; y < 58; y++) for (let x = 20; x < 44; x++) {
    paintRect(scene, x, y, 1, 1, (x + y) % 2 ? [230, 60, 40, 255] : [40, 20, 25, 255]);
  }
  const depth = estimateDepthMap(scene);
  assert.ok(depth[46 * 64 + 32] > depth[8 * 64 + 8] + 60);
});

test('inbuilt AI (zero API keys): cutout, pyramid erase, magic replace, 2x IBP upscale, and outpaint', () => {
  // 1. aiRemoveBackground
  const pic = makeImg(72, 72, [238, 245, 252, 255]);
  paintRect(pic, 20, 18, 32, 36, [212, 42, 68, 255]);
  const matte = aiRemoveBackground(pic);
  assert.ok(matte[3 * 72 + 3] < 35, 'border background cut cleanly');
  assert.ok(matte[36 * 72 + 36] > 220, 'foreground subject preserved');

  // Pre-transparent border should safely preserve foreground alpha without treating alpha=0 as black bg
  const alphaPic = makeImg(40, 40, [0, 0, 0, 0]);
  paintRect(alphaPic, 12, 12, 16, 16, [20, 20, 20, 255]);
  const matteAlpha = aiRemoveBackground(alphaPic);
  assert.equal(matteAlpha[0], 0);
  assert.equal(matteAlpha[20 * 40 + 20], 255);

  // 2. aiEraseObject removes dark blemish spot onto clean surrounding sky
  const sky = makeImg(80, 80, [120, 175, 235, 255]);
  paintRect(sky, 34, 34, 12, 12, [20, 15, 15, 255]);
  const mask = new Uint8ClampedArray(80 * 80);
  for (let y = 33; y <= 46; y++) for (let x = 33; x <= 46; x++) mask[y * 80 + x] = 255;
  aiEraseObject(sky, mask);
  const mid = (40 * 80 + 40) * 4;
  assert.ok(sky.data[mid + 2] > 200 && sky.data[mid] > 95, `dark spot erased back to sky (${sky.data[mid]},${sky.data[mid + 1]},${sky.data[mid + 2]})`);

  // 3. aiMagicReplace synthesizes prompt elements into painted mask
  const grass = makeImg(80, 80, [85, 150, 90, 255]);
  aiMagicReplace(grass, mask, 'bright yellow sunflowers');
  let changed = 0;
  for (let y = 34; y < 46; y++) for (let x = 34; x < 46; x++) {
    const o = (y * 80 + x) * 4;
    if (Math.abs(grass.data[o] - 85) + Math.abs(grass.data[o + 1] - 150) > 25) changed++;
  }
  assert.ok(changed > 15, 'magic replace painted new prompt elements inside mask');

  // 4. aiSuperUpscale 2x Lanczos-3 + IBP
  const small = makeImg(28, 20, [60, 120, 210, 255]);
  paintRect(small, 8, 5, 12, 10, [245, 195, 55, 255]);
  const up = aiSuperUpscale(small, { scale: 2, iterations: 3 });
  assert.equal(up.width, 56);
  assert.equal(up.height, 40);
  const centerUp = (20 * 56 + 28) * 4;
  assert.ok(up.data[centerUp] > 220 && up.data[centerUp + 2] < 90, 'upscaled image preserves sharp interior colours');

  // 5. aiOutpaintExpand preserves original center & synthesizes seamless borders
  const expanded = aiOutpaintExpand(small, { left: 10, right: 10, up: 6, down: 6, prompt: 'soft clouds' });
  assert.equal(expanded.width, 48);
  assert.equal(expanded.height, 32);
  // Original center pixel (14, 10) is now at (24, 16)
  const exMid = (16 * 48 + 24) * 4;
  assert.equal(expanded.data[exMid], 245);
  assert.equal(expanded.data[0 + 3], 255, 'expanded border is opaque and filled');
});

test('inbuilt AI (zero API keys): scene background, die-cut sticker, B&W colorize, vintage restore, portrait retouch, and 7-lang wishes', () => {
  // 6. aiGenerateBackgroundData
  const bg = aiGenerateBackgroundData(96, 64, 'midnight aurora galaxy stars');
  assert.equal(bg.width, 96);
  assert.equal(bg.height, 64);
  assert.equal(bg.data[3], 255);

  // 7. aiMakeStickerData: transparent corners, opaque center + white die-cut border
  const stk = aiMakeStickerData(128, 'cute pink heart party hat');
  assert.equal(stk.width, 128);
  assert.equal(stk.height, 128);
  assert.equal(stk.data[0 + 3], 0, 'outer corner of die-cut sticker is transparent');
  assert.equal(stk.data[(64 * 128 + 64) * 4 + 3], 255, 'sticker center is opaque');

  // 8. aiColorizePhoto adds realistic chroma to pure monochrome image
  const bw = makeImg(64, 64, [150, 150, 150, 255]);
  paintRect(bw, 0, 0, 64, 24, [195, 195, 195, 255]); // smooth upper sky
  aiColorizePhoto(bw);
  const skyPx = (8 * 64 + 32) * 4;
  assert.ok(bw.data[skyPx + 2] > bw.data[skyPx] + 8, `upper sky gained blue chroma (${bw.data[skyPx]},${bw.data[skyPx + 1]},${bw.data[skyPx + 2]})`);

  // 9. aiRestoreOldPhoto heals thin white scratch streak & neutralizes sepia cast, leaving transparent cutout edges intact
  const old = makeImg(64, 64, [175, 155, 115, 255]); // yellowed aged paper tone
  paintRect(old, 10, 20, 25, 25, [85, 72, 52, 255]); // dark coat area for tonal range
  paintRect(old, 0, 0, 8, 64, [0, 0, 0, 0]); // transparent left strip
  for (let y = 12; y < 52; y++) paintRect(old, 32, y, 1, 1, [255, 255, 255, 255]); // 1px bright scan scratch
  aiRestoreOldPhoto(old);
  const healedScratch = (30 * 64 + 32) * 4;
  assert.ok(old.data[healedScratch] < 220, `1px white scratch was detected and healed (${old.data[healedScratch]})`);
  assert.equal(old.data[(30 * 64 + 7) * 4 + 3], 0, 'transparent cutout boundary preserved');

  // 10. aiPortraitRetouch reduces blotchy mid-frequency noise on skin tones
  const skin = makeImg(48, 48, [212, 160, 132, 255]);
  paintRect(skin, 20, 20, 4, 4, [182, 128, 104, 255]); // blotch
  const beforeDiff = Math.abs(skin.data[(21 * 48 + 21) * 4] - skin.data[(10 * 48 + 10) * 4]);
  aiPortraitRetouch(skin, { amount: 85 });
  const afterDiff = Math.abs(skin.data[(21 * 48 + 21) * 4] - skin.data[(10 * 48 + 10) * 4]);
  assert.ok(afterDiff < beforeDiff, `skin blotchiness smoothed (${beforeDiff} -> ${afterDiff})`);

  // 11. aiWriteWishes weaves personal context in English and Hindi with zero API keys
  const enWishes = aiWriteWishes({ recipient: 'Maya', relationship: 'best_friend', tone: 'heartfelt', language: 'en', length: 'long', age: '30', memory: 'camping in Manali', loves: 'chai and books', from: 'Asha' });
  assert.equal(enWishes.length, 4);
  assert.match(enWishes[0].greeting, /Maya/);
  assert.match(enWishes[0].body, /30/);
  assert.match(enWishes[0].body, /camping in Manali/);
  assert.equal(enWishes[0].from, 'Asha');

  const hiWishes = aiWriteWishes({ recipient: 'आरव', language: 'hi', length: 'long', age: '25', memory: 'गोवा की यात्रा', loves: 'संगीत', from: 'कबीर' });
  assert.equal(hiWishes.length, 4);
  assert.match(hiWishes[0].greeting, /आरव/);
});

test('Set 5 QR encoder, Recipe DNA, photo-filled text, depth focus, booth-4 collage, and XSS-safe Living Card HTML', () => {
  const v1 = encodeQr('HELLO-123');
  assert.equal(v1.version, 1);
  assert.equal(v1.size, 21);
  for (const [r, c] of [[0, 0], [0, 6], [6, 0], [6, 6], [3, 3], [0, 14], [3, 17], [14, 0], [17, 3]]) {
    assert.equal(v1.modules[r * 21 + c], 1);
  }
  assert.deepEqual(v1.modules, encodeQr('HELLO-123').modules);
  assert.throws(() => encodeQr(''), /Enter a link or short message/);

  const dna = encodeRecipeDna({
    name: 'Golden Sunset',
    filter: { id: 'warm', amount: 82 },
    adjust: { vibrance: 35, dehaze: 18, exposure: 10 },
    curves: { rgb: [[0, 0.04], [0.5, 0.56], [1, 0.98]] },
    hsl: { orange: { h: -6, s: 24, l: 8 } },
  });
  const round = decodeRecipeDna(dna);
  assert.equal(round.name, 'Golden Sunset');
  assert.equal(round.filter.id, 'warm');
  assert.equal(round.adjust.vibrance, 35);
  assert.equal(round.hsl.orange.s, 24);

  const txt = sanitizeLayer({ type: 'text', text: 'PARTY', fillAssetId: 'asset_photo_99' });
  const img = sanitizeLayer({ type: 'image', assetId: 'asset_1', focus: { mode: 'depth', blur: 65, rx: 0.3 } });
  const doc = validateDoc({ width: 800, height: 1000, layers: [txt, img] });
  const ids = docAssetIds(doc);
  assert.ok(ids.has('asset_photo_99') && ids.has('asset_1'));
  assert.ok(COLLAGE_LAYOUTS.some((l) => l.id === 'booth-4'));

  assert.equal(escHtml('<script>"hi"&\'x\'</script>'), '&lt;script&gt;&quot;hi&quot;&amp;&#39;x&#39;&lt;/script&gt;');
  const html = buildInteractiveCardHtml({
    title: '<script>alert(1)</script>',
    cardDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    insideHeading: 'Happy <b>Day</b>',
    insideMessage: 'Enjoy!',
    sender: 'Asha',
    scratchSecret: ' Dinner & Cake <3 ',
  });
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(!/https?:\/\//i.test(html));
  assert.ok(!/\bon(?:click|load|error)\s*=/i.test(html));
});

test('createEditor click-to-resize helpers: scaleLayer, setLayerSize, and fitLayerToCanvas', () => {
  const ed = createEditor({ assets: { persistIds: async () => {}, ensure: async () => [] }, renderer: { fitTextHeight: () => 50, prepare: async () => {}, renderDoc: () => {} }, store: null });
  ed.load(newDoc({ width: 1000, height: 1000 }));

  const photo = ed.addPhoto({ id: 'p1', width: 1200, height: 800 }, { fill: false });
  const w0 = photo.w, h0 = photo.h;
  ed.scaleLayer(photo.id, 1.25);
  let cur = findLayer(ed.doc, photo.id);
  assert.equal(Math.round(cur.w), Math.round(w0 * 1.25));
  assert.equal(Math.round(cur.h), Math.round(h0 * 1.25));

  ed.scaleLayer(photo.id, 0.5);
  cur = findLayer(ed.doc, photo.id);
  assert.ok(cur.w < w0 && cur.h < h0);

  ed.setLayerSize(photo.id, 600, null, { keepAspect: true });
  cur = findLayer(ed.doc, photo.id);
  assert.equal(Math.round(cur.w), 600);
  assert.equal(Math.round(cur.h), 400);

  ed.setLayerSize(photo.id, 500, 500, { keepAspect: false });
  cur = findLayer(ed.doc, photo.id);
  assert.deepEqual([Math.round(cur.w), Math.round(cur.h)], [500, 500]);

  ed.fitLayerToCanvas(photo.id, 'small');
  cur = findLayer(ed.doc, photo.id);
  assert.equal(Math.round(cur.w), 420);

  ed.fitLayerToCanvas(photo.id, 'fill');
  cur = findLayer(ed.doc, photo.id);
  assert.deepEqual([cur.w, cur.h], [1000, 1000]);
  assert.ok(cur.crop.w < 1 && cur.crop.x > 0, 'fill cover-crops wide image to square canvas');

  const locked = ed.addPhoto({ id: 'p2', width: 400, height: 400 }, { fill: false });
  ed.update(locked.id, { locked: true });
  const lw = findLayer(ed.doc, locked.id).w;
  ed.scaleLayer(locked.id, 2);
  assert.equal(findLayer(ed.doc, locked.id).w, lw);

  const txt = createLayer('text', { text: 'HELLO', size: 40, w: 300, h: 80, x: 500, y: 500 });
  ed.addLayer(txt);
  ed.scaleLayer(txt.id, 1.5);
  assert.equal(Math.round(findLayer(ed.doc, txt.id).size), 60);
});

test('generated studio samples render cleanly and aiRemoveBackground leaves no halo next to terracotta pot', () => {
  assert.ok(SAMPLES.length >= 5);
  for (const s of SAMPLES) {
    const img = renderSamplePixels(s.id, 0.25);
    assert.equal(img.width, Math.round(s.w * 0.25));
    assert.equal(img.height, Math.round(s.h * 0.25));
    assert.equal(img.data.length, img.width * img.height * 4);
  }
  const bw = renderSamplePixels('vintage-harbour', 0.25);
  assert.equal(bw.data[0], bw.data[1]);
  assert.equal(bw.data[1], bw.data[2]);

  const terr = renderSamplePixels('studio-terrarium', 0.3);
  const alpha = aiRemoveBackground(terr, { sensitivity: 54 });
  // Outer corners & studio region to the right of the pot must be transparent, pot center opaque
  const potCenter = Math.round(terr.height * 0.72) * terr.width + Math.round(terr.width * 0.5);
  const rightMargin = Math.round(terr.height * 0.75) * terr.width + Math.round(terr.width * 0.85);
  assert.ok(alpha[potCenter] > 230, 'terrarium pot center should remain opaque');
  assert.ok(alpha[rightMargin] < 20, 'clean alabaster region beside pot must have no background halo');
});
