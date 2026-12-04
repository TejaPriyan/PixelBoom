// Phone-sized (touch) checks: nothing scrolls sideways, targets are big enough, the editor works with fingers, dialogs fit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openHarness } from './harness.mjs';
import { fx, layers, layerOf, settle, sleep, screenPoint } from './util.mjs';

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, contextOptions: { isMobile: true, hasTouch: true } };
const open = async (t, opts = PHONE) => { const h = await openHarness({ harness: false, ...opts }); t.after(() => h.close()); return h; };
const noErrors = (h) => assert.deepEqual(h.errors.filter((e) => !/Failed to load resource.*(40\d|50\d)/.test(e)), []);
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

// Touch with real touch events (so the app sees pointerType "touch"), including two-finger gestures.
async function touch(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  return {
    drag: async (from, to, steps = 8) => { await send('touchStart', [from]); for (let i = 1; i <= steps; i++) await send('touchMove', [[from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps]]); await send('touchEnd', []); },
    pinch: async (c, from, to, steps = 8) => { await send('touchStart', [[c[0] - from, c[1]], [c[0] + from, c[1]]]); for (let i = 1; i <= steps; i++) { const d = from + ((to - from) * i) / steps; await send('touchMove', [[c[0] - d, c[1]], [c[0] + d, c[1]]]); } await send('touchEnd', []); },
  };
}

// Small things that people have to hit with a finger.
const targets = (page, scope) => page.evaluate((sel) => {
  const bad = [], seen = new Set();
  for (const el of document.querySelectorAll(`${sel} button, ${sel} a[href], ${sel} select, ${sel} summary, ${sel} input[type=range], ${sel} input[type=text], ${sel} input[type=search], ${sel} input[type=number], ${sel} textarea`)) {
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    if (cs.visibility === 'hidden' || cs.display === 'none' || r.width === 0 || r.height === 0 || el.closest('[hidden], [inert], .sr-only, dialog:not([open])')) continue;
    if (el.matches('p a, li a, .field-hint a, .banner a') && !el.matches('.chip, .btn, .tcard')) continue; // links inside a sentence
    const min = Math.min(r.width, r.height); if (seen.has(el)) continue; seen.add(el);
    const need = el.matches('.btn, .icon-btn, .chip, .seg-btn, .tool, .mobile-nav a, .batch-pick, .size-opt, .font-opt') ? 40 : 24;
    if (min + 0.5 < need) bad.push(`${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''} "${(el.innerText || el.getAttribute('aria-label') || el.title || '').trim().slice(0, 24)}" ${Math.round(r.width)}×${Math.round(r.height)} (needs ${need})`);
  }
  return bad;
}, scope);

test('phone: every screen fits the width, has the bottom navigation, and has finger-sized controls', async (t) => {
  const h = await open(t), { page } = h;
  const routes = [['#/', '.hero'], ['#/templates', '.tcard'], ['#/birthday', '.msg'], ['#/projects', '.banner'], ['#/batch', '.dropzone'], ['#/privacy', '.status-row']];
  for (const [hash, ready] of routes) {
    await page.goto(h.base + '/' + hash); await page.waitForSelector(ready); await sleep(500);
    assert.equal(await overflow(page), 0, `${hash} does not scroll sideways`);
    assert.equal(await page.locator('.mobile-nav a').count(), 5, 'five tabs in the bottom bar');
    assert.ok(await page.locator('.mobile-nav').isVisible(), 'the bottom bar is shown');
    assert.equal(await page.locator('.nav').isVisible(), false, 'the desktop menu is hidden');
    const bad = [...(await targets(page, 'main')), ...(await targets(page, '.topbar')), ...(await targets(page, '.mobile-nav'))];
    assert.deepEqual(bad, [], `${hash}: controls that are too small to tap`);
  }
  // every bottom tab leads to its screen
  for (const [label, hash] of [['Templates', '#/templates'], ['Birthday', '#/birthday'], ['Projects', '#/projects'], ['Privacy', '#/privacy'], ['Home', '#/']]) {
    await page.tap(`.mobile-nav a:has-text("${label}")`); await sleep(250); assert.equal(await page.evaluate(() => location.hash || '#/'), hash);
  }
  // the brand and the New design button stay on one line and on screen
  const top = await page.evaluate(() => { const b = document.querySelector('.topbar .btn-primary').getBoundingClientRect(), br = document.querySelector('.brand').getBoundingClientRect(); return { btnRight: b.right, brandH: br.height, w: innerWidth }; });
  assert.ok(top.btnRight <= top.w, 'the New design button is fully visible'); assert.ok(top.brandH < 45, 'the brand name does not wrap');
  noErrors(h);
});

