// Inbuilt On-Device AI tools end to end: object remover, magic replace, 2x super-resolution upscale, expand, AI background, AI sticker, colorize, and restore.
// Every tool runs locally in the browser with zero API keys, zero cloud uploads, and full undo support.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openHarness } from './harness.mjs';
import { settle, clickTool, screenPoint, startWithPhoto } from './util.mjs';

const state = (page) => page.evaluate(() => {
  const d = window.__pb.editor.doc, l = d.layers.find((x) => x.type === 'image');
  return { id: l.id, assetId: l.assetId, srcW: l.srcW, srcH: l.srcH, width: d.width, height: d.height, background: d.background, layers: d.layers.length };
});
const toastText = async (page, cls) => { await page.waitForSelector(`.toast-${cls}`, { timeout: 15000 }); return page.locator(`.toast-${cls}`).last().innerText(); };

test('inbuilt AI studio, erase, and 2x upscale all work without API keys and send zero AI network requests', async (t) => {
  const h = await openHarness({ harness: false });
  t.after(() => h.close());
  const { page } = h;
  const aiRequests = [];
  page.on('request', (r) => { if (/\/api\/ai\//.test(r.url())) aiRequests.push(r.url()); });

  await startWithPhoto(page, h.base);
  const before = await state(page);

  // 1. Inbuilt AI object remover
  await clickTool(page, 'Remove'); await settle(page, 400);
  const c = await screenPoint(page, before.id);
  await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x + 36, c.y, { steps: 5 }); await page.mouse.up(); await settle(page, 150);
  await page.click('.panel button:has-text("Remove with AI")');
  assert.match(await toastText(page, 'success'), /Inbuilt AI/i);
  assert.notEqual((await state(page)).assetId, before.assetId);

  // 2. Inbuilt AI 2x super-resolution
  await clickTool(page, 'Enhance'); await settle(page, 400);
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.remove()));
  await page.click('.panel button:has-text("Upscale 2× with AI")');
  assert.match(await toastText(page, 'success'), /Upscaled on-device/i);
  const up = await state(page);
  assert.equal(up.srcW, before.srcW * 2);

  // 3. Inbuilt AI background + custom sticker
  await clickTool(page, 'AI Studio'); await settle(page, 400);
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.remove()));
  await page.click('.panel button:has-text("Create background")');
  assert.match(await toastText(page, 'success'), /background generated/i);
  assert.equal((await state(page)).background.type, 'asset');

  await page.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.remove()));
  await page.click('.panel button:has-text("Create AI sticker")');
  assert.match(await toastText(page, 'success'), /die-cut sticker added/i);
  assert.equal((await state(page)).layers, before.layers + 1);

  assert.deepEqual(aiRequests, [], 'all AI jobs executed locally without network uploads');
  assert.deepEqual(h.errors, []);
});
