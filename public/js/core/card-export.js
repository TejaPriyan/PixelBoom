// Specialised exports: Before/After split image, 300-DPI home-printable folded card sheet,
// and self-contained offline Living Envelope Card (.html) with animated seal, confetti & optional scratch-off note.
import { makeCanvas, canvasToBlob } from './assets.js';
import { setPngDpi, setJpegDpi } from './binary.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Render a side-by-side split comparison of `doc` where the left `split` fraction shows `layerId` unedited.
export async function renderBeforeAfterCanvas(renderer, doc, layerId, { w = doc.width, h = doc.height, split = 0.5, matte = '#ffffff', showLabels = true } = {}) {
  await renderer.prepare(doc);
  const W = Math.max(16, Math.round(w)), H = Math.max(16, Math.round(h));
  const c = makeCanvas(W, H), g = c.getContext('2d');
  if (matte) { g.fillStyle = matte; g.fillRect(0, 0, W, H); }
  const stats = renderer.renderDoc(g, doc, { scale: W / doc.width, maxProcDim: Math.max(W, H), hidePlaceholders: true, quality: 'final' });
  const pos = clamp(Number(split) || 0.5, 0.05, 0.95), sx = Math.round(W * pos);
  if (layerId && sx > 0) {
    g.save();
    g.beginPath(); g.rect(0, 0, sx, H); g.clip();
    g.clearRect(0, 0, sx, H);
    if (matte) { g.fillStyle = matte; g.fillRect(0, 0, sx, H); }
    renderer.renderDoc(g, doc, { scale: W / doc.width, maxProcDim: Math.max(W, H), hidePlaceholders: true, quality: 'final', originalOf: layerId });
    g.restore();

    const u = Math.max(1, Math.min(W, H) / 720);
    g.save();
    g.strokeStyle = 'rgba(20,16,38,.42)'; g.lineWidth = 3.2 * u;
    g.beginPath(); g.moveTo(sx, 0); g.lineTo(sx, H); g.stroke();
    g.strokeStyle = '#ffffff'; g.lineWidth = 1.8 * u;
    g.beginPath(); g.moveTo(sx, 0); g.lineTo(sx, H); g.stroke();

    if (showLabels) {
      const fs = Math.round(13 * u), padX = Math.round(10 * u), ph = Math.round(24 * u), topY = Math.round(14 * u);
      const pill = (txt, alignLeft) => {
        g.font = `600 ${fs}px system-ui, sans-serif`;
        const tw = Math.round(g.measureText(txt).width + padX * 2);
        const bx = alignLeft ? sx - tw - Math.round(12 * u) : sx + Math.round(12 * u);
        if (bx < 4 || bx + tw > W - 4) return;
        g.fillStyle = 'rgba(27,22,48,.76)';
        g.beginPath();
        if (g.roundRect) g.roundRect(bx, topY, tw, ph, ph / 2); else g.rect(bx, topY, tw, ph);
        g.fill();
        g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(txt, bx + tw / 2, topY + ph / 2);
      };
      pill('Before', true);
      pill('After', false);
    }
    g.restore();
  }
  return { canvas: c, stats };
}

function wrapLines(g, text, maxW) {
  const out = [];
  for (const para of String(text || '').split(/\r?\n/)) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(''); continue; }
    let cur = words[0];
    for (let i = 1; i < words.length; i++) {
      const next = cur + ' ' + words[i];
      if (g.measureText(next).width <= maxW) cur = next;
      else { out.push(cur); cur = words[i]; }
    }
    out.push(cur);
  }
  return out;
}

