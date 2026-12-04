// Shared browser test harness: starts the real server on a random port and drives headless Chromium via Playwright.
// Playwright is not an app dependency; it is only needed to run the browser tests (see docs/DEVELOPMENT.md).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildConfig } from '../../server/lib/config.js';
import { createApp } from '../../server/index.js';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
export const fixturesDir = path.join(here, '..', 'fixtures');

const HARNESS_HTML = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/css/fonts.css"></head><body style="margin:0;background:#888">
<script type="module">
import * as doc from '/js/core/doc.js';
import * as imaging from '/js/core/imaging.js';
import { createAssetStore } from '/js/core/assets.js';
import { createRenderer } from '/js/core/render.js';
import * as exp from '/js/core/export.js';
import * as bin from '/js/core/binary.js';
import { STICKERS } from '/js/data/stickers.js';
import { FONTS } from '/js/data/fonts.js';
window.PB = { doc, imaging, createAssetStore, createRenderer, exp, bin, STICKERS, FONTS };
window.PB_READY = true;
</script></body></html>`;

export async function openHarness({ env = {}, viewport = { width: 1280, height: 900 }, deviceScaleFactor = 1, harness = true, contextOptions = {} } = {}) {
  const { chromium } = require('playwright');
  const app = createApp({ config: buildConfig({ ...env }), log: () => {} });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport, deviceScaleFactor, acceptDownloads: true, ...contextOptions });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('requestfailed', (r) => errors.push('requestfailed: ' + r.url() + ' ' + (r.failure()?.errorText || '')));
  await page.route('**/__fixtures/**', (route) => {
    const f = path.join(fixturesDir, path.basename(new URL(route.request().url()).pathname));
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nope' });
    route.fulfill({ body: fs.readFileSync(f), contentType: { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp' }[path.extname(f)] || 'application/octet-stream' });
  });
  if (harness) {
    await page.route('**/__harness', (route) => route.fulfill({ contentType: 'text/html', body: HARNESS_HTML }));
    await page.goto(base + '/__harness'); await page.waitForFunction('window.PB_READY === true');
  }
  return { app, base, browser, context, page, errors, async close() { await browser.close(); await app.close(); } };
}

export const fixtureBytes = (n) => fs.readFileSync(path.join(fixturesDir, n));