test('phone: the editor works with fingers (bottom tool bar, sheet, tap, drag, pinch, double-tap text)', async (t) => {
  const h = await open(t), { page } = h, tc = await touch(page);
  await page.goto(h.base + '/'); await page.waitForSelector('.hero');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.tap('.hero button:has-text("Start with a photo")')]); await chooser.setFiles(fx('scene.jpg'));
  await page.waitForSelector('.ed canvas.stage'); await page.waitForFunction(() => window.__pb.editor.doc.layers.length === 1); await settle(page, 600);
  assert.equal(await overflow(page), 0);

  const geo = () => page.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const rail = r('.rail'), stage = r('.stage-wrap'), panel = r('.panel'), top = r('.ed-top'); return { railBottom: rail.bottom, railTop: rail.top, stageH: stage.height, stageW: stage.width, panelH: panel.height, panelHidden: getComputedStyle(document.querySelector('.panel')).display === 'none', topH: top.height, vh: innerHeight }; });
  let g = await geo(); assert.ok(g.panelHidden, 'the settings sheet starts closed so the photo gets the room');
  assert.ok(g.railBottom >= g.vh - 2, 'the tool bar sits at the bottom of the screen'); assert.ok(g.stageH > g.vh * 0.6, `the canvas gets most of the screen (${Math.round(g.stageH)} of ${g.vh} px)`);
  assert.deepEqual(await targets(page, '.ed-top'), [], 'top bar buttons are finger-sized'); assert.deepEqual(await targets(page, '.rail'), [], 'tool bar buttons are finger-sized');
  assert.ok(await page.evaluate(() => { const r = document.querySelector('.rail'); return r.scrollWidth > r.clientWidth; }), 'the tool bar scrolls sideways');

  // open a tool: the sheet rises, the canvas stays usable; tap the tool again to fold it away
  await page.tap('.rail button.tool:has(> span:text-is("Adjust"))'); await sleep(300); g = await geo();
  assert.ok(!g.panelHidden && g.panelH <= g.vh * 0.5 + 2, `the sheet takes at most half the screen (${Math.round(g.panelH)} px)`); assert.ok(g.stageH >= g.vh * 0.28, `the canvas is still visible (${Math.round(g.stageH)} px)`);
  const bright = page.locator('.rng:has-text("Brightness") input[type=range]'); await bright.scrollIntoViewIfNeeded();
  const b = await bright.boundingBox(); await page.touchscreen.tap(b.x + b.width * 0.8, b.y + b.height / 2); await sleep(200);
  assert.ok(((await layerOf(page, 'image'))[0].adjust.brightness || 0) > 20, 'a slider can be set by tapping it');
  await page.tap('.rail button.tool:has(> span:text-is("Adjust"))'); await sleep(250); assert.ok((await geo()).panelHidden, 'tapping the tool again folds the sheet away');
  // the last tool is reachable by scrolling the bar
  const last = page.locator('.rail button.tool').last(); await last.scrollIntoViewIfNeeded(); await last.tap(); await sleep(250); assert.match(await page.innerText('.panel-body'), /AI Studio/);
  await last.tap(); await sleep(200);

  // tap selects the photo; the quick-action bar appears
  const photo = (await layerOf(page, 'image'))[0], p = await screenPoint(page, photo.id);
  await page.touchscreen.tap(p.x, p.y); await sleep(250); assert.equal(await page.evaluate(() => window.__pb.editor.selectedId), photo.id, 'tapping the photo selects it');
  assert.ok(await page.locator('.ctx-bar').isVisible(), 'quick actions appear for the selection');
  assert.deepEqual(await targets(page, '.ctx-bar'), [], 'quick actions are finger-sized');

  // add a star, drag it with a finger
  await page.tap('.rail button.tool:has(> span:text-is("Elements"))'); await page.tap('button[title="Add star"]'); await sleep(300);
  await page.tap('.rail button.tool:has(> span:text-is("Elements"))'); await sleep(200); // fold the sheet
  const star = (await layerOf(page, 'shape'))[0], sp = await screenPoint(page, star.id);
  await tc.drag([sp.x, sp.y], [sp.x + 70, sp.y + 50]); await sleep(300);
  const moved = (await layerOf(page, 'shape'))[0]; assert.ok(Math.abs(moved.x - star.x) > 30 && Math.abs(moved.y - star.y) > 20, 'one finger drags the selected item');

  // two fingers pinch to zoom
  const z0 = await page.locator('.zoom-bar .lbl').innerText(); await tc.pinch([195, 360], 40, 110); await sleep(300);
  assert.ok(parseInt(await page.locator('.zoom-bar .lbl').innerText()) > parseInt(z0), 'pinching out zooms in');
  await page.tap('.zoom-bar button[aria-label^="Fit"]'); await sleep(200);

  // double-tap text to edit it
  await page.tap('.rail button.tool:has(> span:text-is("Text"))'); await page.tap('.text-style >> nth=0'); await sleep(400);
  await page.tap('.rail button.tool:has(> span:text-is("Text"))'); await sleep(200);
  const txt = (await layerOf(page, 'text'))[0], tp = await screenPoint(page, txt.id);
  await page.touchscreen.tap(tp.x, tp.y); await sleep(120); await page.touchscreen.tap(tp.x, tp.y); await sleep(500);
  assert.ok(await page.locator('textarea[aria-label="Text"]').isVisible(), 'double-tapping text opens it for editing');
  assert.ok(!(await geo()).panelHidden, 'and the settings sheet opens');

  // export dialog fits the screen and can be scrolled to Download
  await page.tap('.ed-top button:has-text("Export")'); await page.waitForSelector('dialog[open] .export-canvas'); await sleep(500);
  const d = await page.evaluate(() => { const r = document.querySelector('dialog[open]').getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: innerWidth, h: innerHeight }; });
  assert.ok(d.l >= 0 && d.r <= d.w + 1 && d.b <= d.h + 1, `the export dialog fits the phone (${JSON.stringify(d)})`);
  assert.equal(await overflow(page), 0);
  const dl = page.locator('dialog[open] button:has-text("Download")'); await dl.scrollIntoViewIfNeeded(); assert.ok(await dl.isVisible());
  const [file] = await Promise.all([page.waitForEvent('download'), dl.tap()]); assert.match(file.suggestedFilename(), /\.(jpg|png)$/);
  noErrors(h);
});

