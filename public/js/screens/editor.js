// The editor screen: top bar, tool rail, canvas stage, and the tool / layers panel. Tools live in js/editor/tools/.
import { h, icon, iconButton, button, enableDrop, toast, openDialog, confirmDialog, downloadBlob, fill } from '../ui/dom.js';
import { createStage } from '../ui/stage.js';
import { TOOLS, TOOL_MAP } from '../editor/tools/index.js';
import { layersPanel } from '../editor/layers-panel.js';
import { openExport } from '../editor/export-dialog.js';
import { exportProject } from '../core/projectio.js';
import { logo } from '../ui/shell.js';
import { runAiTool } from '../ui/consent.js';

export const TITLE = 'Editor';
const MOBILE = () => window.matchMedia('(max-width: 760px)').matches;

export async function mount(host, app, { id }) {
  const { editor, renderer, assets } = app;
  if (!id) { app.go('#/'); return null; }
  if (editor.doc.id !== id) { if (!(await app.openProject(id))) { app.go('#/projects'); return null; } }
  document.title = `${editor.doc.name} · Editor`;
  const caps = await app.api.capabilities(); // which AI tools the server really offers (cached)
  let tool = TOOL_MAP.select, tab = 'tool', previewOn = false, destroyed = false, hintTimer = 0, zoomLbl = null, ghostTimer = 0, ghost = false;
  const offs = [];
  // Opening the settings sheet from a double-tap moves the controls out from under the finger, and the click that the browser sends when the
  // finger lifts lands on whatever slid into place (it folded the sheet straight away again). That one click is swallowed. The guard belongs to
  // the gesture that opened the sheet: the next finger-down (a deliberate tap on something) disarms it, and so does a short timeout.
  const disarm = () => { ghost = false; clearTimeout(ghostTimer); };
  const swallowGhostClick = (e) => { if (ghost) { disarm(); e.preventDefault(); e.stopPropagation(); } };
  document.addEventListener('pointerdown', disarm, true); document.addEventListener('click', swallowGhostClick, true);
  offs.push(() => { disarm(); document.removeEventListener('pointerdown', disarm, true); document.removeEventListener('click', swallowGhostClick, true); });
  const openSheet = () => { if (panel.classList.contains('is-collapsed')) { ghost = true; clearTimeout(ghostTimer); ghostTimer = setTimeout(disarm, 800); panel.classList.remove('is-collapsed'); } };

  // ---------------------------------------------------------------- stage + overlays
  const wrap = h('div', { class: 'stage-wrap' });
  const stage = createStage({ editor, renderer, container: wrap, getTool: () => tool, onEditText: () => { const same = tool.id === 'text'; ctx.focusText = true; if (same) ctx.refresh(); else ctx.setTool('text'); openSheet(); }, onEditImage: (l) => { if (l.placeholder || !assets.get(l.assetId)) return ctx.pickPhotoFor(l.id); ctx.setTool('crop'); openSheet(); }, onHint: (t) => ctx.hint(t), onViewChange: () => zoomLbl && (zoomLbl.textContent = Math.round(stage.view.scale * 100) + '%') });
  const hintEl = h('div', { class: 'hint-toast', hidden: true, role: 'status' });
  const empty = h('div', { class: 'stage-empty', hidden: true }, h('div', { class: 'empty' }, h('div', { class: 'empty-ico' }, icon('image', 34)), h('h3', {}, 'Start with a photo'), h('p', {}, 'Add a photo, some text or a sticker. You can also drop a photo here.'),
    h('div', { class: 'row', style: { justifyContent: 'center' } }, button({ label: 'Add photo', icon: 'image', variant: 'primary', onClick: () => ctx.addPhotos() }), button({ label: 'Add text', icon: 'text', onClick: () => editor.addText() }))));
  zoomLbl = h('button', { type: 'button', class: 'lbl btn btn-sm', title: 'Fit to screen', onClick: () => stage.fit() }, '100%');
  const zoomBar = h('div', { class: 'zoom-bar' }, iconButton('zoomOut', 'Zoom out (−)', () => stage.zoomAt(1 / 1.25)), zoomLbl, iconButton('zoomIn', 'Zoom in (+)', () => stage.zoomAt(1.25)), iconButton('fit', 'Fit to screen (0)', () => stage.fit()));
  const ctxBar = h('div', { class: 'ctx-bar', hidden: true, role: 'toolbar', 'aria-label': 'Selected item' });
  const compare = h('button', { type: 'button', class: 'btn btn-ghost btn-sm compare-btn', hidden: true, title: 'Hold to see the photo without your edits' }, icon('compare', 16), h('span', {}, 'Hold to compare'));
  const splitBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-sm split-btn', hidden: true, 'aria-pressed': 'false', title: 'Drag a before/after curtain across the photo' }, icon('compare', 16), h('span', {}, 'Split view'));
  const compareBar = h('div', { class: 'compare-bar' }, compare, splitBtn);
  wrap.append(empty, ctxBar, zoomBar, compareBar, hintEl);
  enableDrop(wrap, (files) => ctx.addPhotos(files));

  // ---------------------------------------------------------------- panel
  const panelTitle = h('h2', {}), panelBody = h('div', { class: 'panel-body', id: 'panel-body' }), layersBody = h('div', { class: 'panel-body', hidden: true });
  const tabBtn = (id, label) => h('button', { type: 'button', role: 'tab', class: 'panel-tab', 'aria-selected': String(tab === id), onClick: () => { tab = id; paintTabs(); } }, label);
  const tabTool = tabBtn('tool', 'Tool'), tabLayers = tabBtn('layers', 'Layers');
  const paintTabs = () => { tabTool.setAttribute('aria-selected', String(tab === 'tool')); tabLayers.setAttribute('aria-selected', String(tab === 'layers')); panelBody.hidden = tab !== 'tool'; layersBody.hidden = tab !== 'layers'; if (tab === 'layers') layers.refresh(); };
  const panel = h('aside', { class: `panel ${MOBILE() ? 'is-collapsed' : ''}`, 'aria-label': 'Tool settings' }, h('div', { class: 'panel-tabs', role: 'tablist' }, tabTool, tabLayers), panelBody, layersBody);
  const layers = layersPanel({ editor, assets, host: layersBody, ctx: null });

  // ---------------------------------------------------------------- rail
  const railBtns = new Map(); const rail = h('nav', { class: 'rail', 'aria-label': 'Tools' });
  let group = '';
  for (const t of TOOLS) {
    if (t.group !== group) { group = t.group; rail.append(h('div', { class: 'rail-group' }, group)); }
    const b = h('button', { type: 'button', class: 'tool', title: t.title || t.label, 'aria-pressed': 'false', onClick: () => { if (tool.id === t.id && MOBILE()) panel.classList.toggle('is-collapsed'); else { ctx.setTool(t.id); panel.classList.remove('is-collapsed'); } } }, icon(t.icon, 22), h('span', {}, t.label));
    railBtns.set(t.id, b); rail.append(b);
  }

  // ---------------------------------------------------------------- top bar
  const title = h('input', { class: 'input-bare', value: editor.doc.name, maxlength: 80, 'aria-label': 'Design name', onChange: () => editor.rename(title.value.trim() || 'Untitled design') });
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter') title.blur(); });
  const saveState = h('span', { class: 'save-state hide-sm', role: 'status' }, '');
  const undoBtn = iconButton('undo', 'Undo (Ctrl+Z)', () => editor.undo()), redoBtn = iconButton('redo', 'Redo (Ctrl+Shift+Z)', () => editor.redo());
  const previewBtn = iconButton('eye', 'Preview without handles', () => { previewOn = !previewOn; stage.setPreview(previewOn); previewBtn.classList.toggle('is-active', previewOn); previewBtn.setAttribute('aria-pressed', String(previewOn)); ctx.hint(previewOn ? 'Preview: this is how your export will look' : ''); });
  const saveBtn = iconButton('save', 'Save now', async () => { try { const ok = await editor.save({ force: true }); toast(app.store.persistent ? (ok ? 'Saved in this browser.' : 'Nothing to save yet.') : 'This browser is not keeping projects. Use More → Download project file to keep it.', { type: app.store.persistent ? 'success' : 'error' }); } catch (e) { toast('Could not save: ' + e.message, { type: 'error' }); } });
  const moreBtn = iconButton('more', 'More options', () => openMore());
  const exportBtn = button({ label: 'Export', icon: 'download', variant: 'primary', cls: 'btn-sm', onClick: () => openExport(ctx) });
  const top = h('header', { class: 'ed-top' }, h('a', { class: 'icon-btn', href: '#/', title: 'Home (your work is saved automatically)', 'aria-label': 'Home' }, logo(26)), h('div', { class: 'title' }, title), saveState, h('div', { class: 'spacer' }),
    h('div', { class: 'grp' }, undoBtn, redoBtn), h('div', { class: 'grp' }, previewBtn, h('span', { class: 'hide-sm' }, saveBtn), moreBtn), exportBtn);

  host.append(h('div', { class: 'ed' }, top, rail, wrap, panel));

  // ---------------------------------------------------------------- context object given to tools
  const ctx = {
    app, editor, stage, renderer, assets, api: app.api, store: app.store, focusText: false,
    ai: (id) => caps.tools?.[id] || { available: false, status: 'needs_setup', label: id, note: caps.reachable === false ? 'The PixelBloom server could not be reached, so AI tools are unavailable.' : 'This tool is not available on this server.' },
    aiRun: (id, opts) => runAiTool(app, id, opts),
    get layer() { return editor.selected; },
    // the photo a photo tool should work on: the selected photo, or the only/top photo in the design
    photo({ select = false } = {}) {
      const s = editor.selected; if (s && s.type === 'image' && !s.placeholder && assets.get(s.assetId)) return s;
      const c = [...editor.doc.layers].reverse().find((l) => l.type === 'image' && l.visible && !l.placeholder && assets.get(l.assetId));
      if (c && select) editor.select(c.id); return c || null;
    },
    setTool(id) {
      const next = TOOL_MAP[id] || TOOL_MAP.select; if (tool === next && panelBody.firstChild) return;
      tool.exit?.(ctx); tool = next; tab = 'tool'; paintTabs();
      for (const [k, b] of railBtns) { const on = k === tool.id; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); }
      stage.canvas.style.cursor = tool.cursor || ''; tool.enter?.(ctx); ctx.refresh(); stage.request();
    },
    refresh() {
      panelTitle.textContent = tool.title || tool.label; const pc = tool.panel(ctx);
      panelBody.replaceChildren(...[h('div', { class: 'panel-title' }, icon(tool.icon, 20), h('h2', {}, tool.title || tool.label)), tool.help ? h('p', { class: 'panel-help' }, tool.help) : null, pc].filter(Boolean));
      paintBars();
    },
    hint(text, ms = 2600) { clearTimeout(hintTimer); hintEl.hidden = !text; hintEl.textContent = text || ''; if (text && ms) hintTimer = setTimeout(() => { hintEl.hidden = true; }, ms); },
    // Add photos: fills a selected empty photo spot first, otherwise adds new photo layers.
    async addPhotos(files) {
      const infos = files ? await app.importFiles(files) : await app.pickPhotos({ multiple: true }); if (!infos.length) return;
      const sel = editor.selected; let i = 0;
      if (sel && sel.type === 'image' && sel.placeholder) { editor.setPhoto(sel.id, infos[i++]); }
      for (; i < infos.length; i++) editor.addPhoto(infos[i]);
    },
    async pickPhotoFor(layerId) { const infos = await app.pickPhotos(); if (infos[0]) { editor.setPhoto(layerId, infos[0]); editor.select(layerId); } },
  };
  layers.setCtx(ctx); stage.ctx = ctx; // tools reach the editor context from overlays and pointer handlers through the stage
  app.current = { stage, ctx }; // lets tests (and the console) reach the live editor

  // ---------------------------------------------------------------- bars that depend on state
  function paintBars() {
    undoBtn.disabled = !editor.history.canUndo; redoBtn.disabled = !editor.history.canRedo;
    undoBtn.title = editor.history.canUndo ? `Undo ${editor.history.undoLabel} (Ctrl+Z)` : 'Nothing to undo'; redoBtn.title = editor.history.canRedo ? `Redo ${editor.history.redoLabel} (Ctrl+Shift+Z)` : 'Nothing to redo';
    empty.hidden = editor.doc.layers.length > 0 || tool.id === 'collage';
    const l = editor.selected, canvasless = !l || previewOn || tool.hideSelection;
    ctxBar.hidden = canvasless;
    if (!canvasless) {
      const canSize = !l.locked && l.type !== 'frame';
      const quickEdit = l.type === 'image' && !l.placeholder
        ? iconButton('sliders', 'Edit photo (Adjust)', () => { ctx.setTool('adjust'); openSheet(); })
        : l.type === 'text'
          ? iconButton('text', 'Edit text', () => { ctx.focusText = true; ctx.setTool('text'); openSheet(); })
          : null;
      const cropBtn = l.type === 'image' && !l.placeholder
        ? iconButton('crop', 'Crop & rotate', () => { ctx.setTool('crop'); openSheet(); })
        : null;
      fill(ctxBar,
        canSize ? iconButton('zoomOut', 'Make smaller (−15%)', () => editor.scaleLayer(l.id, 0.85, { label: 'Make smaller', coalesce: 'scale' })) : null,
        canSize ? iconButton('fit', 'Fit to canvas', () => editor.fitLayerToCanvas(l.id, 'fit')) : null,
        canSize ? iconButton('zoomIn', 'Make larger (+15%)', () => editor.scaleLayer(l.id, 1 / 0.85, { label: 'Make larger', coalesce: 'scale' })) : null,
        quickEdit,
        cropBtn,
        iconButton('copy', 'Duplicate (Ctrl+D)', () => editor.duplicate()),
        iconButton('front', 'Bring forward (])', () => editor.move(l.id, 'up')),
        iconButton('layers', 'Send backward ([)', () => editor.move(l.id, 'down')),
        l.type !== 'frame' ? iconButton('flip', 'Flip horizontally', () => editor.flip(l.id, 'x')) : null,
        iconButton(l.locked ? 'lock' : 'unlock', l.locked ? 'Unlock' : 'Lock position', () => editor.toggle(l.id, 'locked'), { active: l.locked }),
        iconButton('trash', 'Delete (Del)', () => editor.remove(l.id)));
    }
    const target = editor.selected?.type === 'image' && !editor.selected.placeholder ? editor.selected : [...editor.doc.layers].reverse().find((x) => x.type === 'image' && !x.placeholder && assets.get(x.assetId));
    compare.hidden = !target || previewOn; compare.dataset.id = target?.id || '';
    splitBtn.hidden = !target || previewOn; splitBtn.dataset.id = target?.id || '';
    if (!target || previewOn) { if (stage.split) stage.setSplit(null); splitBtn.classList.remove('is-on'); splitBtn.setAttribute('aria-pressed', 'false'); }
    else if (stage.split && stage.split !== target.id) stage.setSplit(target.id);
  }
  const beginCompare = (e) => { e.preventDefault(); if (compare.dataset.id) stage.setOriginal(compare.dataset.id); }, endCompare = () => stage.setOriginal(null);
  compare.addEventListener('pointerdown', beginCompare); compare.addEventListener('pointerup', endCompare); compare.addEventListener('pointerleave', endCompare); compare.addEventListener('pointercancel', endCompare);
  compare.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') beginCompare(e); }); compare.addEventListener('keyup', endCompare);
  splitBtn.addEventListener('click', () => {
    const id = splitBtn.dataset.id, on = !stage.split && !!id;
    stage.setSplit(on ? id : null);
    splitBtn.classList.toggle('is-on', on);
    splitBtn.setAttribute('aria-pressed', String(on));
    if (on) ctx.hint('Drag the center divider left or right to compare before and after');
  });

  let savedTimer = 0;
  const paintSave = (txt) => { saveState.textContent = txt; };
  offs.push(editor.on('history', paintBars), editor.on('select', () => { paintBars(); if (tool.selectionAware !== false) ctx.refresh(); if (tab === 'layers') layers.refresh(); }));
  offs.push(editor.on('restore', () => { ctx.refresh(); title.value = editor.doc.name; }), editor.on('load', () => { title.value = editor.doc.name; ctx.refresh(); }));
  offs.push(editor.on('change', (info) => { paintSave(app.store.persistent ? 'Unsaved changes…' : 'Not saved (storage off)'); if (info?.structural) { paintBars(); if (tab === 'layers') layers.refresh(); tool.onChange?.(ctx); } clearTimeout(savedTimer); }));
  offs.push(editor.on('saved', () => { paintSave('Saved'); clearTimeout(savedTimer); savedTimer = setTimeout(() => paintSave(''), 4000); }));

  // ---------------------------------------------------------------- more menu
  function openMore() {
    const item = (ic, label, fn, danger = false) => h('button', { type: 'button', class: `btn ${danger ? 'btn-danger' : 'btn-ghost'} btn-block`, style: { justifyContent: 'flex-start' }, onClick: async () => { d.close('x'); await fn(); } }, icon(ic, 18), h('span', {}, label));
    const d = openDialog({ title: 'More', size: 'sm', body: h('div', { class: 'stack' },
      item('save', 'Save now', () => saveBtn.click()),
      item('resize', 'Canvas size…', () => ctx.setTool('resize')),
      item('download', 'Download project file (.pbloom)', async () => { try { await editor.save({ force: true }); downloadBlob(await exportProject(app.store, assets, editor.doc), editor.doc.name.replace(/[^\w.-]+/g, '-') + '.pbloom'); } catch (e) { toast('Could not export the project: ' + e.message, { type: 'error' }); } }),
      item('copy', 'Duplicate this project', async () => { await editor.save({ force: true }); const nid = await app.store.duplicateProject(editor.doc.id); if (nid && (await app.openProject(nid))) { app.go('#/editor/' + nid); } }),
      item('trash', 'Delete this project…', async () => { if (await confirmDialog({ title: 'Delete this project?', message: 'The design and the photos stored only for it are removed from this browser. This cannot be undone.', confirmLabel: 'Delete', danger: true })) { await app.store.deleteProject(editor.doc.id); toast('Project deleted.'); app.go('#/projects'); } }, true)) });
  }

  paintBars(); ctx.setTool(app.pendingTool && TOOL_MAP[app.pendingTool] ? app.pendingTool : 'select'); app.pendingTool = null;
  if (MOBILE()) panel.classList.toggle('is-collapsed', tool.id === 'select'); // on a phone the sheet starts closed, unless we arrived straight into a tool
  stage.resize(); paintTabs();
  const onResize = () => stage.resize(); window.addEventListener('resize', onResize);

  return async () => {
    if (destroyed) return; destroyed = true; window.removeEventListener('resize', onResize); offs.forEach((f) => f()); tool.exit?.(ctx); stage.destroy(); if (app.current?.stage === stage) app.current = null; clearTimeout(hintTimer);
    try { await editor.save(); } catch { /* autosave already reported */ }
  };
}
