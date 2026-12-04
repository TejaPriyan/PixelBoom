// Tiny live previews for tool panels (shape grid, frame grid, backgrounds), drawn by the real renderer.
import { newDoc, createLayer } from '../core/doc.js';

export function miniCanvas(ctx, { size = 84, background = '#ece7f8', layers = [], bg } = {}) {
  const doc = newDoc({ width: size, height: size, background: bg || { type: 'color', color: background } });
  doc.layers = layers.map(([type, props]) => createLayer(type, { x: size / 2, y: size / 2, w: size, h: size, ...props }));
  const c = document.createElement('canvas'), dpr = Math.min(2, window.devicePixelRatio || 1); c.width = size * dpr; c.height = size * dpr; c.style.width = '100%'; c.style.height = 'auto'; c.setAttribute('aria-hidden', 'true');
  const g = c.getContext('2d'); ctx.renderer.prepare(doc).catch(() => {}).then(() => { g.clearRect(0, 0, c.width, c.height); ctx.renderer.renderDoc(g, doc, { scale: dpr, quality: 'draft' }); });
  return c;
}
