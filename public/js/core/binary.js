// Byte-level helpers shared by the browser app and the Node server (no DOM, no dependencies).
// - sniffImage: detect the real file type from magic bytes and read pixel dimensions from the header
// - readJpegMeta: detect EXIF GPS / orientation without decoding
// - setPngDpi / setJpegDpi: write print resolution into exports
// - makeZip: store-only ZIP writer (used by batch export)

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(bytes, prev = 0) {
  let c = (prev ^ 0xffffffff) >>> 0;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const ascii = (b, o, s) => { for (let i = 0; i < s.length; i++) if (b[o + i] !== s.charCodeAt(i)) return false; return true; };
const u16be = (b, o) => (b[o] << 8) | b[o + 1];
const u32be = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const u16le = (b, o) => b[o] | (b[o + 1] << 8);
const u24le = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
const u32le = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

export const IMAGE_TYPES = {
  png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif', heic: 'image/heic',
};

// Returns { type, mime, width, height } (width/height null when the header cannot be parsed) or null when the bytes are not a supported image.
export function sniffImage(bytes) {
  if (!bytes || bytes.length < 12) return null;
  let type = null, width = null, height = null;
  if (bytes[0] === 0x89 && ascii(bytes, 1, 'PNG\r\n\x1a\n')) {
    type = 'png';
    if (bytes.length >= 24 && ascii(bytes, 12, 'IHDR')) { width = u32be(bytes, 16); height = u32be(bytes, 20); }
  } else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    type = 'jpeg';
    let o = 2;
    while (o + 9 < bytes.length) {
      if (bytes[o] !== 0xff) { o++; continue; }
      const m = bytes[o + 1];
      if (m === 0xff) { o++; continue; }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { o += 2; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { height = u16be(bytes, o + 5); width = u16be(bytes, o + 7); break; }
      if (m === 0xd9 || m === 0xda) break;
      o += 2 + u16be(bytes, o + 2);
    }
  } else if (ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP')) {
    type = 'webp';
    const fourcc = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]), d = 20;
    if (fourcc === 'VP8 ' && bytes.length >= d + 10 && bytes[d + 3] === 0x9d && bytes[d + 4] === 0x01 && bytes[d + 5] === 0x2a) { width = u16le(bytes, d + 6) & 0x3fff; height = u16le(bytes, d + 8) & 0x3fff; }
    else if (fourcc === 'VP8L' && bytes.length >= d + 5 && bytes[d] === 0x2f) { const bits = u32le(bytes, d + 1); width = (bits & 0x3fff) + 1; height = ((bits >>> 14) & 0x3fff) + 1; }
    else if (fourcc === 'VP8X' && bytes.length >= d + 10) { width = u24le(bytes, d + 4) + 1; height = u24le(bytes, d + 7) + 1; }
  } else if (ascii(bytes, 0, 'GIF87a') || ascii(bytes, 0, 'GIF89a')) {
    type = 'gif'; width = u16le(bytes, 6); height = u16le(bytes, 8);
  } else if (bytes[0] === 0x42 && bytes[1] === 0x4d && bytes.length >= 26) {
    type = 'bmp'; width = Math.abs(u32le(bytes, 18) | 0); height = Math.abs(u32le(bytes, 22) | 0);
  } else if (ascii(bytes, 4, 'ftyp')) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (brand === 'avif' || brand === 'avis') type = 'avif';
    else if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) type = 'heic';
  }
  return type ? { type, mime: IMAGE_TYPES[type], width, height } : null;
}

