// Privacy blur: cover faces, number plates, screens or documents with a blur or pixelation that is baked into the pixels (nothing readable can be recovered from an export).
import { h, button, slider, segmented, section, withPhoto, notice, iconButton, live } from '../helpers.js';
import { toast } from '../../ui/dom.js';
import { layerUV, uvToDoc, sourceSample } from '../photo-data.js';
import { boxToRegion } from '../mask.js';
import { detectFacesOnDevice, detectSensitiveRegions } from '../../core/vision.js';

const R = { sel: -1, drag: null };
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const regionsOf = (l) => l.regions || [];
const outline = (l, r, stage, steps = 48) => {
  const pt = (u, v) => stage.toScreen(...uvToDoc(l, u, v));
  if (r.shape === 'ellipse') return Array.from({ length: steps }, (_, i) => { const a = (i / steps) * Math.PI * 2; return pt(r.x + r.w / 2 + (Math.cos(a) * r.w) / 2, r.y + r.h / 2 + (Math.sin(a) * r.h) / 2); });
  return [pt(r.x, r.y), pt(r.x + r.w, r.y), pt(r.x + r.w, r.y + r.h), pt(r.x, r.y + r.h)];
};
const corners = (l, r, stage) => ({ nw: stage.toScreen(...uvToDoc(l, r.x, r.y)), ne: stage.toScreen(...uvToDoc(l, r.x + r.w, r.y)), se: stage.toScreen(...uvToDoc(l, r.x + r.w, r.y + r.h)), sw: stage.toScreen(...uvToDoc(l, r.x, r.y + r.h)) });
const inside = (r, u, v) => u >= r.x && u <= r.x + r.w && v >= r.y && v <= r.y + r.h;

