// Crop & rotate. A crop box is drawn over the whole photo (shown straightened); nothing is destroyed: the original pixels stay in the project.
// Two cases: a photo that fills the whole canvas (cropping can resize the canvas), and a photo placed inside a design (the frame keeps its place).
import { h, button, slider, toggle, section, withPhoto } from '../helpers.js';
import { effectiveCrop } from '../../core/imagelayer.js';
import { rectInsideRotated, maxRectInRotated, rad, rotatePoint } from '../../core/geometry.js';
import { findLayer } from '../../core/doc.js';
import { rotateCanvas, isFullBleed } from '../transform.js';
import { findFocalPoint } from '../../core/vision.js';
import { sourceSample } from '../photo-data.js';

const ASPECTS = [['free', 'Free', null], ['orig', 'Original', 'orig'], ['1:1', '1:1', 1], ['4:5', '4:5', 4 / 5], ['3:4', '3:4', 3 / 4], ['2:3', '2:3', 2 / 3], ['9:16', '9:16', 9 / 16], ['5:4', '5:4', 5 / 4], ['4:3', '4:3', 4 / 3], ['3:2', '3:2', 3 / 2], ['16:9', '16:9', 16 / 9]];
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const MIN = 16;
// All crop state lives here while the tool is open. Rects are in source-photo pixels, in the frame where the photo is shown straightened.
const S = { id: null, rect: null, angle: 0, ratio: null, aspect: 'free', dirty: false, auto: true, baseAspect: 1, bleed: false, resize: true, drag: null, ws: null, sw: 0, sh: 0 };

const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, w: a.w + (b.w - a.w) * t, h: a.h + (b.h - a.h) * t });
// A crop is valid when it sits inside the straightened photo and inside the photo's own frame. That set is convex, so bisection works.
const valid = (r) => r.w >= 8 && r.h >= 8 && r.x >= -0.5 && r.y >= -0.5 && r.x + r.w <= S.sw + 0.5 && r.y + r.h <= S.sh + 0.5 && rectInsideRotated(r, S.sw, S.sh, S.angle);
function safeRect(aspect) { const m = maxRectInRotated(S.sw, S.sh, S.angle, aspect), k = Math.min(1, S.sw / m.w, S.sh / m.h), w = m.w * k, hh = m.h * k; return { x: (S.sw - w) / 2, y: (S.sh - hh) / 2, w, h: hh }; }
function settle(r) { if (valid(r)) return r; const safe = safeRect(r.w / r.h); let lo = 0, hi = 1; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (valid(lerp(r, safe, m))) hi = m; else lo = m; } return lerp(r, safe, hi); }
function clampTo(start, target) { if (valid(target)) return target; start = settle(start); let lo = 0, hi = 1; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (valid(lerp(start, target, m))) lo = m; else hi = m; } return lerp(start, target, lo); }
const autoRect = () => safeRect(S.ratio || S.baseAspect);
const layer = (ctx) => (S.id ? findLayer(ctx.editor.doc, S.id) : null);
const near = (r, m) => r.w >= m.w * 0.985 && r.h >= m.h * 0.985;

function load(ctx, l) {
  const src = ctx.assets.get(l.assetId); if (!src) { S.id = null; return false; }
  S.id = l.id; S.sw = src.width; S.sh = src.height; S.angle = l.straighten || 0; S.dirty = false; S.drag = null;
  const c = effectiveCrop(l, S.sw, S.sh); S.rect = settle({ x: c.x, y: c.y, w: c.w, h: c.h }); S.baseAspect = S.rect.w / S.rect.h;
  S.auto = near(S.rect, maxRectInRotated(S.sw, S.sh, S.angle, S.baseAspect));
  S.bleed = isFullBleed(ctx.editor.doc, l); S.resize = S.bleed;
  S.aspect = S.bleed ? 'free' : 'frame'; S.ratio = S.bleed ? null : l.w / l.h; return true;
}

