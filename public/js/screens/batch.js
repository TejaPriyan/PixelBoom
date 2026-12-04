// Batch edit: give many photos the same look and download them together. Everything runs on this device:
// photos are opened one at a time, the pixel work happens in a background worker, and nothing is uploaded.
import { h, icon, button, field, notice, badge, toast, fill, pickFiles, enableDrop, downloadBlob, debounce, slider, toggle, progressBar } from '../ui/dom.js';
import { FILTERS, FILTER_CATEGORIES, ADJUST_DEFS, hasAdjustments } from '../core/imaging.js';
import { readImageFile, makeCanvas, canvasToBlob, LIMITS as IMAGE_LIMITS } from '../core/assets.js';
import { sniffImage, makeZip, safeFileName } from '../core/binary.js';
import { formatBytes } from '../core/export.js';
import { LIMITS, BRAND } from '../config.js';

export const TITLE = 'Batch edit';
const SIZES = [['orig', 'Original size (never enlarged)'], [1080, 'Longest side 1080 px'], [1600, 'Longest side 1600 px'], [2048, 'Longest side 2048 px'], [3000, 'Longest side 3000 px']];
const FORMATS = [['jpeg', 'JPEG', 'image/jpeg', 'jpg'], ['png', 'PNG', 'image/png', 'png'], ['webp', 'WebP', 'image/webp', 'webp']];
const ZIP_LIMIT = 350 * 1048576; // building one big ZIP needs about twice its size in memory
const tick = () => new Promise((r) => setTimeout(r, 0));
const stemOf = (n) => String(n || 'photo').replace(/\.[a-z0-9]{1,5}$/i, '') || 'photo';

// Cheap checks when a file is added (the full, content-based validation runs again when it is opened for processing).
async function quickCheck(file) {
  if (!file.size) return 'That file is empty.';
  if (file.size > IMAGE_LIMITS.maxFileBytes) return `That file is ${(file.size / 1048576).toFixed(1)} MB. The limit is ${Math.round(IMAGE_LIMITS.maxFileBytes / 1048576)} MB.`;
  const info = sniffImage(new Uint8Array(await file.slice(0, 262144).arrayBuffer()));
  if (!info) return 'That does not look like a supported image. Use JPEG, PNG, WebP, GIF, BMP or AVIF.';
  if (info.width && info.height && info.width * info.height > IMAGE_LIMITS.maxPixels) return `That image is ${info.width}×${info.height} pixels, which is too large to open safely.`;
  return '';
}

// A small copy of a photo on a canvas (for thumbnails and the preview). Resolves to null when the browser cannot open it.
async function decodeSmall(file, maxSide) {
  let bmp; try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { return null; }
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height)), c = makeCanvas(bmp.width * k, bmp.height * k), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.(); return c;
}
const toDom = (canvas) => { const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height; c.getContext('2d').drawImage(canvas, 0, 0); return c; };

// Runs looks in a background worker; falls back to the page itself if workers are not available. cancel() stops everything that is running.
function createRunner() {
  let worker = null, nextId = 1, inline = false; const pending = new Map();
  const start = () => {
    worker = new Worker(new URL('../workers/batch-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { const p = pending.get(e.data.id); if (!p) return; pending.delete(e.data.id); if (e.data.error) p.reject(new Error(e.data.error)); else p.resolve(e.data); };
    worker.onerror = (e) => { const err = new Error(e.message || 'The background worker stopped.'); for (const p of pending.values()) p.reject(err); pending.clear(); worker?.terminate(); worker = null; inline = true; };
  };
  return {
    async run(msg) {
      if (!inline && !worker) { try { start(); } catch { inline = true; } }
      if (inline) { const { runLook } = await import('../core/batchjob.js'); await tick(); return runLook(msg); }
      const id = nextId++;
      return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); worker.postMessage({ ...msg, id }, [msg.buffer]); });
    },
    cancel() { worker?.terminate(); worker = null; const err = Object.assign(new Error('Cancelled.'), { cancelled: true }); for (const p of pending.values()) p.reject(err); pending.clear(); },
  };
}

