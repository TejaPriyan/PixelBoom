import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { startApp, postAi, fixture } from './helpers.js';
import { parseEnvFile, buildConfig, redact } from '../server/lib/config.js';
import { createLimiter } from '../server/lib/ratelimit.js';
import { resolveStatic } from '../server/lib/http.js';

const json = async (r) => r.json();

test('parseEnvFile handles quotes, comments, export and spaces', () => {
  const e = parseEnvFile('# c\nA=1\nexport B="two words"\nC=\'x y\'\n  D = 4 # trailing\nbad line\nE=\n');
  assert.deepEqual(e, { A: '1', B: 'two words', C: 'x y', D: '4', E: '' });
});

test('buildConfig applies local defaults with zero API key settings', () => {
  const c = buildConfig({});
  assert.equal(c.host, '127.0.0.1');
  assert.equal(c.port, 3000);
  assert.equal(c.trustProxy, false);
  assert.equal(fs.existsSync(path.join(c.publicDir, 'index.html')), true);
  assert.equal('stability' in c, false);
  assert.equal('openai' in c, false);
  assert.equal('gemini' in c, false);

  const d = buildConfig({ PORT: 'abc', TRUST_PROXY: 'true' });
  assert.equal(d.port, 3000);
  assert.equal(d.trustProxy, true);
});

test('redact scrubs generic tokens from unexpected error strings', () => {
  const out = redact('Bearer abcdefghijkl and sk-ZZZZZZZZZZ and AIzaTestKey12345678');
  assert.ok(!out.includes('abcdefghijkl') && !out.includes('ZZZZZZZZZZ') && !out.includes('TestKey12345678'), out);
});

test('limiter: sliding minute window, daily cap, concurrency, refund and release', () => {
  let t = 1_000_000;
  const lim = createLimiter({ perMinute: 2, perDay: 3, maxConcurrent: 1, now: () => t });
  const a = lim.take('ip'); assert.ok(a.ok);
  assert.equal(lim.take('other').reason, 'busy'); a.release();
  const b = lim.take('ip'); assert.ok(b.ok); b.release();
  const c = lim.take('ip'); assert.equal(c.ok, false); assert.equal(c.reason, 'minute');
  t += 86_400_000;
  const r1 = lim.take('ip'); assert.ok(r1.ok); r1.refund(); r1.release();
  const r2 = lim.take('ip'); assert.ok(r2.ok); r2.release();
  const r3 = lim.take('ip'); assert.ok(r3.ok); r3.release();
  lim.stop();
});

test('resolveStatic never escapes the public directory', () => {
  const root = path.resolve('/srv/app/public');
  for (const bad of ['/../secret', '/%2e%2e/secret', '/..%2fsecret', '/a/../../secret', '/\\..\\secret', '/%00', '/%E0%A4%A']) {
    const r = resolveStatic(root, bad);
    assert.ok(r === null || r.startsWith(root + path.sep) || r === root, `${bad} -> ${r}`);
  }
  assert.equal(resolveStatic(root, '/js/app.js'), path.join(root, 'js/app.js'));
  assert.equal(resolveStatic(root, '/'), root);
});

test('capabilities & AI routes: all 11 inbuilt AI tools are ready with zero API keys, and server rejects image uploads (410 local-only)', async () => {
  const s = await startApp();
  try {
    const health = await json(await fetch(`${s.base}/api/health`));
    assert.equal(health.ok, true);
    assert.equal(health.aiMode, 'inbuilt');

    const caps = await json(await fetch(`${s.base}/api/capabilities`));
    assert.equal(caps.mode, 'inbuilt');
    assert.equal(caps.apiKeysRequired, false);
    assert.equal(caps.requiresToken, false);

    const expectedTools = [
      'removeBackground', 'erase', 'inpaint', 'upscale', 'outpaint',
      'generateBackground', 'colorize', 'restore', 'retouch', 'makeSticker', 'writeWishes',
    ];
    for (const id of expectedTools) {
      assert.ok(caps.tools[id], `missing ${id}`);
      assert.equal(caps.tools[id].available, true, id);
      assert.equal(caps.tools[id].status, 'ready', id);
      assert.equal(caps.tools[id].local, true, id);
      assert.equal(caps.tools[id].provider, 'inbuilt', id);
    }

    // Any upload to /api/ai/* is rejected with 410 because AI runs 100% inbuilt on-device
    const r = await postAi(s.base, 'removeBackground', { image: fixture('scene.png') });
    assert.equal(r.status, 410);
    assert.equal((await json(r)).error.code, 'inbuilt_on_device');
  } finally { await s.close(); }
});

