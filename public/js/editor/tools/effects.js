// Portrait & focus effects: keep one area sharp and blur (or dim, or fade) the rest. Spotlight and tilt-shift work on any photo; Subject needs a cutout.
import { h, button, slider, segmented, section, withPhoto, notice, live } from '../helpers.js';
import { layerUV, uvToDoc } from '../photo-data.js';

const DEFAULT = { mode: 'radial', cx: 0.5, cy: 0.45, rx: 0.28, ry: 0.34, feather: 0.35, angle: 0, blur: 60, desaturate: 0, dim: 0 };
let dragging = false;

export default {
  id: 'effects', label: 'Focus', title: 'Portrait & focus', icon: 'camera', group: 'Photo', selectionAware: true,
  help: 'Blur the background around a spotlight, a band or a cut-out subject. Drag on the photo to move the focus.',
  panel(ctx) {
    return withPhoto(ctx, (l) => {
      const ed = ctx.editor, f = l.focus, mode = f?.mode || 'off', lv = live(ctx, l.id, 'Focus effect');
      const set = (p) => lv.input((x) => ({ focus: { ...DEFAULT, ...(x.focus || {}), ...p } }));
      const setMode = (m) => { if (m === 'off') ed.update(l.id, { focus: null }, { label: 'Focus off' }); else ed.update(l.id, { focus: { ...DEFAULT, ...(f || {}), mode: m } }, { label: 'Focus: ' + m }); ctx.refresh(); };
      const sl = (label, key, min, max, scale = 1, unit = '%', def) => slider({ label, value: Math.round((f?.[key] ?? DEFAULT[key]) * scale), min, max, unit, defaultValue: def, onInput: (v) => set({ [key]: v / scale }), onChange: lv.done });
      const addDateStamp = () => {
        const d = ed.doc, now = new Date();
        const yy = String(now.getFullYear()).slice(-2), mm = String(now.getMonth() + 1).padStart(2, '0'), dd = String(now.getDate()).padStart(2, '0');
        const stamp = `'${yy} ${mm} ${dd}`;
        const size = Math.max(16, Math.round(Math.min(d.width, d.height) * 0.036));
        const w = Math.round(size * 6.5);
        ed.addText({
          text: stamp, font: 'Montserrat', weight: 700, size, w, align: 'right',
          x: Math.round(d.width - w / 2 - d.width * 0.045), y: Math.round(d.height - size - d.height * 0.045),
          color: '#ff942e', letterSpacing: Math.round(size * 0.14),
          shadow: { x: 0, y: 0, blur: Math.max(4, Math.round(size * 0.35)), color: 'rgba(255,95,15,0.75)' },
          name: 'Date stamp ' + stamp,
        });
        ctx.hint('Retro quartz date stamp added');
      };
      return h('div', {},
        section('Style', segmented({ label: 'Focus style', options: [{ value: 'off', label: 'Off' }, { value: 'radial', label: 'Spotlight' }, { value: 'linear', label: 'Band' }, { value: 'depth', label: 'Depth' }, { value: 'subject', label: 'Subject' }], value: mode, onChange: setMode })),
        mode === 'depth' ? h('p', { class: 'field-hint', style: { marginBottom: '10px' } }, 'Estimates foreground vs background depth on your device — no cutout or upload needed.') : null,
        mode === 'subject' && !l.maskId ? notice('Subject focus needs a cutout first. Make one with the Remove background tool, then come back.', 'warn') : null,
        mode === 'subject' && !l.maskId ? button({ label: 'Make a cutout', icon: 'scissors', cls: 'btn-sm', onClick: () => ctx.setTool('cutout') }) : null,
        mode !== 'off' ? section('Look', sl('Blur', 'blur', 0, 100, 1, '%', 60), mode !== 'subject' && mode !== 'depth' ? sl('Softness of the edge', 'feather', 5, 100, 100, '%', 35) : null, sl('Darken the rest', 'dim', 0, 70, 100, '%', 0), sl('Fade colour in the rest', 'desaturate', 0, 100, 1, '%', 0)) : null,
        mode === 'radial' ? section('Spotlight size', sl('Width', 'rx', 5, 70, 100, '%', 28), sl('Height', 'ry', 5, 70, 100, '%', 34)) : null,
        mode === 'linear' ? section('Band', sl('Band width', 'ry', 3, 50, 100, '%', 34), slider({ label: 'Tilt', value: Math.round(f?.angle ?? 0), min: -90, max: 90, unit: '°', defaultValue: 0, onInput: (v) => set({ angle: v }), onChange: lv.done })) : null,
        mode === 'off' ? h('p', { class: 'field-hint' }, 'Pick a style to start. Everything is applied on your device and can be undone.') : null,
        section('Vintage camera stamp',
          button({ label: 'Add retro date stamp', icon: 'camera', cls: 'btn-sm', onClick: addDateStamp }),
          h('p', { class: 'field-hint', style: { marginTop: '6px' } }, 'Adds a glowing amber film-camera date layer in the corner (editable as normal text).')));
    }, 'Add a photo to use focus effects.');
  },
  overlay(g, stage) {
    const ctx = stage.ctx, l = ctx?.photo(); const f = l?.focus; if (!f || (f.mode !== 'radial' && f.mode !== 'linear')) return;
    const pt = (u, v) => stage.toScreen(...uvToDoc(l, u, v)), cx = f.cx ?? 0.5, cy = f.cy ?? 0.5;
    g.save(); g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,0.95)'; g.setLineDash([7, 5]); g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 3; g.beginPath();
    if (f.mode === 'radial') { for (let i = 0; i <= 72; i++) { const a = (i / 72) * Math.PI * 2, [x, y] = pt(cx + Math.cos(a) * (f.rx ?? 0.3), cy + Math.sin(a) * (f.ry ?? 0.3)); i ? g.lineTo(x, y) : g.moveTo(x, y); } }
    else { const an = ((f.angle || 0) * Math.PI) / 180, nx = Math.cos(an), ny = Math.sin(an), tx = -ny, ty = nx, d = f.ry ?? 0.3; for (const s of [-1, 1]) { const [x0, y0] = pt(cx + nx * d * s - tx * 2, cy + ny * d * s - ty * 2), [x1, y1] = pt(cx + nx * d * s + tx * 2, cy + ny * d * s + ty * 2); g.moveTo(x0, y0); g.lineTo(x1, y1); } }
    g.stroke(); g.setLineDash([]); const [mx, my] = pt(cx, cy); g.beginPath(); g.arc(mx, my, 6, 0, 7); g.fillStyle = '#fff'; g.fill(); g.restore();
  },
  pointer: {
    down(e, { x, y }, stage) {
      const ctx = stage.ctx, l = ctx.photo(); if (!l?.focus || (l.focus.mode !== 'radial' && l.focus.mode !== 'linear')) return false;
      dragging = true; const [u, v] = layerUV(l, x, y); ctx.editor.update(l.id, (o) => ({ focus: { ...o.focus, cx: Math.min(1, Math.max(0, u)), cy: Math.min(1, Math.max(0, v)) } }), { commit: false }); return true;
    },
    move(e, { x, y }, stage) { if (!dragging) return; const ctx = stage.ctx, l = ctx.photo(); if (!l?.focus) return; const [u, v] = layerUV(l, x, y); ctx.editor.update(l.id, (o) => ({ focus: { ...o.focus, cx: Math.min(1, Math.max(0, u)), cy: Math.min(1, Math.max(0, v)) } }), { commit: false }); },
    up(e, stage) { if (dragging) { dragging = false; stage.ctx.editor.commit('Move focus'); } },
  },
};
void button;
