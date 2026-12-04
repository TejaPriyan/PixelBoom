// Layers tab: every item in the design, top to bottom. Click to select, eye = show/hide, lock = freeze, drag (or arrows) to reorder.
import { h, icon, iconButton } from '../ui/dom.js';
import { stickerSvg } from '../data/stickers.js';

export function layersPanel({ editor, assets, host }) {
  let ctx = null, dragId = null; const list = h('ul', { class: 'layers', role: 'list' });
  host.append(h('div', { class: 'panel-title' }, icon('layers', 20), h('h2', {}, 'Layers')), h('p', { class: 'panel-help' }, 'Top of the list is in front. Drag to reorder, or use the arrows on the selected layer.'), list);

  function thumb(l) {
    const box = h('span', { class: 'l-ico', 'aria-hidden': 'true' });
    if (l.type === 'image') {
      const a = assets.get(l.assetId);
      if (a && !l.placeholder) { const c = document.createElement('canvas'); c.width = c.height = 34; const g = c.getContext('2d'), k = Math.max(34 / a.width, 34 / a.height); g.drawImage(a.bitmap, (34 - a.width * k) / 2, (34 - a.height * k) / 2, a.width * k, a.height * k); c.style.cssText = 'width:100%;height:100%'; box.append(c); } else box.append(icon('image', 16));
    } else if (l.type === 'text') box.append(h('b', { style: { fontSize: '15px', color: l.color } }, 'T'));
    else if (l.type === 'shape') box.style.background = l.fill2 ? `linear-gradient(135deg, ${l.fill}, ${l.fill2})` : l.fill;
    else if (l.type === 'sticker') { if (l.emoji) box.append(h('span', { style: { fontSize: '17px' } }, l.emoji)); else box.append(h('img', { src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(stickerSvg(l.stickerId, l.colors).svg), alt: '', style: { width: '100%', height: '100%', objectFit: 'contain' } })); }
    else box.append(icon('frame', 16));
    return box;
  }

  function row(l, i, all) {
    const on = editor.selectedId === l.id;
    const li = h('li', { class: `layer ${on ? 'is-on' : ''} ${l.visible ? '' : 'is-hidden'}`, draggable: 'true', tabindex: 0, role: 'listitem', 'aria-current': on ? 'true' : undefined, dataset: { id: l.id } },
      thumb(l), h('span', { class: 'l-name' }, l.name || l.type),
      on && i > 0 ? iconButton('chevUp', 'Move forward', (e) => { e.stopPropagation(); editor.move(l.id, 'up'); }) : null,
      on && i < all.length - 1 ? iconButton('chevDown', 'Move backward', (e) => { e.stopPropagation(); editor.move(l.id, 'down'); }) : null,
      iconButton(l.visible ? 'eye' : 'eyeOff', l.visible ? 'Hide layer' : 'Show layer', (e) => { e.stopPropagation(); editor.toggle(l.id, 'visible'); }),
      iconButton(l.locked ? 'lock' : 'unlock', l.locked ? 'Unlock layer' : 'Lock layer', (e) => { e.stopPropagation(); editor.toggle(l.id, 'locked'); }, { active: l.locked }));
    li.addEventListener('click', () => { editor.select(l.id); });
    li.addEventListener('keydown', (e) => { if (e.target !== li) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); editor.select(l.id); } if (e.key === 'ArrowDown') li.nextElementSibling?.focus(); if (e.key === 'ArrowUp') li.previousElementSibling?.focus(); });
    li.addEventListener('dragstart', (e) => { dragId = l.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', l.id); });
    li.addEventListener('dragover', (e) => { if (dragId && dragId !== l.id) { e.preventDefault(); li.classList.add('drag-over'); } });
    li.addEventListener('dragleave', () => li.classList.remove('drag-over'));
    li.addEventListener('drop', (e) => { e.preventDefault(); li.classList.remove('drag-over'); if (dragId && dragId !== l.id) { const idx = editor.doc.layers.findIndex((x) => x.id === l.id); editor.reorderTo(dragId, idx); } dragId = null; });
    li.addEventListener('dragend', () => { dragId = null; });
    return li;
  }

  const api = {
    setCtx(c) { ctx = c; void ctx; },
    refresh() {
      const all = [...editor.doc.layers].reverse();
      list.replaceChildren(...(all.length ? all.map((l, i) => row(l, i, all)) : [h('li', { class: 'field-hint', style: { padding: '12px 4px' } }, 'Nothing here yet. Add a photo, text or a sticker.')]));
    },
  };
  api.refresh(); return api;
}