export default {
  id: 'privacy', label: 'Privacy', title: 'Privacy blur', icon: 'shield', group: 'Photo', selectionAware: true,
  help: 'Add a box or oval over anything you want hidden. Drag it into place and resize it with the corners.',
  enter() { R.sel = -1; R.drag = null; },
  panel(ctx) {
    return withPhoto(ctx, (l) => {
      const ed = ctx.editor, list = regionsOf(l), lv = live(ctx, l.id, 'Privacy blur'), cur = list[R.sel] || null;
      const add = (mode, shape) => { const w = shape === 'ellipse' ? 0.26 : 0.3, hh = shape === 'ellipse' ? 0.34 : 0.22; ed.update(l.id, { regions: [...list, { x: 0.5 - w / 2, y: 0.5 - hh / 2, w, h: hh, mode, shape, amount: 70 }] }, { label: 'Add privacy blur' }); R.sel = list.length; ctx.refresh(); };
      const patch = (p, commit = true) => ed.update(l.id, (o) => ({ regions: regionsOf(o).map((r, i) => (i === R.sel ? { ...r, ...p } : r)) }), { label: 'Privacy blur', commit });
      const nativeFaces = 'FaceDetector' in window;
      const findFaces = async () => {
        try {
          const src = ctx.assets.get(l.assetId); if (!src) return;
          let boxes = [];
          if (nativeFaces) {
            try { const found = await new window.FaceDetector({ fastMode: true, maxDetectedFaces: 24 }).detect(src.bitmap); boxes = found.map((f) => f.boundingBox); } catch { boxes = []; }
          }
          if (!boxes.length) {
            const sample = sourceSample(ctx, l, 640);
            if (sample) {
              const kx = src.width / sample.width, ky = src.height / sample.height;
              boxes = detectFacesOnDevice(sample).map((b) => ({ x: b.x * kx, y: b.y * ky, width: b.width * kx, height: b.height * ky }));
            }
          }
          const regs = boxes.map((b) => boxToRegion(l, src, b)).filter(Boolean);
          if (!regs.length) { toast('No faces were found automatically. Add boxes by hand.', { type: 'info' }); return; }
          ed.update(l.id, { regions: [...list, ...regs] }, { label: 'Blur faces' });
          toast(`${regs.length} area${regs.length > 1 ? 's' : ''} covered on this device. Check each one: automatic detection can miss faces.`, { type: 'success', timeout: 6000 });
          ctx.refresh();
        } catch { toast('Face finding did not work on this photo. Add boxes by hand.', { type: 'error' }); }
      };
      const findPlatesAndText = () => {
        const src = ctx.assets.get(l.assetId), sample = sourceSample(ctx, l, 720);
        if (!src || !sample) return;
        const kx = src.width / sample.width, ky = src.height / sample.height;
        const regs = detectSensitiveRegions(sample)
          .map((b) => boxToRegion(l, src, { x: b.x * kx, y: b.y * ky, width: b.width * kx, height: b.height * ky }, { padFrac: 0.08, mode: 'pixelate', shape: 'rect', amount: 75 }))
          .filter(Boolean);
        if (!regs.length) { toast('No text strips or number plates were found automatically. Add boxes by hand.', { type: 'info' }); return; }
        ed.update(l.id, { regions: [...list, ...regs] }, { label: 'Redact text & plates' });
        toast(`${regs.length} text / plate area${regs.length > 1 ? 's' : ''} pixelated on this device. Always double-check before sharing.`, { type: 'success', timeout: 6000 });
        ctx.refresh();
      };
      const rows = h('div', { class: 'stack' }, list.map((r, i) => h('div', { class: 'row' }, button({ label: `Area ${i + 1} · ${r.mode === 'pixelate' ? 'Pixelate' : 'Blur'}, ${r.shape === 'ellipse' ? 'oval' : 'box'}`, cls: `btn-sm grow ${i === R.sel ? 'is-on' : ''}`, variant: i === R.sel ? 'soft' : 'ghost', onClick: () => { R.sel = i; ctx.refresh(); ctx.stage.request(); } }),
        iconButton('trash', `Delete area ${i + 1}`, () => { ed.update(l.id, { regions: list.filter((_, k) => k !== i) }, { label: 'Remove privacy blur' }); R.sel = -1; ctx.refresh(); }))));
      return h('div', {},
        notice('The blur is part of the picture when you export. Hidden details cannot be brought back from the exported file.', 'info'),
        section('Add', h('div', { class: 'row' }, button({ label: 'Blur box', icon: 'plus', cls: 'btn-sm', onClick: () => add('blur', 'rect') }), button({ label: 'Blur oval', icon: 'plus', cls: 'btn-sm', onClick: () => add('blur', 'ellipse') }), button({ label: 'Pixelate box', icon: 'plus', cls: 'btn-sm', onClick: () => add('pixelate', 'rect') })),
          h('div', { class: 'row', style: { marginTop: '8px' } },
            button({ label: 'Find faces', icon: 'person', cls: 'btn-sm', onClick: findFaces }),
            button({ label: 'Find text & plates', icon: 'search', cls: 'btn-sm', onClick: findPlatesAndText }),
          ),
          h('p', { class: 'field-hint', style: { marginTop: '6px' } }, 'Runs 100% on your device (nothing uploaded). Always review automatic redactions carefully.')),
        list.length ? section('Hidden areas', rows) : h('p', { class: 'field-hint' }, 'Nothing is hidden yet.'),
        cur ? section('Selected area', segmented({ label: 'Effect', options: [{ value: 'blur', label: 'Blur' }, { value: 'pixelate', label: 'Pixelate' }], value: cur.mode, onChange: (v) => { patch({ mode: v }); ctx.refresh(); } }),
          segmented({ label: 'Shape', options: [{ value: 'rect', label: 'Box' }, { value: 'ellipse', label: 'Oval' }], value: cur.shape || 'rect', onChange: (v) => { patch({ shape: v }); ctx.refresh(); } }),
          slider({ label: 'Strength', value: cur.amount ?? 60, min: 10, max: 100, unit: '%', defaultValue: 70, onInput: (v) => patch({ amount: v }, false), onChange: lv.done })) : null);
    }, 'Add a photo to hide parts of it.');
  },
  overlay(g, stage) {
    const l = stage.ctx?.photo(); if (!l) return; g.save();
    regionsOf(l).forEach((r, i) => {
      const pts = outline(l, r, stage), on = i === R.sel; g.beginPath(); pts.forEach((p, k) => (k ? g.lineTo(...p) : g.moveTo(...p))); g.closePath();
      g.lineWidth = on ? 2.5 : 1.5; g.setLineDash(on ? [] : [6, 4]); g.strokeStyle = on ? '#fff' : 'rgba(255,255,255,0.85)'; g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 3; g.stroke();
      if (on) { g.setLineDash([]); g.shadowBlur = 0; g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,.4)'; const s = window.matchMedia('(pointer: coarse)').matches ? 16 : 11; for (const [px, py] of Object.values(corners(l, r, stage))) { g.beginPath(); g.rect(px - s / 2, py - s / 2, s, s); g.fill(); g.stroke(); } }
    });
    g.restore();
  },
  pointer: {
    down(e, { x, y, sx, sy }, stage) {
      const ctx = stage.ctx, l = ctx.photo(); if (!l) return false; const list = regionsOf(l), [u, v] = layerUV(l, x, y), tol = window.matchMedia('(pointer: coarse)').matches ? 26 : 13;
      const cur = list[R.sel];
      if (cur) for (const [k, [px, py]] of Object.entries(corners(l, cur, stage))) if (Math.hypot(px - sx, py - sy) <= tol) { R.drag = { type: 'resize', k, start: { ...cur } }; return true; }
      for (let i = list.length - 1; i >= 0; i--) if (inside(list[i], u, v)) { if (R.sel !== i) { R.sel = i; ctx.refresh(); } R.drag = { type: 'move', start: { ...list[i] }, u0: u, v0: v }; stage.request(); return true; }
      if (R.sel !== -1) { R.sel = -1; ctx.refresh(); stage.request(); } return false;
    },
    move(e, { x, y }, stage) {
      const d = R.drag; if (!d) return; const ctx = stage.ctx, l = ctx.photo(); if (!l) return; const [u, v] = layerUV(l, x, y), s = d.start; let rect;
      if (d.type === 'move') rect = { x: Math.min(1 - s.w, Math.max(0, s.x + u - d.u0)), y: Math.min(1 - s.h, Math.max(0, s.y + v - d.v0)) };
      else { const fx = d.k.includes('w') ? s.x + s.w : s.x, fy = d.k.includes('n') ? s.y + s.h : s.y, ux = clamp01(u), vy = clamp01(v), x0 = Math.min(fx, ux), x1 = Math.max(fx, ux), y0 = Math.min(fy, vy), y1 = Math.max(fy, vy); rect = { x: x0, y: y0, w: Math.max(0.02, x1 - x0), h: Math.max(0.02, y1 - y0) }; }
      ctx.editor.update(l.id, (o) => ({ regions: regionsOf(o).map((r, i) => (i === R.sel ? { ...r, ...rect } : r)) }), { commit: false });
    },
    up(e, stage) { if (R.drag) { R.drag = null; stage.ctx.editor.commit('Move privacy blur'); } },
  },
};
