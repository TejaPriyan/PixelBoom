// Export dialog: choose format, quality and size, or pick a creative export (Before/After split, 300-DPI Folded Card Sheet, or Living Envelope .html card).
import { h, icon, button, slider, segmented, selectField, toggle, notice, openDialog, toast, downloadBlob, fill } from '../ui/dom.js';
import { exportBlob, exportSize, renderToCanvas, FORMATS, fileNameFor, formatBytes } from '../core/export.js';
import { renderBeforeAfterCanvas, renderFoldedCardSheet, exportCanvasBlob, buildInteractiveCardHtml } from '../core/card-export.js';
import { BRAND } from '../config.js';

const webpOk = (() => { try { return document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp'); } catch { return false; } })();
const SIZE_PRESETS = [{ id: '1', label: 'Design size', scale: 1 }, { id: '0.5', label: 'Half size', scale: 0.5 }, { id: '2', label: 'Double size (2×)', scale: 2 }, { id: '3', label: 'Triple size (3×)', scale: 3 }];

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.addEventListener('load', () => resolve(String(r.result || '')));
    r.addEventListener('error', () => reject(new Error('Could not encode card artwork')));
    r.readAsDataURL(blob);
  });
}

export function openExport(ctx) {
  const { editor, renderer, assets } = ctx, doc = editor.doc;
  const photoLayer = () => (editor.selected?.type === 'image' && !editor.selected.placeholder && assets.get(editor.selected.assetId)
    ? editor.selected
    : [...doc.layers].reverse().find((l) => l.type === 'image' && l.visible && !l.placeholder && assets.get(l.assetId)) || null);

  const s = {
    kind: 'standard',
    format: doc.kind === 'photo' ? 'jpeg' : 'png',
    quality: 92,
    size: '1',
    width: Math.min(doc.width, 4000),
    transparent: doc.background.type === 'transparent',
    dpi: true,
    splitPos: 50,
    splitLabels: true,
    foldLayout: 'quarter',
    foldGuides: true,
    insideHeading: 'Warmest Wishes',
    insideMessage: 'Wishing you joy, laughter, and unforgettable memories today and always.',
    sender: '',
    scratchSecret: '',
  };

  const opts = () => ({ format: s.format, quality: s.quality / 100, mode: s.size === 'print' ? 'print' : s.size === 'width' ? 'width' : 'scale', scale: Number(s.size) || 1, width: s.width, dpi: 300, transparent: s.transparent, setDpi: !!doc.physical && s.dpi });
  const dims = h('strong', {}), fileSize = h('span', { class: 'field-hint' }), warn = h('div'), busy = h('div', { class: 'field-hint', role: 'status' });
  const canvas = h('canvas', { class: 'export-canvas', role: 'img', 'aria-label': 'Preview of the exported image' }), stageBox = h('div', { class: 'export-stage' }, canvas);
  let token = 0, sizeTimer = 0, closed = false;

  async function paintPreview() {
    const my = ++token;
    clearTimeout(sizeTimer);

    if (s.kind === 'split') {
      const target = photoLayer();
      const o = opts(), size = exportSize(doc, o), k = Math.min(1, 520 / Math.max(size.w, size.h));
      const pw = Math.max(1, Math.round(size.w * k)), ph = Math.max(1, Math.round(size.h * k));
      dims.textContent = `${size.w} × ${size.h} px · Before / After`;
      stageBox.classList.remove('is-transparent');
      const { canvas: out, stats } = await renderBeforeAfterCanvas(renderer, doc, target?.id, { w: pw, h: ph, split: s.splitPos / 100, showLabels: s.splitLabels });
      if (my !== token || closed) return;
      canvas.width = pw; canvas.height = ph; canvas.getContext('2d').drawImage(out, 0, 0);
      warn.replaceChildren(...[!target ? notice('Add a photo to compare before and after edits.', 'info') : null, stats.missing ? notice('A photo could not be loaded.', 'error') : null].filter(Boolean));
      fileSize.textContent = 'Ready to export';
      return;
    }

    if (s.kind === 'folded') {
      const fullW = s.foldLayout === 'half' ? 3508 : 2480, fullH = s.foldLayout === 'half' ? 2480 : 3508;
      dims.textContent = `${fullW} × ${fullH} px · 300 dpi printable sheet`;
      stageBox.classList.remove('is-transparent');
      const { canvas: out, stats } = await renderFoldedCardSheet(renderer, doc, {
        layout: s.foldLayout, scale: 0.2, insideHeading: s.insideHeading, insideMessage: s.insideMessage, showGuides: s.foldGuides, footerStamp: `Made with ${BRAND.name}`,
      });
      if (my !== token || closed) return;
      canvas.width = out.width; canvas.height = out.height; canvas.getContext('2d').drawImage(out, 0, 0);
      warn.replaceChildren(...[stats.placeholders ? notice('Empty photo spots are hidden on the printed card.', 'warn') : null].filter(Boolean));
      fileSize.textContent = 'A4 / Letter home print';
      return;
    }

    if (s.kind === 'living') {
      const k = Math.min(1, 520 / Math.max(doc.width, doc.height));
      const pw = Math.max(1, Math.round(doc.width * k)), ph = Math.max(1, Math.round(doc.height * k));
      dims.textContent = 'Interactive HTML5 envelope card';
      stageBox.classList.remove('is-transparent');
      const { canvas: out, stats } = await renderToCanvas(renderer, doc, { w: pw, h: ph, transparent: false, matte: '#ffffff' });
      if (my !== token || closed) return;
      canvas.width = pw; canvas.height = ph; canvas.getContext('2d').drawImage(out, 0, 0);
      warn.replaceChildren(...[
        notice('Opens offline in any browser with a 3D wax-seal envelope, confetti burst, inside message, and optional scratch-off surprise.', 'info'),
        stats.placeholders ? notice('Empty photo spots are hidden in the card.', 'warn') : null,
      ].filter(Boolean));
      fileSize.textContent = 'Self-contained .html';
      return;
    }

    const o = opts(), size = exportSize(doc, o), k = Math.min(1, 520 / Math.max(size.w, size.h)), pw = Math.max(1, Math.round(size.w * k)), ph = Math.max(1, Math.round(size.h * k));
    dims.textContent = `${size.w} × ${size.h} px${size.reduced ? ' (reduced to fit this browser’s limit)' : ''}`;
    const keepAlpha = FORMATS[s.format].alpha && s.transparent && doc.background.type === 'transparent';
    stageBox.classList.toggle('is-transparent', keepAlpha);
    const { canvas: out, stats } = await renderToCanvas(renderer, doc, { w: pw, h: ph, transparent: keepAlpha, matte: keepAlpha ? null : '#ffffff' });
    if (my !== token || closed) return;
    canvas.width = pw; canvas.height = ph; canvas.getContext('2d').drawImage(out, 0, 0);
    warn.replaceChildren(...[stats.placeholders ? notice(`${stats.placeholders} empty photo spot${stats.placeholders > 1 ? 's are' : ' is'} not included in the export. Add photos to fill ${stats.placeholders > 1 ? 'them' : 'it'}.`, 'warn') : null, stats.missing ? notice(`${stats.missing} photo${stats.missing > 1 ? 's' : ''} could not be loaded and ${stats.missing > 1 ? 'are' : 'is'} missing from the export.`, 'error') : null, size.reduced ? notice('The image was reduced because very large images can crash browsers, especially on phones.', 'info') : null].filter(Boolean));
    fileSize.textContent = 'Estimating file size…';
    sizeTimer = setTimeout(async () => { try { const r = await exportBlob(renderer, doc, o); if (my === token && !closed) fileSize.textContent = `about ${formatBytes(r.blob.size)}`; } catch { /* the real export will report the problem */ } }, 450);
  }

  const canShare = !!(navigator.canShare && navigator.share && navigator.canShare({ files: [new File(['x'], 'x.png', { type: 'image/png' })] }));
  const canCopy = !!(navigator.clipboard && window.ClipboardItem);
  const dl = button({ label: 'Download', icon: 'download', variant: 'primary', onClick: () => run('download') });
  const cp = canCopy ? button({ label: 'Copy image', icon: 'copy', onClick: () => run('copy') }) : null;
  const sh = canShare ? button({ label: 'Share…', icon: 'share', onClick: () => run('share') }) : null;
  const buttons = [dl, cp, sh].filter(Boolean);

  const refresh = () => {
    if (cp) cp.hidden = s.kind === 'living';
    paintControls();
    paintPreview().catch((e) => { busy.textContent = 'Preview failed: ' + e.message; });
  };

  const controls = h('div', {});
  function paintControls() {
    const hasPhoto = !!photoLayer();
    const kindOpts = [
      { value: 'standard', label: 'Standard image' },
      ...(hasPhoto ? [{ value: 'split', label: 'Before / After split image' }] : []),
      { value: 'folded', label: 'Printable folded card (300 dpi)' },
      { value: 'living', label: 'Living envelope card (.html)' },
    ];
    const kindField = selectField({ label: 'Export type', options: kindOpts, value: s.kind, onChange: (v) => { s.kind = v; refresh(); } });

    if (s.kind === 'living') {
      fill(controls,
        kindField,
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Inside heading'),
          h('input', { class: 'input', value: s.insideHeading, maxlength: 80, onInput: (e) => { s.insideHeading = e.target.value; } })),
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Inside message'),
          h('textarea', { class: 'input', rows: 3, maxlength: 600, value: s.insideMessage, onInput: (e) => { s.insideMessage = e.target.value; } })),
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'From / signature (optional)'),
          h('input', { class: 'input', placeholder: 'With love, …', value: s.sender, maxlength: 80, onInput: (e) => { s.sender = e.target.value; } })),
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Scratch-off surprise note (optional)'),
          h('input', { class: 'input', placeholder: 'e.g. Dinner on Friday at 7pm!', value: s.scratchSecret, maxlength: 140, onInput: (e) => { s.scratchSecret = e.target.value; } })),
        h('div', { class: 'privacy-row' }, icon('shield', 18), h('div', {}, h('strong', {}, '100% offline single file'), h('small', {}, 'Your card image, animation, confetti and scratch-off strip are bundled inside one HTML file with zero external links or trackers.'))));
      return;
    }

    if (s.kind === 'folded') {
      fill(controls,
        kindField,
        segmented({ label: 'Fold style', options: [{ value: 'quarter', label: 'Quarter-fold (4 panels)' }, { value: 'half', label: 'Half-fold (2 panels)' }], value: s.foldLayout, onChange: (v) => { s.foldLayout = v; refresh(); } }),
        segmented({ label: 'Format', options: [{ value: 'png', label: 'PNG' }, { value: 'jpeg', label: 'JPEG' }], value: s.format === 'jpeg' ? 'jpeg' : 'png', onChange: (v) => { s.format = v; refresh(); } }),
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Inside heading'),
          h('input', { class: 'input', value: s.insideHeading, maxlength: 80, onInput: (e) => { s.insideHeading = e.target.value; paintPreview(); } })),
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Inside message'),
          h('textarea', { class: 'input', rows: 3, maxlength: 600, value: s.insideMessage, onInput: (e) => { s.insideMessage = e.target.value; paintPreview(); } })),
        toggle({ label: 'Show dashed fold guides', hint: 'Light fold lines to help crease the printed sheet cleanly', checked: s.foldGuides, onChange: (v) => { s.foldGuides = v; paintPreview(); } }));
      return;
    }

    const fmt = FORMATS[s.format], lossy = s.format !== 'png';
    const sizeOpts = [...SIZE_PRESETS, ...(doc.physical ? [{ id: 'print', label: `Print quality, 300 dpi (${doc.physical.w}×${doc.physical.h} in)` }] : []), { id: 'width', label: 'Custom width…' }].map((o) => ({ value: o.id, label: o.label }));
    fill(controls,
      kindField,
      s.kind === 'split' ? slider({ label: 'Split divider', value: s.splitPos, min: 10, max: 90, unit: '%', onInput: (v) => { s.splitPos = v; paintPreview(); }, onChange: (v) => { s.splitPos = v; paintPreview(); } }) : null,
      s.kind === 'split' ? toggle({ label: 'Show Before / After badges', checked: s.splitLabels, onChange: (v) => { s.splitLabels = v; paintPreview(); } }) : null,
      h('div', { class: 'field-label' }, 'Format'),
      segmented({ label: 'Format', options: [{ value: 'png', label: 'PNG' }, { value: 'jpeg', label: 'JPEG' }, { value: 'webp', label: webpOk ? 'WebP' : 'WebP (unavailable)' }], value: s.format, onChange: (v) => { if (v === 'webp' && !webpOk) { toast('This browser cannot save WebP files. Choose PNG or JPEG.', { type: 'error' }); refresh(); return; } s.format = v; refresh(); } }),
      h('p', { class: 'field-hint', style: { marginTop: '-6px', marginBottom: '12px' } }, fmt.hint),
      lossy ? slider({ label: 'Quality', value: s.quality, min: 40, max: 100, unit: '%', onChange: (v) => { s.quality = v; paintPreview(); }, onInput: (v) => { s.quality = v; } }) : null,
      selectField({ label: 'Size', options: sizeOpts, value: s.size, onChange: (v) => { s.size = v; refresh(); } }),
      s.size === 'width' ? h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Width in pixels'), h('input', { class: 'input', type: 'number', min: 16, max: 8192, value: s.width, onChange: (e) => { s.width = Math.max(16, Math.min(8192, Math.round(Number(e.target.value) || doc.width))); refresh(); } })) : null,
      s.kind === 'standard' && doc.background.type === 'transparent' && fmt.alpha ? toggle({ label: 'Keep transparency', hint: 'Leave the background see-through', checked: s.transparent, onChange: (v) => { s.transparent = v; refresh(); } }) : null,
      s.kind === 'standard' && doc.background.type === 'transparent' && !fmt.alpha ? notice('JPEG cannot be see-through: the transparent background becomes white.', 'info') : null,
      s.kind === 'standard' && doc.physical && (s.format === 'png' || s.format === 'jpeg') ? toggle({ label: 'Save print size in the file', hint: `Marks the file as ${doc.physical.w}×${doc.physical.h} in so print shops get the right size`, checked: s.dpi, onChange: (v) => { s.dpi = v; } }) : null,
      h('div', { class: 'privacy-row' }, icon('shield', 18), h('div', {}, h('strong', {}, 'Location and camera info removed'), h('small', {}, 'Exports are re-drawn from pixels, so GPS, camera and other metadata from your original photos are never included.'))));
  }

  async function buildOutput() {
    if (s.kind === 'living') {
      const k = Math.min(1, 1400 / Math.max(doc.width, doc.height));
      const art = await exportBlob(renderer, doc, { format: 'jpeg', quality: 0.88, mode: 'width', width: Math.max(64, Math.round(doc.width * k)) });
      const cardDataUrl = await blobToDataUrl(art.blob);
      const html = buildInteractiveCardHtml({
        title: doc.name || 'A Card For You',
        cardDataUrl,
        insideHeading: s.insideHeading,
        insideMessage: s.insideMessage,
        sender: s.sender,
        accent: BRAND.colors.primary,
        scratchSecret: s.scratchSecret,
      });
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      return { blob, mime: 'text/html', ext: 'html', suffix: '-living-card', width: art.width, height: art.height };
    }
    if (s.kind === 'folded') {
      const sheet = await renderFoldedCardSheet(renderer, doc, {
        layout: s.foldLayout, scale: 1, insideHeading: s.insideHeading, insideMessage: s.insideMessage, showGuides: s.foldGuides, footerStamp: `Made with ${BRAND.name}`,
      });
      const fmt = s.format === 'jpeg' ? 'jpeg' : 'png';
      const r = await exportCanvasBlob(sheet.canvas, { format: fmt, quality: s.quality / 100, dpi: 300 });
      return { ...r, suffix: '-folded-card' };
    }
    if (s.kind === 'split') {
      const o = opts(), size = exportSize(doc, o);
      const out = await renderBeforeAfterCanvas(renderer, doc, photoLayer()?.id, { w: size.w, h: size.h, split: s.splitPos / 100, showLabels: s.splitLabels });
      const r = await exportCanvasBlob(out.canvas, { format: s.format, quality: s.quality / 100, dpi: o.setDpi ? 300 : 0 });
      return { ...r, requestedMime: FORMATS[s.format]?.mime, suffix: '-before-after' };
    }
    const r = await exportBlob(renderer, doc, opts());
    return { ...r, suffix: '' };
  }

  async function run(action) {
    busy.textContent = 'Rendering at full size…'; buttons.forEach((b) => { b.disabled = true; });
    try {
      const r = await buildOutput();
      if (r.requestedMime && r.requestedMime !== r.mime) toast(`This browser could not save ${s.format.toUpperCase()}, so a ${r.ext.toUpperCase()} was saved instead.`, { type: 'error' });
      const name = fileNameFor(doc, r.ext, r.suffix || '');
      if (action === 'copy') {
        let pngBlob = r.mime === 'image/png' ? r.blob : null;
        if (!pngBlob) {
          if (s.kind === 'folded') {
            const sheet = await renderFoldedCardSheet(renderer, doc, { layout: s.foldLayout, scale: 1, insideHeading: s.insideHeading, insideMessage: s.insideMessage, showGuides: s.foldGuides, footerStamp: `Made with ${BRAND.name}` });
            pngBlob = (await exportCanvasBlob(sheet.canvas, { format: 'png', dpi: 300 })).blob;
          } else if (s.kind === 'split') {
            const o = opts(), size = exportSize(doc, o);
            const out = await renderBeforeAfterCanvas(renderer, doc, photoLayer()?.id, { w: size.w, h: size.h, split: s.splitPos / 100, showLabels: s.splitLabels });
            pngBlob = (await exportCanvasBlob(out.canvas, { format: 'png' })).blob;
          } else {
            pngBlob = (await exportBlob(renderer, doc, { ...opts(), format: 'png', setDpi: false })).blob;
          }
        }
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
        toast('Image copied. Paste it into a message or document.', { type: 'success' });
      } else if (action === 'share') {
        const f = new File([r.blob], name, { type: r.mime });
        await navigator.share({ files: [f], title: doc.name });
      } else {
        downloadBlob(r.blob, name);
        const dimTxt = s.kind === 'living' ? formatBytes(r.blob.size) : `${r.width}×${r.height}, ${formatBytes(r.blob.size)}`;
        toast(`Saved ${name} (${dimTxt}).`, { type: 'success' });
        d.close('done');
      }
    } catch (e) { if (e?.name !== 'AbortError') toast('Export failed: ' + (e.message || e), { type: 'error' }); }
    finally { busy.textContent = ''; buttons.forEach((b) => { b.disabled = false; }); }
  }

  const body = h('div', { class: 'export' }, h('div', { class: 'export-left' }, stageBox, h('div', { class: 'row', style: { justifyContent: 'space-between' } }, dims, fileSize), warn),
    h('div', { class: 'export-right' }, controls, h('p', { class: 'field-hint' }, 'Share links are not offered: designs are stored only in this browser, so there is nothing online to link to. Download the file (or use Share on supported devices) to send it.'), h('div', { class: 'row', style: { marginTop: '12px' } }, dl, cp, sh), busy));
  const d = openDialog({ title: 'Export', size: 'xl', body, onClose: () => { closed = true; clearTimeout(sizeTimer); } });
  refresh(); return d;
}
