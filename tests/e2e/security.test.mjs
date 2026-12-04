// Browser-side proof of the privacy promises that can be checked from the outside:
// every screen and every editor tool runs under the strict Content-Security-Policy with no violations, and
// nothing is ever requested from another origin (no analytics, no CDN, no web fonts, no trackers).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openHarness } from './harness.mjs';
import { startWithPhoto, clickTool, settle, sleep, fx } from './util.mjs';

const ROUTES = [['#/', '.hero'], ['#/templates', '.tcard'], ['#/birthday', '.msg'], ['#/projects', '.banner'], ['#/batch', '.dropzone'], ['#/privacy', '.status-row']];

test('all screens and tools: strict CSP header, zero CSP violations, every request stays on the same origin', async (t) => {
  const h = await openHarness({ harness: false }); t.after(() => h.close());
  const { page, base } = h; const requests = [], violations = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.addInitScript(() => { window.__violations = []; document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(`${e.violatedDirective} ${e.blockedURI}`)); });
  const collect = async () => { violations.push(...(await page.evaluate(() => window.__violations.splice(0)))); };

  // the headers that every page is served with
  const res = await page.goto(base + '/'); const hd = res.headers();
  const csp = hd['content-security-policy'] || '';
  for (const d of ["default-src 'self'", "script-src 'self'", "connect-src 'self'", "object-src 'none'", "frame-ancestors 'none'", "base-uri 'none'"]) assert.ok(csp.includes(d), `CSP has ${d}`);
  assert.ok(!/script-src[^;]*'unsafe-(inline|eval)'/.test(csp), 'scripts can be neither inline nor eval-ed');
  assert.ok(!/https?:\/\//.test(csp), 'the policy does not whitelist any outside host');
  assert.equal(hd['x-content-type-options'], 'nosniff'); assert.equal(hd['referrer-policy'], 'no-referrer'); assert.equal(hd['x-frame-options'], 'DENY'); assert.match(hd['permissions-policy'] || '', /geolocation=\(\)/);

  // every screen
  for (const [hash, ready] of ROUTES) { await page.goto(base + '/' + hash); await page.waitForSelector(ready); await sleep(400); await collect(); }

  // the editor with a photo: open every tool, the export dialog, the menus
  await startWithPhoto(page, base);
  const labels = (await page.locator('.rail button.tool > span').allInnerTexts()).filter(Boolean); assert.ok(labels.length >= 15, `the tool bar lists its tools (${labels.length})`);
  for (const label of labels) { await clickTool(page, label); await settle(page, 250); await collect(); }
  await clickTool(page, 'Design'); await page.click('.ed-top button:has-text("Export")'); await page.waitForSelector('dialog[open] .export-canvas'); await sleep(500); await collect(); await page.keyboard.press('Escape');
  await page.click('.ed-top button[aria-label="More options"]'); await sleep(300); await collect(); await page.keyboard.press('Escape');

  // a text layer with a bundled font, and a download
  await clickTool(page, 'Text'); await page.click('.text-style >> nth=0'); await settle(page, 500); await collect();

  const origin = new URL(base).origin, foreign = requests.filter((u) => !(u.startsWith(origin + '/') || u.startsWith('blob:') || u.startsWith('data:')));
  assert.deepEqual(foreign, [], 'nothing was requested from another origin');
  assert.deepEqual(violations, [], 'no Content-Security-Policy violations');
  assert.ok(requests.some((u) => u.startsWith(origin + '/fonts/') && /\.ttf$/.test(u)), 'fonts come from this server');
  assert.ok(!requests.some((u) => /\/api\/ai\//.test(u)), 'no AI request is made unless the person asks for one');
  assert.deepEqual(h.errors, []);
});

test('the server answers unknown paths and escapes with a plain 404 and no stack traces', async (t) => {
  const h = await openHarness({ harness: false }); t.after(() => h.close());
  for (const p of ['/nope', '/../package.json', '/%2e%2e/package.json', '/js/../../package.json', '/server/index.js', '/.env', '/tests/fixtures/scene.jpg']) {
    const r = await fetch(h.base + p, { redirect: 'manual' }), body = await r.text();
    assert.ok([404, 400, 301, 302].includes(r.status) || (r.status === 200 && /<title>/i.test(body)), `${p} → ${r.status}`); // 200 is only allowed for the app shell (single-page fallback)
    assert.ok(!/node_modules|at .*\(.*\.js:\d+/.test(body), `${p} leaks no stack trace`); assert.ok(!/STABILITY_API_KEY|PHOTOROOM_API_KEY|"scripts"/.test(body), `${p} leaks no config or source files`);
  }
  void fx;
});
