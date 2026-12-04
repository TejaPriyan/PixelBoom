// Document model. A design is plain JSON (no binary data): photos and masks live in the asset store and are referenced by id.
// Layer coordinates: x,y = CENTER of the layer box in canvas pixels; w,h = size; rotation in degrees about the center.
import { DEFAULT_ADJUST, FILTER_MAP, CURVE_CHANNELS, HSL_CHANNELS, isNeutralCurves, isNeutralHsl } from './imaging.js';

export const DOC_VERSION = 1;
export const MAX_LAYERS = 300;
export const uid = (p = 'l') => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
export const clone = (o) => JSON.parse(JSON.stringify(o));
const clampN = (v, a, b, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(b, Math.max(a, n)) : d; };

export const SIZES = [
  { id: 'ig-square', label: 'Instagram post', w: 1080, h: 1080, group: 'Social' },
  { id: 'ig-portrait', label: 'Instagram portrait', w: 1080, h: 1350, group: 'Social' },
  { id: 'story', label: 'Story / Reel / Status', w: 1080, h: 1920, group: 'Social' },
  { id: 'fb-post', label: 'Facebook / link post', w: 1200, h: 630, group: 'Social' },
  { id: 'x-post', label: 'X / Twitter post', w: 1600, h: 900, group: 'Social' },
  { id: 'linkedin', label: 'LinkedIn post', w: 1200, h: 627, group: 'Social' },
  { id: 'yt-thumb', label: 'YouTube thumbnail', w: 1280, h: 720, group: 'Social' },
  { id: 'pin', label: 'Pinterest pin', w: 1000, h: 1500, group: 'Social' },
  { id: 'profile', label: 'Profile picture', w: 800, h: 800, group: 'Social' },
  { id: 'card-5x7', label: 'Greeting card 5×7 in', w: 1000, h: 1400, group: 'Print', physical: { w: 5, h: 7 } },
  { id: 'card-a6', label: 'Card A6 (105×148 mm)', w: 1050, h: 1486, group: 'Print', physical: { w: 4.13, h: 5.83 } },
  { id: 'poster-a4', label: 'Poster A4', w: 1240, h: 1754, group: 'Print', physical: { w: 8.27, h: 11.69 } },
  { id: 'photo-4x6', label: 'Photo print 4×6 in', w: 1200, h: 1800, group: 'Print', physical: { w: 4, h: 6 } },
  { id: 'invite-5x7l', label: 'Invitation 7×5 in (landscape)', w: 1400, h: 1000, group: 'Print', physical: { w: 7, h: 5 } },
];
export const SIZE_MAP = Object.fromEntries(SIZES.map((s) => [s.id, s]));

export const BLEND_MODES = { 'source-over': 'Normal', multiply: 'Multiply', screen: 'Screen', overlay: 'Overlay', 'soft-light': 'Soft light', darken: 'Darken', lighten: 'Lighten' };

const COMMON = { x: 0, y: 0, w: 100, h: 100, rotation: 0, flipX: false, flipY: false, opacity: 1, visible: true, locked: false, blend: 'source-over', name: '' };
export const LAYER_DEFAULTS = {
  image: { assetId: null, srcW: 0, srcH: 0, crop: { x: 0, y: 0, w: 1, h: 1 }, straighten: 0, adjust: {}, filter: { id: 'none', amount: 100 }, curves: null, hsl: null, focus: null, regions: [], maskId: null, cutout: false, fringe: 0, radius: 0, border: null, shadow: null, placeholder: false, slot: null },
  text: { text: 'Your text', font: 'Poppins', size: 80, weight: 700, italic: false, color: '#2b2250', fillAssetId: null, align: 'center', lineHeight: 1.2, letterSpacing: 0, uppercase: false, curve: 0, stroke: null, shadow: null, bg: null },
  shape: { shape: 'rect', fill: '#ff6b8b', fill2: null, gradAngle: 90, stroke: null, radius: 0, points: 5, shadow: null },
  sticker: { stickerId: 'balloon', colors: [], emoji: '', shadow: null },
  frame: { frameId: 'simple', color: '#ffffff', color2: '#ff6b8b', thickness: 40 },
};
export const LAYER_TYPES = Object.keys(LAYER_DEFAULTS);

