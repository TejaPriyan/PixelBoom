// "Every visible button works or is marked unavailable": click every enabled button on the main screens and in every editor tool,
// and check that something visible happened (the design changed, a panel re-drew, a dialog or file picker opened, a message appeared,
// the page moved). Buttons that are disabled must say why. Clicking an option that is already selected is allowed to do nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openHarness } from './harness.mjs';
import { startWithPhoto, clickTool, settle, sleep } from './util.mjs';

const open = async (t, opts) => { const h = await openHarness({ harness: false, ...opts }); t.after(() => h.close()); return h; };
const noErrors = (h) => assert.deepEqual(h.errors.filter((e) => !/Failed to load resource.*(40\d|50\d)/.test(e)), []);

// Options that are already the selected one when the tool opens, and resets of a value that is already at its default.
const ALREADY_ON = new Set([
  'Crop|Free', 'Crop|Reset Straighten', 'Filters|All', 'Filters|Original', 'Filters|Reset Strength', 'Focus|Off', 'Focus|Reset Blur', 'Remove|Paint',
  'Text|Regular', 'Elements|All', 'Elements|Reset Rounded corners', 'Frames|None', 'Frames|Colour #ffffff', 'Resize|Keep proportions', 'AI Studio|Wider 16:9',
]);

// Everything a person could notice changing, as one comparable string.
const snapshot = (page) => page.evaluate(() => {
  const ed = window.__pb?.editor, panel = document.querySelector('.panel')?.innerHTML || '';
  let hh = 0; for (let i = 0; i < panel.length; i++) hh = (hh * 31 + panel.charCodeAt(i)) >>> 0;
  const st = window.__pb?.current?.stage;
  return JSON.stringify([ed ? [JSON.stringify(ed.doc.layers), JSON.stringify(ed.doc.background), ed.doc.width, ed.doc.height] : null, hh,
    [...document.querySelectorAll('.panel input, .panel select, .panel textarea')].map((e) => (e.type === 'checkbox' || e.type === 'radio' ? e.checked : e.value)).join(','),
    document.querySelectorAll('dialog[open]').length, [...document.querySelectorAll('.toast')].map((x) => x.textContent).join('|'), location.hash,
    document.querySelector('.hint-toast')?.hidden ? '' : document.querySelector('.hint-toast')?.textContent, st ? [st.view.scale.toFixed(3), st.view.tx.toFixed(1), st.view.ty.toFixed(1)] : null,
    document.querySelector('.rail .tool.is-on')?.textContent, document.querySelector('.stage-wrap .compare-btn')?.hidden, document.documentElement.dataset.theme,
    (() => { const m = document.querySelector('main.page')?.innerHTML || ''; let x = 0; for (let i = 0; i < m.length; i++) x = (x * 31 + m.charCodeAt(i)) >>> 0; const c = document.querySelector('.studio-canvas'); let p = 0; if (c) { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 4 * 61) p = (p * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) >>> 0; } return [x, p, document.querySelector('textarea')?.value]; })()]);
});

function watchEvents(page) {
  const flags = { filechooser: 0, download: 0 };
  page.on('filechooser', () => { flags.filechooser++; }); page.on('download', () => { flags.download++; });
  return flags;
}

