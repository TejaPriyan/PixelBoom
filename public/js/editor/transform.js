// Whole-design transforms shared by tools: rotate the canvas by 90°.
import { findLayer } from '../core/doc.js';

const norm = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

// Rotate the whole canvas a quarter turn (dir 1 = clockwise, -1 = anticlockwise). Everything turns with it.
export function rotateCanvas(editor, dir = 1) {
  editor.mutate((d) => {
    const W = d.width, H = d.height;
    for (const l of d.layers) {
      if (l.type === 'frame') continue;
      const dx = l.x - W / 2, dy = l.y - H / 2, [nx, ny] = dir > 0 ? [-dy, dx] : [dy, -dx];
      l.x = H / 2 + nx; l.y = W / 2 + ny; l.rotation = norm((l.rotation || 0) + 90 * dir);
    }
    d.width = H; d.height = W; if (d.physical) d.physical = { w: d.physical.h, h: d.physical.w };
    for (const l of d.layers) if (l.type === 'frame') Object.assign(l, { w: d.width, h: d.height, x: d.width / 2, y: d.height / 2 });
    if (d.background.type === 'gradient') d.background.angle = ((d.background.angle ?? 135) + 90 * dir + 360) % 360;
  }, { label: 'Rotate canvas' });
}

// True when a photo layer fills the canvas (so cropping it should crop the canvas too).
export function isFullBleed(doc, l) {
  const q = Math.round((l.rotation || 0) / 90); if (Math.abs((l.rotation || 0) - q * 90) > 0.5) return false;
  const odd = Math.abs(q % 2) === 1, w = odd ? l.h : l.w, h = odd ? l.w : l.h;
  return w >= doc.width * 0.97 && h >= doc.height * 0.97 && Math.abs(l.x - doc.width / 2) < 3 && Math.abs(l.y - doc.height / 2) < 3 && !!findLayer(doc, l.id);
}