export function createLayer(type, props = {}) {
  if (!LAYER_DEFAULTS[type]) throw new Error('Unknown layer type: ' + type);
  const base = { id: uid(), type, ...COMMON, ...clone(LAYER_DEFAULTS[type]) };
  const l = { ...base, ...clone(props) };
  if (!l.name) l.name = defaultName(l);
  return l;
}
function defaultName(l) {
  if (l.type === 'text') return (l.text || 'Text').split('\n')[0].slice(0, 24) || 'Text';
  if (l.type === 'image') return l.placeholder ? 'Photo spot' : 'Photo';
  if (l.type === 'shape') return { rect: 'Rectangle', ellipse: 'Circle', triangle: 'Triangle', star: 'Star', heart: 'Heart', line: 'Line', arrow: 'Arrow', polygon: 'Polygon', blob: 'Blob' }[l.shape] || 'Shape';
  if (l.type === 'sticker') return l.emoji ? 'Emoji ' + l.emoji : 'Sticker';
  return 'Frame';
}

export function newDoc({ width = 1080, height = 1080, name = 'Untitled design', kind = 'design', background, physical } = {}) {
  const now = Date.now();
  return {
    v: DOC_VERSION, id: uid('p'), name, kind, createdAt: now, updatedAt: now, width: Math.round(width), height: Math.round(height),
    physical: physical || null, background: background || { type: 'color', color: '#ffffff' }, layers: [], meta: {},
  };
}

// ---- colour / value sanitising (also protects SVG sticker templates from injection through imported files) ----
const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGBA = /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(?:,\s*(?:0|1|0?\.\d+)\s*)?\)$/i;
export const cleanColor = (c, d = '#000000') => (typeof c === 'string' && (HEX.test(c.trim()) || RGBA.test(c.trim())) ? c.trim() : d);
const cleanStr = (s, max, d = '') => (typeof s === 'string' ? s.slice(0, max) : d);
const cleanId = (s) => (typeof s === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(s) ? s : null);
const cleanShadow = (s) => (s && typeof s === 'object' ? { x: clampN(s.x, -500, 500, 0), y: clampN(s.y, -500, 500, 4), blur: clampN(s.blur, 0, 500, 8), color: cleanColor(s.color, 'rgba(0,0,0,0.3)') } : null);
const cleanStroke = (s) => (s && typeof s === 'object' && Number(s.w) > 0 ? { w: clampN(s.w, 0, 200, 0), color: cleanColor(s.color, '#000000') } : null);
const cleanCurves = (raw) => {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (const ch of CURVE_CHANNELS) {
    if (!Array.isArray(raw[ch]) || raw[ch].length < 2) continue;
    const pts = raw[ch].slice(0, 16)
      .filter((p) => Array.isArray(p) && p.length >= 2)
      .map((p) => [Math.round(clampN(p[0], 0, 1, 0) * 1000) / 1000, Math.round(clampN(p[1], 0, 1, 0) * 1000) / 1000])
      .sort((a, b) => a[0] - b[0]);
    if (pts.length >= 2 && pts.some((p) => Math.abs(p[1] - p[0]) > 1e-4)) out[ch] = pts;
  }
  return isNeutralCurves(out) ? null : out;
};
const cleanHsl = (raw) => {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (const c of HSL_CHANNELS) {
    const v = raw[c.id]; if (!v || typeof v !== 'object') continue;
    const h = Math.round(clampN(v.h, -100, 100, 0)), s = Math.round(clampN(v.s, -100, 100, 0)), l = Math.round(clampN(v.l, -100, 100, 0));
    if (h || s || l) out[c.id] = { h, s, l };
  }
  return isNeutralHsl(out) ? null : out;
};

