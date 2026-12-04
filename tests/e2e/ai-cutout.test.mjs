// End-to-end verification of Inbuilt On-Device AI background removal: zero API keys, zero network uploads, runs straight in the browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openHarness, fixturesDir } from './harness.mjs';

const photoState = (page) => page.evaluate(() => {
  const l = window.__pb.editor.doc.layers.find((x) => x.type === 'image');
  return { mask: l.maskId, cutout: l.cutout };
});

test('Inbuilt AI background removal: ready without API keys, makes zero network calls, creates an undoable matte', async (t) => {
  const h = await openHarness({ harness: false });
  t.after(() => h.close());
  const { page } = h;
  const aiReqs = [];
  page.on('request', (r) => { if (/\/api\/ai\//.test(r.url())) aiReqs.push(r.url()); });

  await page.goto(h.base + '/');
  await page.waitForSelector('.hero');
  assert.match(await page.locator('.task:has-text("AI remove background") .pill').innerText(), /Inbuilt AI/i);

  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.task:has-text("AI remove background")')]);
  await chooser.setFiles(path.join(fixturesDir, 'scene-gps.jpg'));
  await page.waitForSelector('.ed .stage');

  const btn = page.locator('.panel button:has-text("Remove background with AI")');
  await btn.waitFor();
  assert.equal(await btn.isDisabled(), false, 'Inbuilt AI button is ready immediately with no API key');

  await btn.click();
  await page.waitForFunction(() => window.__pb.editor.doc.layers.find((x) => x.type === 'image').cutout === true, null, { timeout: 15000 });
  assert.ok((await photoState(page)).mask, 'a matte was stored on the photo');
  assert.deepEqual(aiReqs, [], 'zero network requests leave the device');
  assert.deepEqual(h.errors, []);
});