// EXIF inspection for JPEG: { hasExif, hasGps, orientation }. Never throws on malformed input.
export function readJpegMeta(bytes) {
  const out = { hasExif: false, hasGps: false, orientation: 1 };
  try {
    if (!(bytes[0] === 0xff && bytes[1] === 0xd8)) return out;
    let o = 2;
    while (o + 4 < bytes.length) {
      if (bytes[o] !== 0xff) { o++; continue; }
      const m = bytes[o + 1];
      if (m === 0xff) { o++; continue; }
      if (m === 0xda || m === 0xd9) break;
      const len = u16be(bytes, o + 2);
      if (m === 0xe1 && ascii(bytes, o + 4, 'Exif\0\0')) { out.hasExif = true; parseExif(bytes, o + 10, Math.min(bytes.length, o + 2 + len), out); break; }
      o += 2 + len;
    }
  } catch { /* malformed EXIF: report what we have */ }
  return out;
}
function parseExif(b, t, end, out) {
  const le = ascii(b, t, 'II');
  if (!le && !ascii(b, t, 'MM')) return;
  const r16 = (o) => (le ? u16le(b, o) : u16be(b, o)), r32 = (o) => (le ? u32le(b, o) : u32be(b, o));
  if (r16(t + 2) !== 42) return;
  const readIfd = (off, visit) => {
    const p = t + off; if (p + 2 > end) return;
    const n = r16(p);
    for (let i = 0; i < n && p + 2 + i * 12 + 12 <= end; i++) visit(r16(p + 2 + i * 12), p + 2 + i * 12);
  };
  let gpsOff = 0;
  readIfd(r32(t + 4), (tag, e) => {
    if (tag === 0x0112) out.orientation = r16(e + 8) || 1;
    if (tag === 0x8825) gpsOff = r32(e + 8);
  });
  if (gpsOff) readIfd(gpsOff, (tag) => { if (tag === 0x0002 || tag === 0x0004) out.hasGps = true; });
}

// ---- print resolution -------------------------------------------------------------------
export function setPngDpi(bytes, dpi) {
  if (!(bytes[0] === 0x89 && ascii(bytes, 1, 'PNG'))) return bytes;
  const ppm = Math.round(dpi / 0.0254), data = new Uint8Array(9), dv = new DataView(data.buffer);
  dv.setUint32(0, ppm); dv.setUint32(4, ppm); data[8] = 1;
  const chunk = new Uint8Array(21), cdv = new DataView(chunk.buffer);
  cdv.setUint32(0, 9); chunk.set([0x70, 0x48, 0x59, 0x73], 4); chunk.set(data, 8); cdv.setUint32(17, crc32(chunk.subarray(4, 17)));
  const parts = []; let o = 8, inserted = false; parts.push(bytes.subarray(0, 8));
  while (o + 12 <= bytes.length) {
    const len = u32be(bytes, o), type = String.fromCharCode(bytes[o + 4], bytes[o + 5], bytes[o + 6], bytes[o + 7]), total = 12 + len;
    if (type === 'pHYs') { o += total; continue; }
    parts.push(bytes.subarray(o, o + total));
    if (type === 'IHDR' && !inserted) { parts.push(chunk); inserted = true; }
    o += total;
  }
  return concat(parts);
}
export function setJpegDpi(bytes, dpi) {
  if (!(bytes[0] === 0xff && bytes[1] === 0xd8)) return bytes;
  const d = Math.min(65535, Math.max(1, Math.round(dpi)));
  const jfif = new Uint8Array([0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, d >> 8, d & 255, d >> 8, d & 255, 0, 0]);
  if (bytes[2] === 0xff && bytes[3] === 0xe0 && ascii(bytes, 6, 'JFIF\0')) { // patch the existing JFIF header in place
    const out = bytes.slice(); out[13] = 1; out[14] = d >> 8; out[15] = d & 255; out[16] = d >> 8; out[17] = d & 255; return out;
  }
  return concat([bytes.subarray(0, 2), jfif, bytes.subarray(2)]);
}
export function readDpi(bytes) {
  if (bytes[0] === 0x89) { let o = 8; while (o + 12 <= bytes.length) { const len = u32be(bytes, o); if (ascii(bytes, o + 4, 'pHYs') && bytes[o + 16] === 1) return Math.round(u32be(bytes, o + 8) * 0.0254); o += 12 + len; } return null; }
  if (bytes[0] === 0xff && bytes[2] === 0xff && bytes[3] === 0xe0 && ascii(bytes, 6, 'JFIF\0')) { const u = bytes[13], x = u16be(bytes, 14); return u === 1 ? x : u === 2 ? Math.round(x * 2.54) : null; }
  return null;
}