export function sanitizeLayer(raw) {
  if (!raw || typeof raw !== 'object' || !LAYER_TYPES.includes(raw.type)) return null;
  const d = LAYER_DEFAULTS[raw.type];
  const l = {
    id: cleanId(raw.id) || uid(), type: raw.type, name: cleanStr(raw.name, 60), x: clampN(raw.x, -1e5, 1e5, 0), y: clampN(raw.y, -1e5, 1e5, 0),
    w: clampN(raw.w, 1, 1e5, 100), h: clampN(raw.h, 1, 1e5, 100), rotation: clampN(raw.rotation, -3600, 3600, 0), flipX: !!raw.flipX, flipY: !!raw.flipY,
    opacity: clampN(raw.opacity, 0, 1, 1), visible: raw.visible !== false, locked: !!raw.locked, blend: BLEND_MODES[raw.blend] ? raw.blend : 'source-over',
  };
  if (raw.type === 'image') {
    const c = raw.crop || {};
    Object.assign(l, {
      assetId: cleanId(raw.assetId), srcW: clampN(raw.srcW, 0, 1e5, 0), srcH: clampN(raw.srcH, 0, 1e5, 0),
      crop: { x: clampN(c.x, 0, 1, 0), y: clampN(c.y, 0, 1, 0), w: clampN(c.w, 0.001, 1, 1), h: clampN(c.h, 0.001, 1, 1) }, straighten: clampN(raw.straighten, -45, 45, 0),
      adjust: Object.fromEntries(Object.keys(DEFAULT_ADJUST).filter((k) => raw.adjust && Number.isFinite(Number(raw.adjust[k])) && Number(raw.adjust[k]) !== 0).map((k) => [k, clampN(raw.adjust[k], -100, 100, 0)])),
      filter: { id: FILTER_MAP[raw.filter?.id] ? raw.filter.id : 'none', amount: clampN(raw.filter?.amount, 0, 100, 100) },
      curves: cleanCurves(raw.curves),
      hsl: cleanHsl(raw.hsl),
      focus: raw.focus && typeof raw.focus === 'object' ? { mode: ['radial', 'linear', 'subject', 'depth'].includes(raw.focus.mode) ? raw.focus.mode : 'radial', blur: clampN(raw.focus.blur, 0, 100, 60), cx: clampN(raw.focus.cx, 0, 1, 0.5), cy: clampN(raw.focus.cy, 0, 1, 0.5), rx: clampN(raw.focus.rx, 0.02, 2, 0.3), ry: clampN(raw.focus.ry, 0.02, 2, 0.3), feather: clampN(raw.focus.feather, 0.02, 1, 0.3), angle: clampN(raw.focus.angle, -360, 360, 0), desaturate: clampN(raw.focus.desaturate, 0, 100, 0), dim: clampN(raw.focus.dim, 0, 100, 0) } : null,
      regions: (Array.isArray(raw.regions) ? raw.regions : []).slice(0, 100).map((r) => ({ shape: r?.shape === 'ellipse' ? 'ellipse' : 'rect', mode: r?.mode === 'pixelate' ? 'pixelate' : 'blur', x: clampN(r?.x, -1, 2, 0), y: clampN(r?.y, -1, 2, 0), w: clampN(r?.w, 0.001, 2, 0.1), h: clampN(r?.h, 0.001, 2, 0.1), amount: clampN(r?.amount, 1, 100, 60) })),
      maskId: cleanId(raw.maskId), cutout: !!raw.cutout && !!cleanId(raw.maskId), fringe: clampN(raw.fringe, 0, 100, 0), radius: clampN(raw.radius, 0, 5000, 0), border: cleanStroke(raw.border), shadow: cleanShadow(raw.shadow), placeholder: !!raw.placeholder, slot: raw.slot == null ? null : cleanStr(String(raw.slot), 24),
    });
  } else if (raw.type === 'text') {
    Object.assign(l, {
      text: cleanStr(raw.text, 5000, d.text), font: cleanStr(raw.font, 60, d.font), size: clampN(raw.size, 4, 3000, d.size), weight: clampN(raw.weight, 100, 900, 700), italic: !!raw.italic, color: cleanColor(raw.color, d.color), fillAssetId: cleanId(raw.fillAssetId),
      align: ['left', 'center', 'right'].includes(raw.align) ? raw.align : 'center', lineHeight: clampN(raw.lineHeight, 0.6, 3, 1.2), letterSpacing: clampN(raw.letterSpacing, -20, 100, 0), uppercase: !!raw.uppercase, curve: clampN(raw.curve, -100, 100, 0),
      stroke: cleanStroke(raw.stroke), shadow: cleanShadow(raw.shadow), bg: raw.bg && typeof raw.bg === 'object' ? { color: cleanColor(raw.bg.color, '#ffffff'), pad: clampN(raw.bg.pad, 0, 300, 20), radius: clampN(raw.bg.radius, 0, 300, 12) } : null,
    });
  } else if (raw.type === 'shape') {
    Object.assign(l, {
      shape: ['rect', 'ellipse', 'triangle', 'star', 'heart', 'line', 'arrow', 'polygon', 'blob'].includes(raw.shape) ? raw.shape : 'rect', fill: cleanColor(raw.fill, d.fill), fill2: raw.fill2 ? cleanColor(raw.fill2, d.fill) : null,
      gradAngle: clampN(raw.gradAngle, -360, 360, 90), stroke: cleanStroke(raw.stroke), radius: clampN(raw.radius, 0, 5000, 0), points: Math.round(clampN(raw.points, 3, 12, 5)), shadow: cleanShadow(raw.shadow),
    });
  } else if (raw.type === 'sticker') {
    Object.assign(l, { stickerId: cleanId(raw.stickerId) || 'balloon', colors: (Array.isArray(raw.colors) ? raw.colors : []).slice(0, 4).map((c) => cleanColor(c, '#ff6b8b')), emoji: cleanStr(raw.emoji, 16), shadow: cleanShadow(raw.shadow) });
  } else if (raw.type === 'frame') {
    Object.assign(l, { frameId: cleanId(raw.frameId) || 'simple', color: cleanColor(raw.color, d.color), color2: cleanColor(raw.color2, d.color2), thickness: clampN(raw.thickness, 1, 600, 40) });
  }
  return l;
}

