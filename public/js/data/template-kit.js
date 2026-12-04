// Tools for writing templates: authors place things with fractions of the canvas (0–1), so one recipe works at any size.
// Everything here is original: shapes, text and the app's own stickers. No third-party artwork.
import { newDoc, createLayer, SIZE_MAP, coverCrop } from '../core/doc.js';
import { STICKERS } from './stickers.js';

export const ROLE = { name: 'Recipient name', message: 'Message', title: 'Title', date: 'Details' };

export function startDoc(t, sizeId = t.size) {
  const s = SIZE_MAP[sizeId] || SIZE_MAP['ig-square'];
  const doc = newDoc({ width: s.w, height: s.h, name: t.name, kind: t.kind || 'card', physical: s.physical });
  doc.meta = { template: t.id }; return doc;
}

// Sizes, strokes and shadows are written for a 1000 px design and scaled to the real canvas, so authors can think in familiar numbers.
export function builder(doc) {
  const W = doc.width, H = doc.height, u = Math.min(W, H), k = u / 1000, add = (l) => { doc.layers.push(l); return l; };
  const sh = (s) => (s ? { x: (s.x ?? 0) * k, y: (s.y ?? 6) * k, blur: (s.blur ?? 14) * k, color: s.color || 'rgba(0,0,0,0.25)' } : null);
  const line = (s) => (s ? { w: s.w * k, color: s.color } : null);
  return {
    W, H, u, doc,
    bg(color, o = {}) { doc.background = o.color2 ? { type: 'gradient', color, color2: o.color2, angle: o.angle ?? 160 } : o.pattern ? { type: 'pattern', color, patternId: o.pattern, patternColor: o.patternColor || '#ffffff' } : { type: 'color', color }; return this; },
    text(str, o = {}) {
      const size = Math.max(6, Math.round((o.size ?? 0.06) * u));
      const l = createLayer('text', { text: str, x: (o.x ?? 0.5) * W, y: (o.y ?? 0.5) * H, w: (o.w ?? 0.8) * W, size, font: o.font || 'Poppins', weight: o.weight ?? 700, italic: !!o.italic, color: o.color || '#2b2250', align: o.align || 'center', lineHeight: o.lh ?? 1.2, letterSpacing: (o.ls ?? 0) * size, uppercase: !!o.upper, curve: o.curve || 0, stroke: line(o.stroke), shadow: sh(o.shadow), bg: o.bg ? { color: o.bg.color, pad: (o.bg.pad ?? 20) * k, radius: (o.bg.r ?? 14) * k } : null, rotation: o.rot || 0, opacity: o.opacity ?? 1, name: o.role || '' });
      if (o.top != null) l._top = o.top * H; return add(l);
    },
    shape(kind, o = {}) {
      return add(createLayer('shape', { shape: kind, x: (o.x ?? 0.5) * W, y: (o.y ?? 0.5) * H, w: (o.w ?? 0.5) * W, h: (o.h ?? 0.5) * H, fill: o.fill || '#ff6b8b', fill2: o.fill2 || null, gradAngle: o.angle ?? 90, stroke: line(o.stroke), radius: (o.r ?? 0) * u, rotation: o.rot || 0, opacity: o.opacity ?? 1, shadow: sh(o.shadow), points: o.points || 5, name: o.name || '' }));
    },
    sticker(id, o = {}) {
      const [vw, vh] = (STICKERS[id] || STICKERS.balloon).vb, w = (o.s ?? 0.2) * u;
      return add(createLayer('sticker', { stickerId: id, x: (o.x ?? 0.5) * W, y: (o.y ?? 0.5) * H, w, h: (w * vh) / vw, rotation: o.rot || 0, colors: o.colors || [], opacity: o.opacity ?? 1, flipX: !!o.flip, shadow: sh(o.shadow) }));
    },
    photo(o = {}) {
      const w = (o.w ?? 0.6) * W, h = (o.h ?? 0.4) * H;
      return add(createLayer('image', { x: (o.x ?? 0.5) * W, y: (o.y ?? 0.5) * H, w, h, rotation: o.rot || 0, radius: o.round ? Math.min(w, h) / 2 : (o.r ?? 0) * u, border: line(o.border), shadow: sh(o.shadow), placeholder: true, slot: o.slot || 'main', name: o.name || 'Photo spot' }));
    },
    frame(id, color, color2, t = 0.045) { return add(createLayer('frame', { frameId: id, color, color2: color2 || color, thickness: t * u, x: W / 2, y: H / 2, w: W, h: H })); },
  };
}

// Fonts must be loaded to measure text, so text boxes are fitted just before a template is shown or opened.
export async function finalizeDoc(doc, renderer) {
  await renderer.prepare(doc);
  for (const l of doc.layers) if (l.type === 'text') { const top = l._top; l.h = renderer.fitTextHeight(l); if (top != null) l.y = top + l.h / 2; delete l._top; }
  return doc;
}

// Put a decoded photo into a photo spot (cover-fitted, centred).
export function fillSlot(layer, info) {
  Object.assign(layer, { assetId: info.id, srcW: info.width, srcH: info.height, placeholder: false, crop: coverCrop(info.width, info.height, layer.w, layer.h), name: 'Photo' });
  return layer;
}
export const findText = (doc, role) => doc.layers.find((l) => l.type === 'text' && l.name === role) || null;
