// Template browser: search, category and shape filters, live-rendered previews, and "use this template" (optionally with your own photos).
import { h, icon, button, openDialog, emptyState, toast } from '../ui/dom.js';
import { TEMPLATES, TEMPLATE_CATEGORIES, TEMPLATE_MAP, buildTemplate } from '../data/templates.js';
import { SIZE_MAP } from '../core/doc.js';
import { fillSlot } from '../data/template-kit.js';
import { pickFiles } from '../ui/dom.js';

export const TITLE = 'Templates';
const docs = new Map(); // template id -> Promise<doc> (built once per page load)
const getDoc = (app, t) => { if (!docs.has(t.id)) docs.set(t.id, buildTemplate(t, app.renderer)); return docs.get(t.id); };

// Draw a template into a canvas. Photo spots show as "Add photo" so it is clear where pictures go.
export async function drawPreview(app, t, canvas, width = 360) {
  const doc = await getDoc(app, t), k = width / doc.width;
  canvas.width = width; canvas.height = Math.max(1, Math.round(doc.height * k)); const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); app.renderer.renderDoc(g, doc, { scale: k, quality: 'draft' });
}
const sizeLabel = (t) => { const s = SIZE_MAP[t.size]; return s ? s.label : t.size; };
const shape = (t) => { const s = SIZE_MAP[t.size]; const r = s.w / s.h; return r > 1.15 ? 'Landscape' : r < 0.6 ? 'Story' : r < 0.95 ? 'Portrait' : 'Square'; };

export function templateCard(app, t, onPick) {
  const canvas = h('canvas', { class: 'tpl-canvas', role: 'img', 'aria-label': `${t.name} preview` });
  const card = h('button', { type: 'button', class: 'tcard', onClick: () => onPick(t) }, h('div', { class: 'thumb' }, canvas), h('div', { class: 'meta' }, h('strong', {}, t.name), h('span', {}, `${t.cat} · ${sizeLabel(t)}`)));
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); drawPreview(app, t, canvas).catch(() => {}); } }, { rootMargin: '200px' });
  io.observe(card); card.__io = io; return card;
}

// Turn a template into an open design. `files` (optional) are put into its photo spots in order.
export async function useTemplate(app, t, { infos = [], tool = null } = {}) {
  const doc = JSON.parse(JSON.stringify(await getDoc(app, t))); doc.id = 'p' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); doc.createdAt = doc.updatedAt = Date.now();
  const spots = doc.layers.filter((l) => l.type === 'image' && l.placeholder).sort((a, b) => (a.slot === 'main' ? -1 : b.slot === 'main' ? 1 : String(a.slot).localeCompare(String(b.slot), undefined, { numeric: true })));
  infos.forEach((info, i) => { if (spots[i]) fillSlot(spots[i], info); });
  await app.openDoc(doc, { tool });
}

export async function previewTemplate(app, t) {
  const canvas = h('canvas', { class: 'tpl-big', role: 'img', 'aria-label': `${t.name} preview` }); drawPreview(app, t, canvas, 620);
  const spots = TEMPLATE_MAP[t.id] && (await getDoc(app, t)).layers.filter((l) => l.type === 'image' && l.placeholder);
  const multi = spots.length > 1, close = () => d.close('x');
  const actions = [h('button', { type: 'button', class: 'btn btn-primary', onClick: () => { close(); useTemplate(app, t).catch((e) => toast(e.message, { type: 'error' })); } }, icon('check', 18), h('span', {}, 'Use this template'))];
  if (spots.length) actions.push(h('button', { type: 'button', class: 'btn btn-ghost', onClick: async () => { const files = await pickFiles({ accept: 'image/*', multiple: multi }); if (!files.length) return; const infos = await app.importFiles(files.slice(0, spots.length)); if (!infos.length) return; close(); await useTemplate(app, t, { infos }); } }, icon('image', 18), h('span', {}, multi ? `Use with my photos (up to ${spots.length})` : 'Use with my photo')));
  if (t.cat === 'Birthday') actions.push(h('a', { class: 'btn btn-ghost', href: '#/birthday?template=' + t.id, onClick: () => close() }, icon('gift', 18), h('span', {}, 'Write the message first')));
  const body = h('div', { class: 'tpl-preview' }, h('div', { class: 'tpl-stage' }, canvas), h('div', { class: 'stack' }, h('p', { class: 'field-hint' }, `${t.cat} · ${sizeLabel(t)}${SIZE_MAP[t.size].physical ? ` · prints at ${SIZE_MAP[t.size].physical.w}×${SIZE_MAP[t.size].physical.h} in` : ''}`), h('p', {}, spots.length ? `Has ${spots.length} photo spot${spots.length > 1 ? 's' : ''} you can fill now or later. Every word, colour and decoration is editable.` : 'Every word, colour and decoration is editable.'), ...actions));
  const d = openDialog({ title: t.name, size: 'lg', body }); return d;
}