function drawMessageBlock(g, pw, ph, { heading = '', message = '', footer = '' } = {}) {
  const u = Math.min(pw, ph) / 1000;
  const pad = Math.round(pw * 0.12), maxW = pw - pad * 2;
  g.save();
  let y = Math.round(ph * 0.28);
  if (heading.trim()) {
    g.font = `700 ${Math.max(12, Math.round(42 * u))}px Georgia, serif`;
    g.fillStyle = '#261e42'; g.textAlign = 'center'; g.textBaseline = 'top';
    for (const line of wrapLines(g, heading.trim(), maxW).slice(0, 3)) {
      g.fillText(line, pw / 2, y);
      y += Math.round(52 * u);
    }
    y += Math.round(22 * u);
  }
  if (message.trim()) {
    const lh = Math.max(12, Math.round(38 * u));
    g.font = `400 ${Math.max(10, Math.round(27 * u))}px system-ui, sans-serif`;
    g.fillStyle = '#3d355c'; g.textAlign = 'center'; g.textBaseline = 'top';
    const lines = wrapLines(g, message.trim(), maxW).slice(0, 14);
    for (const line of lines) {
      if (line) g.fillText(line, pw / 2, y);
      y += lh;
    }
  }
  if (footer.trim()) {
    g.font = `500 ${Math.max(8, Math.round(19 * u))}px system-ui, sans-serif`;
    g.fillStyle = '#8b83a8'; g.textAlign = 'center'; g.textBaseline = 'bottom';
    g.fillText(footer.trim(), pw / 2, Math.round(ph * 0.92));
  }
  g.restore();
}

// Render a 300-DPI home-printable folded greeting card sheet (A4 proportions: 2480×3508 portrait for quarter-fold, 3508×2480 landscape for half-fold).
export async function renderFoldedCardSheet(renderer, doc, {
  layout = 'quarter',
  scale = 1,
  insideHeading = '',
  insideMessage = '',
  footerStamp = 'Made with PixelBloom Studio',
  showGuides = true,
} = {}) {
  await renderer.prepare(doc);
  const baseW = layout === 'half' ? 3508 : 2480;
  const baseH = layout === 'half' ? 2480 : 3508;
  const k = clamp(Number(scale) || 1, 0.08, 1.5);
  const W = Math.max(64, Math.round(baseW * k)), H = Math.max(64, Math.round(baseH * k));
  const c = makeCanvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);

  const pw = Math.floor(W / 2), ph = layout === 'half' ? H : Math.floor(H / 2);
  const margin = Math.round(Math.min(pw, ph) * 0.045);
  const fitScale = Math.min((pw - margin * 2) / doc.width, (ph - margin * 2) / doc.height);
  const fw = doc.width * fitScale, fh = doc.height * fitScale;
  const frontC = makeCanvas(Math.max(1, Math.round(fw)), Math.max(1, Math.round(fh)));
  const fg = frontC.getContext('2d');
  fg.fillStyle = '#ffffff'; fg.fillRect(0, 0, frontC.width, frontC.height);
  const stats = renderer.renderDoc(fg, doc, { scale: frontC.width / doc.width, maxProcDim: Math.max(frontC.width, frontC.height), hidePlaceholders: true, quality: 'final' });

  if (layout === 'half') {
    // Left: Back cover (plus message if user wants postcard-back style); Right: Front cover
    g.save();
    drawMessageBlock(g, pw, ph, { heading: insideHeading, message: insideMessage, footer: footerStamp });
    g.restore();
    g.drawImage(frontC, pw + Math.round((pw - frontC.width) / 2), Math.round((ph - frontC.height) / 2));
  } else {
    // Quarter-fold (top fold then side fold):
    // Top-Left: Back cover (rotated 180°), Top-Right: Inside-Left (rotated 180°), Bottom-Left: Inside-Right (upright), Bottom-Right: Front cover (upright)
    g.save();
    g.translate(pw, ph); g.rotate(Math.PI);
    drawMessageBlock(g, pw, ph, { footer: footerStamp });
    g.restore();

    // Subtle decorative frame on Inside-Left (rotated 180° so it sits upright when folded)
    g.save();
    g.translate(W, ph); g.rotate(Math.PI);
    g.strokeStyle = '#ece8f6'; g.lineWidth = Math.max(1, Math.round(2 * k));
    const inset = Math.round(Math.min(pw, ph) * 0.1);
    g.strokeRect(inset, inset, pw - inset * 2, ph - inset * 2);
    g.restore();

    // Bottom-Left: Inside-Right message
    g.save();
    g.translate(0, ph);
    drawMessageBlock(g, pw, ph, { heading: insideHeading, message: insideMessage });
    g.restore();

    // Bottom-Right: Front cover
    g.drawImage(frontC, pw + Math.round((pw - frontC.width) / 2), ph + Math.round((ph - frontC.height) / 2));
  }

  if (showGuides) {
    g.save();
    g.strokeStyle = '#c5bedf';
    g.lineWidth = Math.max(1, Math.round(1.5 * k));
    g.setLineDash([Math.max(4, Math.round(12 * k)), Math.max(4, Math.round(10 * k))]);
    g.beginPath();
    g.moveTo(pw, 0); g.lineTo(pw, H);
    if (layout !== 'half') { g.moveTo(0, ph); g.lineTo(W, ph); }
    g.stroke();
    g.restore();
  }
  return { canvas: c, width: W, height: H, stats };
}

