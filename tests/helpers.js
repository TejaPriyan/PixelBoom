// Test helpers: a real HTTP mock of the AI providers, and an app instance on a random port.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildConfig } from '../server/lib/config.js';
import { createApp } from '../server/index.js';

export const fixture = (n) => fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url));

export async function startMockProvider(responder) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const buf = Buffer.concat(chunks), ct = req.headers['content-type'] || '', fields = {};
    let jsonBody = null;
    if (/multipart\/form-data/i.test(ct)) {
      const fd = await new Response(buf, { headers: { 'content-type': ct } }).formData();
      for (const [k, v] of fd.entries()) fields[k] = typeof v === 'string' ? v : { file: true, size: v.size, type: v.type, bytes: Buffer.from(await v.arrayBuffer()) };
    } else if (/application\/json/i.test(ct)) {
      try { jsonBody = JSON.parse(buf.toString('utf8')); } catch { jsonBody = null; }
    }
    const rec = { method: req.method, url: req.url, headers: req.headers, fields, json: jsonBody };
    requests.push(rec);
    const out = await responder(rec, requests.length);
    res.writeHead(out.status ?? 200, out.headers ?? { 'content-type': 'image/png' });
    res.end(out.body ?? fixture('tiny.png'));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, requests, close: () => new Promise((r) => { server.close(r); server.closeAllConnections?.(); }) };
}

export async function startApp(env = {}, opts = {}) {
  const publicDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-public-'));
  fs.writeFileSync(path.join(publicDir, 'index.html'), '<!doctype html><title>t</title><p>hello</p>');
  fs.writeFileSync(path.join(publicDir, 'app.js'), 'console.log(1)');
  const config = buildConfig({ PUBLIC_DIR: publicDir, ...env });
  const logs = [];
  const app = createApp({ config, log: (m) => logs.push(m), ...opts });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  return { app, base, logs, publicDir, close: () => app.close() };
}

export const AI_HEADERS = { 'X-Requested-With': 'PixelBloom' };

export function form(fields = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined || v === null) continue;
    if (Buffer.isBuffer(v)) fd.set(k, new Blob([v], { type: 'application/octet-stream' }), k + '.bin'); else fd.set(k, String(v));
  }
  return fd;
}

export async function postAi(base, tool, fields, headers = AI_HEADERS) {
  return fetch(`${base}/api/ai/${tool}`, { method: 'POST', headers, body: form(fields) });
}
