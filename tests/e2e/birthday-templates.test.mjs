// Birthday Wish Studio and template browser, driven like a person would.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openHarness } from './harness.mjs';
import { fx, layers, layerOf, clickTool, settle, sleep } from './util.mjs';
import { sniffImage } from '../../public/js/core/binary.js';

const open = async (t, opts) => { const h = await openHarness({ harness: false, ...opts }); t.after(() => h.close()); return h; };
const noErrors = (h) => assert.deepEqual(h.errors.filter((e) => !/Failed to load resource.*(40\d|50\d)/.test(e)), []);
// A fingerprint of what the card canvas is showing right now.
const cardHash = (page) => page.evaluate(() => { const c = document.querySelector('.studio-canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let a = 0, b = 0; for (let i = 0; i < d.length; i += 4) { a = (a * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) >>> 0; b = (b + d[i + 1]) % 1000003; } return `${c.width}x${c.height}:${a}:${b}`; });
const ideas = (page) => page.locator('.msg').allInnerTexts();

test('birthday studio: several editable messages, one placed on a card, edited by hand, photo added, downloaded, opened in the editor', async (t) => {
  const h = await open(t), { page } = h;
  await page.goto(h.base + '/#/birthday'); await page.waitForSelector('.studio-canvas'); await page.waitForSelector('.msg'); await sleep(900);
  assert.ok((await page.locator('.msg').count()) >= 3, 'several message ideas are offered');
  assert.equal(await page.locator('.strip-item').count(), 7, 'seven original card designs to choose from');

  await page.fill('input[placeholder="e.g. Maya"]', 'Maya'); await sleep(700);
  assert.ok((await ideas(page)).some((x) => x.includes('Maya')), 'the recipient’s name appears in the messages');
  await page.selectOption('select >> nth=0', { label: 'Sister' }); await sleep(500);
  assert.ok((await page.locator('.msg').count()) >= 3);

  // tone changes the writing
  const warm = await ideas(page); await page.click('.chips[aria-label="Tone"] .chip:has-text("Funny")'); await sleep(500);
  assert.notDeepEqual(await ideas(page), warm, 'a different tone gives different messages');
  await page.click('.chips[aria-label="Tone"] .chip:has-text("Warm")');

  // personal details are worked into the wishes
  await page.click('summary:has-text("Personal touches")');
  await page.fill('input[placeholder="e.g. 30"]', '30'); await page.fill('input[placeholder="e.g. our trip to the lake"]', 'our trip to the lake'); await page.fill('input[placeholder="e.g. Sam"]', 'Sam'); await sleep(800);
  const joined = (await ideas(page)).join(' ');
  assert.ok(/30/.test(joined) || /lake/.test(joined), 'age or the shared memory shows up in a message');
  assert.ok(/Sam/.test(joined), 'the sender’s name is used for the sign-off');

  // another language
  await page.selectOption('select >> nth=1', 'hi'); await sleep(600);
  assert.ok(/[ऀ-ॿ]/.test((await ideas(page)).join(' ')), 'Hindi messages are written in Devanagari');
  assert.match(await page.innerText('main'), /fewer phrases than English/, 'the person is told other languages are simpler');
  await page.selectOption('select >> nth=1', 'en'); await sleep(500);

  // put the second idea on the card
  const before = await cardHash(page);
  await page.locator('.msg').nth(1).locator('button:has-text("Use on card")').click(); await sleep(700);
  const onCard = await page.inputValue('textarea'); assert.ok(onCard.length > 10, 'the chosen message is in the editable box');
  const placed = await cardHash(page); assert.notEqual(placed, before, 'the card shows the message');
  await page.fill('textarea', 'Happy birthday Maya! See you at the lake on Saturday.'); await sleep(700);
  assert.notEqual(await cardHash(page), placed, 'editing the words redraws the card');
  assert.equal(await page.locator('.msg.is-on').count(), 0, 'once edited, no idea is marked as the one on the card');

  // choose another design
  const d1 = await cardHash(page); await page.locator('.strip-item').nth(2).click(); await sleep(900);
  assert.notEqual(await cardHash(page), d1, 'a different design is drawn');

  // text colour: redraws the card, can be put back, and travels into the editor
  const colourInput = page.locator('input.clr[aria-label="Text colour"]'), own = page.locator('button:has-text("Use the design’s own colours")');
  assert.equal(await own.isVisible(), false, 'nothing to reset while the design’s own colours are used');
  const d1b = await cardHash(page); await colourInput.fill('#e63946'); await sleep(600);
  assert.notEqual(await cardHash(page), d1b, 'a different text colour redraws the card'); assert.equal(await own.isVisible(), true);
  await own.click(); await sleep(600); assert.equal(await cardHash(page), d1b, 'resetting brings the design’s colours back'); assert.equal(await own.isVisible(), false);
  await colourInput.fill('#e63946'); await sleep(600);
  assert.match(await page.innerText('main'), /Want a different layout, other decorations or more text\?/, 'the card points to the editor for layout and decorations');

  // add a photo
  const d2 = await cardHash(page);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('button:has-text("Add a photo")')]); await chooser.setFiles(fx('scene.jpg')); await sleep(1500);
  assert.notEqual(await cardHash(page), d2, 'the photo is drawn on the card'); assert.ok(await page.locator('button:has-text("Remove photo")').isVisible());

  // download
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Download PNG")')]);
  const bytes = new Uint8Array(fs.readFileSync(await dl.path())), info = sniffImage(bytes);
  assert.equal(info.type, 'png'); assert.ok(info.width >= 900 && info.height >= 900, `a full-size card (${info.width}×${info.height})`);

  // open in the editor: the message is a real text layer that can be edited further
  await page.click('button:has-text("Open in editor")'); await page.waitForSelector('.ed canvas.stage');
  await page.waitForFunction(() => window.__pb.editor.doc.layers.some((l) => l.type === 'text' && /lake/.test(l.text)));
  const ls = await layers(page); const msg = ls.find((l) => l.name === 'Message'); assert.ok(msg, 'the card has a Message layer'); assert.match(msg.text, /See you at the lake/);
  assert.ok(ls.some((l) => l.name === 'Recipient name' && /maya/i.test(l.text)), 'and a Recipient name layer');
  assert.equal(msg.color.toLowerCase(), '#e63946', 'the chosen text colour came along');
  await clickTool(page, 'Text'); await page.click('.panel-body button:has-text("Happy birthday Maya")'); await page.waitForSelector('textarea[aria-label="Text"]');
  await page.fill('textarea[aria-label="Text"]', 'Changed in the editor'); await settle(page, 300);
  assert.equal((await layerOf(page, 'text')).find((l) => l.name === 'Message').text, 'Changed in the editor', 'the message stays editable in the full editor');
  noErrors(h);
});

test('templates: search, category and shape filters, preview, use with and without a photo', async (t) => {
  const h = await open(t), { page } = h;
  await page.goto(h.base + '/#/templates'); await page.waitForSelector('.tcard'); await sleep(600);
  const total = await page.locator('.card-grid .tcard').count(); assert.ok(total >= 30, `a good range of originals (${total})`);
  const cats = await page.locator('.chips[aria-label="Category"] .chip').allInnerTexts();
  for (const c of ['Birthday', 'Thank You', 'Wedding', 'Holiday', 'Invitations', 'Social Media', 'Posters', 'Collages', 'Profile Pictures']) assert.ok(cats.includes(c), `category ${c} exists`);
  for (const c of cats.filter((x) => x !== 'All')) { await page.click(`.chips[aria-label="Category"] .chip:text-is("${c}")`); await sleep(150); assert.ok((await page.locator('.card-grid .tcard').count()) >= 1, `${c} has templates`); }
  await page.click('.chips[aria-label="Category"] .chip:text-is("Birthday")'); const bday = await page.locator('.card-grid .tcard').count(); assert.ok(bday >= 7 && bday < total);
  await page.click('.chips[aria-label="Category"] .chip:text-is("All")');
  await page.fill('input[type=search]', 'zzzz-nothing'); await sleep(200); assert.match(await page.innerText('.card-grid'), /No templates match/, 'an empty search says so');
  await page.fill('input[type=search]', 'wedding'); await sleep(200); const w = await page.locator('.card-grid .tcard').count(); assert.ok(w >= 1 && w < total);
  await page.fill('input[type=search]', ''); await sleep(200);
  await page.selectOption('select[aria-label="Shape"]', 'Story'); await sleep(200); const stories = await page.locator('.card-grid .tcard').count(); assert.ok(stories >= 1 && stories < total, 'the shape filter narrows the list');
  await page.selectOption('select[aria-label="Shape"]', 'All'); await sleep(200);

  // thumbnails are really drawn (not blank)
  await page.waitForFunction(() => [...document.querySelectorAll('.tpl-canvas')].slice(0, 4).every((c) => c.width > 10), null, { timeout: 8000 });
  assert.ok(await page.evaluate(() => { const c = document.querySelector('.tpl-canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = new Set(); for (let i = 0; i < d.length; i += 400) s.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]); return s.size > 3; }), 'previews show real artwork');

  // preview then use as it is
  await page.click('.card-grid .tcard >> nth=0'); await page.waitForSelector('dialog[open] .tpl-big');
  assert.match(await page.innerText('dialog[open]'), /editable/);
  await page.click('dialog[open] button:has-text("Use this template")'); await page.waitForSelector('.ed canvas.stage');
  await page.waitForFunction(() => window.__pb.editor.doc.layers.length > 1);
  assert.ok((await layerOf(page, 'text')).length >= 1, 'the template arrives with editable text');
  noErrors(h);

  // use with my own photo: the photo lands in the photo spot
  await page.goto(h.base + '/#/templates'); await page.waitForSelector('.tcard');
  await page.click('.chips[aria-label="Category"] .chip:text-is("Profile Pictures")'); await sleep(200);
  await page.click('.card-grid .tcard >> nth=0'); await page.waitForSelector('dialog[open] .tpl-big');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('dialog[open] button:has-text("Use with my photo")')]);
  await chooser.setFiles(fx('scene.jpg')); await page.waitForSelector('.ed canvas.stage');
  await page.waitForFunction(() => window.__pb.editor.doc.layers.some((l) => l.type === 'image' && !l.placeholder));
  const photo = (await layerOf(page, 'image')).find((l) => !l.placeholder); assert.ok(photo.assetId && photo.crop, 'the photo fills the spot with a cover crop');
  noErrors(h);
});