export async function exportCanvasBlob(canvas, { format = 'png', quality = 0.92, dpi = 0 } = {}) {
  const mime = format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
  let blob = await canvasToBlob(canvas, mime, quality);
  const actual = blob.type || mime;
  const ext = actual === 'image/jpeg' ? 'jpg' : actual === 'image/webp' ? 'webp' : 'png';
  if (dpi > 0 && (actual === 'image/png' || actual === 'image/jpeg')) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    blob = new Blob([actual === 'image/png' ? setPngDpi(bytes, dpi) : setJpegDpi(bytes, dpi)], { type: actual });
  }
  return { blob, mime: actual, ext, width: canvas.width, height: canvas.height };
}

// Build a standalone, zero-network HTML5 interactive greeting card with 3D envelope, confetti burst, and optional scratch-off secret strip.
export function buildInteractiveCardHtml({
  title = 'A Card For You',
  cardDataUrl = '',
  insideHeading = 'Warmest Wishes',
  insideMessage = '',
  sender = '',
  accent = '#7a3cc9',
  scratchSecret = '',
} = {}) {
  const safeAccent = /^#[0-9a-fA-F]{6}$/.test(String(accent || '')) ? accent : '#7a3cc9';
  const safeImg = /^data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/.test(String(cardDataUrl || '')) ? cardDataUrl : '';
  const tTitle = escHtml(title || 'A Card For You');
  const tHead = escHtml(insideHeading || '');
  const tMsg = escHtml(insideMessage || '');
  const tSender = escHtml(sender || '');
  const tSecret = escHtml(scratchSecret || '');
  const hasSecret = Boolean(String(scratchSecret || '').trim());

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${tTitle}</title>
<style>
  :root { --accent: ${safeAccent}; --ink: #241c3d; --paper: #fffdf9; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 20px;
    font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: var(--ink);
    background: radial-gradient(circle at 20% 15%, #fff5fb 0%, #f1ecfb 48%, #e4ddf7 100%);
    overflow-x: hidden;
  }
  #fx { position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 20; }
  .scene { width: min(92vw, 520px); display: grid; gap: 16px; justify-items: center; z-index: 2; }
  .env-wrap {
    position: relative; width: 100%; aspect-ratio: 4 / 3; perspective: 1200px;
    transition: transform .6s cubic-bezier(.22,1,.36,1), opacity .45s ease;
  }
  .scene.is-open .env-wrap { position: absolute; opacity: 0; pointer-events: none; transform: translateY(50px) scale(.92); }
  .env-body {
    position: absolute; inset: 0; border-radius: 18px;
    background: linear-gradient(160deg, #ffffff 0%, #f5effd 100%);
    box-shadow: 0 22px 50px rgba(36,28,61,.22), 0 2px 8px rgba(36,28,61,.08);
    border: 1px solid rgba(122,60,201,.16); overflow: hidden;
  }
  .env-pocket {
    position: absolute; inset: 0;
    background: linear-gradient(180deg, transparent 36%, rgba(122,60,201,.08) 100%);
    clip-path: polygon(0 100%, 50% 46%, 100% 100%);
  }
  .env-flap {
    position: absolute; left: 0; right: 0; top: 0; height: 58%;
    background: linear-gradient(180deg, #efe7fc 0%, #e1d4f9 100%);
    clip-path: polygon(0 0, 100% 0, 50% 100%);
    transform-origin: top center; transition: transform .65s cubic-bezier(.22,1,.36,1);
    border-top-left-radius: 18px; border-top-right-radius: 18px;
  }
  .env-wrap.opening .env-flap { transform: rotateX(175deg); }
  .seal {
    position: absolute; left: 50%; top: 54%; transform: translate(-50%, -50%);
    width: 78px; height: 78px; border-radius: 50%; border: 0; cursor: pointer;
    background: radial-gradient(circle at 32% 28%, #ff8da6, var(--accent));
    color: #fff; font-weight: 700; font-size: 13px; letter-spacing: .04em;
    box-shadow: 0 8px 20px rgba(36,28,61,.28), inset 0 2px 4px rgba(255,255,255,.4);
    transition: transform .18s ease, box-shadow .18s ease;
  }
  .seal:hover, .seal:focus-visible { transform: translate(-50%, -50%) scale(1.07); outline: 3px solid rgba(255,255,255,.8); }
  .env-caption { position: absolute; left: 0; right: 0; bottom: 16px; text-align: center; font-size: 14px; color: #5f557d; font-weight: 500; }

  .card-stage { display: none; width: 100%; gap: 14px; justify-items: center; animation: rise .55s cubic-bezier(.22,1,.36,1); }
  .scene.is-open .card-stage { display: grid; }
  @keyframes rise { from { opacity: 0; transform: translateY(28px) scale(.96); } to { opacity: 1; transform: none; } }

  .card-panel {
    width: 100%; border-radius: 20px; background: var(--paper);
    box-shadow: 0 24px 56px rgba(36,28,61,.24); border: 1px solid rgba(36,28,61,.08);
    overflow: hidden; padding: 14px;
  }
  .card-art { width: 100%; height: auto; display: block; border-radius: 12px; }
  .card-inside { display: none; padding: 28px 22px; text-align: center; min-height: 280px; align-content: center; gap: 16px; }
  .card-panel.show-inside .card-art { display: none; }
  .card-panel.show-inside .card-inside { display: grid; }
  .card-inside h1 { margin: 0; font-family: Georgia, serif; font-size: clamp(22px, 5vw, 30px); color: var(--accent); }
  .card-inside p { margin: 0; font-size: 16px; line-height: 1.6; white-space: pre-line; color: #352c52; }
  .sender { font-weight: 600; color: #6a5f8a; font-size: 15px; margin-top: 6px; }

  .scratch-box {
    margin-top: 10px; position: relative; border-radius: 12px; overflow: hidden;
    border: 1px dashed rgba(122,60,201,.35); background: #fbf8ff; padding: 14px 12px;
  }
  .scratch-secret { font-weight: 700; font-size: 16px; color: var(--ink); user-select: none; }
  .scratch-cv { position: absolute; inset: 0; width: 100%; height: 100%; cursor: pointer; touch-action: none; }

  .bar { display: flex; gap: 10px; flex-wrap: wrap; justify-content: center; }
  .btn {
    border: 0; border-radius: 999px; padding: 10px 20px; font-size: 14px; font-weight: 600;
    cursor: pointer; background: var(--accent); color: #fff; box-shadow: 0 6px 18px rgba(36,28,61,.16);
  }
  .btn-ghost { background: #fff; color: var(--ink); border: 1px solid rgba(36,28,61,.15); box-shadow: none; }
</style>
</head>
<body>
<canvas id="fx"></canvas>
<main class="scene" id="scene">
  <div class="env-wrap" id="env">
    <div class="env-body"><div class="env-pocket"></div></div>
    <div class="env-flap"></div>
    <button type="button" class="seal" id="openBtn" aria-label="Open envelope">OPEN</button>
    <div class="env-caption">${tTitle}</div>
  </div>
  <div class="card-stage">
    <div class="card-panel" id="panel">
      ${safeImg ? `<img class="card-art" id="art" src="${safeImg}" alt="${tTitle}">` : ''}
      <div class="card-inside">
        ${tHead ? `<h1>${tHead}</h1>` : ''}
        ${tMsg ? `<p>${tMsg}</p>` : '<p>Sent with love.</p>'}
        ${hasSecret ? `<div class="scratch-box" id="scratchBox"><div class="scratch-secret">${tSecret}</div><canvas class="scratch-cv" id="scratch" aria-label="Scratch to reveal surprise"></canvas></div>` : ''}
        ${tSender ? `<div class="sender">${tSender}</div>` : ''}
      </div>
    </div>
    <div class="bar">
      ${safeImg ? '<button type="button" class="btn" id="flipBtn">Read inside note</button>' : ''}
      <button type="button" class="btn btn-ghost" id="confettiBtn">Celebrate</button>
    </div>
  </div>
</main>
<script>
(function () {
  var scene = document.getElementById('scene');
  var env = document.getElementById('env');
  var openBtn = document.getElementById('openBtn');
  var panel = document.getElementById('panel');
  var flipBtn = document.getElementById('flipBtn');
  var confettiBtn = document.getElementById('confettiBtn');
  var fx = document.getElementById('fx');
  var fg = fx.getContext('2d');
  var pieces = [], anim = 0;

  function sizeFx() { fx.width = window.innerWidth; fx.height = window.innerHeight; }
  window.addEventListener('resize', sizeFx); sizeFx();

  function burst() {
    var cols = ['${safeAccent}', '#ff5c8a', '#ffb545', '#2bb69a', '#6a8dff'];
    for (var i = 0; i < 85; i++) {
      pieces.push({
        x: fx.width * 0.5, y: fx.height * 0.45,
        vx: (Math.random() - 0.5) * 15, vy: -Math.random() * 14 - 4,
        s: 5 + Math.random() * 6, r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.25,
        c: cols[i % cols.length], life: 110 + Math.random() * 45
      });
    }
    if (!anim) anim = requestAnimationFrame(stepFx);
  }

  function stepFx() {
    fg.clearRect(0, 0, fx.width, fx.height);
    var next = [];
    for (var i = 0; i < pieces.length; i++) {
      var p = pieces[i];
      p.x += p.vx; p.y += p.vy; p.vy += 0.34; p.vx *= 0.99; p.r += p.vr; p.life -= 1;
      if (p.life > 0 && p.y < fx.height + 30) {
        fg.save(); fg.translate(p.x, p.y); fg.rotate(p.r);
        fg.fillStyle = p.c; fg.globalAlpha = Math.min(1, p.life / 28);
        fg.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * 0.66);
        fg.restore();
        next.push(p);
      }
    }
    pieces = next;
    anim = pieces.length ? requestAnimationFrame(stepFx) : 0;
  }

  function initScratch() {
    var cv = document.getElementById('scratch');
    var box = document.getElementById('scratchBox');
    if (!cv || !box || cv.dataset.ready) return;
    cv.dataset.ready = '1';
    var r = box.getBoundingClientRect();
    cv.width = Math.max(180, Math.round(r.width || 280));
    cv.height = Math.max(48, Math.round(r.height || 56));
    var g = cv.getContext('2d');
    var grad = g.createLinearGradient(0, 0, cv.width, cv.height);
    grad.addColorStop(0, '#e5c158'); grad.addColorStop(0.5, '#fff0b8'); grad.addColorStop(1, '#c9972c');
    g.fillStyle = grad; g.fillRect(0, 0, cv.width, cv.height);
    g.fillStyle = '#5c4209'; g.font = '600 13px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('Scratch here for a surprise', cv.width / 2, cv.height / 2);

    var down = false;
    function rub(e) {
      if (!down) return;
      var br = cv.getBoundingClientRect();
      var x = (e.clientX - br.left) * (cv.width / Math.max(1, br.width));
      var y = (e.clientY - br.top) * (cv.height / Math.max(1, br.height));
      g.globalCompositeOperation = 'destination-out';
      g.beginPath(); g.arc(x, y, 18, 0, Math.PI * 2); g.fill();
    }
    cv.addEventListener('pointerdown', function (e) { down = true; cv.setPointerCapture(e.pointerId); rub(e); });
    cv.addEventListener('pointermove', rub);
    cv.addEventListener('pointerup', function () { down = false; });
  }

  if (!document.getElementById('art')) panel.classList.add('show-inside');

  openBtn.addEventListener('click', function () {
    env.classList.add('opening');
    burst();
    window.setTimeout(function () {
      scene.classList.add('is-open');
      if (panel.classList.contains('show-inside')) initScratch();
    }, 520);
  });

  if (flipBtn) {
    flipBtn.addEventListener('click', function () {
      var inside = panel.classList.toggle('show-inside');
      flipBtn.textContent = inside ? 'Show front design' : 'Read inside note';
      if (inside) initScratch();
    });
  }
  confettiBtn.addEventListener('click', burst);
})();
</script>
</body>
</html>`;
}
