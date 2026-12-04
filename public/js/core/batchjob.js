// One "look" applied to one photo's pixels. Pure maths with no DOM, so it runs in a background worker (workers/batch-worker.js),
// in the page itself when workers are unavailable, and in the Node tests.
import { applyPipeline, suggestAutoEnhance, clamp } from './imaging.js';

// `buffer` is the RGBA bytes of the photo. Returns the edited bytes and the adjustments that were used (auto-enhance adds to yours).
export function runLook({ width, height, buffer, filter = 'none', filterAmount = 100, adjust = {}, curves = null, hsl = null, auto = false, seed = 1 }) {
  const img = { width, height, data: new Uint8ClampedArray(buffer) }, adj = { ...adjust };
  if (auto) { const s = suggestAutoEnhance(img); for (const k of Object.keys(s)) adj[k] = clamp((adj[k] || 0) + s[k], -100, 100); }
  applyPipeline(img, { adjust: adj, filter, filterAmount, curves, hsl, seed });
  return { buffer: img.data.buffer, adjust: adj };
}