test('phone: birthday studio, templates and projects work by touch', async (t) => {
  const h = await open(t), { page } = h;
  await page.goto(h.base + '/#/birthday'); await page.waitForSelector('.msg'); await sleep(700);
  await page.fill('input[placeholder="e.g. Maya"]', 'Maya'); await sleep(500);
  await page.locator('.msg').nth(1).locator('button:has-text("Use on card")').tap(); await sleep(400);
  await page.waitForSelector('.toast-action:has-text("View card")'); assert.ok(true, 'a View card shortcut is offered on a phone after choosing a message');
  await page.tap('.toast-action:has-text("View card")'); await sleep(700);
  assert.ok(await page.evaluate(() => { const r = document.querySelector('.studio-canvas').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 2; }), 'View card scrolls the card into view');
  assert.equal(await overflow(page), 0);
  await page.locator('.strip-item').nth(3).tap(); await sleep(700);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.tap('button:has-text("Download PNG")')]); assert.match(dl.suggestedFilename(), /\.png$/);

  await page.goto(h.base + '/#/templates'); await page.waitForSelector('.tcard'); await sleep(500);
  await page.tap('.card-grid .tcard >> nth=0'); await page.waitForSelector('dialog[open] .tpl-big');
  const dlg = await page.evaluate(() => { const r = document.querySelector('dialog[open]').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; }); assert.ok(dlg, 'the template preview fits the phone');
  assert.equal(await overflow(page), 0);
  await page.tap('dialog[open] button:has-text("Use this template")'); await page.waitForSelector('.ed canvas.stage'); await page.waitForFunction(() => window.__pb.editor.doc.layers.length > 1);
  assert.equal(await overflow(page), 0);
  noErrors(h);
});

test('short landscape phone: the editor still leaves room for the canvas', async (t) => {
  const h = await open(t, { viewport: { width: 667, height: 375 }, deviceScaleFactor: 2, contextOptions: { isMobile: true, hasTouch: true } }), { page } = h;
  await page.goto(h.base + '/'); await page.waitForSelector('.hero');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.tap('.hero button:has-text("Start with a photo")')]); await chooser.setFiles(fx('scene.jpg'));
  await page.waitForSelector('.ed canvas.stage'); await sleep(600);
  await page.tap('.rail button.tool:has(> span:text-is("Adjust"))'); await sleep(300);
  const g = await page.evaluate(() => { const s = document.querySelector('.stage-wrap').getBoundingClientRect(), p = document.querySelector('.panel').getBoundingClientRect(); return { stageH: s.height, stageW: s.width, panelW: p.width, panelH: p.height }; });
  assert.ok(g.stageH >= 200 && g.stageW >= 250, `with a tool open the canvas keeps a usable area (${Math.round(g.stageW)}×${Math.round(g.stageH)})`);
  assert.equal(await overflow(page), 0);
  noErrors(h);
});
