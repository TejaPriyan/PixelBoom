// Document renderer: draws backgrounds, photos, text, shapes, stickers and frames onto a 2D canvas context.
// The same code draws the editor view and the final export, so what you see is what you download.
import { fontStack, ensureFonts } from '../data/fonts.js';
import { STICKERS, stickerSvg } from '../data/stickers.js';
import { createImageProcessor, effectiveCrop } from './imagelayer.js';
import { hasAdjustments } from './imaging.js';
import { coverCrop } from './doc.js';
import { rad } from './geometry.js';

const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// Scripts whose letters join, stack or reorder (Devanagari, Arabic, Thai, ...) must be drawn as whole runs. Letter spacing and curved text draw one
// letter at a time, which would pull such words apart, so they are ignored for these scripts. Elsewhere, "one letter" means a whole grapheme cluster,
// so accents, combining marks and emoji stay together.
const SHAPED = /[؀-ۿݐ-ݿࢠ-ࣿऀ-෿฀-๿က-႟]/;
export const shapedScript = (s) => SHAPED.test(String(s ?? ''));
const SEGMENTER = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const clusters = (s) => (SEGMENTER ? Array.from(SEGMENTER.segment(s), (x) => x.segment) : [...s]);

export const PATTERNS = [{ id: 'dots', name: 'Polka dots' }, { id: 'stripes', name: 'Stripes' }, { id: 'checks', name: 'Checks' }, { id: 'confetti', name: 'Confetti' }, { id: 'bokeh', name: 'Bokeh' }, { id: 'rays', name: 'Sunburst' }, { id: 'grid', name: 'Grid' }, { id: 'zigzag', name: 'Zigzag' }];

function roundedRectPath(g, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2)); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function gradientFor(g, w, h, angleDeg, c1, c2) {
  const a = rad(angleDeg), dx = Math.cos(a), dy = Math.sin(a), L = Math.abs(w * dx) + Math.abs(h * dy);
  const gr = g.createLinearGradient(-dx * L / 2, -dy * L / 2, dx * L / 2, dy * L / 2); gr.addColorStop(0, c1); gr.addColorStop(1, c2); return gr;
}

export function layerHasEffects(l, assets) {
  return !!(hasAdjustments({ adjust: l.adjust, filter: l.filter?.id, filterAmount: l.filter?.amount, curves: l.curves, hsl: l.hsl, focus: l.focus }) || (l.regions && l.regions.length) || (l.cutout && l.maskId && assets.get(l.maskId)));
}

