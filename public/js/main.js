// Entry point: brand, storage, hash router. Screens are loaded on demand and cleaned up when you leave them.
import { applyBrand, BRAND } from './config.js';
import { createApp } from './app.js';
import { h, clear, toast, emptyState, button } from './ui/dom.js';
import { buildShell, initTheme } from './ui/shell.js';
import { openNewDesign } from './ui/newdesign.js';

const SCREENS = {
  '': () => import('./screens/home.js'),
  templates: () => import('./screens/templates.js'),
  birthday: () => import('./screens/birthday.js'),
  projects: () => import('./screens/projects.js'),
  batch: () => import('./screens/batch.js'),
  privacy: () => import('./screens/privacy.js'),
  editor: () => import('./screens/editor.js'),
};

const ROUTE_META = {
  '': { title: BRAND.name, desc: 'Free offline browser photo editor, 11-engine inbuilt on-device AI studio, collage builder, and interactive HTML greeting-card creator with zero API keys.' },
  templates: { title: `Templates · ${BRAND.name}`, desc: 'Browse customizable collage, poster, social, and birthday greeting-card templates in PixelBloom Studio.' },
  birthday: { title: `Birthday Studio · ${BRAND.name}`, desc: 'Compose personalised multilingual greeting cards in 7 languages with offline Living Envelope HTML export.' },
  projects: { title: `Projects · ${BRAND.name}`, desc: 'Open, rename, duplicate, import, or export your saved browser-local PixelBloom Studio designs.' },
  batch: { title: `Batch Edit · ${BRAND.name}`, desc: 'Apply filters, auto-enhance, resize presets, and clean EXIF-free exports across multiple photos offline.' },
  privacy: { title: `Privacy & Inbuilt AI · ${BRAND.name}`, desc: 'Inspect PixelBloom Studio local storage, zero-upload guarantees, and ready status across all 11 inbuilt AI engines.' },
};

function syncPageMeta(key) {
  const m = ROUTE_META[key] || ROUTE_META[''];
  document.title = m.title;
  document.querySelector('meta[name="description"]')?.setAttribute('content', m.desc);
  document.querySelector('meta[property="og:title"]')?.setAttribute('content', m.title);
  document.querySelector('meta[property="og:description"]')?.setAttribute('content', m.desc);
}

async function boot() {
  applyBrand();
  const root = document.getElementById('app');
  let app;
  try { app = await createApp(); }
  catch (e) { console.error(e); clear(root); root.append(h('main', { class: 'page' }, emptyState({ icon: 'alert', title: 'The app could not start', text: String(e?.message || e) }))); return; }
  window.__pb = app; // handy for debugging in the console
  await initTheme(app.store);

  const shell = buildShell(app, { onNewDesign: () => openNewDesign(app) });
  clear(root);
  root.append(shell.top, shell.main, shell.mobile);
  let cleanup = null, token = 0;

  async function route() {
    const my = ++token, hash = location.hash.replace(/^#\/?/, ''), [path, query = ''] = hash.split('?'), [name, ...rest] = path.split('/');
    const key = name in SCREENS ? name : '';
    if (cleanup) { try { await cleanup(); } catch (e) { console.error(e); } cleanup = null; }
    if (my !== token) return;
    clear(shell.main); root.classList.toggle('is-editor', key === 'editor'); shell.setActive(key);
    shell.main.append(h('div', { class: 'boot' }, 'Loading…'));
    try {
      const mod = await SCREENS[key]();
      if (my !== token) return;
      clear(shell.main);
      const out = await mod.mount(shell.main, app, { id: rest[0] ? decodeURIComponent(rest[0]) : null, query: Object.fromEntries(new URLSearchParams(query)) });
      if (my !== token) { await out?.(); return; }
      cleanup = out || null;
      if (key !== 'editor') { window.scrollTo(0, 0); syncPageMeta(key); }
    } catch (e) {
      console.error(e); clear(shell.main);
      shell.main.append(emptyState({ icon: 'alert', title: 'Something went wrong', text: String(e?.message || e), action: button({ label: 'Back to home', variant: 'primary', onClick: () => { location.hash = '#/'; } }) }));
    }
  }
  window.addEventListener('hashchange', route);
  // Save whatever is open when the tab is hidden or closed, so edits are not lost.
  const flush = () => { if (app.editor.dirty) app.editor.save().catch(() => {}); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  window.addEventListener('pagehide', flush);
  window.addEventListener('unhandledrejection', (e) => { console.error(e.reason); toast('Something went wrong. Your work is safe: try that again.', { type: 'error' }); });
  if (!app.store.persistent) toast('This browser is not allowing local storage (private mode?). Projects will be lost when you close the tab, so export them before leaving.', { type: 'error', timeout: 12000 });
  await route();
}
boot();
