// Home dashboard: start with a photo, task shortcuts (100% local & inbuilt AI), recent projects, template categories.
import { h, icon, button, badge, enableDrop, timeAgo, toast } from '../ui/dom.js';
import { BRAND } from '../config.js';
import { openNewDesign } from '../ui/newdesign.js';
import { newDoc, applyCollage } from '../core/doc.js';
import { TEMPLATE_CATEGORIES } from '../data/templates.js';
import { SAMPLES, renderSampleCanvas, openGeneratedSample, openShowcaseEdit } from '../data/samples.js';

export const TITLE = 'Home';

export async function mount(host, app) {
  const urls = [];
  const aiPill = () => badge('Inbuilt AI · Ready', 'ok');
  const local = () => badge('On your device', 'ok');

  const collage = async () => { const doc = newDoc({ width: 1080, height: 1080, name: 'Collage', kind: 'collage', background: { type: 'color', color: '#ffffff' } }); applyCollage(doc, 'quad', { gap: 20, radius: 16 }); await app.openDoc(doc, { tool: 'collage' }); };
  const tasks = [
    { icon: 'image', title: 'Edit a photo', text: 'Crop, pro curves, HSL mixer, filters, text and stickers.', pill: local(), run: () => app.startWithPhoto() },
    { icon: 'scissors', title: 'AI remove background', text: 'One-click inbuilt AI subject cutout — no API key.', pill: aiPill(), run: () => app.startWithPhoto({ tool: 'cutout' }) },
    { icon: 'sparkle', title: 'AI Studio', text: 'Colorize B&W, restore vintage, AI backgrounds & stickers.', pill: aiPill(), run: () => app.startWithPhoto({ tool: 'aistudio' }) },
    { icon: 'wand', title: 'Enhance & 2× AI upscale', text: 'Auto-enhance, portrait retouch, and IBP 2× super-resolution.', pill: aiPill(), run: () => app.startWithPhoto({ tool: 'enhance' }) },
    { icon: 'grid', title: 'Make a collage', text: 'Smart-framing layouts, Photo Booth strip & rounded corners.', pill: local(), run: collage },
    { icon: 'gift', title: 'Birthday card', text: 'Inbuilt AI wish writer in 7 languages + Living HTML cards.', pill: aiPill(), run: () => app.go('#/birthday') },
    { icon: 'layout', title: 'Social post', text: 'Instagram, Stories, YouTube, Pinterest sizes.', pill: local(), run: () => openNewDesign(app, { onlyGroup: 'Social', title: 'Social post' }) },
    { icon: 'poster', title: 'Photo to poster', text: 'Turn a photo into a poster or invitation.', pill: local(), run: () => app.go('#/templates?cat=Posters') },
    { icon: 'shield', title: 'Privacy blur', text: 'Auto-detect faces, plates & text on any browser.', pill: aiPill(), run: () => app.startWithPhoto({ tool: 'privacy' }) },
    { icon: 'resize', title: 'Smart resize', text: 'Re-fit a design to another social size.', pill: local(), run: () => app.startWithPhoto({ tool: 'resize' }) },
    { icon: 'palette', title: 'Colour palette', text: 'Perceptual OKLab colours + WCAG contrast grades.', pill: local(), run: () => app.startWithPhoto({ tool: 'palette' }) },
    { icon: 'stack', title: 'Batch edit', text: 'Apply one look to many photos and download a ZIP.', pill: local(), run: () => app.go('#/batch') },
  ];

  const drop = h('div', { class: 'dropzone', role: 'group', 'aria-label': 'Drop a photo to start' },
    h('div', { class: 'empty-ico' }, icon('upload', 32)), h('h2', {}, 'Drop a photo here'),
    h('p', { class: 'field-hint' }, 'JPEG, PNG, WebP, GIF, BMP or AVIF up to 40 MB. 100% private: every editing and Inbuilt AI tool runs locally in your browser with zero uploads.'),
    button({ label: 'Choose a photo', icon: 'image', variant: 'soft', onClick: () => app.startWithPhoto() }));
  enableDrop(drop, (files) => app.startWithPhoto({ files }));

  const hero = h('section', { class: 'hero' },
    h('div', { class: 'hero-card' }, h('h1', {}, BRAND.tagline), h('p', {}, 'Edit photos, run inbuilt AI tools, build collages and craft living greeting cards — 100% in your browser with zero API keys.'),
      h('div', { class: 'row' },
        button({ label: 'Start with a photo', icon: 'image', variant: 'primary', onClick: () => app.startWithPhoto() }),
        button({ label: 'Birthday card', icon: 'gift', onClick: () => app.go('#/birthday') }),
        button({ label: 'Try Showcase Edit', icon: 'sparkle', onClick: async () => { try { await openShowcaseEdit(app); } catch (e) { toast(e?.message || 'Could not open showcase.', { type: 'error' }); } } }))),
    drop);

  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search templates (birthday, wedding, poster…)', 'aria-label': 'Search templates' });
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') app.go('#/templates?q=' + encodeURIComponent(search.value.trim())); });
  const cats = h('div', { class: 'chips' }, TEMPLATE_CATEGORIES.map((c) => h('a', { class: 'chip', href: '#/templates?cat=' + encodeURIComponent(c) }, c)));
  const recent = h('div', { class: 'card-grid' }), recentHead = h('div', { class: 'section-head', hidden: true }, h('h2', {}, 'Recent projects'), h('a', { href: '#/projects' }, 'See all'));
  const featured = h('div', { class: 'card-grid' });

  const sampleGrid = h('div', { class: 'card-grid' }, SAMPLES.map((s) => {
    const thumb = h('div', { class: 'thumb' });
    const card = h('button', { type: 'button', class: 'tcard', style: 'text-align:left;padding:0;',
      onClick: async () => { try { await openGeneratedSample(app, s.id); } catch (e) { toast(e?.message || 'Could not open sample.', { type: 'error' }); } } },
      thumb,
      h('div', { class: 'meta', style: 'padding:10px 12px;' }, h('strong', {}, s.title), h('span', { class: 'muted', style: 'font-size:12px;' }, s.subtitle)));
    const drawThumb = () => {
      try {
        const cv = renderSampleCanvas(s.id, 0.25);
        cv.style.width = '100%'; cv.style.height = '100%'; cv.style.objectFit = 'cover'; cv.style.display = 'block';
        thumb.append(cv);
      } catch {}
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(drawThumb); else drawThumb();
    return card;
  }));

  host.append(...[hero,
    !app.store.persistent ? h('div', { class: 'banner' }, icon('alert', 22), h('div', { class: 'grow' }, 'Saving is switched off in this browser (private mode or blocked storage). You can still edit and export, but projects will not be kept.')) : null,
    recentHead, recent,
    h('div', { class: 'section-head' }, h('h2', {}, 'What would you like to do?')),
    h('div', { class: 'task-grid' }, tasks.map((t) => h('button', { type: 'button', class: 'task', onClick: async () => { try { await t.run(); } catch (e) { toast(e?.message || 'Something went wrong.', { type: 'error' }); } } }, h('span', { class: 't-ico' }, icon(t.icon, 24)), h('strong', {}, t.title), h('small', {}, t.text), t.pill))),
    h('div', { class: 'section-head' }, h('h2', {}, 'Generated studio photos (1-click edit)'), button({ label: 'Open Showcase Edit', size: 'sm', icon: 'sparkle', onClick: async () => { try { await openShowcaseEdit(app); } catch (e) { toast(e?.message || 'Could not open showcase.', { type: 'error' }); } } })),
    sampleGrid,
    h('div', { class: 'section-head' }, h('h2', {}, 'Templates')), h('div', { class: 'row', style: { marginBottom: '12px' } }, h('div', { class: 'search grow' }, icon('search', 18), search)), cats,
    h('div', { class: 'section-head' }, h('h2', {}, 'Popular right now'), h('a', { href: '#/templates' }, 'Browse all')), featured,
    h('p', { class: 'field-hint', style: { marginTop: '28px' } }, '100% local & API-free: every editing tool and every Inbuilt AI tool runs directly on your device. Nothing is uploaded anywhere. See ', h('a', { href: '#/privacy' }, 'Privacy & data'), '.')].filter(Boolean));

  app.store.listProjects().then((list) => {
    if (!list.length) return; recentHead.hidden = false;
    for (const p of list.slice(0, 6)) {
      const url = p.thumb ? URL.createObjectURL(p.thumb) : null; if (url) urls.push(url);
      recent.append(h('a', { class: 'tcard', href: '#/editor/' + p.id, onClick: async (e) => { e.preventDefault(); if (await app.openProject(p.id)) app.go('#/editor/' + p.id); } },
        h('div', { class: 'thumb' }, url ? h('img', { src: url, alt: '', loading: 'lazy' }) : icon('image', 34)), h('div', { class: 'meta' }, h('strong', {}, p.name), h('span', {}, `${timeAgo(p.updatedAt)} · ${p.width}×${p.height}`))));
    }
  }).catch(() => {});
  import('./templates.js').then((m) => m.renderFeatured(app, featured)).catch(() => {});

  return () => urls.forEach((u) => URL.revokeObjectURL(u));
}
