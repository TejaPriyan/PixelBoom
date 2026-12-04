// Privacy & data: how photos and designs are handled, the full list of inbuilt AI tools, and controls for local browser storage.
import { h, icon, button, badge, confirmDialog, toast, fill } from '../ui/dom.js';
import { formatBytes } from '../core/export.js';
import { newDoc } from '../core/doc.js';
import { BRAND } from '../config.js';
import { FONTS } from '../data/fonts.js';
import { TEMPLATES } from '../data/templates.js';

export const TITLE = 'Privacy & data';

const HANDLING = [
  ['100% local processing.', 'Photos are opened, edited, processed by Inbuilt AI, and exported directly inside your browser. Nothing is ever uploaded to any cloud server.'],
  ['Zero API keys.', 'Every AI feature — subject cutout, object removal, magic replace, 2× super-resolution, outpainting, colorize, vintage restore, portrait retouch, scene backgrounds, die-cut stickers, and card wish writing — is built directly into the app with zero external APIs.'],
  ['Saving is local.', 'Projects and photos are stored in this browser (IndexedDB) so you can reopen them. Download a project file (.pbloom) from My projects to keep a portable backup.'],
  ['Location data is stripped.', 'Exported pictures and Living HTML cards are redrawn from pixels, so GPS coordinates and camera EXIF metadata are never included.'],
  ['No tracking.', 'Zero analytics, ads, cookies, external CDNs, or web font fetches. Everything loads from this local server.'],
];

const ON_DEVICE = [
  'WebGL2 GPU-accelerated color pipeline with tone curves, 8-channel HSL mixer, vibrance, dehaze, and live RGB histogram',
  'Inbuilt AI subject cutout, Guided Filter edge refinement, and automatic edge color-fringe decontamination',
  'Inbuilt AI multi-scale Pyramid PatchMatch object remover & prompt-driven Magic Replace',
  'Inbuilt AI 2× super-resolution upscaling (Lanczos-3 + Iterative Back-Projection) & skin-selective AI portrait retouch',
  'Inbuilt AI photo outpaint/expand, B&W photo colorizer, vintage scratch/dust restorer, procedural scene backgrounds & die-cut stickers',
  'Cross-browser on-device face finder, license-plate/text privacy scanner, smart subject framing & monocular depth bokeh',
  'Shareable Style Recipe DNA codes (PB1:...), reference photo OKLab color-grade transfer, and WCAG contrast badges',
  'Offline ISO QR code stamp generator, photo-filled typography, 4-shot Photo Booth strips, and 90s retro date stamp',
  `${TEMPLATES.length} original templates + Birthday Wish Studio with 7-language Inbuilt AI wish writer`,
  'Standard PNG/JPEG/WebP exports, Before/After split images, 300-DPI printable folded card sheets, and offline Living Envelope HTML cards',
];

const NOT_AVAILABLE = [
  'Accounts, cloud sync, and online share links (designs are never stored on a remote server)',
  'Real-time multi-user collaboration',
];

const LICENCE = { Poppins: 'poppins', Montserrat: 'montserrat', Lora: 'lora', 'Crimson Text': 'crimsontext', Anton: 'anton', 'Archivo Black': 'archivoblack', 'Comic Relief': 'comicrelief' };
const list = (items, ic = 'check') => h('ul', { class: `chk ${ic === 'check' ? '' : 'chk-off'}`.trim() }, items.map((t) => h('li', {}, icon(ic, 16), h('span', {}, t))));
const card = (title, ...kids) => h('section', { class: 'card-box stack' }, h('h2', { class: 'card-title' }, title), ...kids);

