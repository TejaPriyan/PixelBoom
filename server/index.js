// PixelBloom Studio local HTTP server (zero external API keys, zero outside network requests).
// Serves the static front-end with strict security headers and reports inbuilt on-device AI capabilities.
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { buildConfig, loadEnv, redact } from './lib/config.js';
import { HttpError, sendJson, sendBytes, sendError, serveStatic } from './lib/http.js';
import { describeCapabilities } from './providers/index.js';

const VERSION = '0.2.0';

export function createApp({ config = buildConfig(), log = (msg) => console.log(msg) } = {}) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const p = url.pathname;
      if (p === '/api/health' && req.method === 'GET') return sendJson(res, 200, { ok: true, name: 'pixelbloom-studio', version: VERSION, aiMode: 'inbuilt' });
      if ((p === '/api/capabilities' || p === '/.well-known/ai-capabilities.json') && req.method === 'GET') return sendJson(res, 200, describeCapabilities());
      if (p.startsWith('/api/ai/')) {
        throw new HttpError(410, 'inbuilt_on_device', 'All AI tools in PixelBloom Studio now run 100% inbuilt in your browser without API keys or server uploads.');
      }
      if (p.startsWith('/api/')) throw new HttpError(404, 'not_found', 'Unknown API route.');
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method_not_allowed', 'Method not allowed.');
      if (await serveStatic(req, res, config.publicDir, p)) return;
      return sendBytes(res, 404, Buffer.from('Not found'), 'text/plain; charset=utf-8');
    } catch (e) {
      if (!(e instanceof HttpError)) log(`error ${redact(e?.stack || e?.message || e)}`);
      if (!res.headersSent) sendError(res, e); else res.destroy();
    }
  });
  server.requestTimeout = 60000;
  server.headersTimeout = 30000;
  return { server, config, close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections?.(); }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = buildConfig(loadEnv());
  const app = createApp({ config, log: (m) => console.log(new Date().toISOString(), m) });
  app.server.listen(config.port, config.host, () => {
    const caps = describeCapabilities().tools;
    const addr = app.server.address();
    console.log(`\n  PixelBloom Studio ${VERSION}  →  http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${addr.port}\n`);
    console.log('  Inbuilt AI tools (100% local, zero API keys, zero uploads):');
    for (const [id, t] of Object.entries(caps)) console.log(`    ✔ ready       ${id.padEnd(20)} (${t.providerLabel})`);
    console.log('\n  Every tool — editing, inbuilt AI, cards, batch, and export — runs locally in your browser.\n');
  });
  const stop = () => { app.close().then(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
