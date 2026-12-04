// App chrome shared by the non-editor screens: top bar, navigation, theme switch, mobile tab bar.
import { h, icon } from './dom.js';
import { BRAND } from '../config.js';

export const NAV = [
  { hash: '#/', key: '', label: 'Home', icon: 'home' },
  { hash: '#/templates', key: 'templates', label: 'Templates', icon: 'layout' },
  { hash: '#/birthday', key: 'birthday', label: 'Birthday cards', short: 'Birthday', icon: 'gift' },
  { hash: '#/projects', key: 'projects', label: 'My projects', short: 'Projects', icon: 'folder' },
  { hash: '#/batch', key: 'batch', label: 'Batch edit', icon: 'stack', desktopOnly: true },
  { hash: '#/privacy', key: 'privacy', label: 'Privacy & data', short: 'Privacy', icon: 'shield' },
];

// The mark is drawn with the brand colours so renaming/recolouring in config.js updates it everywhere.
export function logo(size = 30) {
  const w = document.createElement('span'); w.className = 'ico-wrap';
  const petal = (a, c) => `<rect x="-7" y="-25" width="14" height="22" rx="7" fill="${c}" transform="rotate(${a})"/>`;
  w.innerHTML = `<svg width="${size}" height="${size}" viewBox="-32 -32 64 64" aria-hidden="true">${petal(0, 'var(--c-primary)')}${petal(72, 'var(--c-accent)')}${petal(144, 'var(--c-primary)')}${petal(216, 'var(--c-accent)')}${petal(288, 'var(--c-primary)')}<circle r="8" fill="var(--c-sun)"/></svg>`;
  return w;
}

const THEMES = [{ id: 'auto', label: 'Match device', icon: 'sun' }, { id: 'light', label: 'Light', icon: 'sun' }, { id: 'dark', label: 'Dark', icon: 'moon' }];
export async function initTheme(store) {
  let t = 'auto'; try { t = (await store.getSetting('theme', 'auto')) || 'auto'; } catch { /* default */ }
  document.documentElement.dataset.theme = THEMES.some((x) => x.id === t) ? t : 'auto';
}
export function themeButton(store) {
  const cur = () => document.documentElement.dataset.theme || 'auto';
  const btn = h('button', { type: 'button', class: 'icon-btn', onClick: async () => { const next = THEMES[(THEMES.findIndex((x) => x.id === cur()) + 1) % THEMES.length].id; document.documentElement.dataset.theme = next; try { await store.setSetting('theme', next); } catch { /* not persisted */ } paint(); } });
  const paint = () => { const t = THEMES.find((x) => x.id === cur()); btn.title = `Theme: ${t.label} (click to change)`; btn.setAttribute('aria-label', btn.title); btn.replaceChildren(icon(t.id === 'dark' ? 'moon' : 'sun', 20)); };
  paint(); return btn;
}

export function buildShell(app, { onNewDesign }) {
  const links = NAV.map((n) => h('a', { href: n.hash, dataset: { key: n.key } }, n.label));
  const top = h('header', { class: 'topbar' },
    h('a', { class: 'brand', href: '#/', 'aria-label': `${BRAND.name} home` }, logo(30), h('span', {}, BRAND.name)),
    h('nav', { class: 'nav', 'aria-label': 'Main' }, links),
    h('div', { class: 'spacer' }),
    themeButton(app.store),
    h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: onNewDesign }, icon('plus', 16), h('span', { class: 'btn-label' }, 'New design')));
  const mobile = h('nav', { class: 'mobile-nav', 'aria-label': 'Main' }, NAV.filter((n) => !n.desktopOnly).map((n) => h('a', { href: n.hash, dataset: { key: n.key } }, icon(n.icon, 22), h('span', {}, n.short || n.label))));
  const main = h('main', { class: 'page', id: 'main', tabindex: -1 });
  const setActive = (key) => { for (const a of [...links, ...mobile.children]) { if (a.dataset.key === key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); } };
  return { top, main, mobile, setActive };
}
