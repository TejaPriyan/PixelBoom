// The editing surface: viewport (zoom/pan), drawing the design, selecting and transforming layers with mouse, touch or keyboard.
import { HANDLES, handlePoints, pickLayer, resizeFromHandle, angleToPoint, aabb, snapBox, snapTargets, rad, toLocal } from '../core/geometry.js';
import { findLayer } from '../core/doc.js';
import { h } from './dom.js';

const MIN_ZOOM = 0.02, MAX_ZOOM = 16;
const CURSORS = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', rot: 'grab' };

export function createStage({ editor, renderer, container, getTool, onEditText, onEditImage, onViewChange, onHint }) {
  const canvas = h('canvas', { class: 'stage', tabindex: 0, 'aria-label': 'Design canvas. Use arrow keys to move the selected item.', role: 'application' });
  container.append(canvas);
  const g = canvas.getContext('2d');
  const view = { scale: 1, tx: 0, ty: 0 };
  let dpr = Math.min(window.devicePixelRatio || 1, 3), cssW = 1, cssH = 1, raf = 0, draft = false, settle = 0, original = null, splitId = null, splitPos = 0.5, preview = false, spaceDown = false, userZoomed = false, guides = null, hoverCursor = '';
  const pointers = new Map(); let drag = null, pinch = null, lastTap = { t: 0, x: 0, y: 0 };
  let checker = { s: 0, pat: null };
  function checkerPattern(s) {
    s = Math.max(4, Math.round(s));
    if (checker.pat && checker.s === s) return checker.pat;
    const t = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(s * 2, s * 2) : Object.assign(document.createElement('canvas'), { width: s * 2, height: s * 2 });
    const tg = t.getContext('2d');
    tg.fillStyle = '#f8f6fd'; tg.fillRect(0, 0, s * 2, s * 2);
    tg.fillStyle = '#e4dff2'; tg.fillRect(s, 0, s, s); tg.fillRect(0, s, s, s);
    checker = { s, pat: g.createPattern(t, 'repeat') };
    return checker.pat;
  }

  const toDoc = (sx, sy) => [(sx - view.tx) / view.scale, (sy - view.ty) / view.scale];
  const toScreen = (x, y) => [view.tx + x * view.scale, view.ty + y * view.scale];
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const coarse = () => window.matchMedia('(pointer: coarse)').matches;

  function resize() {
    const r = container.getBoundingClientRect(); cssW = Math.max(1, r.width); cssH = Math.max(1, r.height); dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr); if (!userZoomed) fit(false); else request();
  }
  function fit(animate = true, pad = 28) {
    const d = editor.doc, padX = Math.min(pad, cssW * 0.06), padY = Math.min(pad, cssH * 0.06);
    const s = Math.max(MIN_ZOOM, Math.min((cssW - padX * 2) / d.width, (cssH - padY * 2) / d.height, 4));
    view.scale = s; view.tx = (cssW - d.width * s) / 2; view.ty = (cssH - d.height * s) / 2; userZoomed = false; onViewChange?.(view); request(); void animate;
  }
  function zoomAt(factor, sx = cssW / 2, sy = cssH / 2) {
    const ns = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, view.scale * factor)), k = ns / view.scale;
    view.tx = sx - (sx - view.tx) * k; view.ty = sy - (sy - view.ty) * k; view.scale = ns; userZoomed = true; onViewChange?.(view); request();
  }
  function setZoom(z) { zoomAt(z / view.scale); }

  const ro = new ResizeObserver(() => resize()); ro.observe(container);

  // ---------------------------------------------------------------- drawing
  function request(isDraft = false) { draft = draft || isDraft; if (isDraft) { clearTimeout(settle); settle = setTimeout(() => { draft = false; request(); }, 170); } if (!raf) raf = requestAnimationFrame(draw); }
  function draw() {
    raf = 0; const d = editor.doc, k = view.scale * dpr, tx = view.tx * dpr, ty = view.ty * dpr;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height);
    const x = tx, y = ty, w = d.width * k, hh = d.height * k;
    g.save(); g.shadowColor = 'rgba(30,20,60,.28)'; g.shadowBlur = 24 * dpr; g.shadowOffsetY = 6 * dpr; g.fillStyle = '#fff'; g.fillRect(x, y, w, hh); g.restore();
    if (d.background.type === 'transparent') { // checkerboard shows what is see-through
      const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(canvas.width, x + w), y1 = Math.min(canvas.height, y + hh);
      if (x1 > x0 && y1 > y0) {
        g.save(); g.translate(x, y); g.fillStyle = checkerPattern(12 * dpr); g.fillRect(x0 - x, y0 - y, x1 - x0, y1 - y0); g.restore();
      }
    }
    renderer.renderDoc(g, d, { scale: k, tx, ty, quality: draft ? 'draft' : 'final', maxProcDim: 2048, onNeedRedraw: () => request(), originalOf: original, hidePlaceholders: preview });
    if (splitId && !original && !preview) {
      const sx = Math.round(x + w * splitPos), sw = Math.max(0, sx - x);
      if (sw > 0) {
        g.save(); g.beginPath(); g.rect(x, y, sw, hh); g.clip();
        g.clearRect(x, y, sw, hh); g.fillStyle = '#fff'; g.fillRect(x, y, sw, hh);
        if (d.background.type === 'transparent') {
          const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(canvas.width, sx), y1 = Math.min(canvas.height, y + hh);
          if (x1 > x0 && y1 > y0) { g.save(); g.translate(x, y); g.fillStyle = checkerPattern(12 * dpr); g.fillRect(x0 - x, y0 - y, x1 - x0, y1 - y0); g.restore(); }
        }
        renderer.renderDoc(g, d, { scale: k, tx, ty, quality: draft ? 'draft' : 'final', maxProcDim: 2048, onNeedRedraw: () => request(), originalOf: splitId, hidePlaceholders: preview });
        g.restore();
      }
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!preview) { getTool()?.overlay?.(g, stage); if (!getTool()?.hideSelection) drawSelection(); }
    if (splitId && !original && !preview) drawSplitCurtain();
    if (guides) { g.save(); g.strokeStyle = '#ff6b8b'; g.lineWidth = 1; g.setLineDash([4, 3]); if (guides.x != null) { const sx = toScreen(guides.x, 0)[0]; g.beginPath(); g.moveTo(sx, 0); g.lineTo(sx, cssH); g.stroke(); } if (guides.y != null) { const sy = toScreen(0, guides.y)[1]; g.beginPath(); g.moveTo(0, sy); g.lineTo(cssW, sy); g.stroke(); } g.restore(); }
  }
  function drawSplitCurtain() {
    const d = editor.doc, leftX = view.tx, rightX = view.tx + d.width * view.scale, lineX = leftX + (rightX - leftX) * splitPos;
    const topY = Math.max(0, view.ty), botY = Math.min(cssH, view.ty + d.height * view.scale);
    if (botY <= topY) return;
    const midY = (topY + botY) / 2, r = coarse() ? 18 : 14;
    g.save();
    g.strokeStyle = 'rgba(20,16,38,.45)'; g.lineWidth = 3; g.beginPath(); g.moveTo(lineX, topY); g.lineTo(lineX, botY); g.stroke();
    g.strokeStyle = '#ffffff'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(lineX, topY); g.lineTo(lineX, botY); g.stroke();
    g.shadowColor = 'rgba(20,16,38,.35)'; g.shadowBlur = 8; g.fillStyle = '#ffffff';
    g.beginPath(); g.arc(lineX, midY, r, 0, Math.PI * 2); g.fill();
    g.shadowBlur = 0; g.strokeStyle = '#7a3cc9'; g.lineWidth = 2; g.stroke();
    g.beginPath();
    g.moveTo(lineX - 2, midY - 4); g.lineTo(lineX - 6, midY); g.lineTo(lineX - 2, midY + 4);
    g.moveTo(lineX + 2, midY - 4); g.lineTo(lineX + 6, midY); g.lineTo(lineX + 2, midY + 4);
    g.stroke();
    const pill = (txt, px, alignLeft) => {
      g.font = '600 11px system-ui, sans-serif';
      const tw = g.measureText(txt).width + 14, ph = 20, bx = alignLeft ? px - tw - 10 : px + 10, by = topY + 10;
      if (alignLeft && bx < leftX + 4) return;
      if (!alignLeft && bx + tw > rightX - 4) return;
      g.fillStyle = 'rgba(27,22,48,.78)';
      g.beginPath(); if (g.roundRect) g.roundRect(bx, by, tw, ph, 10); else g.rect(bx, by, tw, ph); g.fill();
      g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, bx + tw / 2, by + ph / 2);
    };
    pill('Original', lineX, true); pill('Edited', lineX, false);
    g.restore();
  }
  function handleSet(l) { // which handles a layer offers
    if (l.type === 'text') return ['nw', 'ne', 'se', 'sw', 'e', 'w', 'rot'];
    if (l.type === 'image' || l.type === 'sticker') return ['nw', 'ne', 'se', 'sw', 'rot'];
    if (l.type === 'frame') return [];
    return [...Object.keys(HANDLES), 'rot'];
  }
  function drawSelection() {
    const l = editor.selected; if (!l || !l.visible || l.type === 'frame') return;
    const rotOff = 30 / view.scale, pts = handlePoints(l, rotOff), cs = ['nw', 'ne', 'se', 'sw'].map((k) => toScreen(...pts[k]));
    g.save(); g.lineWidth = 1.5; g.strokeStyle = l.locked ? '#9a93b8' : getComputedStyle(document.documentElement).getPropertyValue('--c-primary').trim() || '#7a3cc9';
    g.beginPath(); cs.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.stroke();
    if (!l.locked) {
      const size = coarse() ? 14 : 10; g.fillStyle = '#fff';
      for (const key of handleSet(l)) { const [px, py] = toScreen(...pts[key]); if (key === 'rot') { const [ax, ay] = toScreen(...pts.n); g.beginPath(); g.moveTo(ax, ay); g.lineTo(px, py); g.stroke(); g.beginPath(); g.arc(px, py, size * 0.75, 0, 7); g.fill(); g.stroke(); } else { g.beginPath(); g.roundRect ? g.roundRect(px - size / 2, py - size / 2, size, size, 3) : g.rect(px - size / 2, py - size / 2, size, size); g.fill(); g.stroke(); } }
    } else { const [cx, cy] = toScreen(l.x, l.y); g.fillStyle = '#9a93b8'; g.font = '12px sans-serif'; g.textAlign = 'center'; g.fillText('Locked', cx, cy); }
    g.restore();
  }

  // ---------------------------------------------------------------- hit testing
  function hitSplit(sx, sy) {
    if (!splitId || original || preview) return false;
    const d = editor.doc, lineX = view.tx + d.width * view.scale * splitPos, topY = view.ty, botY = view.ty + d.height * view.scale;
    if (sy < topY - 12 || sy > botY + 12) return false;
    return Math.abs(sx - lineX) <= (coarse() ? 24 : 14);
  }
  function hitHandle(l, sx, sy) {
    if (!l || l.locked || l.type === 'frame') return null; const pts = handlePoints(l, 30 / view.scale), tol = coarse() ? 22 : 12;
    for (const key of handleSet(l)) { const [px, py] = toScreen(...pts[key]); if (Math.hypot(px - sx, py - sy) <= tol) return key; }
    return null;
  }
  function pickAt(sx, sy) { const [x, y] = toDoc(sx, sy), tol = (coarse() ? 10 : 3) / view.scale; return pickLayer(editor.doc.layers, x, y, { includeLocked: true, tol }); }

  // ---------------------------------------------------------------- pointer handling
  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus({ preventScroll: true }); const [sx, sy] = local(e); canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { sx, sy });
    if (pointers.size === 2 && !getTool()?.lockView) { startPinch(); return; }
    if (pointers.size > 2) return;
    const [dx, dy] = toDoc(sx, sy), tool = getTool();
    if (e.button === 1 || spaceDown || tool?.id === 'hand') { drag = { type: 'pan', sx, sy, tx: view.tx, ty: view.ty }; canvas.style.cursor = 'grabbing'; return; }
    if (hitSplit(sx, sy)) { drag = { type: 'split' }; canvas.style.cursor = 'ew-resize'; return; }
    if (tool?.pointer?.down && tool.pointer.down(e, { x: dx, y: dy, sx, sy }, stage)) { drag = { type: 'tool' }; return; }
    const sel = editor.selected, hKey = hitHandle(sel, sx, sy);
    if (hKey) { editor.history.endCoalesce(); drag = hKey === 'rot' ? { type: 'rotate', id: sel.id } : { type: 'resize', id: sel.id, handle: hKey, start: { x: sel.x, y: sel.y, w: sel.w, h: sel.h, rotation: sel.rotation, size: sel.size }, moved: false }; return; }
    const hit = pickAt(sx, sy);
    if (hit) {
      editor.select(hit.id);
      const now = performance.now(); if (now - lastTap.t < 380 && Math.hypot(lastTap.x - sx, lastTap.y - sy) < 14) { if (hit.type === 'text') onEditText?.(hit); else if (hit.type === 'image') onEditImage?.(hit); lastTap.t = 0; return; } lastTap = { t: now, x: sx, y: sy };
      if (hit.locked) { drag = { type: 'pan', sx, sy, tx: view.tx, ty: view.ty, soft: true }; return; }
      drag = { type: 'move', id: hit.id, dx, dy, start: { x: hit.x, y: hit.y }, box: aabb(hit), moved: false };
    } else { editor.select(null); drag = { type: 'pan', sx, sy, tx: view.tx, ty: view.ty, soft: true }; lastTap = { t: 0, x: 0, y: 0 }; }
    request();
  });

  canvas.addEventListener('pointermove', (e) => {
    const [sx, sy] = local(e); if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { sx, sy });
    if (pinch && pointers.size >= 2) { doPinch(); return; }
    const tool = getTool();
    if (!drag) { // hover cursor
      let c = ''; if (hitSplit(sx, sy)) c = 'ew-resize'; else if (tool?.cursor) c = tool.cursor; else { const k = hitHandle(editor.selected, sx, sy); c = k ? CURSORS[k] : pickAt(sx, sy) ? 'move' : ''; } if (c !== hoverCursor) { hoverCursor = c; canvas.style.cursor = c || 'default'; } tool?.pointer?.hover?.(e, { sx, sy }, stage); return;
    }
    if (drag.type === 'split') { splitPos = Math.max(0.04, Math.min(0.96, (sx - view.tx) / Math.max(1, editor.doc.width * view.scale))); request(true); return; }
    const [x, y] = toDoc(sx, sy);
    if (drag.type === 'pan') { view.tx = drag.tx + (sx - drag.sx); view.ty = drag.ty + (sy - drag.sy); userZoomed = true; onViewChange?.(view); request(); return; }
    if (drag.type === 'tool') { tool.pointer.move?.(e, { x, y, sx, sy }, stage); return; }
    const l = findLayer(editor.doc, drag.id); if (!l) return;
    if (drag.type === 'move') {
      let ddx = x - drag.dx, ddy = y - drag.dy;
      if (!drag.moved && Math.hypot(ddx, ddy) * view.scale < 3) return; drag.moved = true;
      if (!e.altKey) { const r = snapBox(drag.box, ddx, ddy, snapTargets(editor.doc.width, editor.doc.height, editor.doc.layers, l.id), 7 / view.scale); ddx = r.dx; ddy = r.dy; guides = r.guides; }
      editor.mutate((d) => { const t = findLayer(d, drag.id); t.x = drag.start.x + ddx; t.y = drag.start.y + ddy; }, { commit: false });
    } else if (drag.type === 'resize') {
      const s = drag.start, keep = l.type === 'text' || l.type === 'image' || l.type === 'sticker' ? true : e.shiftKey, corner = drag.handle.length === 2;
      const r = resizeFromHandle(s, drag.handle, x, y, { keepAspect: keep && corner, fromCenter: e.altKey, minSize: l.type === 'text' ? 20 : 12 });
      drag.moved = true;
      editor.mutate((d) => { const t = findLayer(d, drag.id); Object.assign(t, { x: r.x, y: r.y, w: r.w, h: r.h }); if (t.type === 'text' && corner) t.size = Math.max(4, s.size * (r.w / s.w)); }, { commit: false });
    } else if (drag.type === 'rotate') {
      const a = angleToPoint(l, x, y, { snap: e.shiftKey }); drag.moved = true; editor.mutate((d) => { findLayer(d, drag.id).rotation = a; }, { commit: false });
    }
    request(true);
  });

  function endPointer(e) {
    pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null;
    if (!drag || pointers.size) return;
    const d = drag; drag = null; guides = null; canvas.style.cursor = hoverCursor || 'default';
    if (d.type === 'tool') getTool()?.pointer?.up?.(e, stage);
    else if (d.type === 'move' && d.moved) editor.commit('Move'); else if (d.type === 'resize' && d.moved) editor.commit('Resize'); else if (d.type === 'rotate' && d.moved) editor.commit('Rotate');
    request();
  }
  canvas.addEventListener('pointerup', endPointer); canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('lostpointercapture', (e) => { if (pointers.has(e.pointerId)) endPointer(e); });

  function startPinch() { const [a, b] = [...pointers.values()]; drag = null; guides = null; pinch = { d: Math.hypot(a.sx - b.sx, a.sy - b.sy) || 1, scale: view.scale, cx: (a.sx + b.sx) / 2, cy: (a.sy + b.sy) / 2, tx: view.tx, ty: view.ty }; }
  function doPinch() {
    const [a, b] = [...pointers.values()], d = Math.hypot(a.sx - b.sx, a.sy - b.sy) || 1, cx = (a.sx + b.sx) / 2, cy = (a.sy + b.sy) / 2;
    const ns = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, pinch.scale * (d / pinch.d))), k = ns / pinch.scale;
    view.tx = cx - (pinch.cx - pinch.tx) * k; view.ty = cy - (pinch.cy - pinch.ty) * k; view.scale = ns; userZoomed = true; onViewChange?.(view); request(true);
  }
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault(); if (getTool()?.lockView) return; const [sx, sy] = local(e);
    if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.0125), sx, sy);
    else { view.tx -= e.deltaX; view.ty -= e.deltaY; userZoomed = true; onViewChange?.(view); request(true); }
  }, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------------------------------------------------------------- keyboard
  function typing(t) { return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); }
  function onKey(e) {
    if (typing(e.target) || document.querySelector('dialog[open]')) return;
    const mod = e.ctrlKey || e.metaKey, sel = editor.selected, k = e.key;
    if (k === ' ' && !spaceDown) { spaceDown = true; canvas.style.cursor = 'grab'; if (e.target === canvas || e.target === document.body) e.preventDefault(); return; }
    if (mod && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? editor.redo() : editor.undo(); return; }
    if (mod && k.toLowerCase() === 'y') { e.preventDefault(); editor.redo(); return; }
    if (mod && k.toLowerCase() === 'd') { e.preventDefault(); editor.duplicate(); return; }
    if (mod && k.toLowerCase() === 'c') { if (editor.copy()) onHint?.('Copied'); return; }
    if (mod && k.toLowerCase() === 'v') { e.preventDefault(); editor.paste(); return; }
    if (mod && k === '0') { e.preventDefault(); fit(); return; }
    if (k === '+' || k === '=') { zoomAt(1.2); return; } if (k === '-' || k === '_') { zoomAt(1 / 1.2); return; } if (k === '0') { fit(); return; } if (k === '1') { setZoom(1); return; }
    if (k === 'Escape') { const t = getTool(); if (t && t.id !== 'select') { if (t.cancel) t.cancel(stage.ctx); else stage.ctx?.setTool('select'); } else editor.select(null); return; }
    if (!sel || getTool()?.lockView) return; // working views (crop) own the keyboard
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); if (!sel.locked) editor.remove(); return; }
    if (k === '[') { editor.move(sel.id, e.shiftKey ? 'bottom' : 'down'); return; } if (k === ']') { editor.move(sel.id, e.shiftKey ? 'top' : 'up'); return; }
    const step = e.shiftKey ? 10 : 1, dir = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[k];
    if (dir && !sel.locked && sel.type !== 'frame') { e.preventDefault(); editor.mutate((d) => { const t = findLayer(d, sel.id); t.x += dir[0]; t.y += dir[1]; }, { label: 'Nudge', coalesce: 'nudge' }); }
  }
  const onKeyUp = (e) => { if (e.key === ' ') { spaceDown = false; canvas.style.cursor = hoverCursor || 'default'; } };
  document.addEventListener('keydown', onKey); document.addEventListener('keyup', onKeyUp);

  let lastDim = '';
  const off = [editor.on('change', (info) => { const k = editor.doc.width + 'x' + editor.doc.height; if (k !== lastDim) { const first = lastDim === ''; lastDim = k; if (!first) { fit(false); return; } } request(!info?.structural); }), editor.on('select', () => request()), editor.on('load', () => { userZoomed = false; fit(false); })];

  const stage = {
    canvas, view, toDoc, toScreen, request, fit, zoomAt, setZoom, resize, get dpr() { return dpr; }, get size() { return { w: cssW, h: cssH }; }, get zoom() { return view.scale; },
    setOriginal(id) { original = id; request(); }, get original() { return original; },
    setSplit(id) { splitId = id || null; request(); }, get split() { return splitId; }, get splitPos() { return splitPos; }, setSplitPos(p) { splitPos = Math.max(0.04, Math.min(0.96, Number(p) || 0.5)); request(); },
    setPreview(on) { preview = !!on; if (on) editor.select(null); request(); }, get preview() { return preview; },
    screenFromEvent: local,
    // Brings a rect (doc px) into view if it is mostly off screen (used when a tool needs a close look).
    focusRect(r, pad = 40) { const s = Math.min((cssW - pad * 2) / r.w, (cssH - pad * 2) / r.h, 8); view.scale = s; view.tx = cssW / 2 - (r.x + r.w / 2) * s; view.ty = cssH / 2 - (r.y + r.h / 2) * s; userZoomed = true; onViewChange?.(view); request(); },
    destroy() { off.forEach((f) => f()); ro.disconnect(); document.removeEventListener('keydown', onKey); document.removeEventListener('keyup', onKeyUp); cancelAnimationFrame(raf); canvas.remove(); },
  };
  resize(); void rad; void toLocal;
  return stage;
}