export function validateDoc(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('This file is not a PixelBloom project.');
  if (raw.v !== undefined && raw.v > DOC_VERSION) throw new Error('This project was made with a newer version of the app.');
  const width = Math.round(clampN(raw.width, 16, 8192, 1080)), height = Math.round(clampN(raw.height, 16, 8192, 1080));
  const bg = raw.background || {}, t = ['color', 'transparent', 'gradient', 'asset', 'pattern'].includes(bg.type) ? bg.type : 'color';
  const doc = {
    v: DOC_VERSION, id: cleanId(raw.id) || uid('p'), name: cleanStr(raw.name, 80, 'Untitled design') || 'Untitled design', kind: cleanStr(raw.kind, 20, 'design'),
    createdAt: clampN(raw.createdAt, 0, 8.64e15, Date.now()), updatedAt: clampN(raw.updatedAt, 0, 8.64e15, Date.now()), width, height,
    physical: raw.physical && Number(raw.physical.w) > 0 && Number(raw.physical.h) > 0 ? { w: clampN(raw.physical.w, 0.1, 200, 5), h: clampN(raw.physical.h, 0.1, 200, 7) } : null,
    background: { type: t, color: cleanColor(bg.color, '#ffffff'), color2: cleanColor(bg.color2, '#ffd6e0'), angle: clampN(bg.angle, -360, 360, 135), assetId: cleanId(bg.assetId), patternId: cleanId(bg.patternId), patternColor: cleanColor(bg.patternColor, '#ffffff') },
    layers: (Array.isArray(raw.layers) ? raw.layers : []).slice(0, MAX_LAYERS).map(sanitizeLayer).filter(Boolean),
    meta: raw.meta && typeof raw.meta === 'object' ? { template: cleanStr(raw.meta.template, 60) || undefined, collage: cleanId(raw.meta.collage) || undefined, palette: Array.isArray(raw.meta.palette) ? raw.meta.palette.slice(0, 12).map((c) => cleanColor(c, '#000000')) : undefined, collageGap: Number.isFinite(Number(raw.meta.collageGap)) ? clampN(raw.meta.collageGap, 0, 200, 16) : undefined, collageRadius: Number.isFinite(Number(raw.meta.collageRadius)) ? clampN(raw.meta.collageRadius, 0, 400, 0) : undefined } : {},
  };
  const seen = new Set(); for (const l of doc.layers) { while (seen.has(l.id)) l.id = uid(); seen.add(l.id); }
  return doc;
}

// ---- layer list operations (pure: they mutate the doc passed in; callers pass a draft) ----
export const findLayer = (doc, id) => doc.layers.find((l) => l.id === id) || null;
export const layerIndex = (doc, id) => doc.layers.findIndex((l) => l.id === id);
export function moveLayer(doc, id, where) {
  const i = layerIndex(doc, id); if (i < 0) return false;
  const j = where === 'up' ? Math.min(doc.layers.length - 1, i + 1) : where === 'down' ? Math.max(0, i - 1) : where === 'top' ? doc.layers.length - 1 : where === 'bottom' ? 0 : i;
  if (j === i) return false;
  const [l] = doc.layers.splice(i, 1); doc.layers.splice(j, 0, l); return true;
}
export function duplicateLayer(doc, id, offset = 28) {
  const i = layerIndex(doc, id); if (i < 0 || doc.layers.length >= MAX_LAYERS) return null;
  const c = clone(doc.layers[i]); c.id = uid(); c.x += offset; c.y += offset; c.locked = false; c.name = (c.name || 'Layer') + ' copy';
  doc.layers.splice(i + 1, 0, c); return c;
}
export function removeLayer(doc, id) { const i = layerIndex(doc, id); if (i < 0) return null; return doc.layers.splice(i, 1)[0]; }
export function addLayer(doc, layer, index) { if (doc.layers.length >= MAX_LAYERS) throw new Error(`A design can have at most ${MAX_LAYERS} layers.`); if (index == null) doc.layers.push(layer); else doc.layers.splice(index, 0, layer); return layer; }