export async function mount(host, app, { query }) {
  let cat = TEMPLATE_CATEGORIES.includes(query.cat) ? query.cat : 'All', q = (query.q || '').toLowerCase(), form = 'All';
  const search = h('input', { class: 'input', type: 'search', value: query.q || '', placeholder: 'Search by name, style or occasion', 'aria-label': 'Search templates' });
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Category' });
  const forms = h('select', { class: 'input', 'aria-label': 'Shape', style: { width: 'auto' }, onChange: () => { form = forms.value; paint(); } }, ['All', 'Square', 'Portrait', 'Landscape', 'Story'].map((f) => h('option', { value: f }, f === 'All' ? 'Any shape' : f)));
  const grid = h('div', { class: 'card-grid' }), count = h('p', { class: 'field-hint' }); const observers = [];
  const paintChips = () => chips.replaceChildren(...['All', ...TEMPLATE_CATEGORIES].map((c) => h('button', { type: 'button', class: `chip ${c === cat ? 'is-on' : ''}`, 'aria-pressed': String(c === cat), onClick: () => { cat = c; paintChips(); paint(); } }, c)));
  function paint() {
    observers.splice(0).forEach((c) => c.__io?.disconnect());
    const list = TEMPLATES.filter((t) => (cat === 'All' || t.cat === cat) && (form === 'All' || shape(t) === form) && (!q || [t.name, t.cat, ...t.tags].join(' ').toLowerCase().includes(q)));
    count.textContent = `${list.length} template${list.length === 1 ? '' : 's'}`;
    grid.replaceChildren(...(list.length ? list.map((t) => { const c = templateCard(app, t, (x) => previewTemplate(app, x)); observers.push(c); return c; }) : [emptyState({ icon: 'search', title: 'No templates match', text: 'Try another word or choose All.', action: button({ label: 'Clear filters', onClick: () => { q = ''; cat = 'All'; form = 'All'; search.value = ''; forms.value = 'All'; paintChips(); paint(); } }) })]));
  }
  search.addEventListener('input', () => { q = search.value.trim().toLowerCase(); paint(); });
  host.append(h('div', { class: 'section-head', style: { marginTop: 0 } }, h('h1', {}, 'Templates')),
    h('p', { class: 'field-hint', style: { marginBottom: '12px' } }, 'All designs are original to this app. Pick one, add your photos and words, and make it yours.'),
    h('div', { class: 'row', style: { marginBottom: '12px' } }, h('div', { class: 'search grow' }, icon('search', 18), search), forms), chips, h('div', { style: { margin: '12px 0' } }, count), grid);
  paintChips(); paint();
  return () => observers.forEach((c) => c.__io?.disconnect());
}

export async function renderFeatured(app, host) {
  const ids = ['bday-confetti', 'thanks-floral', 'wed-save', 'bday-gold', 'invite-party', 'social-quote'];
  for (const id of ids) { const t = TEMPLATE_MAP[id]; if (t) host.append(templateCard(app, t, (x) => previewTemplate(app, x))); }
}
