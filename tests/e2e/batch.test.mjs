// Batch edit: pick many photos, preview one look, process them in a background worker, cancel, and download a ZIP.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openHarness } from './harness.mjs';
import { fx, sleep } from './util.mjs';
import { readZip, readJpegMeta, sniffImage } from '../../public/js/core/binary.js';

const open = async (t, opts) => { const h = await openHarness({ harness: false, ...opts }); t.after(() => h.close()); return h; };
const noErrors = (h) => assert.deepEqual(h.errors.filter((e) => !/Failed to load resource.*(40\d|50\d)/.test(e)), []);
const addFiles = async (page, files) => { const [c] = await Promise.all([page.waitForEvent('filechooser'), page.click('button:has-text("Choose photos")')]); await c.setFiles(files); };
const spread = (page, i) => page.evaluate((k) => { const c = document.querySelectorAll('.ba-box canvas')[k], d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let m = 0; for (let j = 0; j < d.length; j += 40) m = Math.max(m, Math.abs(d[j] - d[j + 1]), Math.abs(d[j + 1] - d[j + 2])); return m; }, i);

test('batch: add photos, preview a look, process, get a ZIP of clean files', async (t) => {
  const h = await open(t), { page } = h;
  await page.goto(h.base + '/#/batch'); await page.waitForSelector('.dropzone');
  assert.equal(await page.locator('button:has-text("Process photos")').isDisabled(), true, 'nothing to process yet');
  await addFiles(page, [fx('scene.jpg'), fx('scene-gps.jpg'), fx('scene.png'), fx('not-an-image.png')]);
  await page.waitForSelector('.batch-item'); await sleep(800);
  assert.equal(await page.locator('.batch-item').count(), 3, 'three photos were accepted');
  assert.match(await page.locator('.toast-error').last().innerText(), /not-an-image\.png.*supported image/i, 'the bad file was refused with its name and a reason');
  assert.equal(await page.locator('.batch-thumb canvas').count(), 3, 'every photo has a thumbnail');

  // adding the same file again is ignored
  await addFiles(page, [fx('scene.jpg')]); await sleep(400); assert.equal(await page.locator('.batch-item').count(), 3);

  // preview: before is colourful, after is grey
  await page.selectOption('select.input >> nth=0', 'mono'); await sleep(900);
  assert.ok((await spread(page, 0)) > 40, 'the original is in colour'); assert.equal(await spread(page, 1), 0, 'Mono previews as pure grey');
  await page.locator('.batch-pick').nth(1).click(); await sleep(700); assert.match(await page.locator('.batch-item.is-on .batch-name').innerText(), /scene-gps\.jpg/);

  // output settings
  await page.selectOption('select.input >> nth=1', '1080');
  await page.selectOption('select.input >> nth=2', 'png'); assert.equal(await page.locator('.rng:has-text("Quality")').count(), 0, 'PNG has no quality slider');
  await page.selectOption('select.input >> nth=2', 'jpeg'); assert.equal(await page.locator('.rng:has-text("Quality")').count(), 1);

  await page.click('button:has-text("Process photos")'); await page.waitForSelector('.result', { timeout: 40000 });
  assert.equal(await page.locator('.result').count(), 3);
  assert.deepEqual(await page.locator('.result strong').allInnerTexts(), ['scene-edited.jpg', 'scene-gps-edited.jpg', 'scene-edited-2.jpg'], 'output names are unique');
  assert.ok(page.workers().length >= 1, 'the pixel work ran in a background worker');
  assert.match(await page.innerText('.notice-ok'), /Location and camera details are not included/);

  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Download all (ZIP)")')]);
  assert.match(dl.suggestedFilename(), /\.zip$/);
  const entries = await readZip(new Uint8Array(fs.readFileSync(await dl.path()))); assert.equal(entries.length, 3);
  for (const e of entries) {
    const info = sniffImage(e.data); assert.equal(info.type, 'jpeg'); assert.equal(Math.max(info.width, info.height), 1080, 'resized to 1080 px on the long side');
    assert.deepEqual(readJpegMeta(e.data), { hasExif: false, hasGps: false, orientation: 1 }, `${e.name} has no EXIF or GPS`);
  }
  // changing a setting after processing clears the now-stale results
  await page.selectOption('select.input >> nth=2', 'webp'); assert.equal(await page.locator('.result').count(), 0);
  // removing photos and clearing
  await page.locator('.batch-item button[title^="Remove"]').first().click(); assert.equal(await page.locator('.batch-item').count(), 2);
  await page.click('button:has-text("Clear all")'); assert.equal(await page.locator('.batch-item').count(), 0); assert.equal(await page.locator('button:has-text("Process photos")').isDisabled(), true);
  noErrors(h);
});

test('batch: many photos on a phone, cancel part way, then finish; the page never overflows sideways', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-batch-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = Array.from({ length: 14 }, (_, i) => { const f = path.join(dir, `pic-${String(i + 1).padStart(2, '0')}.png`); fs.copyFileSync(fx('scene.png'), f); return f; });
  const h = await open(t, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }), { page } = h;
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await page.goto(h.base + '/#/batch'); await page.waitForSelector('.dropzone');
  await addFiles(page, files); await page.waitForSelector('.batch-item'); await sleep(1200);
  assert.equal(await page.locator('.batch-item').count(), 14); assert.equal(await overflow(), 0);
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.batch-cols .card-box')].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((c) => c.querySelector('h2').textContent)),
    ['1. Photos', 'Preview', '2. Choose a look', '3. Save as', '4. Process'], 'on a phone the preview sits right after the photos');
  await page.mouse.wheel(0, 900); await sleep(250);
  assert.ok(await page.evaluate(() => { const r = document.querySelector('.c-preview').getBoundingClientRect(); return r.top >= 50 && r.top <= 80; }), 'the preview stays in view while the look is adjusted');

  await page.selectOption('select.input >> nth=0', 'vintage'); await page.locator('.toggle:has-text("Auto enhance") .toggle-track').click();
  await page.click('button:has-text("Process photos")'); await page.waitForSelector('.progress-wrap'); await sleep(1200);
  assert.match(await page.locator('.progress-text').innerText(), /Photo \d+ of 14/);
  assert.equal(await page.evaluate(() => !!document.querySelector('[inert]')), true, 'the settings are locked while it runs');
  await page.click('button:has-text("Cancel")'); await sleep(700);
  const partial = await page.locator('.result').count(); assert.ok(partial >= 1 && partial < 14, `stopped part way (${partial} of 14 done)`);
  assert.match(await page.locator('.toast').last().innerText(), /Stopped/); assert.equal(await page.evaluate(() => !!document.querySelector('[inert]')), false, 'the settings unlock again');
  await page.click('button:has-text("Process photos")'); await page.waitForSelector('button:has-text("Download all (ZIP)")', { timeout: 90000 });
  assert.equal(await page.locator('.result').count(), 14); assert.equal(await overflow(), 0);
  assert.ok(page.workers().length <= 1, 'one worker is reused, none are leaked');
  noErrors(h);
});