export async function mount(host, app) {
  const { store } = app, runner = createRunner(), urls = [];
  const B = { files: [], sel: 0, filter: 'none', amount: 100, adjust: {}, curves: null, hsl: null, auto: false, size: 'orig', format: 'jpeg', quality: 90, results: [], problems: [] };
  let running = false, cancelled = false, alive = true, ptoken = 0, base = null, nextId = 1, thumbQueue = Promise.resolve(), lock = () => {}, page = null;
  const look = () => ({ filter: B.filter, filterAmount: B.amount, adjust: B.adjust, curves: B.curves, hsl: B.hsl, auto: B.auto });
  const neutral = () => !B.auto && !hasAdjustments({ adjust: B.adjust, filter: B.filter, filterAmount: B.amount, curves: B.curves, hsl: B.hsl });
  const fmt = () => FORMATS.find((f) => f[0] === B.format);

  // ---- photos
  const list = h('ul', { class: 'batch-list', 'aria-label': 'Photos in this batch' }), count = h('p', { class: 'field-hint' });
  async function addFiles(files) {
    if (running) return;
    const room = LIMITS.batchMax - B.files.length, problems = [], fresh = [];
    if (room <= 0) { toast(`A batch can hold up to ${LIMITS.batchMax} photos.`, { type: 'error' }); return; }
    for (const f of files) {
      if (fresh.length >= room) { problems.push(`Only ${LIMITS.batchMax} photos fit in one batch, so the rest were left out.`); break; }
      if (B.files.concat(fresh).some((x) => x.file.name === f.name && x.file.size === f.size && x.file.lastModified === f.lastModified)) continue;
      const why = await quickCheck(f); if (why) problems.push(`${f.name || 'A file'}: ${why}`); else fresh.push({ id: nextId++, file: f, name: f.name || 'photo', thumb: null });
    }
    if (problems.length) toast(problems.slice(0, 3).join(' ') + (problems.length > 3 ? ` (and ${problems.length - 3} more)` : ''), { type: 'error', timeout: 9000 });
    if (!fresh.length) return;
    B.files.push(...fresh); if (B.files.length === fresh.length) B.sel = 0;
    paintList(); schedulePreview(); resetResults();
    for (const it of fresh) thumbQueue = thumbQueue.then(async () => { if (!alive) return; const c = await decodeSmall(it.file, 96); if (c) { it.thumb = toDom(c); if (alive) paintList(); } });
  }
  function paintList() {
    count.textContent = B.files.length ? `${B.files.length} photo${B.files.length === 1 ? '' : 's'} · ${formatBytes(B.files.reduce((n, f) => n + f.file.size, 0))}` : 'No photos yet.';
    fill(list, B.files.map((it, i) => h('li', { class: `batch-item ${i === B.sel ? 'is-on' : ''}` },
      h('button', { type: 'button', class: 'batch-pick', 'aria-pressed': String(i === B.sel), title: 'Preview this photo', onClick: () => { B.sel = i; paintList(); schedulePreview(); } }, h('span', { class: 'batch-thumb' }, it.thumb || icon('image', 20)), h('span', { class: 'batch-name' }, it.name, h('small', {}, formatBytes(it.file.size)))),
      h('button', { type: 'button', class: 'icon-btn', title: `Remove ${it.name}`, 'aria-label': `Remove ${it.name}`, onClick: () => { B.files.splice(i, 1); if (B.sel >= B.files.length) B.sel = Math.max(0, B.files.length - 1); base = null; paintList(); schedulePreview(); resetResults(); } }, icon('x', 16)))));
    clearBtn.hidden = !B.files.length; goBtn.disabled = running || !B.files.length;
  }
  const clearBtn = button({ label: 'Clear all', icon: 'trash', cls: 'btn-sm', onClick: () => { B.files = []; B.sel = 0; base = null; paintList(); schedulePreview(); resetResults(); } });
  const zone = h('div', { class: 'dropzone drop-mini' }, icon('upload', 26), h('strong', {}, 'Drop photos here'), h('span', { class: 'field-hint' }, `JPEG, PNG, WebP, GIF, BMP or AVIF · up to ${LIMITS.batchMax} photos`),
    button({ label: 'Choose photos', icon: 'image', variant: 'primary', onClick: async () => { const files = await pickFiles({ accept: 'image/*', multiple: true }); if (files.length) addFiles(files); } }));
  enableDrop(zone, addFiles);

  // ---- the look
  const filterSel = h('select', { class: 'input', onChange: () => { B.filter = filterSel.value; schedulePreview(); resetResults(); } },
    h('option', { value: 'none', selected: true }, 'Original (no filter)'),
    FILTER_CATEGORIES.map((c) => h('optgroup', { label: c }, FILTERS.filter((f) => f.cat === c && f.id !== 'none').map((f) => h('option', { value: f.id }, f.name)))));
  const amountSl = slider({ label: 'Filter strength', value: B.amount, min: 0, max: 100, unit: '%', defaultValue: 100, onInput: (v) => { B.amount = v; schedulePreview(); }, onChange: resetResults });
  const recipeHost = h('div', {});
  async function paintRecipes() {
    let recipes = []; try { recipes = await store.listPresets(); } catch { /* none */ }
    if (!alive) return;
    fill(recipeHost, recipes.length ? h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Or start from a saved style recipe'),
      h('select', { class: 'input', onChange: (e) => { if (!e.target.value) { B.filter = 'none'; B.amount = 100; B.adjust = {}; B.curves = null; B.hsl = null; paintLook(); schedulePreview(); resetResults(); return; } const r = recipes.find((x) => x.id === e.target.value); if (!r) return; B.filter = r.filter?.id || 'none'; B.amount = r.filter?.amount ?? 100; B.adjust = { ...r.adjust }; B.curves = r.curves ? JSON.parse(JSON.stringify(r.curves)) : null; B.hsl = r.hsl ? JSON.parse(JSON.stringify(r.hsl)) : null; paintLook(); schedulePreview(); resetResults(); } },
        h('option', { value: '' }, 'Choose a recipe…'), recipes.map((r) => h('option', { value: r.id }, r.name)))) : h('p', { class: 'field-hint' }, 'Tip: save a look as a Style Recipe in the editor (Filters) and it shows up here.'));
  }
  const fine = h('details', { class: 'grp-details' }), autoTg = toggle({ label: 'Auto enhance each photo', hint: 'Exposure, contrast and colour are worked out separately for every photo.', checked: B.auto, onChange: (v) => { B.auto = v; schedulePreview(); resetResults(); } });
  function paintLook() {
    filterSel.value = B.filter; amountSl.set?.(B.amount);
    fill(fine, h('summary', {}, 'Fine-tune'), ...['Light', 'Color', 'Detail', 'Effects'].map((g) => h('div', {}, h('p', { class: 'field-label', style: { margin: '8px 0 4px' } }, g),
      ADJUST_DEFS.filter((d) => d.group === g).map((d) => slider({ label: d.label, value: B.adjust[d.key] || 0, min: d.min, max: d.max, defaultValue: 0, onInput: (v) => { if (v) B.adjust[d.key] = v; else delete B.adjust[d.key]; schedulePreview(); }, onChange: resetResults })))));
  }

  // ---- output
  const sizeSel = h('select', { class: 'input', onChange: () => { B.size = sizeSel.value === 'orig' ? 'orig' : Number(sizeSel.value); resetResults(); } }, SIZES.map(([v, l]) => h('option', { value: v }, l)));
  const qualityBox = h('div', {}), qualitySl = slider({ label: 'Quality', value: B.quality, min: 50, max: 100, unit: '%', defaultValue: 90, onInput: (v) => { B.quality = v; }, onChange: resetResults });
  const formatSel = h('select', { class: 'input', onChange: () => { B.format = formatSel.value; fill(qualityBox, B.format === 'png' ? null : qualitySl); resetResults(); } }, FORMATS.map(([id, label]) => h('option', { value: id }, label)));

  // ---- preview (before / after on a reduced copy of the selected photo)
  const beforeBox = h('div', { class: 'ba-box' }), afterBox = h('div', { class: 'ba-box' }), previewNote = h('div', {});
  const schedulePreview = debounce(paintPreview, 160);
  async function paintPreview() {
    const my = ++ptoken, it = B.files[B.sel];
    if (!it) { fill(beforeBox, h('span', { class: 'field-hint' }, 'Add photos to preview a look.')); fill(afterBox); fill(previewNote); return; }
    if (!base || base.id !== it.id) {
      fill(previewNote, h('span', { class: 'field-hint' }, 'Opening photo…')); const c = await decodeSmall(it.file, 720); if (!alive || my !== ptoken) return;
      if (!c) { base = null; fill(beforeBox); fill(afterBox); fill(previewNote, notice(`${it.name} could not be opened by this browser, so it can't be previewed or processed. Remove it and try again.`, 'warn')); return; }
      base = { id: it.id, canvas: c };
    }
    const { canvas } = base, w = canvas.width, hh = canvas.height, g = canvas.getContext('2d', { willReadFrequently: true });
    const img = g.getImageData(0, 0, w, hh); let outBuf = img.data.buffer;
    if (!neutral()) { try { outBuf = (await runner.run({ width: w, height: hh, buffer: outBuf, ...look(), seed: 1 })).buffer; } catch (e) { if (!e.cancelled && alive && my === ptoken) fill(previewNote, notice('The preview could not be made: ' + e.message, 'error')); return; } }
    if (!alive || my !== ptoken) return;
    const after = document.createElement('canvas'); after.width = w; after.height = hh; after.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(outBuf), w, hh), 0, 0);
    fill(beforeBox, toDom(canvas)); fill(afterBox, after); fill(previewNote, neutral() ? h('span', { class: 'field-hint' }, 'No look chosen yet: pick a filter or move a slider.') : null);
  }

  // ---- processing
  async function renderOne(file) {
    const r = await readImageFile(file), f = fmt();
    try {
      const k = B.size === 'orig' ? 1 : Math.min(1, B.size / Math.max(r.width, r.height)), w = Math.max(1, Math.round(r.width * k)), hh = Math.max(1, Math.round(r.height * k));
      const c = makeCanvas(w, hh), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high';
      if (B.format === 'jpeg') { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, hh); } // JPEG has no transparency
      g.drawImage(r.bitmap, 0, 0, w, hh);
      if (!neutral()) { const img = g.getImageData(0, 0, w, hh), out = await runner.run({ width: w, height: hh, buffer: img.data.buffer, ...look(), seed: 1 }); g.putImageData(new ImageData(new Uint8ClampedArray(out.buffer), w, hh), 0, 0); }
      const blob = await canvasToBlob(c, f[2], B.format === 'png' ? undefined : B.quality / 100), t = makeCanvas(96 * (w / hh) > 160 ? 160 : Math.max(24, 96 * (w / hh)), 96 * (w / hh) > 160 ? 160 / (w / hh) : 96);
      t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
      return { blob, thumb: await canvasToBlob(t, 'image/jpeg', 0.75), width: w, height: hh };
    } finally { r.bitmap.close?.(); }
  }
  const progHost = h('div', {}), resultsHost = h('div', { class: 'stack' }), cancelBtn = button({ label: 'Cancel', icon: 'x', cls: 'btn-sm', onClick: () => { cancelled = true; runner.cancel(); } });
  const goBtn = button({ label: 'Process photos', icon: 'sparkle', variant: 'primary', disabled: true, onClick: run });
  function resetResults() { if (running) return; urls.splice(0).forEach((u) => URL.revokeObjectURL(u)); B.results = []; B.problems = []; paintResults(); }
  async function run() {
    if (running || !B.files.length) return;
    running = true; cancelled = false; resetResultsForce(); lock(true); goBtn.disabled = true;
    const prog = progressBar({ label: 'Starting…', value: 0 }), n = B.files.length, used = new Set(); fill(progHost, prog, h('div', { class: 'row' }, cancelBtn));
    for (let i = 0; i < n && !cancelled; i++) {
      const it = B.files[i]; prog.set(i / n, `Photo ${i + 1} of ${n}: ${it.name}`);
      try {
        const out = await renderOne(it.file); if (cancelled) break;
        const real = FORMATS.find((x) => x[2] === out.blob.type) || fmt();
        B.results.push({ ...out, src: it.name, name: safeFileName(`${stemOf(it.name)}-edited.${real[3]}`, used), downgraded: real !== fmt() });
      } catch (e) { if (e.cancelled || cancelled) break; B.problems.push({ name: it.name, why: e.message || 'It could not be processed.' }); }
      await tick();
    }
    running = false; lock(false); fill(progHost); paintList();
    if (cancelled && alive) toast(`Stopped. ${B.results.length} photo${B.results.length === 1 ? ' was' : 's were'} finished before that.`);
    paintResults();
  }
  function resetResultsForce() { urls.splice(0).forEach((u) => URL.revokeObjectURL(u)); B.results = []; B.problems = []; paintResults(); }
  function paintResults() {
    const done = B.results, total = done.reduce((n, r) => n + r.blob.size, 0);
    page?.classList.toggle('has-results', !!(done.length || B.problems.length));
    if (!done.length && !B.problems.length) { fill(resultsHost); return; }
    const zipOk = total <= ZIP_LIMIT;
    fill(resultsHost,
      h('h3', { class: 'card-title' }, 'Results'),
      done.length ? notice(`${done.length} photo${done.length === 1 ? '' : 's'} ready · ${formatBytes(total)}. Location and camera details are not included in the new files.`, 'ok') : null,
      done.some((r) => r.downgraded) ? notice(`This browser could not save ${fmt()[1]}, so those files were saved in another format.`, 'warn') : null,
      B.problems.length ? notice(`${B.problems.length} photo${B.problems.length === 1 ? ' was' : 's were'} skipped: ${B.problems.slice(0, 3).map((p) => `${p.name} (${p.why})`).join('; ')}${B.problems.length > 3 ? '; …' : ''}`, 'warn') : null,
      done.length ? h('div', { class: 'row' },
        done.length > 1 ? button({ label: 'Download all (ZIP)', icon: 'download', variant: 'primary', disabled: !zipOk, title: zipOk ? undefined : 'Too large for one ZIP', onClick: zip }) : null,
        done.length === 1 ? button({ label: 'Download', icon: 'download', variant: 'primary', onClick: () => downloadBlob(done[0].blob, done[0].name) }) : null) : null,
      done.length && !zipOk ? notice('These files add up to more than 350 MB, which is too much to bundle in one ZIP. Download them one by one, or process fewer photos at a time.', 'info') : null,
      h('div', { class: 'result-grid' }, done.map((r) => { const u = URL.createObjectURL(r.thumb); urls.push(u);
        return h('div', { class: 'result' }, h('img', { src: u, alt: `${r.name} preview`, width: 96, height: 96 }), h('strong', {}, r.name), h('small', {}, `${r.width}×${r.height} · ${formatBytes(r.blob.size)}`), button({ label: 'Download', icon: 'download', cls: 'btn-sm', onClick: () => downloadBlob(r.blob, r.name) })); })));
  }
  async function zip() {
    try { const files = []; for (const r of B.results) files.push({ name: r.name, data: new Uint8Array(await r.blob.arrayBuffer()) }); downloadBlob(new Blob([makeZip(files)], { type: 'application/zip' }), `${BRAND.short.replace(/\s+/g, '-')}-batch.zip`); toast('ZIP file saved.', { type: 'success' }); }
    catch (e) { toast('The ZIP could not be made: ' + (e.message || e), { type: 'error' }); }
  }

  // ---- page
  // On a wide screen the settings are on the left and the preview/results on the right; on a phone the cards stack in this order:
  // photos, preview (kept in view while you adjust), look, save-as, process.
  const cPhotos = h('section', { class: 'card-box stack c-photos' }, h('h2', { class: 'card-title' }, '1. Photos'), zone, count, list, h('div', { class: 'row' }, clearBtn)),
    cLook = h('section', { class: 'card-box stack c-look' }, h('h2', { class: 'card-title' }, '2. Choose a look'), field('Filter', filterSel), amountSl, autoTg, recipeHost, fine),
    cSave = h('section', { class: 'card-box stack c-save' }, h('h2', { class: 'card-title' }, '3. Save as'), field('Size', sizeSel), field('Format', formatSel), qualityBox,
      h('p', { class: 'field-hint' }, 'Photos are only ever made smaller, never enlarged. The new files have no location or camera details.')),
    cPreview = h('section', { class: 'card-box stack c-preview', 'aria-label': 'Preview' }, h('h2', { class: 'card-title' }, 'Preview'), h('div', { class: 'ba-grid' }, h('figure', {}, beforeBox, h('figcaption', {}, 'Original')), h('figure', {}, afterBox, h('figcaption', {}, 'With your look'))), previewNote,
      h('p', { class: 'field-hint c-note' }, 'The preview is a reduced copy of the photo selected in the list. Final files use the full photo.')),
    cGo = h('section', { class: 'card-box stack c-go' }, h('h2', { class: 'card-title' }, '4. Process'), goBtn, progHost, resultsHost),
    root = h('div', { class: 'two-col batch-cols' }, h('div', { class: 'batch-col' }, cPhotos, cLook, cSave), h('div', { class: 'batch-col' }, cPreview, cGo));
  page = root; lock = (on) => { for (const c of [cPhotos, cLook, cSave]) c.inert = on; };
  host.append(h('div', { class: 'section-head', style: { marginTop: 0 } }, h('h1', {}, 'Batch edit'), badge('Runs on your device', 'off')),
    h('p', { class: 'field-hint', style: { marginBottom: '16px' } }, 'Give many photos the same look, then download them all. Nothing is uploaded: photos are opened one at a time on this device.'),
    page);
  formatSel.value = B.format; sizeSel.value = String(B.size); fill(qualityBox, qualitySl);
  paintLook(); paintList(); paintPreview(); paintRecipes();
  return () => { alive = false; cancelled = true; ptoken++; schedulePreview.cancel(); runner.cancel(); urls.splice(0).forEach((u) => URL.revokeObjectURL(u)); };
}
