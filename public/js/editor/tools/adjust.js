// Adjust: live RGB histogram, light/colour/detail/effect sliders, monotone Tone Curves, 8-channel HSL mixer, and Auto Enhance.
import { h, button, slider, segmented, section, withPhoto, live } from '../helpers.js';
import {
  ADJUST_DEFS, HSL_CHANNELS, suggestAutoEnhance, rgbHistogram,
  buildCurveLut, isNeutralCurves, clamp,
} from '../../core/imaging.js';
import { visibleSample } from '../photo-data.js';

const A = { curveCh: 'rgb', hslCh: 'red', off: null, raf: 0 };
const CURVE_COLORS = { rgb: '#7a3cc9', r: '#ff5a7a', g: '#2fbf9b', b: '#4fc3f7' };
const DEFAULT_PTS = () => [[0, 0], [1, 1]];
const CURVE_PRESETS = {
  scurve: [[0, 0], [0.25, 0.18], [0.75, 0.82], [1, 1]],
  fade: [[0, 0.1], [0.25, 0.27], [0.75, 0.78], [1, 0.95]],
  lift: [[0, 0.06], [0.45, 0.56], [1, 1]],
};

function layerOf(ctx, id) { return ctx.editor.doc.layers.find((x) => x.id === id) || null; }
function getPts(l, ch) {
  const pts = l?.curves?.[ch];
  return Array.isArray(pts) && pts.length >= 2 ? pts.map((p) => [p[0], p[1]]) : DEFAULT_PTS();
}
function isFlatPts(pts) { return !pts || pts.every((p) => Math.abs(p[1] - p[0]) < 1e-3); }

function sampleHist(ctx, l) {
  if (!l || !ctx.assets.get(l.assetId)) return null;
  const k = Math.min(1, 180 / Math.max(1, l.w, l.h));
  const w = Math.max(1, Math.round(l.w * k)), hh = Math.max(1, Math.round(l.h * k));
  const c = ctx.renderer.processor.process(l, w, hh);
  if (!c) return null;
  return rgbHistogram(c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height));
}

function drawHistogram(canvas, hist, metaEl) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(160, canvas.clientWidth || 260), hh = 68;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(hh * dpr);
  const g = canvas.getContext('2d');
  g.scale(dpr, dpr); g.clearRect(0, 0, w, hh);
  if (!hist || !hist.n) { if (metaEl) metaEl.textContent = 'No pixel data'; return; }

  // Normalize peak (ignore extreme 0/255 spike so midtones remain readable)
  let peak = 1;
  for (let i = 2; i < 254; i++) peak = Math.max(peak, hist.r[i], hist.g[i], hist.b[i], hist.l[i]);
  if (peak < 2) for (let i = 0; i < 256; i++) peak = Math.max(peak, hist.r[i], hist.g[i], hist.b[i], hist.l[i]);

  const drawBins = (bins, fill, stroke) => {
    g.beginPath(); g.moveTo(0, hh);
    for (let i = 0; i < 256; i++) {
      const x = (i / 255) * w, y = hh - Math.min(1, bins[i] / peak) * (hh - 4);
      g.lineTo(x, y);
    }
    g.lineTo(w, hh); g.closePath();
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1.25; g.stroke(); }
  };
  drawBins(hist.r, 'rgba(255,90,122,0.34)');
  drawBins(hist.g, 'rgba(47,191,155,0.34)');
  drawBins(hist.b, 'rgba(79,195,247,0.34)');
  drawBins(hist.l, null, 'rgba(130,115,180,0.75)');

  if (metaEl) {
    metaEl.replaceChildren();
    const loPct = (hist.clipLow * 100).toFixed(1), hiPct = (hist.clipHigh * 100).toFixed(1);
    metaEl.append(
      h('span', {}, 'Live RGB Histogram'),
      h('span', { class: 'row', style: { gap: '4px' } },
        hist.clipLow > 0.005 ? h('span', { class: 'pill warn', title: 'Pixels clipped to pure black' }, `Shadows ${loPct}%`) : null,
        hist.clipHigh > 0.005 ? h('span', { class: 'pill warn', title: 'Pixels clipped to pure white' }, `Highlights ${hiPct}%`) : null,
        hist.clipLow <= 0.005 && hist.clipHigh <= 0.005 ? h('span', { class: 'pill ok' }, 'No clipping') : null,
      ),
    );
  }
}

