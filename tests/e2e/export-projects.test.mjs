// Export and saved-project acceptance tests in a real browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openHarness } from './harness.mjs';
import { fx, startWithPhoto, settle, layers, layerOf, setRange, clickTool, sleep } from './util.mjs';
import { sniffImage, readJpegMeta, readZip } from '../../public/js/core/binary.js';

const open = async (t, opts) => { const h = await openHarness({ harness: false, ...opts }); t.after(() => h.close()); return h; };
const noErrors = (h) => assert.deepEqual(h.errors.filter((e) => !/Failed to load resource.*(40\d|50\d)/.test(e)), []);
const exportWith = async (page, pick) => {
  await page.click('.ed-top button:has-text("Export")'); await page.waitForSelector('dialog[open] .export-canvas'); await page.waitForTimeout(500);
  await pick?.(); const [dl] = await Promise.all([page.waitForEvent('download'), page.click('dialog[open] button:has-text("Download")')]);
  const file = (await dl.path()); return { name: dl.suggestedFilename(), bytes: new Uint8Array(fs.readFileSync(file)) };
};
const seg = (page, label) => page.click(`dialog[open] .seg-btn:has-text("${label}")`);
const pngInfo = (b) => ({ w: new DataView(b.buffer, b.byteOffset).getUint32(16), h: new DataView(b.buffer, b.byteOffset).getUint32(20), colorType: b[25] });