export async function mount(host, app) {
  const { store, api } = app;
  const usage = h('p', {}), keep = h('div', { class: 'row' }), tools = h('div', { class: 'status-list' });

  async function paintUsage() {
    let u = null; try { u = await store.usage(); } catch { /* storage unavailable */ }
    let persisted = null; try { persisted = await navigator.storage?.persisted?.(); } catch { /* not supported */ }
    fill(usage, !store.persistent ? 'This browser is not letting PixelBloom save anything (private mode?), so nothing is stored on this device. Projects last only until you close the tab.'
      : u ? `${u.projects} saved project${u.projects === 1 ? '' : 's'} and ${formatBytes(u.assetBytes)} of photos are stored in this browser${u.quota ? ` (it allows about ${formatBytes(u.quota)})` : ''}.` : 'Saved projects and photos are stored in this browser.');
    fill(keep,
      store.persistent && persisted === false && navigator.storage?.persist ? button({ label: 'Ask the browser to keep my data', icon: 'shield', cls: 'btn-sm', onClick: async () => { let ok = false; try { ok = await navigator.storage.persist(); } catch { /* refused */ } toast(ok ? 'The browser will try not to delete your saved projects.' : 'The browser did not agree. Download project files (.pbloom) to be safe.', { type: ok ? 'success' : 'info', timeout: 7000 }); await paintUsage(); } }) : null,
      persisted ? badge('Protected from automatic clean-up', 'ok') : null);
  }

  async function paintTools() {
    const caps = await api.capabilities();
    const entries = Object.entries(caps.tools || {});
    fill(tools, entries.map(([id, t]) => h('div', { class: 'status-row', dataset: { tool: id } },
      h('strong', {}, t.label || id),
      badge('Ready · Inbuilt AI', 'ok'),
      h('p', {}, `${t.desc || ''} Runs 100% locally in your browser with zero API keys.`))));
  }

  async function wipe() {
    if (!(await confirmDialog({ title: 'Delete everything stored in this browser?', message: 'All saved projects, uploaded photos, style recipes and settings on this device are removed for good. This cannot be undone. Download project files first if you want to keep any.', confirmLabel: 'Delete everything', danger: true }))) return;
    try { app.editor.load(newDoc()); await store.clearAll(); app.assets.prune(new Set()); document.documentElement.dataset.theme = 'auto'; themeSel.value = 'auto'; toast('Everything stored in this browser was deleted.', { type: 'success' }); }
    catch (e) { toast('Could not delete everything: ' + (e.message || e), { type: 'error' }); }
    await paintUsage();
  }

  const themeSel = h('select', { id: 'theme-sel', class: 'input', style: { width: 'auto' }, onChange: async () => { document.documentElement.dataset.theme = themeSel.value; try { await store.setSetting('theme', themeSel.value); } catch { /* not saved */ } } },
    [['auto', 'Match my device'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => h('option', { value: v, selected: (document.documentElement.dataset.theme || 'auto') === v }, l)));

  host.append(
    h('div', { class: 'section-head', style: { marginTop: 0 } }, h('h1', {}, 'Privacy & data')),
    h('p', { class: 'field-hint', style: { marginBottom: '16px' } }, `Plain answers about how ${BRAND.short} runs 100% locally without API keys or outside services.`),
    h('div', { class: 'stack page-narrow' },
      card('How your photos and designs are handled', h('ul', { class: 'chk' }, HANDLING.map(([b, t]) => h('li', {}, icon('shield', 16), h('span', {}, h('strong', {}, b + ' '), t))))),
      card('Your data in this browser', usage, keep,
        h('div', { class: 'row' }, button({ label: 'Delete everything…', icon: 'trash', variant: 'danger', cls: 'btn-sm', onClick: wipe })),
        h('p', { class: 'field-hint' }, 'To delete one project, use its menu in My projects. “Delete everything” removes all projects, photos, style recipes and settings from this device.'),
        h('div', { class: 'row' }, h('label', { class: 'field-label', for: 'theme-sel' }, 'Appearance'), themeSel)),
      card('Inbuilt AI engines (no API key needed)', h('p', { class: 'field-hint' }, 'Every AI capability below is built directly into PixelBloom Studio and runs locally on your device.'), tools),
      card('Everything included on your device', list(ON_DEVICE)),
      card('Not available', list(NOT_AVAILABLE, 'x')),
      card('Open-source fonts', h('p', { class: 'field-hint' }, 'All fonts are bundled with the app (SIL Open Font License) and never loaded from another site. Poppins includes Hindi (Devanagari) letters.'),
        h('ul', { class: 'chk' }, FONTS.map((f) => h('li', {}, icon('text', 16), h('span', {}, `${f.label} · ${f.style} · `, h('a', { href: `fonts/licenses/OFL-${LICENCE[f.id] || f.id.toLowerCase()}.txt`, target: '_blank', rel: 'noopener' }, 'licence'))))))));
  await Promise.all([paintUsage(), paintTools()]);
  return () => {};
}
