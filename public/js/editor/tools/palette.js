// Colour Palette Finder: reads the main colours of a photo on your device (nothing is uploaded) and lets you use them in the design.
import { h, button, segmented, section, withPhoto, notice } from '../helpers.js';
import { toast } from '../../ui/dom.js';
import { extractPalette, contrastRatio, wcagGrade } from '../../core/imaging.js';
import { visibleSample } from '../photo-data.js';

const inkOn = (bg) => (contrastRatio(bg, '#ffffff') >= contrastRatio(bg, '#1b1630') ? '#ffffff' : '#1b1630');
let COUNT = 6;

async function copy(hex) { try { await navigator.clipboard.writeText(hex); toast(`Copied ${hex}`, { type: 'success', timeout: 1800 }); } catch { toast(`Colour ${hex} (copying is not allowed in this browser).`, { timeout: 2600 }); } }

export default {
  id: 'palette', label: 'Palette', title: 'Colour palette', icon: 'palette', group: 'Photo',
  help: 'Finds perceptual OKLab colours in your photo with WCAG contrast ratings so text stays easy to read.',
  panel(ctx) {
    return withPhoto(ctx, (l) => {
      const ed = ctx.editor, img = visibleSample(ctx, l, 220), pal = img ? extractPalette(img, COUNT) : [];
      const bgHex = ed.doc.background?.type === 'color' ? ed.doc.background.color : null;
      const sel = () => ed.selected;
      const useOnSelected = (hex) => {
        const s = sel(); if (!s) { toast('Select some text or a shape first.'); return; }
        if (s.type === 'text') ed.update(s.id, { color: hex }, { label: 'Text colour' }); else if (s.type === 'shape') ed.update(s.id, { fill: hex }, { label: 'Shape colour' });
        else toast('Select text or a shape to colour it.');
      };
      const matchDesign = () => {
        if (!pal.length) return; const bg = pal[0].hex, pool = ['#ffffff', '#1b1630', ...pal.map((c) => c.hex)];
        ed.mutate((x) => {
          x.background = { type: 'color', color: bg };
          for (const t of x.layers) if (t.type === 'text') { let best = pool[0], bc = 0; for (const c of pool) { const r = contrastRatio(bg, c); if (r > bc) { bc = r; best = c; } } t.color = bc >= 4.5 ? best : inkOn(bg); }
        }, { label: 'Match colours to photo' });
        ctx.hint('Background and text colours now match your photo');
      };
      const swatch = (c) => {
        const ink = inkOn(c.hex), crInk = contrastRatio(c.hex, ink), gradeInk = wcagGrade(crInk);
        const crBg = bgHex ? contrastRatio(bgHex, c.hex) : null, gradeBg = crBg ? wcagGrade(crBg) : null;
        return h('div', { class: 'pal-item' },
          h('button', { type: 'button', class: 'pal', style: { background: c.hex, color: ink }, title: `Copy ${c.hex}`, 'aria-label': `${c.role || 'Colour'} ${c.hex}, ${Math.round(c.share * 100)} percent of the photo. Copy`, onClick: () => copy(c.hex) }, h('span', {}, c.hex)),
          h('div', { class: 'stack', style: { gap: '4px' } },
            h('div', { class: 'pal-meta' },
              h('span', { class: 'pal-role' }, `${c.role || 'Tone'} · ${Math.round(c.share * 100)}%`),
              h('span', { class: `wcag-pill ${(crBg ?? crInk) >= 4.5 ? 'ok' : 'warn'}`, title: crBg ? `Contrast against current background: ${crBg.toFixed(1)}:1 (${gradeBg})` : `Best text contrast on this colour: ${crInk.toFixed(1)}:1 (${gradeInk})` },
                crBg ? `vs BG ${gradeBg} ${crBg.toFixed(1)}:1` : `${gradeInk} ${crInk.toFixed(1)}:1`),
            ),
            h('div', { class: 'row' }, button({ label: 'Background', cls: 'btn-sm', onClick: () => ed.setBackground({ type: 'color', color: c.hex }) }), button({ label: 'Text / shape', cls: 'btn-sm', title: 'Colour the selected text or shape', onClick: () => useOnSelected(c.hex) }))));
      };
      const saved = ed.doc.meta?.palette || [];
      return h('div', {},
        section('Colours in this photo', segmented({ label: 'Number of colours', options: [4, 5, 6, 8].map((n) => ({ value: String(n), label: String(n) })), value: String(COUNT), onChange: (v) => { COUNT = Number(v); ctx.refresh(); } }),
          pal.length ? h('div', { class: 'pal-grid' }, pal.map(swatch)) : notice('Could not read colours from this photo.', 'warn')),
        section('', button({ label: 'Match design to this photo', icon: 'sparkle', variant: 'primary', disabled: !pal.length, title: 'Sets the background to the main colour and picks readable text colours', onClick: matchDesign }),
          h('div', { style: { marginTop: '8px' } }, button({ label: 'Save palette in this design', icon: 'save', cls: 'btn-sm', disabled: !pal.length, onClick: () => { ed.mutate((x) => { x.meta = { ...x.meta, palette: pal.map((c) => c.hex) }; }, { label: 'Save palette' }); ctx.refresh(); toast('Palette saved with this design.', { type: 'success' }); } }))),
        saved.length ? section('Saved palette', h('div', { class: 'palette-row' }, saved.map((hex) => h('button', { type: 'button', class: 'pal', style: { background: hex, color: inkOn(hex) }, title: `Copy ${hex}`, onClick: () => copy(hex) }, h('span', {}, hex))))) : null);
    }, 'Add a photo to find its colours.');
  },
};