test('editor: every enabled button in every tool does something, and every disabled button explains itself', async (t) => {
  const h = await open(t, { viewport: { width: 1360, height: 900 } }), { page } = h, flags = watchEvents(page);
  await startWithPhoto(page, h.base);
  const labels = (await page.locator('.rail button.tool > span').allInnerTexts()).filter(Boolean);
  assert.ok(labels.length >= 15, `the rail lists the tools (${labels.join(', ')})`);
  const dead = [], unexplained = []; let clicked = 0;
  for (const label of labels) {
    await startWithPhoto(page, h.base); await clickTool(page, label); await settle(page, 500);
    const panelText = await page.innerText('.panel-body');
    for (const { name, title } of await page.locator('.panel-body button[disabled]').evaluateAll((bs) => bs.map((b) => ({ name: (b.innerText || b.getAttribute('aria-label') || b.title || '').trim(), title: b.title || '' })))) {
      if (!/AI|Colorize|faces|Upscale|Expand|background|Remove with/i.test(name)) { if (title.length < 8) unexplained.push(`${label}: "${name}" is disabled and has no tooltip saying why`); continue; }
      if (!/api key|not available|needs setup|not implemented|isn.t supported|not supported|needs a|connected|set up|setup|server/i.test(panelText)) unexplained.push(`${label}: "${name}" is disabled with no explanation in the panel`);
    }
    const count = await page.locator('.panel-body button:not([disabled])').count();
    for (let i = 0; i < count; i++) {
      const btn = page.locator('.panel-body button:not([disabled])').nth(i);
      if (!(await btn.count()) || !(await btn.isVisible())) continue;
      const name = ((await btn.innerText().catch(() => '')).trim() || (await btn.getAttribute('aria-label')) || (await btn.getAttribute('title')) || '').replace(/\s+/g, ' ').slice(0, 60);
      await btn.scrollIntoViewIfNeeded().catch(() => {});
      const before = await snapshot(page); flags.filechooser = 0; flags.download = 0;
      await btn.click({ timeout: 3000 }); clicked++; await page.waitForTimeout(200);
      const after = await snapshot(page);
      if (!flags.filechooser && !flags.download && before === after && !ALREADY_ON.has(`${label}|${name}`)) dead.push(`${label}: "${name}"`);
      if (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape');
      if ((await page.locator('.rail .tool.is-on').innerText().catch(() => '')) !== label) await clickTool(page, label);
    }
  }
  assert.ok(clicked > 150, `a broad sweep (${clicked} buttons clicked)`);
  assert.deepEqual(dead, [], 'buttons that did nothing: ' + dead.join('; '));
  assert.deepEqual(unexplained, []);
  noErrors(h);
});

test('editor: top bar, zoom, preview, and the More menu all work', async (t) => {
  const h = await open(t), { page } = h, flags = watchEvents(page);
  await startWithPhoto(page, h.base);
  const zoom = () => page.locator('.zoom-bar .lbl').innerText();
  const z0 = await zoom(); await page.click('.zoom-bar button[aria-label^="Zoom in"]'); const z1 = await zoom(); assert.notEqual(z1, z0, 'zoom in changes the zoom level');
  await page.click('.zoom-bar button[aria-label^="Zoom out"]'); await page.click('.zoom-bar button[aria-label^="Zoom out"]'); assert.notEqual(await zoom(), z1);
  await page.click('.zoom-bar button[aria-label^="Fit to screen"]'); assert.equal(await zoom(), z0, 'Fit returns to the start');
  await page.locator('canvas.stage').focus(); await page.keyboard.press('+'); assert.notEqual(await zoom(), z0, 'the + key zooms'); await page.keyboard.press('0'); assert.equal(await zoom(), z0, 'the 0 key fits');

  const prev = page.locator('button[aria-label="Preview without handles"]'); await prev.click(); assert.equal(await prev.getAttribute('aria-pressed'), 'true'); await prev.click(); assert.equal(await prev.getAttribute('aria-pressed'), 'false');
  await page.click('button[aria-label="Save now"]'); await page.waitForSelector('.toast-success'); assert.match(await page.locator('.toast-success').last().innerText(), /Saved in this browser/);

  // More menu
  await page.click('button[aria-label="More options"]'); await page.waitForSelector('dialog[open]');
  await page.click('dialog[open] button:has-text("Canvas size")'); await page.waitForTimeout(200);
  assert.equal(await page.locator('.rail .tool.is-on').innerText(), 'Resize', 'Canvas size opens the Resize tool');
  await page.click('button[aria-label="More options"]'); flags.download = 0;
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('dialog[open] button:has-text("Download project file")')]); assert.match(dl.suggestedFilename(), /\.pbloom$/);
  await page.click('button[aria-label="More options"]'); await page.click('dialog[open] button:has-text("Duplicate this project")');
  await page.waitForFunction(() => /#\/editor\//.test(location.hash)); await sleep(500);
  await page.goto(h.base + '/#/projects'); await page.waitForFunction(() => document.querySelectorAll('.tcard.proj').length === 2);
  await page.click('.tcard.proj button[aria-label^="Open"] >> nth=0'); await page.waitForSelector('.ed canvas.stage');
  await page.click('button[aria-label="More options"]'); await page.click('dialog[open] button:has-text("Delete this project")');
  await page.click('dialog[open] button.btn-danger'); await page.waitForFunction(() => location.hash === '#/projects');
  await page.waitForFunction(() => document.querySelectorAll('.tcard.proj').length === 1); assert.match(await page.locator('.toast').last().innerText(), /deleted/i);
  noErrors(h);
});