// Maps between source pixels (straightened frame) and screen pixels for the working view: the photo is centred, fitted, and turned like the layer is.
function makeWS(l, w, h, pad = 34) {
  const q = Math.round((l.rotation || 0) / 90), rot = Math.abs((l.rotation || 0) - q * 90) < 0.5 ? q * 90 : 0, fx = l.flipX ? -1 : 1, fy = l.flipY ? -1 : 1, odd = Math.abs(rot % 180) === 90;
  const bw = odd ? S.sh : S.sw, bh = odd ? S.sw : S.sh, s = Math.max(0.01, Math.min((w - 2 * pad) / bw, (h - 2 * pad) / bh)), cx = w / 2, cy = h / 2, a = rad(rot), ca = Math.cos(a), sa = Math.sin(a);
  return { s, a, fx, fy, cx, cy,
    toScreen: (qx, qy) => { const lx = (qx - S.sw / 2) * s * fx, ly = (qy - S.sh / 2) * s * fy; return [cx + lx * ca - ly * sa, cy + lx * sa + ly * ca]; },
    toQ: (px, py) => { const dx = px - cx, dy = py - cy, lx = dx * ca + dy * sa, ly = -dx * sa + dy * ca; return [lx / (s * fx) + S.sw / 2, ly / (s * fy) + S.sh / 2]; } };
}
function hpos(k) { const r = S.rect; return S.ws.toScreen(r.x + r.w * (k.includes('w') ? 0 : k.includes('e') ? 1 : 0.5), r.y + r.h * (k.includes('n') ? 0 : k.includes('s') ? 1 : 0.5)); }
function cursorFor(k) { const r = S.rect, [cx, cy] = S.ws.toScreen(r.x + r.w / 2, r.y + r.h / 2), [px, py] = hpos(k), a = (((Math.atan2(py - cy, px - cx) * 180) / Math.PI + 360 + 22.5) % 180); return a < 45 ? 'ew-resize' : a < 90 ? 'nwse-resize' : a < 135 ? 'ns-resize' : 'nesw-resize'; }

function setRatio(ratio) {
  S.ratio = ratio === 'orig' ? S.sw / S.sh : ratio; if (!S.ratio) return;
  // keep about the same area and the same centre as the current box
  const r = S.rect, cx = r.x + r.w / 2, cy = r.y + r.h / 2, w = Math.sqrt(r.w * r.h * S.ratio), hh = w / S.ratio;
  S.rect = settle({ x: cx - w / 2, y: cy - hh / 2, w, h: hh }); S.auto = near(S.rect, safeRect(S.ratio)); S.dirty = true;
}

function commit(ctx) {
  const l = layer(ctx); if (!l || !S.dirty) return false;
  const { sw, sh } = S, r = S.rect, c0 = effectiveCrop(l, sw, sh), d = l.w / c0.w, x01 = Math.min(1, Math.max(0, r.x / sw)), y01 = Math.min(1, Math.max(0, r.y / sh));
  const crop = { x: x01, y: y01, w: Math.min(1 - x01, r.w / sw), h: Math.min(1 - y01, r.h / sh) };
  ctx.editor.mutate((doc) => {
    const L = findLayer(doc, l.id); L.straighten = S.angle; L.crop = crop;
    if (S.bleed && S.resize) {
      // the photo fills the canvas: the canvas becomes the cropped area, and everything else moves with it
      const pts = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]].map(([qx, qy]) => { let lx = (qx - c0.x) * d - l.w / 2, ly = (qy - c0.y) * d - l.h / 2; if (l.flipX) lx = -lx; if (l.flipY) ly = -ly; const [dx, dy] = rotatePoint(lx, ly, rad(l.rotation || 0)); return [l.x + dx, l.y + dy]; });
      const x0 = Math.min(...pts.map((p) => p[0])), y0 = Math.min(...pts.map((p) => p[1])), W = Math.max(16, Math.round(Math.max(...pts.map((p) => p[0])) - x0)), H = Math.max(16, Math.round(Math.max(...pts.map((p) => p[1])) - y0));
      for (const o of doc.layers) if (o.id !== L.id && o.type !== 'frame') { o.x -= x0; o.y -= y0; }
      const odd = Math.abs(Math.round((l.rotation || 0) / 90) % 2) === 1; Object.assign(L, { x: W / 2, y: H / 2, w: odd ? H : W, h: odd ? W : H });
      doc.width = W; doc.height = H; doc.physical = null;
      for (const o of doc.layers) if (o.type === 'frame') Object.assign(o, { w: W, h: H, x: W / 2, y: H / 2 });
    } else if (Math.abs(r.w / r.h - l.w / l.h) > 0.002) { const area = l.w * l.h, nw = Math.sqrt(area * (r.w / r.h)); L.w = nw; L.h = area / nw; }
  }, { label: 'Crop' });
  const again = layer(ctx); if (again) load(ctx, again); return true;
}