export function createRenderer({ assets }) {
  const processor = createImageProcessor(assets);
  const stickerImgs = new Map();
  let measure = null;
  const mctx = () => { if (!measure) measure = (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(8, 8) : Object.assign(document.createElement('canvas'), { width: 8, height: 8 })).getContext('2d'); return measure; };

  // ---------------------------------------------------------------- text
  const fontStr = (l) => `${l.italic ? 'italic ' : ''}${l.weight} ${l.size}px ${fontStack(l.font)}`;
  function layoutText(l) {
    const g = mctx(); g.font = fontStr(l);
    const text = l.uppercase ? String(l.text).toUpperCase() : String(l.text), flat = shapedScript(text), ls = flat ? 0 : l.letterSpacing || 0;
    const width = (s) => { if (!s) return 0; if (!ls) return g.measureText(s).width; let w = 0; for (const ch of clusters(s)) w += g.measureText(ch).width + ls; return w - ls; };
    const lines = [];
    for (const para of text.split('\n')) {
      const words = para.split(/(\s+)/).filter((s) => s !== ''); let cur = '';
      for (const wd of words) {
        const trial = cur + wd;
        if (width(trial.trimEnd()) <= l.w || !cur) {
          if (!cur && width(wd.trimEnd()) > l.w) { let piece = ''; for (const ch of clusters(wd)) { if (width(piece + ch) > l.w && piece) { lines.push(piece); piece = ''; } piece += ch; } cur = piece; } else cur = trial;
        } else { lines.push(cur.trimEnd()); cur = wd.trimStart(); }
      }
      lines.push(cur.trimEnd());
    }
    const lh = l.size * l.lineHeight, widths = lines.map(width), curve = flat ? 0 : l.curve || 0;
    let sag = 0, phi = 0;
    if (Math.abs(curve) >= 1) { phi = (Math.abs(curve) / 100) * Math.PI; for (const w of widths) { if (w > 0) { const R = w / phi; sag = Math.max(sag, R * (1 - Math.cos(phi / 2))); } } }
    return { lines, widths, lh, phi, sag, top: curve < 0 ? sag : 0, height: Math.max(lh, lines.length * lh) + sag, width };
  }
  function fitTextHeight(l) { return Math.max(l.size * 0.6, layoutText(l).height); }

  function drawText(ctx, l, view) {
    const lay = layoutText(l), s = view.scale, g = ctx;
    g.font = fontStr(l); g.textBaseline = 'middle'; g.lineJoin = 'round'; g.miterLimit = 2;
    if (l.bg) { g.fillStyle = l.bg.color; g.beginPath(); roundedRectPath(g, -l.w / 2 - l.bg.pad, -l.h / 2 - l.bg.pad, l.w + 2 * l.bg.pad, l.h + 2 * l.bg.pad, l.bg.radius); g.fill(); }
    const flat = shapedScript(l.text), ls = flat ? 0 : l.letterSpacing || 0, curve = flat ? 0 : l.curve || 0, strokeW = l.stroke?.w || 0;
    const setShadow = (on) => { if (on && l.shadow) { g.shadowColor = l.shadow.color; g.shadowBlur = l.shadow.blur * s; g.shadowOffsetX = l.shadow.x * s; g.shadowOffsetY = l.shadow.y * s; } else { g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetX = 0; g.shadowOffsetY = 0; } };
    const fillAsset = l.fillAssetId ? assets.get(l.fillAssetId) : null;
    const paintGlyphs = (targetCtx, mode) => {
      lay.lines.forEach((line, i) => {
        const cy = -l.h / 2 + lay.top + (i + 0.5) * lay.lh;
        if (!line) return;
        if (!ls && !curve) {
          const ax = l.align === 'left' ? -l.w / 2 : l.align === 'right' ? l.w / 2 : 0; targetCtx.textAlign = l.align;
          if (mode === 'stroke') targetCtx.strokeText(line, ax, cy); else targetCtx.fillText(line, ax, cy);
          return;
        }
        targetCtx.textAlign = 'center';
        const chars = clusters(line), adv = chars.map((ch) => targetCtx.measureText(ch).width), total = adv.reduce((a, b) => a + b, 0) + ls * (chars.length - 1);
        const start = curve ? -total / 2 : (l.align === 'left' ? -l.w / 2 : l.align === 'right' ? l.w / 2 - total : -total / 2);
        let pos = start;
        const R = curve ? total / lay.phi : 0;
        chars.forEach((ch, k) => {
          const mid = pos + adv[k] / 2; pos += adv[k] + ls;
          targetCtx.save();
          if (curve) { const a = mid / R, up = curve < 0; targetCtx.translate(R * Math.sin(a), cy + (up ? -1 : 1) * R * (1 - Math.cos(a))); targetCtx.rotate(up ? -a : a); } else targetCtx.translate(mid, cy);
          if (mode === 'stroke') targetCtx.strokeText(ch, 0, 0); else targetCtx.fillText(ch, 0, 0);
          targetCtx.restore();
        });
      });
    };

    if (fillAsset) {
      const pad = Math.ceil((strokeW || 0) * 2 + l.size * 0.4), bw = Math.max(8, l.w + pad * 2), bh = Math.max(8, l.h + pad * 2);
      const sc = Math.min(3, Math.max(1, s)), ow = Math.min(3072, Math.max(1, Math.round(bw * sc))), oh = Math.min(3072, Math.max(1, Math.round(bh * sc)));
      const oc = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(ow, oh) : Object.assign(document.createElement('canvas'), { width: ow, height: oh });
      const og = oc.getContext('2d');
      og.save(); og.scale(ow / bw, oh / bh); og.translate(bw / 2, bh / 2);
      og.font = fontStr(l); og.textBaseline = 'middle'; og.fillStyle = '#fff';
      paintGlyphs(og, 'fill');
      og.globalCompositeOperation = 'source-in';
      const cc = coverCrop(fillAsset.width, fillAsset.height, bw, bh);
      og.drawImage(fillAsset.bitmap, cc.x * fillAsset.width, cc.y * fillAsset.height, cc.w * fillAsset.width, cc.h * fillAsset.height, -bw / 2, -bh / 2, bw, bh);
      og.restore();
      if (strokeW) { setShadow(true); g.strokeStyle = l.stroke.color; g.lineWidth = strokeW * 2; paintGlyphs(g, 'stroke'); setShadow(false); }
      else setShadow(true);
      g.drawImage(oc, -bw / 2, -bh / 2, bw, bh);
      setShadow(false);
      return;
    }

    if (strokeW) { setShadow(true); g.strokeStyle = l.stroke.color; g.lineWidth = strokeW * 2; paintGlyphs(g, 'stroke'); setShadow(false); g.fillStyle = l.color; paintGlyphs(g, 'fill'); }
    else { setShadow(true); g.fillStyle = l.color; paintGlyphs(g, 'fill'); }
    setShadow(false);
  }

  // ---------------------------------------------------------------- shapes
  function shapePath(g, l) {
    const w = l.w, h = l.h, x = -w / 2, y = -h / 2; g.beginPath();
    switch (l.shape) {
      case 'ellipse': g.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2); break;
      case 'triangle': g.moveTo(0, y); g.lineTo(w / 2, h / 2); g.lineTo(-w / 2, h / 2); g.closePath(); break;
      case 'star': { const n = l.points || 5, inner = 0.45; for (let i = 0; i < n * 2; i++) { const a = -Math.PI / 2 + (i * Math.PI) / n, r = i % 2 ? inner : 1; const px = Math.cos(a) * r * (w / 2), py = Math.sin(a) * r * (h / 2); if (i) g.lineTo(px, py); else g.moveTo(px, py); } g.closePath(); break; }
      case 'polygon': { const n = l.points || 6; for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n, px = Math.cos(a) * (w / 2), py = Math.sin(a) * (h / 2); if (i) g.lineTo(px, py); else g.moveTo(px, py); } g.closePath(); break; }
      case 'heart': { const P = (a, b) => [x + w * a, y + h * b]; g.moveTo(...P(0.5, 0.95)); g.bezierCurveTo(...P(0.1, 0.62), ...P(0, 0.4), ...P(0, 0.28)); g.bezierCurveTo(...P(0, 0.1), ...P(0.15, 0), ...P(0.28, 0)); g.bezierCurveTo(...P(0.4, 0), ...P(0.48, 0.07), ...P(0.5, 0.16)); g.bezierCurveTo(...P(0.52, 0.07), ...P(0.6, 0), ...P(0.72, 0)); g.bezierCurveTo(...P(0.85, 0), ...P(1, 0.1), ...P(1, 0.28)); g.bezierCurveTo(...P(1, 0.4), ...P(0.9, 0.62), ...P(0.5, 0.95)); g.closePath(); break; }
      case 'arrow': { const bh = h * 0.4, hx = x + w * 0.6; g.moveTo(x, -bh / 2); g.lineTo(hx, -bh / 2); g.lineTo(hx, y); g.lineTo(x + w, 0); g.lineTo(hx, h / 2); g.lineTo(hx, bh / 2); g.lineTo(x, bh / 2); g.closePath(); break; }
      case 'line': roundedRectPath(g, x, -Math.min(h, w) / 2, w, Math.min(h, w), Math.min(h, w) / 2); break;
      case 'blob': { const R = [1, 0.86, 0.98, 0.82, 0.95, 0.88, 1, 0.84], n = R.length, pts = R.map((r, i) => { const a = (i / n) * Math.PI * 2 - Math.PI / 2; return [Math.cos(a) * r * (w / 2), Math.sin(a) * r * (h / 2)]; }); g.moveTo((pts[0][0] + pts[n - 1][0]) / 2, (pts[0][1] + pts[n - 1][1]) / 2); for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; g.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); } g.closePath(); break; }
      default: roundedRectPath(g, x, y, w, h, l.radius || 0);
    }
  }
  function drawShape(g, l, view) {
    shapePath(g, l);
    if (l.shadow) { g.shadowColor = l.shadow.color; g.shadowBlur = l.shadow.blur * view.scale; g.shadowOffsetX = l.shadow.x * view.scale; g.shadowOffsetY = l.shadow.y * view.scale; }
    g.fillStyle = l.fill2 ? gradientFor(g, l.w, l.h, l.gradAngle, l.fill, l.fill2) : l.fill; g.fill();
    g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetX = 0; g.shadowOffsetY = 0;
    if (l.stroke && l.shape !== 'line') { g.lineWidth = l.stroke.w; g.strokeStyle = l.stroke.color; g.lineJoin = 'round'; g.stroke(); }
  }

  // ---------------------------------------------------------------- stickers
  function stickerImage(l, onNeedRedraw) {
    const key = l.stickerId + '|' + (l.colors || []).join(',');
    let e = stickerImgs.get(key);
    if (!e) {
      const { svg, w, h } = stickerSvg(l.stickerId, l.colors || []);
      const img = new Image(); e = { img, ready: false, w, h, promise: null };
      const url = URL.createObjectURL(new Blob([svg.replace(/width="\d+" height="\d+"/, `width="${w * 4}" height="${h * 4}"`)], { type: 'image/svg+xml' }));
      e.promise = new Promise((res) => { img.onload = () => { e.ready = true; URL.revokeObjectURL(url); res(); onNeedRedraw?.(); }; img.onerror = () => { e.failed = true; URL.revokeObjectURL(url); res(); }; });
      img.src = url; stickerImgs.set(key, e);
      if (stickerImgs.size > 120) stickerImgs.delete(stickerImgs.keys().next().value);
    }
    return e;
  }
  function drawSticker(g, l, view) {
    if (l.shadow) { g.shadowColor = l.shadow.color; g.shadowBlur = l.shadow.blur * view.scale; g.shadowOffsetX = l.shadow.x * view.scale; g.shadowOffsetY = l.shadow.y * view.scale; }
    if (l.emoji) { g.font = `${Math.min(l.w, l.h) * 0.8}px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#000'; g.fillText(l.emoji, 0, Math.min(l.w, l.h) * 0.04); return; }
    const e = stickerImage(l, view.onNeedRedraw); if (!e.ready) return;
    const s = STICKERS[l.stickerId] || STICKERS.balloon, ar = e.w / e.h, bw = Math.min(l.w, l.h * ar), bh = bw / ar; void s;
    g.drawImage(e.img, -bw / 2, -bh / 2, bw, bh);
  }

  // ---------------------------------------------------------------- frames & backgrounds
  function drawFrame(g, l, W, H) {
    const t = l.thickness, c = l.color, c2 = l.color2; g.save(); g.fillStyle = c; g.strokeStyle = c;
    const ring = (inset, r = 0) => { g.beginPath(); g.rect(0, 0, W, H); roundedRectPath(g, inset, inset, W - 2 * inset, H - 2 * inset, r); g.fill('evenodd'); };
    switch (l.frameId) {
      case 'rounded': ring(t, t * 1.2); break;
      case 'double': g.lineWidth = Math.max(1, t * 0.14); g.strokeRect(t * 0.35, t * 0.35, W - t * 0.7, H - t * 0.7); g.strokeStyle = c2; g.strokeRect(t * 0.75, t * 0.75, W - t * 1.5, H - t * 1.5); break;
      case 'polaroid': g.beginPath(); g.rect(0, 0, W, H); g.rect(t, t, W - 2 * t, H - t * 3.6); g.fill('evenodd'); break;
      case 'film': { g.fillStyle = c; g.fillRect(0, 0, t * 1.6, H); g.fillRect(W - t * 1.6, 0, t * 1.6, H); g.fillStyle = c2; const step = t * 1.1; for (let y = step / 2; y < H; y += step) { for (const x of [t * 0.35, W - t * 1.25]) { g.beginPath(); roundedRectPath(g, x, y, t * 0.9, t * 0.6, t * 0.15); g.fill(); } } break; }
      case 'dots': {
        g.fillStyle = c; g.fillRect(0, 0, W, t * 0.5); g.fillRect(0, H - t * 0.5, W, t * 0.5); g.fillRect(0, 0, t * 0.5, H); g.fillRect(W - t * 0.5, 0, t * 0.5, H); g.fillStyle = c2;
        const r = t * 0.17, step = t * 0.8, dot = (x, y) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
        for (let x = t * 0.5; x <= W - t * 0.5 + 1; x += step) { dot(x, t * 0.25); dot(x, H - t * 0.25); }
        for (let y = t * 0.5 + step; y <= H - t * 0.5 - step + 1; y += step) { dot(t * 0.25, y); dot(W - t * 0.25, y); }
        break; }
      case 'scallop': { // solid ring plus half-circles bulging inward from its inner edge
        const r = t / 2, nx = Math.max(2, Math.round(W / t)), ny = Math.max(2, Math.round(H / t));
        g.beginPath(); g.rect(0, 0, W, H); g.rect(r, r, W - 2 * r, H - 2 * r); g.fill('evenodd');
        for (let i = 0; i < nx; i++) { const x = ((i + 0.5) * W) / nx; g.beginPath(); g.arc(x, r, r, 0, Math.PI); g.fill(); g.beginPath(); g.arc(x, H - r, r, Math.PI, 0); g.fill(); }
        for (let i = 0; i < ny; i++) { const y = ((i + 0.5) * H) / ny; g.beginPath(); g.arc(r, y, r, -Math.PI / 2, Math.PI / 2); g.fill(); g.beginPath(); g.arc(W - r, y, r, Math.PI / 2, (3 * Math.PI) / 2); g.fill(); }
        break; }
      case 'stamp': { // perforations are cut with the even-odd rule (not by erasing), so whatever is behind the frame shows through and exports stay clean
        const r = t * 0.28, step = t * 0.75; g.beginPath(); g.rect(0, 0, W, H); g.rect(t, t, W - 2 * t, H - 2 * t);
        for (let x = step / 2; x < W; x += step) { g.moveTo(x + r, 0); g.arc(x, 0, r, 0, Math.PI * 2); g.moveTo(x + r, H); g.arc(x, H, r, 0, Math.PI * 2); }
        for (let y = step / 2; y < H; y += step) { g.moveTo(r, y); g.arc(0, y, r, 0, Math.PI * 2); g.moveTo(W + r, y); g.arc(W, y, r, 0, Math.PI * 2); }
        g.fill('evenodd'); break; }
      case 'corners': { g.lineCap = 'round'; g.lineWidth = Math.max(2, t * 0.18); const m = t * 0.6, L = t * 2.4; for (const [cx, cy, sx, sy] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]) { g.beginPath(); g.moveTo(cx, cy + sy * L); g.lineTo(cx, cy); g.lineTo(cx + sx * L, cy); g.stroke(); g.fillStyle = c2; g.beginPath(); g.arc(cx + sx * t * 0.5, cy + sy * t * 0.5, t * 0.16, 0, 7); g.fill(); } break; }
      default: ring(t);
    }
    g.restore();
  }

  function drawPattern(g, id, W, H, color, base) {
    const r = rng(7), u = Math.max(W, H) / 20; g.save(); g.fillStyle = color; g.strokeStyle = color;
    switch (id) {
      case 'stripes': g.lineWidth = u * 0.5; for (let i = -H; i < W + H; i += u * 1.1) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + H, H); g.stroke(); } break;
      case 'checks': for (let y = 0; y * u < H; y++) for (let x = 0; x * u < W; x++) if ((x + y) % 2) g.fillRect(x * u, y * u, u, u); break;
      case 'grid': g.lineWidth = Math.max(1, u * 0.06); for (let x = 0; x < W; x += u) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); } for (let y = 0; y < H; y += u) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); } break;
      case 'confetti': { const cols = [color, base === color ? '#ffffff' : base, '#ffc233', '#4fc3f7', '#ff6b8b']; for (let i = 0; i < 90; i++) { g.save(); g.translate(r() * W, r() * H); g.rotate(r() * 6.28); g.fillStyle = cols[i % cols.length]; g.globalAlpha = 0.85; if (i % 3) g.fillRect(-u * 0.12, -u * 0.3, u * 0.24, u * 0.6); else { g.beginPath(); g.arc(0, 0, u * 0.17, 0, 7); g.fill(); } g.restore(); } break; }
      case 'bokeh': for (let i = 0; i < 26; i++) { g.globalAlpha = 0.12 + r() * 0.25; g.beginPath(); g.arc(r() * W, r() * H, u * (0.4 + r() * 1.3), 0, 7); g.fill(); } break;
      case 'rays': { g.globalAlpha = 0.35; const cx = W / 2, cy = H / 2, n = 18, R = Math.hypot(W, H); for (let i = 0; i < n; i += 2) { const a0 = (i / n) * 6.2832, a1 = ((i + 1) / n) * 6.2832; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a0) * R, cy + Math.sin(a0) * R); g.lineTo(cx + Math.cos(a1) * R, cy + Math.sin(a1) * R); g.fill(); } break; }
      case 'zigzag': g.lineWidth = u * 0.16; g.lineJoin = 'round'; for (let y = u; y < H + u; y += u * 1.4) { g.beginPath(); for (let x = 0; x <= W + u; x += u * 0.5) { const yy = y + ((x / (u * 0.5)) % 2 ? u * 0.3 : 0); if (x) g.lineTo(x, yy); else g.moveTo(x, yy); } g.stroke(); } break;
      default: for (let y = u / 2; y < H + u; y += u) for (let x = ((Math.round(y / u) % 2) * u) / 2; x < W + u; x += u) { g.beginPath(); g.arc(x, y, u * 0.2, 0, 7); g.fill(); }
    }
    g.restore();
  }

  function drawBackground(g, doc) {
    const b = doc.background, W = doc.width, H = doc.height;
    if (b.type === 'transparent') return;
    if (b.type === 'gradient') { g.save(); g.translate(W / 2, H / 2); g.fillStyle = gradientFor(g, W, H, b.angle ?? 135, b.color, b.color2); g.fillRect(-W / 2, -H / 2, W, H); g.restore(); return; }
    g.fillStyle = b.color; g.fillRect(0, 0, W, H);
    if (b.type === 'pattern' && b.patternId) drawPattern(g, b.patternId, W, H, b.patternColor, b.color);
    if (b.type === 'asset') { const a = assets.get(b.assetId); if (a) { const c = coverCrop(a.width, a.height, W, H); g.drawImage(a.bitmap, c.x * a.width, c.y * a.height, c.w * a.width, c.h * a.height, 0, 0, W, H); } }
  }

  function drawPlaceholder(g, l) {
    const w = l.w, h = l.h; g.save(); g.beginPath(); roundedRectPath(g, -w / 2, -h / 2, w, h, l.radius || 0); g.fillStyle = 'rgba(138,91,216,0.12)'; g.fill();
    g.setLineDash([Math.min(w, h) * 0.04, Math.min(w, h) * 0.03]); g.lineWidth = Math.max(2, Math.min(w, h) * 0.008); g.strokeStyle = 'rgba(138,91,216,0.7)'; g.stroke(); g.setLineDash([]);
    const s = Math.min(w, h) * 0.22; g.fillStyle = 'rgba(138,91,216,0.85)'; g.beginPath(); roundedRectPath(g, -s * 0.8, -s * 0.5 - s * 0.2, s * 1.6, s * 1.1, s * 0.18); g.fill(); g.fillStyle = 'rgba(255,255,255,0.95)'; g.beginPath(); g.arc(0, -s * 0.1, s * 0.34, 0, 7); g.fill();
    g.font = `600 ${Math.max(12, s * 0.42)}px Poppins, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'top'; g.fillStyle = 'rgba(95,60,170,0.9)'; g.fillText('Add photo', 0, s * 0.62); g.restore();
  }

  // ---------------------------------------------------------------- image layers
  function drawImageLayer(g, l, view, stats) {
    if (l.placeholder || !assets.get(l.assetId)) { if (view.hidePlaceholders) { if (l.placeholder || !l.assetId) stats.placeholders++; else stats.missing++; return; } drawPlaceholder(g, l); return; }
    const src = assets.get(l.assetId), cropW = (l.crop?.w || 1) * src.width, s = view.scale;
    // Untouched photos are drawn straight from the full-resolution source (sharp at any zoom); only edited ones go through the pixel pipeline.
    if (!l.shadow && !l.border && !layerHasEffects(l, assets)) {
      const c = effectiveCrop(l, src.width, src.height), k = l.w / c.w, r0 = Math.min(l.radius || 0, l.w / 2, l.h / 2);
      g.beginPath(); roundedRectPath(g, -l.w / 2, -l.h / 2, l.w, l.h, r0); g.clip(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      g.translate(-l.w / 2, -l.h / 2); g.scale(k, k); g.translate(-c.x, -c.y);
      if (l.straighten) { g.translate(src.width / 2, src.height / 2); g.rotate(rad(l.straighten)); g.translate(-src.width / 2, -src.height / 2); }
      g.drawImage(src.bitmap, 0, 0); return;
    }
    let pw = l.w * s, ph = l.h * s; const cap = view.quality === 'draft' ? 900 : view.maxProcDim || 4096;
    const k = Math.min(1, cap / Math.max(pw, ph), (cropW * 1.0) / Math.max(1, pw));
    pw = Math.max(1, Math.ceil((pw * k) / 32) * 32); ph = Math.max(1, Math.round((pw * l.h) / l.w));
    const pc = processor.process(l, pw, ph); if (!pc) { drawPlaceholder(g, l); return; }
    const r = Math.min(l.radius || 0, l.w / 2, l.h / 2), b = l.border;
    if (l.shadow || b) {
      const sc = Math.min(1, 2048 / Math.max(l.w, l.h)) * Math.min(s, 2), ow = Math.max(1, Math.round(l.w * sc)), oh = Math.max(1, Math.round(l.h * sc));
      const oc = (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(ow, oh) : Object.assign(document.createElement('canvas'), { width: ow, height: oh })), og = oc.getContext('2d');
      og.save(); og.scale(sc, sc); og.beginPath(); roundedRectPath(og, 0, 0, l.w, l.h, r); og.clip(); og.drawImage(pc, 0, 0, l.w, l.h); og.restore();
      if (b) { og.save(); og.scale(sc, sc); og.lineWidth = b.w; og.strokeStyle = b.color; og.beginPath(); roundedRectPath(og, b.w / 2, b.w / 2, l.w - b.w, l.h - b.w, Math.max(0, r - b.w / 2)); og.stroke(); og.restore(); }
      if (l.shadow) { g.shadowColor = l.shadow.color; g.shadowBlur = l.shadow.blur * s; g.shadowOffsetX = l.shadow.x * s; g.shadowOffsetY = l.shadow.y * s; }
      g.drawImage(oc, -l.w / 2, -l.h / 2, l.w, l.h); return;
    }
    if (r > 0) { g.beginPath(); roundedRectPath(g, -l.w / 2, -l.h / 2, l.w, l.h, r); g.clip(); }
    g.drawImage(pc, -l.w / 2, -l.h / 2, l.w, l.h);
  }

  // ---------------------------------------------------------------- public API
  function renderDoc(ctx, doc, view = {}) {
    const v = { scale: 1, tx: 0, ty: 0, quality: 'final', hidePlaceholders: false, ...view }, stats = { placeholders: 0, missing: 0 };
    ctx.save(); ctx.setTransform(v.scale, 0, 0, v.scale, v.tx, v.ty); ctx.beginPath(); ctx.rect(0, 0, doc.width, doc.height); ctx.clip();
    drawBackground(ctx, doc);
    for (let l of doc.layers) {
      if (!l.visible) continue;
      // "Compare with original": show this photo layer without any edits
      if (v.originalOf === l.id && l.type === 'image') l = { ...l, adjust: {}, filter: { id: 'none', amount: 100 }, curves: null, hsl: null, focus: null, regions: [], cutout: false, fringe: 0 };
      ctx.save(); ctx.globalAlpha = l.opacity; ctx.globalCompositeOperation = l.blend || 'source-over';
      if (l.type === 'frame') drawFrame(ctx, l, doc.width, doc.height);
      else {
        ctx.translate(l.x, l.y); ctx.rotate(rad(l.rotation || 0)); ctx.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1);
        if (l.type === 'image') drawImageLayer(ctx, l, v, stats); else if (l.type === 'text') drawText(ctx, l, v); else if (l.type === 'shape') drawShape(ctx, l, v); else if (l.type === 'sticker') drawSticker(ctx, l, v);
      }
      ctx.restore();
    }
    ctx.restore(); return stats;
  }

  // Load everything a render needs (fonts, sticker artwork) so a following renderDoc call draws completely.
  async function prepare(doc) {
    const fonts = doc.layers.filter((l) => l.type === 'text' && l.visible).map((l) => ({ font: l.font, weight: l.weight, italic: l.italic }));
    fonts.push({ font: 'Poppins', weight: 600 });
    await ensureFonts(fonts);
    const jobs = []; for (const l of doc.layers) if (l.type === 'sticker' && l.visible && !l.emoji) jobs.push(stickerImage(l).promise);
    await Promise.all(jobs);
  }

  return { renderDoc, prepare, layoutText, fitTextHeight, processor, invalidate: () => processor.clear() };
}
