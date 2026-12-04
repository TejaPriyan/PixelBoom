// My Projects: reopen, rename, duplicate, download (.pbloom) and delete designs saved in this browser.
import { h, icon, button, openDialog, confirmDialog, promptDialog, emptyState, toast, timeAgo, pickFiles, downloadBlob } from '../ui/dom.js';
import { exportProject, importProject } from '../core/projectio.js';
import { openNewDesign } from '../ui/newdesign.js';
import { newDoc, docAssetIds } from '../core/doc.js';
import { formatBytes } from '../core/export.js';

export const TITLE = 'My projects';

export async function mount(host, app) {
  const urls = [], grid = h('div', { class: 'card-grid' }), usage = h('p', { class: 'field-hint' }), { store, editor, assets } = app;
  const open = async (id) => { if (await app.openProject(id)) app.go('#/editor/' + id); };

  async function menu(p) {
    const item = (ic, label, fn, danger) => h('button', { type: 'button', class: `btn ${danger ? 'btn-danger' : 'btn-ghost'} btn-block`, style: { justifyContent: 'flex-start' }, onClick: async () => { d.close('x'); try { await fn(); } catch (e) { toast(e.message || 'Something went wrong.', { type: 'error' }); } } }, icon(ic, 18), h('span', {}, label));
    const d = openDialog({ title: p.name, size: 'sm', body: h('div', { class: 'stack' },
      item('folder', 'Open', () => open(p.id)),
      item('text', 'Rename', async () => { const name = await promptDialog({ title: 'Rename project', label: 'Name', value: p.name }); if (!name) return; if (editor.doc.id === p.id) editor.rename(name); await store.renameProject(p.id, name); await paint(); }),
      item('copy', 'Duplicate', async () => { if (editor.doc.id === p.id && editor.dirty) await editor.save(); await store.duplicateProject(p.id); toast('Duplicated.', { type: 'success' }); await paint(); }),
      item('download', 'Download project file (.pbloom)', async () => { const rec = await store.getProject(p.id); await assets.ensure([...docAssetIds(rec.doc)]); downloadBlob(await exportProject(store, assets, rec.doc), p.name.replace(/[^\w.-]+/g, '-') + '.pbloom'); }),
      item('trash', 'Delete…', async () => {
        if (!(await confirmDialog({ title: `Delete “${p.name}”?`, message: 'The design, and any photos used only by it, are removed from this browser. This cannot be undone.', confirmLabel: 'Delete', danger: true }))) return;
        await store.deleteProject(p.id); if (editor.doc.id === p.id) editor.load(newDoc()); toast('Project deleted.'); await paint();
      }, true)) });
  }

  async function paint() {
    urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
    const list = await store.listProjects(); grid.replaceChildren();
    if (!list.length) grid.append(emptyState({ icon: 'folder', title: 'No projects yet', text: 'Designs you make are saved here automatically, in this browser.', action: h('div', { class: 'row', style: { justifyContent: 'center' } }, button({ label: 'Start with a photo', icon: 'image', variant: 'primary', onClick: () => app.startWithPhoto() }), button({ label: 'Browse templates', icon: 'layout', onClick: () => app.go('#/templates') })) }));
    for (const p of list) {
      const url = p.thumb ? URL.createObjectURL(p.thumb) : null; if (url) urls.push(url);
      grid.append(h('div', { class: 'tcard proj' },
        h('button', { type: 'button', class: 'tcard', style: { width: '100%' }, onClick: () => open(p.id), 'aria-label': `Open ${p.name}` }, h('div', { class: 'thumb' }, url ? h('img', { src: url, alt: '', loading: 'lazy' }) : icon('image', 34)), h('div', { class: 'meta' }, h('strong', {}, p.name), h('span', {}, `${timeAgo(p.updatedAt)} · ${p.width}×${p.height} · ${p.layers} layer${p.layers === 1 ? '' : 's'}`))),
        h('button', { type: 'button', class: 'icon-btn menu', title: `Options for ${p.name}`, 'aria-label': `Options for ${p.name}`, onClick: () => menu(p) }, icon('more', 20))));
    }
    try { const u = await store.usage(); usage.textContent = `${u.projects} project${u.projects === 1 ? '' : 's'} · ${formatBytes(u.assetBytes)} of photos stored in this browser${u.quota ? ` (browser allows about ${formatBytes(u.quota)})` : ''}`; } catch { usage.textContent = ''; }
  }

  const importBtn = button({ label: 'Import project file', icon: 'upload', onClick: async () => {
    const files = await pickFiles({ accept: '.pbloom,.zip,application/zip' }); if (!files[0]) return;
    try { const r = await importProject(files[0], store); toast(`Imported “${r.name}”${r.photos < r.expected ? ` (${r.expected - r.photos} photo(s) were missing from the file)` : ''}.`, { type: r.photos < r.expected ? 'error' : 'success' }); if (await app.openProject(r.id)) { await editor.save({ force: true }); } await paint(); }
    catch (e) { toast('Could not import: ' + e.message, { type: 'error', timeout: 8000 }); }
  } });
  host.append(h('div', { class: 'section-head', style: { marginTop: 0 } }, h('h1', {}, 'My projects'), h('div', { class: 'row' }, importBtn, button({ label: 'New design', icon: 'plus', variant: 'primary', onClick: () => openNewDesign(app) }))),
    h('div', { class: 'banner' }, icon('shield', 22), h('div', { class: 'grow' }, store.persistent ? 'You are using PixelBloom as a guest: projects and photos are saved only in this browser on this device, and nothing is uploaded. Download project files to back them up or move them to another device.' : 'This browser is not allowing local storage (private mode?), so projects cannot be kept. Download project files before you leave.')),
    grid, usage);
  await paint();
  return () => urls.forEach((u) => URL.revokeObjectURL(u));
}