function cancel(ctx) { const l = layer(ctx); if (l) load(ctx, l); S.dirty = false; ctx.setTool('select'); }

export default {
  id: 'crop', label: 'Crop', title: 'Crop & rotate', icon: 'crop', group: 'Photo', hideSelection: true, lockView: true, selectionAware: true,
  help: 'Drag the corners or edges of the box. Drag inside it to move it. Changes apply when you press Apply or switch tools; Esc cancels.',
  enter(ctx) { S.id = null; const l = ctx.photo({ select: true }); if (l) load(ctx, l); },
  exit(ctx) { commit(ctx); S.id = null; S.drag = null; },
  cancel,
  onChange(ctx) { if (S.drag) return; const l = ctx.photo(); if (l && load(ctx, l)) { ctx.refresh(); ctx.stage.request(); } },

  panel(ctx) {
    return withPhoto(ctx, (l) => {
      if (S.id !== l.id) { commit(ctx); if (!load(ctx, l)) return h('p', { class: 'field-hint' }, 'This photo is not loaded yet. Try again in a moment.'); }
      const redraw = () => ctx.stage.request();
      const framed = !S.bleed || !S.resize;
      const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Crop shape' });
      const list = S.bleed && !S.resize ? [['frame', 'Match canvas', 'frame']] : S.bleed ? ASPECTS : [['frame', 'Match frame', 'frame'], ...ASPECTS];
      const paintChips = () => chips.replaceChildren(...list.map(([id, label, v]) => h('button', { type: 'button', class: `chip ${S.aspect === id ? 'is-on' : ''}`, 'aria-pressed': String(S.aspect === id),
        onClick: () => { S.aspect = id; if (v === null) { S.ratio = null; S.baseAspect = S.rect.w / S.rect.h; } else setRatio(v === 'frame' ? l.w / l.h : v); paintChips(); redraw(); } }, label)));
      paintChips();
      const act = (label, ic, fn) => button({ label, icon: ic, cls: 'btn-sm', onClick: () => { commit(ctx); fn(); ctx.refresh(); } });
      const turn = (deg) => (S.bleed ? rotateCanvas(ctx.editor, deg > 0 ? 1 : -1) : ctx.editor.rotateBy(l.id, deg));
      const angle = slider({ label: 'Straighten', value: Math.round(S.angle * 10) / 10, min: -45, max: 45, step: 0.5, unit: '°', defaultValue: 0,
        onInput: (v) => { S.angle = v; S.rect = S.auto ? autoRect() : settle(S.rect); S.dirty = true; redraw(); } });
      return h('div', {},
        section('Shape', chips, h('div', { class: 'row', style: { marginTop: '8px' } },
          framed && S.bleed ? null : button({ label: 'Swap orientation', icon: 'rotate', cls: 'btn-sm', disabled: !S.ratio, title: S.ratio ? 'Swap landscape and portrait' : 'Choose a fixed shape (like 1:1 or 4:5) first', onClick: () => { setRatio(1 / S.ratio); S.aspect = 'custom'; paintChips(); redraw(); } }),
          button({ label: 'Auto-frame subject', icon: 'wand', cls: 'btn-sm', title: 'Centre the crop box on faces and salient subjects on this device', onClick: () => {
            const sample = sourceSample(ctx, l, 320); if (!sample) return;
            const fp = findFocalPoint(sample), r = S.rect;
            const dx0 = (fp.x - 0.5) * S.sw, dy0 = (fp.y - 0.5) * S.sh;
            const [rx, ry] = rotatePoint(dx0, dy0, rad(S.angle));
            const target = { x: S.sw / 2 + rx - r.w / 2, y: S.sh / 2 + ry - r.h / 2, w: r.w, h: r.h };
            S.rect = settle(target); S.auto = false; S.dirty = true; redraw(); ctx.hint('Crop centred on subject');
          } }),
        )),
        section('Straighten', angle),
        section('Rotate & flip', h('div', { class: 'row' }, act('Rotate left', 'rotate', () => turn(-90)), act('Rotate right', 'rotateR', () => turn(90)), act('Flip ↔', 'flip', () => ctx.editor.flip(l.id, 'x')), act('Flip ↕', 'flip', () => ctx.editor.flip(l.id, 'y')))),
        S.bleed ? section('', toggle({ label: 'Resize the canvas to the crop', hint: S.resize ? 'The design becomes the size of the cropped photo.' : 'The canvas stays as it is; only the part of the photo shown changes.', checked: S.resize,
          onChange: (v) => { S.resize = v; if (!v) { S.aspect = 'frame'; S.ratio = l.w / l.h; setRatio(S.ratio); } else { S.aspect = 'free'; S.ratio = null; } ctx.refresh(); redraw(); } })) : null,
        section('', h('div', { class: 'row' },
          button({ label: 'Apply', icon: 'check', variant: 'primary', cls: 'btn-sm', onClick: () => { commit(ctx); ctx.setTool('select'); ctx.hint('Crop applied'); } }),
          button({ label: 'Reset', icon: 'rotate', cls: 'btn-sm', title: 'Back to the whole photo', onClick: () => { S.angle = 0; S.ratio = framed ? l.w / l.h : null; S.aspect = framed ? 'frame' : 'free'; S.baseAspect = framed ? l.w / l.h : S.sw / S.sh; S.rect = safeRect(S.baseAspect); S.auto = true; S.dirty = true; ctx.refresh(); redraw(); } }),
          button({ label: 'Cancel', cls: 'btn-sm', onClick: () => cancel(ctx) }))));
    }, 'Add a photo, then crop and rotate it here.');
  },

  // The whole stage turns into a working view: the straightened photo, dimmed outside the crop box, with a rule-of-thirds grid and 8 handles.
  overlay(g, stage) {
    const ctx = stage.ctx, l = ctx && layer(ctx); if (!l || !S.rect) return; const src = ctx.assets.get(l.assetId); if (!src) return;
    const { w, h } = stage.size, ws = (S.ws = makeWS(l, w, h)), r = S.rect;
    g.save(); g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--stage').trim() || '#e9e4f6'; g.fillRect(0, 0, w, h);
    g.translate(ws.cx, ws.cy); g.rotate(ws.a); g.scale(ws.fx * ws.s, ws.fy * ws.s); g.translate(-S.sw / 2, -S.sh / 2);
    g.translate(S.sw / 2, S.sh / 2); g.rotate(rad(S.angle)); g.translate(-S.sw / 2, -S.sh / 2);
    g.imageSmoothingQuality = 'high'; g.drawImage(src.bitmap, 0, 0, S.sw, S.sh); g.restore();
    const P = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]].map(([x, y]) => ws.toScreen(x, y));
    const path = () => { g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); };
    g.save(); g.fillStyle = 'rgba(14,10,36,0.58)'; g.beginPath(); g.rect(0, 0, w, h); P.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.fill('evenodd'); g.restore();
    g.save(); g.strokeStyle = '#fff'; g.lineWidth = 2; path(); g.stroke();
    g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,0.5)'; const at = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    for (const t of [1 / 3, 2 / 3]) { g.beginPath(); g.moveTo(...at(P[0], P[1], t)); g.lineTo(...at(P[3], P[2], t)); g.moveTo(...at(P[0], P[3], t)); g.lineTo(...at(P[1], P[2], t)); g.stroke(); }
    const size = window.matchMedia('(pointer: coarse)').matches ? 16 : 11; g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,0.4)';
    for (const k of HANDLES) { const [px, py] = hpos(k); g.beginPath(); g.rect(px - size / 2, py - size / 2, size, size); g.fill(); g.stroke(); }
    g.restore();
    const text = `${Math.round(r.w)} × ${Math.round(r.h)} px`; g.save(); g.font = '600 12px Poppins, sans-serif'; const tw = g.measureText(text).width + 16; g.fillStyle = 'rgba(14,10,36,0.82)'; g.fillRect(12, h - 40, tw, 26); g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(text, 20, h - 27); g.restore();
  },

  pointer: {
    down(e, { sx, sy }) {
      if (S.drag) return true; const ws = S.ws; if (!ws || !S.rect) return true;
      const tol = window.matchMedia('(pointer: coarse)').matches ? 26 : 13; let hit = null;
      for (const k of HANDLES) { const [px, py] = hpos(k); if (Math.hypot(px - sx, py - sy) <= tol) { hit = k; break; } }
      const [qx, qy] = ws.toQ(sx, sy), r = S.rect;
      if (hit) S.drag = { type: 'resize', handle: hit, start: { ...r } };
      else if (qx >= r.x && qx <= r.x + r.w && qy >= r.y && qy <= r.y + r.h) S.drag = { type: 'move', start: { ...r }, q0: [qx, qy] };
      return true;
    },
    move(e, { sx, sy }, stage) {
      const d = S.drag, ws = S.ws; if (!d || !ws) return; const [qx, qy] = ws.toQ(sx, sy), r0 = d.start;
      if (d.type === 'move') { const a = clampTo(r0, { ...r0, x: r0.x + qx - d.q0[0] }); S.rect = clampTo(a, { ...a, y: r0.y + qy - d.q0[1] }); }
      else {
        const k = d.handle; let x0 = r0.x, y0 = r0.y, x1 = r0.x + r0.w, y1 = r0.y + r0.h;
        if (k.includes('w')) x0 = Math.min(qx, x1 - MIN); if (k.includes('e')) x1 = Math.max(qx, x0 + MIN); if (k.includes('n')) y0 = Math.min(qy, y1 - MIN); if (k.includes('s')) y1 = Math.max(qy, y0 + MIN);
        let w = x1 - x0, hh = y1 - y0;
        if (S.ratio) { // keep the chosen shape: corners follow the larger movement, edges grow from the middle
          if (k.length === 2) { if (w / S.ratio > hh) hh = w / S.ratio; else w = hh * S.ratio; if (k.includes('w')) x0 = x1 - w; else x1 = x0 + w; if (k.includes('n')) y0 = y1 - hh; else y1 = y0 + hh; }
          else if (k === 'n' || k === 's') { w = hh * S.ratio; x0 = r0.x + r0.w / 2 - w / 2; x1 = x0 + w; }
          else { hh = w / S.ratio; y0 = r0.y + r0.h / 2 - hh / 2; y1 = y0 + hh; }
        }
        S.rect = clampTo(r0, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
      }
      S.dirty = true; S.auto = false; stage.request();
    },
    up() { S.drag = null; },
    hover(e, { sx, sy }, stage) {
      const ws = S.ws; if (!ws || !S.rect) return; let c = 'default';
      for (const k of HANDLES) { const [px, py] = hpos(k); if (Math.hypot(px - sx, py - sy) <= 13) { c = cursorFor(k); break; } }
      if (c === 'default') { const [qx, qy] = ws.toQ(sx, sy), r = S.rect; if (qx >= r.x && qx <= r.x + r.w && qy >= r.y && qy <= r.y + r.h) c = 'move'; }
      stage.canvas.style.cursor = c;
    },
  },
};
