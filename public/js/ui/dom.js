// Tiny DOM toolkit: element builder, toasts, dialogs and the form controls used across the app. No innerHTML with user data.
import { iconSvg } from './icons.js';
import { BRAND } from '../config.js';

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v; else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v); else if (k === 'value') el.value = v; else if (v === true) el.setAttribute(k, ''); else el.setAttribute(k, v);
  }
  const add = (c) => { if (c == null || c === false) return; if (Array.isArray(c)) c.forEach(add); else el.append(c instanceof Node ? c : document.createTextNode(String(c))); };
  kids.forEach(add); return el;
}
export const icon = (name, size) => { const t = document.createElement('span'); t.className = 'ico-wrap'; t.innerHTML = iconSvg(name, size); return t; };
export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
// replaceChildren/append turn null into the text "null": this skips empty values instead.
export const fill = (el, ...kids) => { el.replaceChildren(...kids.flat(Infinity).filter((c) => c != null && c !== false)); return el; };
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
let uidN = 0; export const domId = (p = 'f') => `${p}-${++uidN}`;

// ---------------------------------------------------------------- toasts
export function toast(message, { type = 'info', timeout = 4200, action } = {}) {
  let host = $('#toasts'); if (!host) { host = h('div', { id: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(host); }
  const t = h('div', { class: `toast toast-${type}` }, icon(type === 'error' ? 'alert' : type === 'success' ? 'check' : 'info', 18), h('span', {}, message));
  if (action) t.append(h('button', { class: 'toast-action', onClick: () => { action.onClick(); t.remove(); } }, action.label));
  const close = h('button', { class: 'toast-x', 'aria-label': 'Dismiss', onClick: () => t.remove() }, icon('x', 14)); t.append(close);
  host.append(t); if (timeout) setTimeout(() => t.remove(), timeout); return t;
}

// ---------------------------------------------------------------- dialogs (native <dialog>: focus trap, Esc and inert background for free)
export function openDialog({ title, body, actions = [], size = 'md', onClose, dismissible = true, labelledBy } = {}) {
  const dlg = h('dialog', { class: `dlg dlg-${size}`, 'aria-labelledby': labelledBy || 'dlg-title' });
  const head = h('div', { class: 'dlg-head' }, h('h2', { id: 'dlg-title' }, title || ''), dismissible ? h('button', { class: 'icon-btn', 'aria-label': 'Close', onClick: () => dlg.close('dismiss') }, icon('x')) : null);
  const foot = actions.length ? h('div', { class: 'dlg-foot' }) : null;
  const done = new Promise((resolve) => {
    dlg.addEventListener('close', () => { dlg.remove(); onClose?.(dlg.returnValue); resolve(dlg.returnValue); });
    actions.forEach((a) => foot.append(button({ label: a.label, variant: a.primary ? 'primary' : a.danger ? 'danger' : 'ghost', icon: a.icon, disabled: a.disabled, onClick: async (e) => { if (a.onClick) { const r = await a.onClick(e, dlg); if (r === false) return; } dlg.close(a.value ?? a.label); } })));
  });
  dlg.append(...[head, h('div', { class: 'dlg-body' }, body), foot].filter(Boolean));
  if (!dismissible) dlg.addEventListener('cancel', (e) => e.preventDefault());
  dlg.addEventListener('click', (e) => { if (dismissible && e.target === dlg) dlg.close('dismiss'); });
  document.body.append(dlg); dlg.showModal(); return { dialog: dlg, closed: done, close: (v) => dlg.close(v) };
}
export async function confirmDialog({ title, message, confirmLabel = 'OK', cancelLabel = 'Cancel', danger = false }) {
  const d = openDialog({ title, size: 'sm', body: h('p', {}, message), actions: [{ label: cancelLabel, value: 'cancel' }, { label: confirmLabel, value: 'ok', primary: !danger, danger }] });
  return (await d.closed) === 'ok';
}
export async function promptDialog({ title, label, value = '', confirmLabel = 'Save', maxLength = 80 }) {
  const input = h('input', { type: 'text', class: 'input', value, maxlength: maxLength, 'aria-label': label });
  const d = openDialog({ title, size: 'sm', body: h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input), actions: [{ label: 'Cancel', value: 'cancel' }, { label: confirmLabel, value: 'ok', primary: true }] });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') d.close('ok'); }); setTimeout(() => { input.focus(); input.select(); }, 30);
  return (await d.closed) === 'ok' ? input.value.trim() : null;
}

// ---------------------------------------------------------------- controls
export function button({ label, icon: ic, variant = 'ghost', onClick, title, disabled = false, badge, type = 'button', cls = '', ariaLabel } = {}) {
  const b = h('button', { type, class: `btn btn-${variant} ${cls}`.trim(), title, disabled, 'aria-label': ariaLabel || (label ? undefined : title), onClick }, ic ? icon(ic, 18) : null, label ? h('span', {}, label) : null, badge ? h('span', { class: 'badge' }, badge) : null);
  return b;
}
export const iconButton = (ic, title, onClick, { active = false, disabled = false, cls = '' } = {}) => h('button', { type: 'button', class: `icon-btn ${active ? 'is-active' : ''} ${cls}`.trim(), title, 'aria-label': title, 'aria-pressed': active ? 'true' : undefined, disabled, onClick }, icon(ic, 20));

export function field(label, control, hint) { const id = domId('fld'); const lab = h('label', { class: 'field-label', for: id }, label); if (control.id !== undefined && !control.id) control.id = id; return h('div', { class: 'field' }, lab, control, hint ? h('div', { class: 'field-hint' }, hint) : null); }
export function section(title, ...kids) { return h('section', { class: 'panel-sec' }, title ? h('h3', { class: 'panel-sec-title' }, title) : null, ...kids); }
export function notice(text, type = 'info') { return h('div', { class: `notice notice-${type}`, role: type === 'error' ? 'alert' : undefined }, icon(type === 'warn' || type === 'error' ? 'alert' : 'info', 18), h('div', {}, text)); }
export function badge(text, kind = '') { return h('span', { class: `pill ${kind}` }, text); }

// Range slider with live value read-out. onInput fires while dragging; onChange once on release.
export function slider({ label, value = 0, min = 0, max = 100, step = 1, unit = '', onInput, onChange, defaultValue, format, ariaLabel } = {}) {
  const id = domId('rng'), out = h('output', { class: 'rng-val', for: id }), input = h('input', { id, type: 'range', min, max, step, value, 'aria-label': ariaLabel || label });
  const show = (v) => { out.textContent = (format ? format(Number(v)) : v) + unit; input.style.setProperty('--pct', `${((v - min) / (max - min)) * 100}%`); };
  show(value);
  input.addEventListener('input', () => { show(input.value); onInput?.(Number(input.value)); });
  input.addEventListener('change', () => onChange?.(Number(input.value)));
  const reset = defaultValue !== undefined ? h('button', { type: 'button', class: 'rng-reset', title: 'Reset', 'aria-label': `Reset ${label}`, onClick: () => { input.value = defaultValue; show(defaultValue); onInput?.(defaultValue); onChange?.(defaultValue); } }, icon('rotate', 14)) : null;
  const el = h('div', { class: 'rng' }, h('div', { class: 'rng-head' }, h('label', { for: id }, label), h('span', { class: 'rng-right' }, out, reset)), input);
  el.set = (v) => { input.value = v; show(v); }; el.input = input; return el;
}
export function toggle({ label, checked = false, onChange, hint } = {}) {
  const id = domId('tg'), input = h('input', { id, type: 'checkbox', role: 'switch', checked, onChange: () => onChange?.(input.checked) });
  const el = h('label', { class: 'toggle', for: id }, input, h('span', { class: 'toggle-track', 'aria-hidden': 'true' }), h('span', { class: 'toggle-text' }, label, hint ? h('small', {}, hint) : null)); el.input = input; return el;
}
export function segmented({ options, value, onChange, label, cls = '' }) {
  const wrap = h('div', { class: `seg ${cls}`.trim(), role: 'group', 'aria-label': label }), btns = [];
  const set = (v) => btns.forEach((b) => { const on = b.dataset.v === String(v); b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); });
  for (const o of options) { const b = h('button', { type: 'button', class: 'seg-btn', dataset: { v: o.value }, title: o.title || o.label, 'aria-label': o.title || o.label, onClick: () => { set(o.value); onChange?.(o.value); } }, o.icon ? icon(o.icon, 18) : null, o.label ? h('span', {}, o.label) : null); btns.push(b); wrap.append(b); }
  set(value); wrap.set = set; return wrap;
}
export function selectField({ label, options, value, onChange }) {
  const sel = h('select', { class: 'input', 'aria-label': label, onChange: () => onChange?.(sel.value) }, options.map((o) => h('option', { value: o.value, selected: String(o.value) === String(value) }, o.label)));
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), sel);
}
export function colorField({ label, value = '#000000', onInput, onChange, swatches = BRAND.swatches, allowNone = false }) {
  const id = domId('clr'), hex = (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : '#000000');
  const input = h('input', { id, type: 'color', class: 'clr', value: hex(value), 'aria-label': label });
  const row = h('div', { class: 'swatches', role: 'group', 'aria-label': `${label} presets` });
  const apply = (v, commit) => { input.value = hex(v); onInput?.(v); if (commit) onChange?.(v); };
  input.addEventListener('input', () => onInput?.(input.value)); input.addEventListener('change', () => onChange?.(input.value));
  const fill = (list) => { clear(row); list.slice(0, 14).forEach((c) => row.append(h('button', { type: 'button', class: 'swatch', style: { background: c }, title: c, 'aria-label': `${label} ${c}`, onClick: () => apply(c, true) }))); };
  fill(swatches); const el = h('div', { class: 'field clr-field' }, h('label', { class: 'field-label', for: id }, label), h('div', { class: 'clr-row' }, input, row)); el.setSwatches = fill; el.set = (v) => { input.value = hex(v); }; return el;
}

