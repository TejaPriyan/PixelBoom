// Environment configuration for the local static & capability server.
// PixelBloom Studio uses 100% inbuilt on-device AI — zero external API keys or third-party cloud endpoints.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function parseEnvFile(text) {
  const out = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, '');
    out[m[1]] = v;
  }
  return out;
}

export function loadEnv(cwd = process.cwd(), base = process.env) {
  let file = {};
  try { file = parseEnvFile(fs.readFileSync(path.join(cwd, '.env'), 'utf8')); } catch { /* no .env file */ }
  return { ...file, ...base };
}

const int = (v, d, min = 0, max = Infinity) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };
const bool = (v, d = false) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(String(v)));
const str = (v) => (v && String(v).trim()) || '';

export function buildConfig(env = loadEnv()) {
  return {
    host: str(env.HOST) || '127.0.0.1',
    port: int(env.PORT, 3000, 0, 65535),
    publicDir: path.resolve(str(env.PUBLIC_DIR) || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public')),
    trustProxy: bool(env.TRUST_PROXY),
  };
}

export function redact(text) {
  return String(text ?? '')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]{8,}/gi, '$1[redacted]')
    .replace(/(sk-)[A-Za-z0-9_-]{8,}/g, '$1[redacted]')
    .replace(/(AIza)[A-Za-z0-9_-]{12,}/g, '$1[redacted]');
}
