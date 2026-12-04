// Transform maths for layers (centre-based boxes with rotation). Pure functions, no DOM.
export const rad = (d) => (d * Math.PI) / 180;
export const deg = (r) => (r * 180) / Math.PI;
export const normAngle = (a) => { a %= 360; return a > 180 ? a - 360 : a <= -180 ? a + 360 : a; };

export function rotatePoint(x, y, a) { const c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; }
export function toLocal(l, px, py) { return rotatePoint(px - l.x, py - l.y, -rad(l.rotation || 0)); }
export function toCanvas(l, lx, ly) { const [x, y] = rotatePoint(lx, ly, rad(l.rotation || 0)); return [x + l.x, y + l.y]; }
export function hitLayer(l, px, py, tol = 0) { const [x, y] = toLocal(l, px, py); return Math.abs(x) <= l.w / 2 + tol && Math.abs(y) <= l.h / 2 + tol; }
export function corners(l) { return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => toCanvas(l, (sx * l.w) / 2, (sy * l.h) / 2)); }
export function aabb(l) {
  const c = corners(l), xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}
// top-most visible, unlocked-or-not layer under the point (callers decide whether locked layers can be selected)
export function pickLayer(layers, px, py, { includeLocked = true, tol = 0 } = {}) {
  for (let i = layers.length - 1; i >= 0; i--) { const l = layers[i]; if (!l.visible || (!includeLocked && l.locked)) continue; if (l.type === 'frame') continue; if (hitLayer(l, px, py, tol)) return l; }
  return null;
}

export const HANDLES = { nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0] };
export function handlePoints(l, rotateOffset = 36) {
  const pts = {};
  for (const [k, [hx, hy]] of Object.entries(HANDLES)) pts[k] = toCanvas(l, (hx * l.w) / 2, (hy * l.h) / 2);
  pts.rot = toCanvas(l, 0, -l.h / 2 - rotateOffset);
  return pts;
}

// Resize by dragging `handle` to canvas point (px,py). `start` is the layer box when the drag began.
export function resizeFromHandle(start, handle, px, py, { keepAspect = false, fromCenter = false, minSize = 8 } = {}) {
  const [hx, hy] = HANDLES[handle]; const [lx, ly] = toLocal(start, px, py);
  let w = start.w, h = start.h;
  if (hx) w = fromCenter ? Math.abs(lx) * 2 : (lx - (-hx * start.w) / 2) * hx;
  if (hy) h = fromCenter ? Math.abs(ly) * 2 : (ly - (-hy * start.h) / 2) * hy;
  if (keepAspect && hx && hy) { const s = Math.max(w / start.w, h / start.h); w = start.w * s; h = start.h * s; }
  else if (keepAspect && hx && !hy) { h = (start.h * w) / start.w; }
  else if (keepAspect && hy && !hx) { w = (start.w * h) / start.h; }
  w = Math.max(minSize, w); h = Math.max(minSize, h);
  let cx = 0, cy = 0;
  if (!fromCenter) { if (hx) cx = (-hx * start.w) / 2 + (hx * w) / 2; if (hy) cy = (-hy * start.h) / 2 + (hy * h) / 2; }
  const [x, y] = toCanvas(start, cx, cy);
  return { x, y, w, h };
}

export function angleToPoint(l, px, py, { snap = false } = {}) {
  let a = deg(Math.atan2(py - l.y, px - l.x)) + 90; a = normAngle(a);
  if (snap) return normAngle(Math.round(a / 15) * 15);
  for (const t of [0, 90, 180, -90, -180]) if (Math.abs(a - t) < 3) return normAngle(t);
  return a;
}

// Smart guides: returns the dx,dy to add so edges/centres line up with targets, plus the guide lines to draw.
export function snapBox(box, dx, dy, targets, threshold) {
  const moved = { x0: box.x0 + dx, x1: box.x1 + dx, cx: box.cx + dx, y0: box.y0 + dy, y1: box.y1 + dy, cy: box.cy + dy };
  let bestX = null, bestY = null;
  for (const t of targets.x) for (const m of [moved.x0, moved.cx, moved.x1]) { const d = t - m; if (Math.abs(d) <= threshold && (!bestX || Math.abs(d) < Math.abs(bestX.d))) bestX = { d, at: t }; }
  for (const t of targets.y) for (const m of [moved.y0, moved.cy, moved.y1]) { const d = t - m; if (Math.abs(d) <= threshold && (!bestY || Math.abs(d) < Math.abs(bestY.d))) bestY = { d, at: t }; }
  return { dx: dx + (bestX ? bestX.d : 0), dy: dy + (bestY ? bestY.d : 0), guides: { x: bestX ? bestX.at : null, y: bestY ? bestY.at : null } };
}
export function snapTargets(docW, docH, layers, skipId) {
  const x = [0, docW / 2, docW], y = [0, docH / 2, docH];
  for (const l of layers) { if (l.id === skipId || !l.visible || l.type === 'frame') continue; const b = aabb(l); x.push(b.x0, b.cx, b.x1); y.push(b.y0, b.cy, b.y1); }
  return { x, y };
}

// ---- straighten / crop helpers (image pixel space) ----
// Largest centred rect with aspect ratio `aspect` (w/h) that fits inside a W×H image rotated by `angleDeg` about its centre.
export function maxRectInRotated(W, H, angleDeg, aspect) {
  const a = rad(Math.abs(angleDeg)), c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  const w = Math.min(W / (c + s / aspect), H / (s + c / aspect));
  return { w, h: w / aspect };
}
export function rectInsideRotated(r, W, H, angleDeg, eps = 0.5) {
  const a = -rad(angleDeg), cx = W / 2, cy = H / 2;
  for (const [x, y] of [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]]) {
    const [lx, ly] = rotatePoint(x - cx, y - cy, a);
    if (Math.abs(lx) > W / 2 + eps || Math.abs(ly) > H / 2 + eps) return false;
  }
  return true;
}
// Fit rect `r` inside the rotated image: scale about its own centre, then slide it back in if needed.
export function fitRectInRotated(r, W, H, angleDeg) {
  if (rectInsideRotated(r, W, H, angleDeg)) return { ...r };
  let lo = 0, hi = 1; const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const at = (k) => ({ x: cx - (r.w * k) / 2, y: cy - (r.h * k) / 2, w: r.w * k, h: r.h * k });
  if (!rectInsideRotated(at(0.001), W, H, angleDeg)) { // centre itself is outside: pull toward the image centre
    const ax = W / 2, ay = H / 2; let t0 = 0, t1 = 1;
    for (let i = 0; i < 30; i++) { const t = (t0 + t1) / 2, rr = { ...at(0.001), x: ax + (cx - ax) * t - 0.0005, y: ay + (cy - ay) * t - 0.0005 }; if (rectInsideRotated(rr, W, H, angleDeg)) t0 = t; else t1 = t; }
    const ncx = ax + (cx - ax) * t0, ncy = ay + (cy - ay) * t0; return fitRectInRotated({ x: ncx - r.w / 2, y: ncy - r.h / 2, w: r.w, h: r.h }, W, H, angleDeg);
  }
  for (let i = 0; i < 30; i++) { const k = (lo + hi) / 2; if (rectInsideRotated(at(k), W, H, angleDeg)) lo = k; else hi = k; }
  return at(lo);
}

export function containRect(sw, sh, bx, by, bw, bh) { const s = Math.min(bw / sw, bh / sh); return { x: bx + (bw - sw * s) / 2, y: by + (bh - sh * s) / 2, w: sw * s, h: sh * s, s }; }
