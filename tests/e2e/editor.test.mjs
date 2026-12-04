// Editor acceptance tests in a real browser: upload, adjustments and filters, text, shapes and stickers, moving/resizing/rotating,
// layers, undo/redo and keyboard shortcuts. Every assertion is about something a person can see or do.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openHarness } from './harness.mjs';
import { fx, startWithPhoto, settle, stageStats, screenPoint, layers, layerOf, setRange, clickTool } from './util.mjs';

const open = async (t, opts) => { const h = await openHarness({ harness: false, ...opts }); t.after(() => h.close()); return h; };
const noErrors = (h) => assert.deepEqual(h.errors.filter((e) => !/Failed to load resource.*(40\d|50\d)/.test(e)), []);

test('upload: a photo appears on the canvas; unsupported and oversized files are refused with a clear message', async (t) => {
  const h = await open(t), { page } = h;
  await page.goto(h.base + '/'); await page.waitForSelector('.hero');
  for (const [file, message] of [['not-an-image.png', /supported image/i], ['bomb.png', /too large|pixels/i]]) {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.hero button:has-text("Start with a photo")')]);
    await chooser.setFiles(fx(file));
    await page.waitForSelector('.toast-error');
    assert.match(await page.locator('.toast-error').last().innerText(), message, `${file} is refused with a reason`);
    assert.ok(!page.url().includes('#/editor/'), 'no editor is opened for a bad file');
  }
  await startWithPhoto(page, h.base, 'scene-gps.jpg');
  const imgs = await layerOf(page, 'image'); assert.equal(imgs.length, 1);
  const st = await stageStats(page); assert.ok(st.lum > 25 && st.lum < 235 && st.sat > 20, `the stage shows the photo (lum ${st.lum.toFixed(0)}, sat ${st.sat.toFixed(0)})`);
  assert.match(await page.locator('.toast').last().innerText(), /location/i, 'the person is told the photo has location data');
  // dropping a photo on the canvas adds it as a new layer
  await page.evaluate(async () => {
    const bytes = await (await fetch('/__fixtures/scene.png')).arrayBuffer(), file = new File([bytes], 'dropped.png', { type: 'image/png' }), dt = new DataTransfer(); dt.items.add(file);
    document.querySelector('.stage-wrap').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForFunction(() => window.__pb.editor.doc.layers.filter((l) => l.type === 'image').length === 2);
  assert.equal((await layerOf(page, 'image')).length, 2, 'a dropped photo becomes a new layer');
  noErrors(h);
});

test('adjustments and filters visibly change the preview; compare shows the original; reset restores it', async (t) => {
  const h = await open(t), { page } = h;
  await startWithPhoto(page, h.base);
  const before = await stageStats(page);

  await clickTool(page, 'Adjust');
  await setRange(page.locator('.rng:has-text("Brightness") input[type=range]'), 70); await settle(page);
  const bright = await stageStats(page); assert.ok(bright.lum > before.lum + 8, `brightness raises the preview (${before.lum.toFixed(0)} → ${bright.lum.toFixed(0)})`);
  await setRange(page.locator('.rng:has-text("Saturation") input[type=range]'), -100); await settle(page);
  const grey = await stageStats(page); assert.ok(grey.sat < before.sat * 0.3, 'saturation −100 removes the colour');
  assert.equal((await layerOf(page, 'image'))[0].adjust.brightness, 70, 'the value is stored in the design');

  await page.click('button:has-text("Reset")'); await settle(page);
  const reset = await stageStats(page); assert.ok(Math.abs(reset.lum - before.lum) < 3 && Math.abs(reset.sat - before.sat) < 3, 'Reset returns the photo to how it was');

  await page.click('button:has-text("Auto enhance")'); await settle(page);
  const auto = (await layerOf(page, 'image'))[0].adjust; assert.ok(Object.keys(auto).length > 2, 'auto enhance fills in adjustments');
  await page.click('button:has-text("Reset")');

  await clickTool(page, 'Filters');
  await page.click('.filter-grid button[title="Mono"]'); await settle(page);
  const mono = await stageStats(page); assert.ok(mono.sat < 12, `Mono is black and white (sat ${mono.sat.toFixed(1)})`);
  await setRange(page.locator('.rng:has-text("Strength") input[type=range]'), 30); await settle(page);
  const soft = await stageStats(page); assert.ok(soft.sat > mono.sat + 5, 'a lower strength lets some colour back');
  await setRange(page.locator('.rng:has-text("Strength") input[type=range]'), 100); await settle(page);

  // hold to compare: the original shows while pressed, the edit returns on release
  const cmp = page.locator('.compare-btn'); await cmp.waitFor({ state: 'visible' });
  const box = await cmp.boundingBox(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await settle(page, 300);
  const orig = await stageStats(page); assert.ok(orig.sat > 25, 'while holding Compare the colour original is shown');
  await page.mouse.up(); await settle(page, 300);
  assert.ok((await stageStats(page)).sat < 12, 'releasing brings the edit back');

  // a filter can be saved as a style recipe and re-applied
  await page.click('button:has-text("Save current look as recipe")'); await page.waitForSelector('dialog[open] input');
  await page.fill('dialog[open] input', 'Test look'); await page.click('dialog[open] button:has-text("Save")'); await page.waitForTimeout(400);
  await page.click('.filter-grid button[title="Original"]'); await settle(page);
  assert.ok((await stageStats(page)).sat > 25);
  await page.click('button:has-text("Test look")'); await settle(page);
  assert.ok((await stageStats(page)).sat < 12, 'the saved recipe brings the look back');
  noErrors(h);
});

test('text: add, edit, move, resize, rotate, style and delete', async (t) => {
  const h = await open(t), { page } = h;
  await startWithPhoto(page, h.base);
  await clickTool(page, 'Text');
  await page.click('.text-style >> nth=0'); await page.waitForSelector('textarea[aria-label="Text"]');
  let [txt] = await layerOf(page, 'text'); assert.ok(txt, 'a text layer was added');
  await page.fill('textarea[aria-label="Text"]', 'Happy Birthday Asha'); await settle(page, 300);
  [txt] = await layerOf(page, 'text'); assert.equal(txt.text, 'Happy Birthday Asha', 'editing the words updates the design');
  assert.ok(txt.h > 0 && txt.w > 0);

  // move with the mouse
  const start = await screenPoint(page, txt.id);
  await page.mouse.move(start.x, start.y); await page.mouse.down(); await page.mouse.move(start.x + 60, start.y + 40, { steps: 6 }); await page.mouse.up(); await settle(page, 200);
  const moved = (await layerOf(page, 'text'))[0]; assert.ok(Math.abs(moved.x - txt.x) > 20 && Math.abs(moved.y - txt.y) > 10, 'dragging moves the text');

  // resize with a corner handle: the text gets bigger
  const se = await screenPoint(page, txt.id, 'se');
  await page.mouse.move(se.x, se.y); await page.mouse.down(); await page.mouse.move(se.x + 70, se.y + 40, { steps: 6 }); await page.mouse.up(); await settle(page, 200);
  const grown = (await layerOf(page, 'text'))[0]; assert.ok(grown.size > moved.size, `the font grows when the corner is dragged out (${moved.size} → ${grown.size})`);

  // rotate with the rotation handle
  const rot = await screenPoint(page, txt.id, 'rot'), centre = await screenPoint(page, txt.id);
  await page.mouse.move(rot.x, rot.y); await page.mouse.down(); await page.mouse.move(centre.x + 120, centre.y, { steps: 8 }); await page.mouse.up(); await settle(page, 200);
  assert.ok(Math.abs((await layerOf(page, 'text'))[0].rotation) > 20, 'the rotation handle turns the text');

  // styling: font, colour, outline, curve, alignment
  await page.click('.font-opt >> nth=3'); await page.click('button[title="Centre"]');
  await setRange(page.locator('.rng:has-text("Curve") input[type=range]'), 40);
  const styled = (await layerOf(page, 'text'))[0]; assert.equal(styled.curve, 40); assert.equal(styled.align, 'center'); assert.notEqual(styled.font, grown.font);
  await page.click('.grp-details:has-text("Effects") .toggle:has-text("Outline") .toggle-track');
  assert.ok((await layerOf(page, 'text'))[0].stroke, 'outline can be switched on');

  // delete with the keyboard
  await page.locator('canvas.stage').focus(); await page.keyboard.press('Delete'); await settle(page, 200);
  assert.equal((await layerOf(page, 'text')).length, 0, 'Delete removes the selected text');
  noErrors(h);
});

test('shapes, stickers, emoji, frames and backgrounds can be added and edited', async (t) => {
  const h = await open(t), { page } = h;
  await startWithPhoto(page, h.base);
  await clickTool(page, 'Elements');
  await page.click('button[title="Add star"]');
  await setRange(page.locator('.rng:has-text("Points") input[type=range]'), 8);
  assert.equal((await layerOf(page, 'shape'))[0].points, 8, 'a star has an adjustable number of points');
  await page.click('button[title="Add heart"]');
  assert.equal((await layerOf(page, 'shape')).length, 2);
  await page.click('.grid-4 .thumb-btn >> nth=0'); assert.equal((await layerOf(page, 'sticker')).length, 1, 'a sticker is added');
  await page.click('.emoji-btn >> nth=0'); assert.equal((await layerOf(page, 'sticker')).length, 2, 'an emoji is added');
  await settle(page);

  // layers tab: list, select, hide, lock, reorder
  await page.click('.panel-tab:has-text("Layers")');
  const rows = page.locator('li.layer'); assert.equal(await rows.count(), 5, 'photo + 2 shapes + sticker + emoji');
  const topName = await rows.first().locator('.l-name').innerText();
  await rows.nth(2).click(); assert.ok(await page.evaluate(() => !!window.__pb.editor.selectedId), 'clicking a row selects the layer');
  const sel = await page.evaluate(() => window.__pb.editor.selectedId);
  await page.locator(`li.layer[data-id="${sel}"] button[aria-label="Hide layer"]`).click();
  assert.equal((await layers(page)).find((l) => l.id === sel).visible, false, 'the eye hides a layer');
  await page.locator(`li.layer[data-id="${sel}"] button[aria-label="Show layer"]`).click();
  await page.locator(`li.layer[data-id="${sel}"] button[aria-label="Lock layer"]`).click();
  assert.equal((await layers(page)).find((l) => l.id === sel).locked, true, 'the lock freezes a layer');
  await page.locator(`li.layer[data-id="${sel}"] button[aria-label="Unlock layer"]`).click();
  const idxBefore = (await layers(page)).findIndex((l) => l.id === sel);
  await page.locator(`li.layer[data-id="${sel}"] button[aria-label="Move forward"]`).click();
  assert.equal((await layers(page)).findIndex((l) => l.id === sel), idxBefore + 1, 'Move forward brings it up one place');
  assert.ok(topName.length > 0);

  // context bar: duplicate, flip, delete
  const n = (await layers(page)).length;
  await page.click('.ctx-bar button[aria-label^="Duplicate"]'); assert.equal((await layers(page)).length, n + 1, 'Duplicate adds a copy');
  await page.click('.ctx-bar button[aria-label^="Delete"]'); assert.equal((await layers(page)).length, n, 'Delete removes the selection');

  // frames and backgrounds
  await clickTool(page, 'Frames'); await page.locator('.panel-body .thumb-btn').nth(1).click(); await settle(page, 200);
  assert.equal((await layerOf(page, 'frame')).length, 1, 'a frame is added');
  await clickTool(page, 'Background');
  const bgBefore = await page.evaluate(() => JSON.stringify(window.__pb.editor.doc.background));
  await page.locator('.panel-body .swatch').nth(3).click(); await settle(page, 200);
  assert.notEqual(await page.evaluate(() => JSON.stringify(window.__pb.editor.doc.background)), bgBefore, 'a background colour can be chosen');
  noErrors(h);
});

test('undo and redo step through every change, from buttons and from the keyboard', async (t) => {
  const h = await open(t), { page } = h;
  await startWithPhoto(page, h.base);
  const undo = page.locator('button[aria-label^="Undo"], button[aria-label="Nothing to undo"]'), redo = page.locator('button[aria-label^="Redo"], button[aria-label="Nothing to redo"]');
  assert.equal(await undo.first().isDisabled(), true, 'nothing to undo on a fresh design');
  await clickTool(page, 'Elements'); await page.click('button[title="Add star"]'); await page.click('button[title="Add heart"]');
  await clickTool(page, 'Text'); await page.click('.text-style >> nth=1');
  assert.equal((await layers(page)).length, 4);
  assert.equal(await undo.first().isDisabled(), false);

  await page.click('button[aria-label^="Undo"]'); assert.equal((await layers(page)).length, 3, 'undo removes the text');
  await page.locator('canvas.stage').focus(); await page.keyboard.press('Control+z'); assert.equal((await layers(page)).length, 2, 'Ctrl+Z undoes the heart');
  await page.keyboard.press('Control+z'); assert.equal((await layers(page)).length, 1, 'Ctrl+Z undoes the star');
  assert.equal(await undo.first().isDisabled(), true, 'back at the start, undo is disabled');
  await page.click('button[aria-label^="Redo"]'); assert.equal((await layers(page)).length, 2, 'redo brings the star back');
  await page.keyboard.press('Control+Shift+z'); assert.equal((await layers(page)).length, 3, 'Ctrl+Shift+Z redoes the heart');
  await page.keyboard.press('Control+y'); assert.equal((await layers(page)).length, 4, 'Ctrl+Y redoes the text');
  assert.equal(await redo.first().isDisabled(), true, 'nothing left to redo');

  // a new edit after undoing drops the redo branch
  await page.keyboard.press('Control+z'); await clickTool(page, 'Elements'); await page.click('button[title="Add arrow"]');
  assert.equal(await redo.first().isDisabled(), true, 'a new edit clears redo');

  // dragging is one undo step; so are nudges with the arrow keys (shapes are all added at the centre, so use the top-most one)
  const top = async () => (await layerOf(page, 'shape')).at(-1);
  const star = await top(), p = await screenPoint(page, star.id);
  await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x + 50, p.y + 30, { steps: 5 }); await page.mouse.up();
  const dragged = await top(); assert.notEqual(dragged.x, star.x, 'dragging moved the shape');
  await page.keyboard.press('Control+z'); assert.equal((await top()).x, star.x, 'one undo reverts the whole drag');
  await page.keyboard.press('Control+y');
  await page.locator('canvas.stage').focus(); for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
  assert.equal((await top()).x, dragged.x + 5, 'arrow keys nudge by 1 px');
  await page.keyboard.press('Shift+ArrowLeft'); assert.equal((await top()).x, dragged.x - 5, 'Shift+arrow nudges by 10 px');
  await page.keyboard.press('Control+z'); assert.equal((await top()).x, dragged.x, 'a run of nudges undoes in one step');

  // duplicate / copy / paste / z-order shortcuts
  const count = (await layers(page)).length;
  await page.keyboard.press('Control+d'); assert.equal((await layers(page)).length, count + 1);
  await page.keyboard.press('Control+c'); await page.keyboard.press('Control+v'); assert.equal((await layers(page)).length, count + 2);
  const id = await page.evaluate(() => window.__pb.editor.selectedId), i0 = (await layers(page)).findIndex((l) => l.id === id);
  await page.keyboard.press('['); assert.equal((await layers(page)).findIndex((l) => l.id === id), i0 - 1, '[ sends the layer backward');
  await page.keyboard.press(']'); assert.equal((await layers(page)).findIndex((l) => l.id === id), i0, '] brings it forward');
  await page.keyboard.press('Escape'); assert.equal(await page.evaluate(() => window.__pb.current.ctx.editor.selectedId !== null), true, 'the first Escape leaves the Elements tool and keeps the selection');
  assert.equal(await page.locator('.rail button.tool.is-on').innerText(), 'Design');
  await page.keyboard.press('Escape'); assert.equal(await page.evaluate(() => window.__pb.editor.selectedId), null, 'Escape again deselects');
  noErrors(h);
});