export function emptyState({ icon: ic = 'image', title, text, action }) { return h('div', { class: 'empty' }, h('div', { class: 'empty-ico' }, icon(ic, 34)), h('h3', {}, title), text ? h('p', {}, text) : null, action || null); }

// ---------------------------------------------------------------- files
export function pickFiles({ accept = 'image/*', multiple = false } = {}) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept, multiple, class: 'sr-only', tabindex: -1 }); document.body.append(input);
    let settled = false; const finish = (files) => { if (settled) return; settled = true; input.remove(); resolve(files); };
    input.addEventListener('change', () => finish([...input.files])); input.addEventListener('cancel', () => finish([]));
    input.click();
  });
}
export function enableDrop(el, onFiles, { accept = (f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif|heic)$/i.test(f.name) } = {}) {
  let depth = 0;
  el.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types?.includes('Files')) { depth++; el.classList.add('is-drop'); e.preventDefault(); } });
  el.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  el.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) el.classList.remove('is-drop'); });
  el.addEventListener('drop', (e) => { e.preventDefault(); depth = 0; el.classList.remove('is-drop'); const files = [...(e.dataTransfer?.files || [])].filter(accept); if (files.length) onFiles(files); else if (e.dataTransfer?.files?.length) toast('Drop an image file (JPEG, PNG, WebP, GIF, BMP or AVIF).', { type: 'error' }); });
}
export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob), a = h('a', { href: url, download: name, class: 'sr-only' }); document.body.append(a); a.click(); setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 15000);
}
export const debounce = (fn, ms = 200) => { let t; const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; d.cancel = () => clearTimeout(t); return d; };
export function timeAgo(ts) { const s = Math.max(1, Math.round((Date.now() - ts) / 1000)); if (s < 60) return 'just now'; const m = Math.round(s / 60); if (m < 60) return `${m} min ago`; const hr = Math.round(m / 60); if (hr < 24) return `${hr} h ago`; const d = Math.round(hr / 24); return d < 30 ? `${d} d ago` : new Date(ts).toLocaleDateString(); }
export function progressBar({ label = 'Working…', value = null } = {}) {
  const bar = h('div', { class: 'progress', role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('div', { class: 'progress-fill' })), text = h('div', { class: 'progress-text' }, label);
  const el = h('div', { class: 'progress-wrap' }, text, bar); el.set = (v, t) => { if (t) text.textContent = t; const f = bar.firstChild; if (v == null) { bar.classList.add('indeterminate'); bar.removeAttribute('aria-valuenow'); } else { bar.classList.remove('indeterminate'); f.style.width = `${Math.round(v * 100)}%`; bar.setAttribute('aria-valuenow', Math.round(v * 100)); } }; el.set(value); return el;
}