test('static hosting: serves files with security headers, blocks traversal, rejects writes', async () => {
  const s = await startApp();
  try {
    const home = await fetch(`${s.base}/`);
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-type'), /text\/html/);
    assert.match(home.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
    assert.equal((await fetch(`${s.base}/app.js`)).headers.get('content-type'), 'text/javascript; charset=utf-8');
    assert.equal((await fetch(`${s.base}/`, { method: 'HEAD' })).status, 200);
    assert.equal((await fetch(`${s.base}/missing.png`)).status, 404);

    fs.writeFileSync(path.join(path.dirname(s.publicDir), 'outside-secret.txt'), 'TOPSECRET');
    for (const p of ['/../outside-secret.txt', '/%2e%2e/outside-secret.txt', '/..%2foutside-secret.txt', '/%2e%2e%2foutside-secret.txt']) {
      const raw = await new Promise((resolve) => {
        const u = new URL(s.base);
        http.get({ host: u.hostname, port: u.port, path: p }, (res) => {
          let b = '';
          res.on('data', (d) => { b += d; });
          res.on('end', () => resolve({ status: res.statusCode, body: b }));
        });
      });
      assert.ok(!raw.body.includes('TOPSECRET'), `${p} leaked a file outside public`);
    }
    assert.equal((await fetch(`${s.base}/app.js`, { method: 'POST', body: 'x' })).status, 405);
    assert.equal((await fetch(`${s.base}/api/nope`)).status, 404);
  } finally { await s.close(); }
});

test('HTTP optimizations & SEO/GEO/AEO discovery: ETag 304, Brotli/Gzip compression, crawler & schema endpoints', async () => {
  const realPublic = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
  const s = await startApp({ PUBLIC_DIR: realPublic });
  const rawGet = (urlPath, headers = {}) => new Promise((resolve, reject) => {
    const u = new URL(s.base);
    http.get({ host: u.hostname, port: u.port, path: urlPath, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });

  try {
    const htmlRes = await fetch(`${s.base}/`);
    assert.equal(htmlRes.status, 200);
    const htmlText = await htmlRes.text();
    assert.match(htmlText, /application\/ld\+json/);
    assert.match(htmlText, /property="og:image" content="(?:\.\/|\/)og-card\.png"/);
    assert.match(htmlText, /rel="llms-txt" href="(?:\.\/|\/)llms\.txt"/);

    // 304 conditional ETag revalidation
    const etag = htmlRes.headers.get('etag');
    assert.ok(etag && etag.startsWith('W/"'));
    const cachedRes = await rawGet('/', { 'If-None-Match': etag });
    assert.equal(cachedRes.status, 304);
    assert.equal(cachedRes.body.length, 0);

    // Brotli & Gzip compression on text discovery files
    const plain = fs.readFileSync(path.join(realPublic, 'llms-full.txt'));
    const brRes = await rawGet('/llms-full.txt', { 'Accept-Encoding': 'br, gzip' });
    assert.equal(brRes.status, 200);
    assert.equal(brRes.headers['content-encoding'], 'br');
    assert.match(brRes.headers['vary'] || '', /Accept-Encoding/i);
    assert.deepEqual(zlib.brotliDecompressSync(brRes.body), plain);

    const gzRes = await rawGet('/llms-full.txt', { 'Accept-Encoding': 'gzip' });
    assert.equal(gzRes.status, 200);
    assert.equal(gzRes.headers['content-encoding'], 'gzip');
    assert.deepEqual(zlib.gunzipSync(gzRes.body), plain);

    // SEO, GEO, AEO endpoints & MIME types
    const robots = await fetch(`${s.base}/robots.txt`);
    assert.equal(robots.status, 200);
    assert.match(await robots.text(), /Sitemap:\s*\/sitemap\.xml/);

    const sitemap = await fetch(`${s.base}/sitemap.xml`);
    assert.equal(sitemap.status, 200);
    assert.match(sitemap.headers.get('content-type'), /application\/xml/);
    assert.match(await sitemap.text(), /<urlset/);

    const llms = await fetch(`${s.base}/llms.txt`);
    assert.equal(llms.status, 200);
    assert.match(await llms.text(), /PixelBloom Studio/);

    const schema = await fetch(`${s.base}/schema.jsonld`);
    assert.equal(schema.status, 200);
    assert.match(schema.headers.get('content-type'), /application\/ld\+json/);
    const schemaJson = JSON.parse(await schema.text());
    assert.ok(Array.isArray(schemaJson['@graph']) && schemaJson['@graph'].length >= 2);

    const og = await fetch(`${s.base}/og-card.png`);
    assert.equal(og.status, 200);
    assert.equal(og.headers.get('content-type'), 'image/png');

    const wellKnown = await fetch(`${s.base}/.well-known/ai-capabilities.json`);
    assert.equal(wellKnown.status, 200);
    assert.equal((await wellKnown.json()).mode, 'inbuilt');
  } finally { await s.close(); }
});