function drawCurve(canvas, pts, ch, hist, dragIdx = -1) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(180, canvas.clientWidth || 260), hh = Math.round(w * 0.75);
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(hh * dpr);
  const g = canvas.getContext('2d');
  g.scale(dpr, dpr); g.clearRect(0, 0, w, hh);

  // Subtle channel histogram behind curve
  const bins = hist ? (ch === 'rgb' ? hist.l : hist[ch]) : null;
  if (bins && hist.n) {
    let peak = 1;
    for (let i = 2; i < 254; i++) if (bins[i] > peak) peak = bins[i];
    g.beginPath(); g.moveTo(0, hh);
    for (let i = 0; i < 256; i++) g.lineTo((i / 255) * w, hh - Math.min(1, bins[i] / peak) * (hh * 0.65));
    g.lineTo(w, hh); g.closePath();
    g.fillStyle = 'rgba(130,115,180,0.16)'; g.fill();
  }

  // 4x4 grid + identity diagonal
  g.strokeStyle = 'rgba(130,115,180,0.22)'; g.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const gx = (w * i) / 4, gy = (hh * i) / 4;
    g.beginPath(); g.moveTo(gx, 0); g.lineTo(gx, hh); g.moveTo(0, gy); g.lineTo(w, gy); g.stroke();
  }
  g.save(); g.setLineDash([4, 4]); g.strokeStyle = 'rgba(130,115,180,0.45)';
  g.beginPath(); g.moveTo(0, hh); g.lineTo(w, 0); g.stroke(); g.restore();

  // Spline curve
  const lut = buildCurveLut(pts), col = CURVE_COLORS[ch] || '#7a3cc9';
  g.beginPath();
  for (let i = 0; i < 256; i++) {
    const x = (i / 255) * w, y = (1 - lut[i] / 255) * hh;
    if (i) g.lineTo(x, y); else g.moveTo(x, y);
  }
  g.strokeStyle = col; g.lineWidth = 2.4; g.stroke();

  // Control points
  pts.forEach(([px, py], i) => {
    const cx = px * w, cy = (1 - py) * hh;
    g.beginPath(); g.arc(cx, cy, i === dragIdx ? 7 : 5.5, 0, Math.PI * 2);
    g.fillStyle = '#ffffff'; g.fill();
    g.lineWidth = 2.2; g.strokeStyle = col; g.stroke();
  });
}

export default {
  id: 'adjust', label: 'Adjust', title: 'Adjust', icon: 'sliders', group: 'Photo',
  help: 'Fine-tune light, colour, tone curves, HSL and detail. All edits stay non-destructive.',
  exit() { A.off?.(); A.off = null; cancelAnimationFrame(A.raf); },
  panel(ctx) {
    A.off?.(); A.off = null; cancelAnimationFrame(A.raf);
    return withPhoto(ctx, (l) => {
      const ed = ctx.editor, lv = live(ctx, l.id, 'Adjust'), groups = [...new Set(ADJUST_DEFS.map((d) => d.group))];
      const curLayer = () => layerOf(ctx, l.id) || l;

      // ---- Live RGB Histogram
      const histCanvas = h('canvas', { class: 'hist-canvas', 'aria-label': 'Live RGB Histogram' });
      const histMeta = h('div', { class: 'hist-meta' });
      const histWrap = h('div', { class: 'hist-wrap' }, histCanvas, histMeta);

      // ---- Tone Curve
      const curveCanvas = h('canvas', { class: 'curve-canvas', 'aria-label': 'Tone curve editor. Click to add points, drag to adjust, double-click a point to remove it.' });
      let lastHist = null, dragIdx = -1;
      const setCurvePts = (pts, commit = true) => {
        const cleaned = pts.map((p) => [Math.round(clamp(p[0], 0, 1) * 1000) / 1000, Math.round(clamp(p[1], 0, 1) * 1000) / 1000]).sort((a, b) => a[0] - b[0]);
        const patchFn = (x) => {
          const next = { ...(x.curves || {}) };
          if (isFlatPts(cleaned)) delete next[A.curveCh]; else next[A.curveCh] = cleaned;
          return { curves: isNeutralCurves(next) ? null : next };
        };
        if (commit) ed.update(l.id, patchFn, { label: 'Tone curve' });
        else lv.input(patchFn);
      };
      const paintCurveReset = () => {
        const flat = isFlatPts(getPts(curLayer(), A.curveCh));
        resetCurveBtn.disabled = flat;
        resetCurveBtn.title = flat ? 'This channel curve is already flat' : 'Reset this channel curve';
      };
      const repaintVisuals = () => {
        const cL = curLayer();
        lastHist = sampleHist(ctx, cL);
        drawHistogram(histCanvas, lastHist, histMeta);
        drawCurve(curveCanvas, getPts(cL, A.curveCh), A.curveCh, lastHist, dragIdx);
        paintCurveReset();
      };
      const scheduleVisuals = () => {
        if (A.raf) return;
        A.raf = requestAnimationFrame(() => { A.raf = 0; repaintVisuals(); });
      };
      A.off = ed.on('change', scheduleVisuals);

      const curvePos = (e) => {
        const r = curveCanvas.getBoundingClientRect();
        return [clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1), clamp(1 - (e.clientY - r.top) / Math.max(1, r.height), 0, 1), r.width, r.height];
      };
      const hitPt = (pts, nx, ny, rw, rh) => {
        let best = -1, bd = 18;
        pts.forEach(([px, py], i) => {
          const d = Math.hypot((px - nx) * rw, (py - ny) * rh);
          if (d < bd) { bd = d; best = i; }
        });
        return best;
      };
      curveCanvas.addEventListener('pointerdown', (e) => {
        if (e.button === 2) return;
        e.preventDefault(); curveCanvas.setPointerCapture(e.pointerId);
        const [nx, ny, rw, rh] = curvePos(e);
        const pts = getPts(curLayer(), A.curveCh);
        let idx = hitPt(pts, nx, ny, rw, rh);
        if (idx === -1 && pts.length < 10) {
          pts.push([nx, ny]); pts.sort((a, b) => a[0] - b[0]);
          idx = pts.findIndex((p) => p[0] === nx && p[1] === ny);
          setCurvePts(pts, false);
        }
        dragIdx = idx;
        drawCurve(curveCanvas, getPts(curLayer(), A.curveCh), A.curveCh, lastHist, dragIdx);
      });
      curveCanvas.addEventListener('pointermove', (e) => {
        if (dragIdx < 0) return;
        const [nx, ny] = curvePos(e);
        const pts = getPts(curLayer(), A.curveCh);
        if (!pts[dragIdx]) return;
        const lo = dragIdx === 0 ? 0 : pts[dragIdx - 1][0] + 0.02;
        const hi = dragIdx === pts.length - 1 ? 1 : pts[dragIdx + 1][0] - 0.02;
        pts[dragIdx] = [clamp(nx, lo, hi), clamp(ny, 0, 1)];
        setCurvePts(pts, false);
        drawCurve(curveCanvas, pts, A.curveCh, lastHist, dragIdx);
      });
      const finishDrag = () => { if (dragIdx >= 0) { dragIdx = -1; lv.done(); scheduleVisuals(); } };
      curveCanvas.addEventListener('pointerup', finishDrag);
      curveCanvas.addEventListener('pointercancel', finishDrag);
      const removeAt = (e) => {
        e.preventDefault();
        const [nx, ny, rw, rh] = curvePos(e), pts = getPts(curLayer(), A.curveCh), idx = hitPt(pts, nx, ny, rw, rh);
        if (idx > 0 && idx < pts.length - 1) { pts.splice(idx, 1); setCurvePts(pts, true); scheduleVisuals(); }
      };
      curveCanvas.addEventListener('dblclick', removeAt);
      curveCanvas.addEventListener('contextmenu', removeAt);

      const curveSeg = segmented({
        label: 'Curve channel',
        options: [{ value: 'rgb', label: 'RGB' }, { value: 'r', label: 'Red' }, { value: 'g', label: 'Green' }, { value: 'b', label: 'Blue' }],
        value: A.curveCh,
        onChange: (v) => { A.curveCh = v; repaintVisuals(); },
      });
      const resetCurveBtn = button({ label: 'Reset curve', icon: 'undo', cls: 'btn-sm', onClick: () => { setCurvePts(DEFAULT_PTS(), true); scheduleVisuals(); } });
      const presetBtn = (label, key) => button({ label, cls: 'btn-sm', variant: 'ghost', onClick: () => { setCurvePts(CURVE_PRESETS[key], true); scheduleVisuals(); } });
      const curveDetails = h('details', { class: 'grp-details', open: !isNeutralCurves(l.curves) },
        h('summary', {}, 'Tone curve'),
        h('div', { class: 'curve-box' },
          curveSeg, curveCanvas,
          h('div', { class: 'row' }, presetBtn('S-Curve', 'scurve'), presetBtn('Fade', 'fade'), presetBtn('Lift', 'lift'), resetCurveBtn),
          h('p', { class: 'field-hint' }, 'Click to add points, drag to shape tones, double-click an interior point to remove it.'),
        ),
      );

      // ---- 8-Channel HSL Color Mixer
      const hslDots = h('div', { class: 'hsl-dots', role: 'group', 'aria-label': 'HSL colour channels' });
      const hslBody = h('div', { class: 'stack' });
      const paintHsl = () => {
        const cur = curLayer(), hsl = cur.hsl || {}, ch = HSL_CHANNELS.find((c) => c.id === A.hslCh) || HSL_CHANNELS[0];
        const v = hsl[ch.id] || { h: 0, s: 0, l: 0 };
        hslDots.replaceChildren(...HSL_CHANNELS.map((c) => {
          const cv = hsl[c.id], modified = !!(cv && (cv.h || cv.s || cv.l));
          return h('button', {
            type: 'button',
            class: `hsl-dot ${c.id === A.hslCh ? 'is-on' : ''} ${modified ? 'has-val' : ''}`,
            style: { background: c.hex },
            title: `${c.label}${modified ? ' (edited)' : ''}`,
            'aria-label': `${c.label} channel`,
            'aria-pressed': String(c.id === A.hslCh),
            onClick: () => { A.hslCh = c.id; paintHsl(); },
          });
        }));
        const patchHsl = (key, val, commit = false) => {
          const fn = (x) => {
            const next = { ...(x.hsl || {}) };
            const entry = { h: 0, s: 0, l: 0, ...(next[ch.id] || {}), [key]: val };
            if (!entry.h && !entry.s && !entry.l) delete next[ch.id]; else next[ch.id] = entry;
            return { hsl: Object.keys(next).length ? next : null };
          };
          if (commit) ed.update(l.id, fn, { label: `HSL ${ch.label}` }); else lv.input(fn);
        };
        const isZero = !v.h && !v.s && !v.l;
        const resetChBtn = button({
          label: `Reset ${ch.label}`, icon: 'undo', cls: 'btn-sm', disabled: isZero,
          title: isZero ? 'This colour channel is already at default' : `Reset ${ch.label} channel`,
          onClick: () => {
            ed.update(l.id, (x) => {
              const next = { ...(x.hsl || {}) }; delete next[ch.id];
              return { hsl: Object.keys(next).length ? next : null };
            }, { label: `Reset ${ch.label}` });
            paintHsl();
          },
        });
        hslBody.replaceChildren(
          slider({ label: `${ch.label} hue`, value: v.h || 0, min: -100, max: 100, defaultValue: 0, onInput: (n) => patchHsl('h', n, false), onChange: () => { lv.done(); paintHsl(); } }),
          slider({ label: `${ch.label} saturation`, value: v.s || 0, min: -100, max: 100, defaultValue: 0, onInput: (n) => patchHsl('s', n, false), onChange: () => { lv.done(); paintHsl(); } }),
          slider({ label: `${ch.label} luminance`, value: v.l || 0, min: -100, max: 100, defaultValue: 0, onInput: (n) => patchHsl('l', n, false), onChange: () => { lv.done(); paintHsl(); } }),
          h('div', { class: 'row' }, resetChBtn),
        );
      };
      paintHsl();
      const hslDetails = h('details', { class: 'grp-details', open: !!(l.hsl && Object.keys(l.hsl).length) },
        h('summary', {}, 'Colour mixer (HSL)'),
        hslDots, hslBody,
      );

      // ---- Quick actions & standard slider groups
      const auto = () => {
        const img = visibleSample(ctx, l); if (!img) return;
        const s = suggestAutoEnhance(img); ed.update(l.id, (x) => ({ adjust: { ...x.adjust, ...s } }), { label: 'Auto enhance' }); ctx.refresh(); ctx.hint('Auto-enhanced. Tweak the sliders to taste.');
      };
      const reset = () => { ed.update(l.id, { adjust: {}, curves: null, hsl: null }, { label: 'Reset adjustments' }); ctx.refresh(); };
      const tools = h('div', { class: 'row' }, button({ label: 'Auto enhance', icon: 'wand', variant: 'soft', onClick: auto }), button({ label: 'Reset', icon: 'rotate', cls: 'btn-sm', onClick: reset }));
      const body = groups.map((g, i) => h('details', { class: 'grp-details', open: i < 2 }, h('summary', {}, g), ...ADJUST_DEFS.filter((d) => d.group === g).map((d) => slider({
        label: d.label, value: l.adjust?.[d.key] ?? 0, min: d.min, max: d.max, defaultValue: 0,
        onInput: (v) => lv.input((x) => ({ adjust: { ...x.adjust, [d.key]: v } })), onChange: lv.done }))));

      requestAnimationFrame(repaintVisuals);
      return h('div', {}, section('', histWrap, tools, h('p', { class: 'field-hint', style: { marginTop: '8px' } }, 'Auto enhance is a quick on-device estimate from the photo’s brightness and contrast (not AI).')), ...body, curveDetails, hslDetails);
    });
  },
};
