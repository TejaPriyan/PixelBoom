// Compact, copy-pasteable "Style Recipe DNA" strings (`PB1:...`) for sharing custom looks (filter + adjustments + curves + HSL)
// in plain text messages without needing any server or account.
import { bytesToBase64, base64ToBytes } from './binary.js';
import { sanitizeLayer } from './doc.js';

const PREFIX = 'PB1:';

export function encodeRecipeDna({ name = 'Shared look', filter, adjust, curves, hsl } = {}) {
  const clean = sanitizeLayer({ type: 'image', filter, adjust, curves, hsl });
  const payload = { n: String(name || 'Shared look').slice(0, 40) };
  if (clean.filter && clean.filter.id !== 'none') payload.f = [clean.filter.id, clean.filter.amount];
  if (clean.adjust && Object.keys(clean.adjust).length) payload.a = clean.adjust;
  if (clean.curves) payload.c = clean.curves;
  if (clean.hsl) payload.h = clean.hsl;
  const b64 = bytesToBase64(new TextEncoder().encode(JSON.stringify(payload)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return PREFIX + b64;
}

export function decodeRecipeDna(code) {
  const raw = String(code ?? '').trim();
  if (!raw.startsWith(PREFIX)) throw new Error('That does not look like a PixelBloom Recipe DNA code (must start with PB1:).');
  const body = raw.slice(PREFIX.length).replace(/-/g, '+').replace(/_/g, '/');
  if (!body || body.length > 4096 || !/^[A-Za-z0-9+/=]+$/.test(body)) throw new Error('The Recipe DNA code is damaged or invalid.');
  const padded = body + '='.repeat((4 - (body.length % 4)) % 4);
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder().decode(base64ToBytes(padded)));
  } catch {
    throw new Error('Could not read the Recipe DNA code.');
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('Invalid Recipe DNA payload.');
  const clean = sanitizeLayer({
    type: 'image',
    filter: Array.isArray(parsed.f) ? { id: parsed.f[0], amount: parsed.f[1] } : { id: 'none', amount: 100 },
    adjust: parsed.a || {},
    curves: parsed.c || null,
    hsl: parsed.h || null,
  });
  return {
    name: String(parsed.n || 'Imported look').slice(0, 40),
    filter: clean.filter,
    adjust: clean.adjust,
    curves: clean.curves,
    hsl: clean.hsl,
  };
}