export function docAssetIds(doc) {
  const ids = new Set();
  if (doc.background?.assetId) ids.add(doc.background.assetId);
  for (const l of doc.layers) {
    if (l.type === 'image') { if (l.assetId) ids.add(l.assetId); if (l.maskId) ids.add(l.maskId); }
    else if (l.type === 'text' && l.fillAssetId) ids.add(l.fillAssetId);
  }
  return ids;
}

export const fitContain = (sw, sh, bw, bh) => { const s = Math.min(bw / sw, bh / sh); return { w: sw * s, h: sh * s, s }; };
export const fitCover = (sw, sh, bw, bh) => { const s = Math.max(bw / sw, bh / sh); return { w: sw * s, h: sh * s, s }; };

// Centered crop (normalised) that makes a source of sw×sh fill a box with aspect ratio bw/bh.
export function coverCrop(sw, sh, bw, bh) {
  const sa = sw / sh, ba = bw / bh;
  if (sa > ba) { const w = ba / sa; return { x: (1 - w) / 2, y: 0, w, h: 1 }; }
  const h = sa / ba; return { x: 0, y: (1 - h) / 2, w: 1, h };
}

// Adapt a design to a new canvas size. Positions keep their relative place, sizes scale uniformly, full-bleed layers stay full-bleed.
export function smartResize(doc, width, height, { mode = 'fit' } = {}) {
  const sx = width / doc.width, sy = height / doc.height, s = mode === 'fill' ? Math.max(sx, sy) : mode === 'stretch' ? null : Math.min(sx, sy);
  const out = clone(doc); out.width = Math.round(width); out.height = Math.round(height); out.physical = null;
  for (const l of out.layers) {
    const bleed = l.type === 'frame' || (l.w >= doc.width * 0.97 && l.h >= doc.height * 0.97 && Math.abs(l.x - doc.width / 2) < 2 && Math.abs(l.y - doc.height / 2) < 2 && !l.rotation);
    if (bleed) {
      if (l.type === 'image' && l.assetId && l.srcW) { const cc = coverCrop(l.srcW * l.crop.w, l.srcH * l.crop.h, out.width, out.height); l.crop = { x: l.crop.x + cc.x * l.crop.w, y: l.crop.y + cc.y * l.crop.h, w: l.crop.w * cc.w, h: l.crop.h * cc.h }; }
      l.x = out.width / 2; l.y = out.height / 2; l.w = out.width; l.h = out.height; if (l.type === 'frame') l.thickness = l.thickness * (s ?? Math.min(sx, sy)); continue;
    }
    const k = s ?? Math.min(sx, sy);
    l.x = l.x * sx; l.y = l.y * sy; l.w = l.w * (s ? k : sx); l.h = l.h * (s ? k : sy);
    if (l.type === 'text') { l.size = l.size * k; l.letterSpacing *= k; if (l.stroke) l.stroke.w *= k; if (l.shadow) { l.shadow.x *= k; l.shadow.y *= k; l.shadow.blur *= k; } if (l.bg) { l.bg.pad *= k; l.bg.radius *= k; } }
    if (l.type === 'shape' || l.type === 'image') { l.radius = (l.radius || 0) * k; if (l.stroke) l.stroke.w *= k; if (l.border) l.border.w *= k; }
  }
  if (out.background?.type === 'asset' && out.background.assetId) out.background.fit = 'cover';
  return out;
}