export function concat(parts) {
  let n = 0; for (const p of parts) n += p.length;
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// ---- ZIP (store only) -------------------------------------------------------------------
export function makeZip(files, when = new Date()) {
  const enc = new TextEncoder(), local = [], central = [];
  const dosTime = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const dosDate = (Math.max(0, when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = f.data, crc = crc32(data);
    const lh = new Uint8Array(30 + name.length), l = new DataView(lh.buffer);
    l.setUint32(0, 0x04034b50, true); l.setUint16(4, 20, true); l.setUint16(6, 0x0800, true); l.setUint16(8, 0, true);
    l.setUint16(10, dosTime, true); l.setUint16(12, dosDate, true); l.setUint32(14, crc, true); l.setUint32(18, data.length, true); l.setUint32(22, data.length, true);
    l.setUint16(26, name.length, true); l.setUint16(28, 0, true); lh.set(name, 30);
    const ch = new Uint8Array(46 + name.length), c = new DataView(ch.buffer);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true); ch.set(name, 46);
    local.push(lh, data); central.push(ch); offset += lh.length + data.length;
  }
  const cd = concat(central), end = new Uint8Array(22), e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cd.length, true); e.setUint32(16, offset, true);
  return concat([...local, cd, end]);
}

// Read a ZIP (stored or deflate entries). Returns [{ name, data: Uint8Array }]. Guards against oversized or lying archives.
export async function readZip(bytes, { maxEntries = 800, maxTotal = 700 * 1024 * 1024 } = {}) {
  let e = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) if (u32le(bytes, i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('This file is not a valid ZIP archive.');
  const count = u16le(bytes, e + 10), cdSize = u32le(bytes, e + 12), cdOff = u32le(bytes, e + 16);
  if (count > maxEntries || cdOff + cdSize > bytes.length) throw new Error('This archive is not supported (too many entries or damaged).');
  const dec = new TextDecoder(), out = []; let total = 0, o = cdOff;
  for (let i = 0; i < count; i++) {
    if (u32le(bytes, o) !== 0x02014b50) throw new Error('The ZIP directory is damaged.');
    const flags = u16le(bytes, o + 8), method = u16le(bytes, o + 10), crc = u32le(bytes, o + 16), csize = u32le(bytes, o + 20), usize = u32le(bytes, o + 24), nl = u16le(bytes, o + 28), el = u16le(bytes, o + 30), cl = u16le(bytes, o + 32), lho = u32le(bytes, o + 42);
    const name = dec.decode(bytes.subarray(o + 46, o + 46 + nl)); o += 46 + nl + el + cl;
    if (name.endsWith('/')) continue;
    if (flags & 1) throw new Error('Encrypted ZIP files are not supported.');
    total += usize; if (total > maxTotal) throw new Error('The archive is too large to open safely.');
    if (u32le(bytes, lho) !== 0x04034b50) throw new Error('The ZIP file is damaged.');
    const start = lho + 30 + u16le(bytes, lho + 26) + u16le(bytes, lho + 28), raw = bytes.subarray(start, start + csize);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) {
      if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open compressed ZIP files.');
      const ds = new DecompressionStream('deflate-raw'), w = ds.writable.getWriter(); w.write(raw).catch(() => {}); w.close().catch(() => {});
      const chunks = []; let n = 0; const rd = ds.readable.getReader();
      for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > usize + 1024 || n > maxTotal) throw new Error('The archive is damaged.'); chunks.push(value); }
      data = concat(chunks);
    } else throw new Error('This ZIP uses an unsupported compression method.');
    if (data.length !== usize || crc32(data) !== crc) throw new Error(`"${name}" in the archive is damaged.`);
    out.push({ name, data });
  }
  return out;
}

// Make a file name safe for a ZIP / download (no paths, no control chars), unique within `used`.
export function safeFileName(name, used = new Set()) {
  let base = String(name || 'image').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^\.+/, '').trim().slice(0, 100) || 'image';
  const dot = base.lastIndexOf('.'), stem = dot > 0 ? base.slice(0, dot) : base, ext = dot > 0 ? base.slice(dot) : '';
  let out = base, n = 2;
  while (used.has(out.toLowerCase())) out = `${stem}-${n++}${ext}`;
  used.add(out.toLowerCase());
  return out;
}

export function bytesToBase64(bytes) {
  let s = ''; const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}
export function base64ToBytes(b64) { const s = atob(b64), out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }
