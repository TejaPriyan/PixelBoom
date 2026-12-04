// Small HTTP helpers: capped body reading, JSON replies, static file serving with ETag, compression, and safe path resolution.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

export class HttpError extends Error {
  constructor(status, code, message, extra = {}) { super(message); this.status = status; this.code = code; this.extra = extra; }
}

export const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.jsonld': 'application/ld+json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
};

const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.jsonld', '.webmanifest', '.svg', '.txt', '.xml', '.md']);

export const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

export function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > limit) { req.resume(); return reject(new HttpError(413, 'too_large', `Upload is larger than the ${Math.round(limit / 1048576)} MB limit.`)); }
    const chunks = []; let size = 0, done = false;
    req.on('data', (c) => {
      if (done) return;
      size += c.length;
      if (size > limit) { done = true; chunks.length = 0; req.resume(); reject(new HttpError(413, 'too_large', `Upload is larger than the ${Math.round(limit / 1048576)} MB limit.`)); return; }
      chunks.push(c);
    });
    req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(chunks)); } });
    req.on('error', (e) => { if (!done) { done = true; reject(e); } });
    req.on('aborted', () => { if (!done) { done = true; reject(new HttpError(400, 'aborted', 'The upload was interrupted.')); } });
  });
}

export function sendJson(res, status, body, headers = {}) {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': data.length, 'Cache-Control': 'no-store', ...SECURITY_HEADERS, ...headers });
  res.end(data);
}
export function sendError(res, err) {
  const status = err instanceof HttpError ? err.status : 500;
  const body = { error: { code: err instanceof HttpError ? err.code : 'internal_error', message: err instanceof HttpError ? err.message : 'Something went wrong on the server.', ...(err.extra || {}) } };
  const headers = err.extra && err.extra.retryAfter ? { 'Retry-After': String(err.extra.retryAfter) } : {};
  sendJson(res, status, body, headers);
}
export function sendBytes(res, status, bytes, mime, headers = {}) {
  res.writeHead(status, { 'Content-Type': mime, 'Content-Length': bytes.length, 'Cache-Control': 'no-store', ...SECURITY_HEADERS, ...headers });
  res.end(bytes);
}

// Resolve a request path inside root. Returns an absolute file path or null (never outside root).
export function resolveStatic(root, urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath.split('?')[0].split('#')[0]); } catch { return null; }
  if (p.includes('\0') || p.includes('\\')) return null;
  const full = path.resolve(root, '.' + path.posix.normalize('/' + p));
  const rel = path.relative(root, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return full;
}

export async function serveStatic(req, res, root, urlPath) {
  let file = resolveStatic(root, urlPath);
  if (!file) return false;
  let st;
  try { st = await fs.promises.stat(file); } catch { return false; }
  if (st.isDirectory()) { file = path.join(file, 'index.html'); try { st = await fs.promises.stat(file); } catch { return false; } }
  if (!st.isFile()) return false;
  const ext = path.extname(file).toLowerCase(), type = MIME[ext] || 'application/octet-stream';
  const immutable = ext === '.ttf' || ext === '.woff2';
  const cacheControl = immutable ? 'public, max-age=31536000, immutable' : 'no-cache';
  const etag = `W/"${st.size.toString(16)}-${Math.round(st.mtimeMs).toString(16)}"`;
  const lastModified = st.mtime.toUTCString();
  const baseHeaders = { 'Content-Type': type, 'Cache-Control': cacheControl, ETag: etag, 'Last-Modified': lastModified, ...SECURITY_HEADERS };
  if (COMPRESSIBLE.has(ext)) baseHeaders.Vary = 'Accept-Encoding';

  const inm = req.headers['if-none-match'];
  if (inm && inm.split(',').some((t) => t.trim() === etag || t.trim() === '*')) {
    res.writeHead(304, baseHeaders);
    res.end();
    return true;
  }

  if (req.method === 'HEAD') {
    res.writeHead(200, { ...baseHeaders, 'Content-Length': st.size });
    res.end();
    return true;
  }

  if (COMPRESSIBLE.has(ext) && st.size >= 1024) {
    const ae = String(req.headers['accept-encoding'] || '');
    const enc = /\bbr\b/i.test(ae) ? 'br' : /\bgzip\b/i.test(ae) ? 'gzip' : null;
    if (enc) {
      const raw = await fs.promises.readFile(file);
      const zipped = enc === 'br'
        ? await brotli(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } })
        : await gzip(raw, { level: 6 });
      res.writeHead(200, { ...baseHeaders, 'Content-Encoding': enc, 'Content-Length': zipped.length });
      res.end(zipped);
      return true;
    }
  }

  res.writeHead(200, { ...baseHeaders, 'Content-Length': st.size });
  fs.createReadStream(file).pipe(res);
  return true;
}