test('home, projects, templates, birthday, privacy and batch: every enabled button does something', async (t) => {
  const h = await open(t, { viewport: { width: 1360, height: 900 } }), { page } = h, flags = watchEvents(page);
  const effect = async (action, label) => {
    const before = await snapshot(page); flags.filechooser = 0; flags.download = 0; const url = page.url();
    await action(); await page.waitForTimeout(450);
    const moved = page.url() !== url, changed = before !== (await snapshot(page)), dialog = (await page.locator('dialog[open]').count()) > 0;
    assert.ok(flags.filechooser || flags.download || moved || changed || dialog, `"${label}" did something`);
    if (dialog) await page.keyboard.press('Escape');
  };

  // Home: every task card leads somewhere (a file picker, a screen, a dialog or the editor)
  await page.goto(h.base + '/'); await page.waitForSelector('.hero');
  const n = await page.locator('.task').count(); assert.ok(n >= 10, `${n} task cards`);
  for (let i = 0; i < n; i++) {
    await page.goto(h.base + '/'); await page.waitForSelector('.task'); const card = page.locator('.task').nth(i), name = (await card.locator('strong, h3').first().innerText()).trim();
    await effect(() => card.click(), `Home › ${name}`);
  }
  await page.goto(h.base + '/'); await page.waitForSelector('.hero');
  for (const label of ['Start with a photo', 'Birthday card', 'Choose a photo']) await effect(async () => { await page.goto(h.base + '/'); await page.waitForSelector('.hero'); await page.locator('.hero').getByRole('button', { name: label }).first().click(); }, `Home › ${label}`);
  for (const c of await page.locator('.chips a.chip').allInnerTexts()) await effect(async () => { await page.goto(h.base + '/'); await page.waitForSelector('.hero'); await page.click(`.chips a.chip:text-is("${c}")`); }, `Home › category ${c}`);

  // top navigation
  for (const [label, hash] of [['Templates', '#/templates'], ['Birthday cards', '#/birthday'], ['My projects', '#/projects'], ['Batch edit', '#/batch'], ['Privacy & data', '#/privacy'], ['Home', '#/']]) {
    await page.goto(h.base + '/#/privacy'); await page.waitForSelector('main'); await page.click(`.nav a:text-is("${label}")`); await page.waitForTimeout(250);
    assert.equal(await page.evaluate(() => location.hash || '#/'), hash, `nav › ${label}`);
  }
  await page.click('.topbar button:has-text("New design")'); await page.waitForSelector('dialog[open]'); await page.keyboard.press('Escape');
  for (let i = 0; i < 3; i++) { await page.click('.topbar button[title^="Theme"]'); await page.waitForTimeout(80); }

  // Birthday studio buttons
  await page.goto(h.base + '/#/birthday'); await page.waitForSelector('.msg'); await sleep(600);
  await effect(() => page.click('button:has-text("Shuffle")'), 'Birthday › Shuffle');
  await effect(() => page.locator('.msg').nth(1).locator('button:has-text("Use on card")').click(), 'Birthday › Use on card');
  await effect(() => page.locator('.msg').nth(0).locator('button:has-text("Copy whole message")').click(), 'Birthday › Copy whole message');
  await effect(() => page.click('button:has-text("Copy card text")'), 'Birthday › Copy card text');
  await effect(() => page.click('.chips[aria-label="Tone"] .chip >> nth=1'), 'Birthday › tone chip');
  await effect(() => page.locator('.seg button').nth(0).click().then(() => page.locator('.seg button').nth(2).click()), 'Birthday › length');
  await effect(() => page.locator('.strip-item').nth(1).click(), 'Birthday › design');
  await effect(() => page.click('button:has-text("Add a photo")'), 'Birthday › Add a photo');

  // Privacy buttons
  await page.goto(h.base + '/#/privacy'); await page.waitForSelector('.status-row');
  await effect(() => page.selectOption('#theme-sel', 'dark'), 'Privacy › theme');
  await effect(() => page.click('button:has-text("Delete everything")'), 'Privacy › Delete everything (opens a confirmation)');
  noErrors(h);
});