// ---- collage layouts: cells as [x, y, w, h] in the unit square ----
export const COLLAGE_LAYOUTS = [
  { id: 'duo-h', name: 'Side by side', cells: [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]] },
  { id: 'duo-v', name: 'Stacked', cells: [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]] },
  { id: 'trio-h', name: 'Three columns', cells: [[0, 0, 1 / 3, 1], [1 / 3, 0, 1 / 3, 1], [2 / 3, 0, 1 / 3, 1]] },
  { id: 'trio-v', name: 'Three rows', cells: [[0, 0, 1, 1 / 3], [0, 1 / 3, 1, 1 / 3], [0, 2 / 3, 1, 1 / 3]] },
  { id: 'main-2', name: 'Big + 2', cells: [[0, 0, 0.62, 1], [0.62, 0, 0.38, 0.5], [0.62, 0.5, 0.38, 0.5]] },
  { id: 'main-2b', name: 'Top + 2', cells: [[0, 0, 1, 0.6], [0, 0.6, 0.5, 0.4], [0.5, 0.6, 0.5, 0.4]] },
  { id: 'quad', name: 'Four squares', cells: [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]] },
  { id: 'main-3', name: 'Big + 3', cells: [[0, 0, 0.6, 1], [0.6, 0, 0.4, 1 / 3], [0.6, 1 / 3, 0.4, 1 / 3], [0.6, 2 / 3, 0.4, 1 / 3]] },
  { id: 'strips-4', name: 'Four strips', cells: [[0, 0, 0.25, 1], [0.25, 0, 0.25, 1], [0.5, 0, 0.25, 1], [0.75, 0, 0.25, 1]] },
  { id: 'booth-4', name: 'Photo booth', cells: [[0.06, 0.02, 0.88, 0.21], [0.06, 0.25, 0.88, 0.21], [0.06, 0.48, 0.88, 0.21], [0.06, 0.71, 0.88, 0.21]] },
  { id: 'hero-5', name: 'Hero + 4', cells: [[0, 0, 1, 0.55], [0, 0.55, 0.25, 0.45], [0.25, 0.55, 0.25, 0.45], [0.5, 0.55, 0.25, 0.45], [0.75, 0.55, 0.25, 0.45]] },
  { id: 'grid-6', name: 'Six grid', cells: [[0, 0, 1 / 3, 0.5], [1 / 3, 0, 1 / 3, 0.5], [2 / 3, 0, 1 / 3, 0.5], [0, 0.5, 1 / 3, 0.5], [1 / 3, 0.5, 1 / 3, 0.5], [2 / 3, 0.5, 1 / 3, 0.5]] },
  { id: 'grid-9', name: 'Nine grid', cells: Array.from({ length: 9 }, (_, i) => [(i % 3) / 3, Math.floor(i / 3) / 3, 1 / 3, 1 / 3]) },
];
export const COLLAGE_MAP = Object.fromEntries(COLLAGE_LAYOUTS.map((l) => [l.id, l]));

// Rebuild collage cell layers for `layoutId`. Existing collage photos (layers with slot "cell:N") are re-used in order; extra photos are kept off-canvas-safe by dropping to placeholders.
export function applyCollage(doc, layoutId, { gap = 16, radius = 0, background } = {}) {
  const layout = COLLAGE_MAP[layoutId]; if (!layout) throw new Error('Unknown collage layout');
  const old = doc.layers.filter((l) => l.type === 'image' && /^cell:\d+$/.test(l.slot || '')).sort((a, b) => Number(a.slot.slice(5)) - Number(b.slot.slice(5)));
  const keep = doc.layers.filter((l) => !old.includes(l)), at = old.length ? Math.max(0, layerIndex(doc, old[0].id)) : 0;
  const W = doc.width, H = doc.height, pad = gap, cells = [];
  layout.cells.forEach(([cx, cy, cw, ch], i) => {
    const x0 = pad + cx * (W - 2 * pad) + (cx > 0 ? gap / 2 : 0), y0 = pad + cy * (H - 2 * pad) + (cy > 0 ? gap / 2 : 0);
    const x1 = pad + (cx + cw) * (W - 2 * pad) - (cx + cw < 0.999 ? gap / 2 : 0), y1 = pad + (cy + ch) * (H - 2 * pad) - (cy + ch < 0.999 ? gap / 2 : 0);
    const w = Math.max(8, x1 - x0), h = Math.max(8, y1 - y0), src = old[i];
    if (src) {
      const l = clone(src); l.x = x0 + w / 2; l.y = y0 + h / 2; l.w = w; l.h = h; l.rotation = 0; l.radius = radius; l.slot = 'cell:' + i;
      if (l.assetId && l.srcW) { const cc = coverCrop(l.srcW, l.srcH, w, h); l.crop = cc; }
      cells.push(l);
    } else cells.push(createLayer('image', { x: x0 + w / 2, y: y0 + h / 2, w, h, radius, placeholder: true, slot: 'cell:' + i, name: 'Photo ' + (i + 1) }));
  });
  keep.splice(Math.min(at, keep.length), 0, ...cells); doc.layers = keep; doc.meta = { ...doc.meta, collage: layoutId, collageGap: gap, collageRadius: radius };
  if (background) doc.background = { ...doc.background, ...background };
  return doc;
}