test('export: PNG, JPEG and WebP downloads are real images of the right size, with location data removed', async (t) => {
  const h = await open(t), { page } = h;
  await startWithPhoto(page, h.base, 'scene-gps.jpg');
  const doc = await page.evaluate(() => ({ w: window.__pb.editor.doc.width, h: window.__pb.editor.doc.height }));

  await page.click('.ed-top button:has-text("Export")'); await page.waitForSelector('dialog[open] .export-canvas');
  const text = await page.innerText('dialog[open]');
  assert.match(text, new RegExp(`${doc.w} × ${doc.h} px`), 'the dialog states the exact export size');
  assert.match(text, /Location and camera info removed/, 'the dialog says metadata is removed');
  assert.match(text, /Share links are not offered/, 'it explains why there is no share link');
  assert.equal(await page.locator('dialog[open] :text("Copy link")').count(), 0, 'no copy-link button is offered for a design that is not stored online');
  const px = await page.evaluate(() => { const c = document.querySelector('.export-canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / (d.length / 4) / 3; });
  assert.ok(px > 20 && px < 240, 'the preview shows the final image');
  await page.keyboard.press('Escape');

  const jpg = await exportWith(page);
  assert.match(jpg.name, /\.jpg$/); const ji = sniffImage(jpg.bytes);
  assert.equal(ji.type, 'jpeg'); assert.deepEqual([ji.width, ji.height], [doc.w, doc.h]);
  assert.deepEqual(readJpegMeta(jpg.bytes), { hasExif: false, hasGps: false, orientation: 1 }, 'the exported JPEG carries no EXIF or GPS data');

  const png = await exportWith(page, () => seg(page, 'PNG'));
  assert.match(png.name, /\.png$/); assert.equal(sniffImage(png.bytes).type, 'png'); assert.equal(pngInfo(png.bytes).w, doc.w);

  const webp = await exportWith(page, () => seg(page, 'WebP'));
  assert.match(webp.name, /\.webp$/); assert.equal(sniffImage(webp.bytes).type, 'webp');

  const x2 = await exportWith(page, async () => { await seg(page, 'PNG'); await page.selectOption('dialog[open] select', '2'); await page.waitForTimeout(600); });
  assert.deepEqual([pngInfo(x2.bytes).w, pngInfo(x2.bytes).h], [doc.w * 2, doc.h * 2], 'Double size exports at twice the pixels');

  const custom = await exportWith(page, async () => { await seg(page, 'PNG'); await page.selectOption('dialog[open] select', 'width'); await page.fill('dialog[open] input[type=number]', '640'); await page.dispatchEvent('dialog[open] input[type=number]', 'change'); await page.waitForTimeout(500); });
  assert.equal(pngInfo(custom.bytes).w, 640, 'a custom width is honoured');
  assert.equal(pngInfo(custom.bytes).h, Math.round(doc.h * 640 / doc.w));
  noErrors(h);
});

test('export: a transparent background stays see-through in PNG and becomes white in JPEG', async (t) => {
  const h = await open(t), { page } = h;
  await startWithPhoto(page, h.base, 'blob-alpha.png');
  await page.evaluate(() => { const ed = window.__pb.editor; ed.setBackground({ type: 'transparent' }); });
  await clickTool(page, 'Design'); await settle(page);
  const alphaAt = (bytes) => page.evaluate(async (b64) => {
    const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const bmp = await createImageBitmap(new Blob([u])), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
    return { corner: Array.from(g.getImageData(0, 0, 1, 1).data), w: bmp.width, h: bmp.height };
  }, Buffer.from(bytes).toString('base64'));
  const png = await exportWith(page, async () => { await seg(page, 'PNG'); });
  assert.equal(pngInfo(png.bytes).colorType, 6, 'PNG keeps an alpha channel');
  assert.equal((await alphaAt(png.bytes)).corner[3], 0, 'the corner of the exported PNG is transparent');
  const jpg = await exportWith(page, async () => { await seg(page, 'JPEG'); });
  const c = (await alphaAt(jpg.bytes)).corner; assert.ok(c[0] > 240 && c[1] > 240 && c[2] > 240 && c[3] === 255, 'JPEG has no transparency, so the background becomes white');
  noErrors(h);
});

test('projects: autosave, reopen after a reload, rename, duplicate, download, import and delete', async (t) => {
  const h = await open(t), { page } = h;
  await startWithPhoto(page, h.base, 'scene.jpg');
  await clickTool(page, 'Text'); await page.click('.text-style >> nth=0'); await page.fill('textarea[aria-label="Text"]', 'Saved words'); await settle(page, 300);
  await page.fill('.ed-top input[aria-label="Design name"]', 'Beach day'); await page.press('.ed-top input[aria-label="Design name"]', 'Enter');
  await page.waitForFunction(() => document.querySelector('.save-state')?.textContent.includes('Saved'), null, { timeout: 8000 });

  // survive a full reload (this is the "guest local save")
  await page.goto(h.base + '/#/projects'); await page.reload(); await page.waitForSelector('.tcard.proj');
  assert.equal(await page.locator('.tcard.proj').count(), 1);
  assert.match(await page.innerText('.tcard.proj'), /Beach day/);
  assert.ok(await page.locator('.tcard.proj .thumb img').count(), 'the project has a thumbnail');
  assert.match(await page.innerText('main'), /1 project/);

  await page.click('.tcard.proj button[aria-label^="Open"]'); await page.waitForSelector('.ed canvas.stage');
  await page.waitForFunction(() => window.__pb.editor.doc.layers.length === 2);
  const reopened = await layers(page);
  assert.deepEqual(reopened.map((l) => l.type), ['image', 'text']); assert.equal(reopened[1].text, 'Saved words', 'the text is back');
  assert.ok(await page.evaluate(() => !!window.__pb.assets.get(window.__pb.editor.doc.layers[0].assetId)), 'the photo itself was restored from the browser store');
  const lum = await page.evaluate(() => { const { stage } = window.__pb.current; const c = stage.canvas, d = c.getContext('2d').getImageData(c.width * 0.3, c.height * 0.3, 40, 40).data; return d[0] + d[1] + d[2]; });
  assert.ok(lum > 0, 'the reopened photo is drawn');

  // project menu: rename, duplicate
  await page.goto(h.base + '/#/projects'); await page.waitForSelector('.tcard.proj');
  await page.click('button[aria-label^="Options for"]'); await page.click('dialog[open] button:has-text("Rename")'); await page.waitForSelector('dialog[open] input');
  await page.fill('dialog[open] input', 'Renamed trip'); await page.click('dialog[open] button:has-text("Save")');
  await page.waitForFunction(() => document.querySelector('.tcard.proj')?.textContent.includes('Renamed trip'));
  await page.click('button[aria-label^="Options for"]'); await page.click('dialog[open] button:has-text("Duplicate")');
  await page.waitForFunction(() => document.querySelectorAll('.tcard.proj').length === 2);

  // download the project file and check what is inside
  await page.click('button[aria-label^="Options for Renamed trip"] >> nth=0');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('dialog[open] button:has-text("Download project file")')]);
  assert.match(dl.suggestedFilename(), /\.pbloom$/); const pbPath = await dl.path();
  const entries = await readZip(new Uint8Array(fs.readFileSync(pbPath))); const names = entries.map((e) => e.name);
  assert.ok(names.includes('project.json') && names.some((n) => n.startsWith('assets/')), `project file holds the design and its photo (${names.join(', ')})`);

  // import it back: a third project appears in the list (with a thumbnail) and opens with its photo
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('button:has-text("Import project file")')]);
  await chooser.setFiles(pbPath);
  await page.waitForFunction(() => document.querySelectorAll('.tcard.proj').length === 3); await page.waitForSelector('.toast-success');
  assert.match(await page.locator('.toast-success').last().innerText(), /Imported/);
  await page.waitForFunction(() => document.querySelectorAll('.tcard.proj .thumb img').length === 3, null, { timeout: 8000 });
  await page.click('.tcard.proj button[aria-label^="Open"] >> nth=0'); await page.waitForSelector('.ed canvas.stage');
  await page.waitForFunction(() => window.__pb.editor.doc.layers.length === 2);
  assert.ok(await page.evaluate(() => !!window.__pb.assets.get(window.__pb.editor.doc.layers[0].assetId)), 'the imported project has its photo');
  await page.goto(h.base + '/#/projects'); await page.waitForFunction(() => document.querySelectorAll('.tcard.proj').length === 3);

  // a damaged or foreign file is refused with a message
  const [c2] = await Promise.all([page.waitForEvent('filechooser'), page.click('button:has-text("Import project file")')]);
  await c2.setFiles(fx('not-an-image.png')); await page.waitForSelector('.toast-error');
  assert.match(await page.locator('.toast-error').last().innerText(), /Could not import/);

  // delete one (cancel first, then confirm)
  await page.click('button[aria-label^="Options for"] >> nth=0'); await page.click('dialog[open] button:has-text("Delete")');
  await page.waitForSelector('dialog[open] button:has-text("Cancel")'); await page.click('dialog[open] button:has-text("Cancel")'); await sleep(200);
  assert.equal(await page.locator('.tcard.proj').count(), 3, 'cancelling keeps the project');
  await page.click('button[aria-label^="Options for"] >> nth=0'); await page.click('dialog[open] button:has-text("Delete")');
  await page.click('dialog[open] button.btn-danger'); await page.waitForFunction(() => document.querySelectorAll('.tcard.proj').length === 2);
  assert.match(await page.innerText('main'), /2 projects/);
  noErrors(h);
});

test('leaving the editor right after a change still saves it', async (t) => {
  const h = await open(t), { page } = h;
  await startWithPhoto(page, h.base);
  await clickTool(page, 'Elements'); await page.click('button[title="Add star"]');
  await page.click('.ed-top a[aria-label="Home"]'); await page.waitForSelector('.hero'); await sleep(500);
  await page.reload(); await page.waitForSelector('.hero'); await page.waitForSelector('.card-grid .tcard', { timeout: 5000 });
  await page.click('.card-grid .tcard'); await page.waitForSelector('.ed canvas.stage');
  await page.waitForFunction(() => window.__pb.editor.doc.layers.some((l) => l.type === 'shape'));
  assert.equal((await layerOf(page, 'shape')).length, 1, 'the star added just before leaving was saved');
  void setRange;
  noErrors(h);
});
