// Birthday Wish Studio: write a message, put it on a card, choose a design, add a photo, then finish in the editor.
// The message writer runs on this device from phrase banks (see data/wishes.js). It is not an AI model, and nothing on this screen is sent anywhere.
import { h, button, field, notice, badge, toast, fill, pickFiles, enableDrop, downloadBlob, debounce, segmented, colorField } from '../ui/dom.js';
import { TEMPLATES, TEMPLATE_MAP, buildTemplate } from '../data/templates.js';
import { ROLE, findText, fillSlot } from '../data/template-kit.js';
import { RELATIONSHIPS, LANGUAGES, LENGTHS, CARD_TITLES, tonesFor, usesRelationship, writeWishes, fillName, cardText, fullText } from '../data/wishes.js';
import { exportBlob, fileNameFor } from '../core/export.js';
import { shapedScript } from '../core/render.js';
import { uid } from '../core/doc.js';
import { aiWriteWishes } from '../core/local-ai.js';

export const TITLE = 'Birthday cards';
const CARDS = TEMPLATES.filter((t) => t.cat === 'Birthday');
const MAX_MESSAGE = 500;

// Kept while the app is open so you can leave and come back. Nothing here is saved to disk.
const S = { name: '', relationship: 'friend', tone: 'warm', language: 'en', length: 'medium', age: '', memory: '', loves: '', from: '', seed: 1, templateId: CARDS[0].id, message: '', pick: 0, photo: null, color: '' };

// ------------------------------------------------------------------ putting the words on a card
const bases = new Map(); // template id -> Promise<doc>: each design is built once
const baseDoc = (app, t) => { if (!bases.has(t.id)) bases.set(t.id, buildTemplate(t, app.renderer)); return bases.get(t.id); };
const isCaps = (s) => s === s.toUpperCase() && /[A-Z]/.test(s);
const poppinsWeight = (w) => (w >= 650 ? 700 : w >= 450 ? 500 : 400); // the bundled Poppins has 400, 500 and 700
const scaleText = (l, k) => { l.size = Math.max(6, l.size * k); l.letterSpacing = (l.letterSpacing || 0) * k; };

// Replace a layer's words. The new text copies the old one's capital letters style, and scripts such as Hindi switch to Poppins (the bundled font that has them).
function setText(l, text, { caps = false, bold = false } = {}) {
  const shaped = shapedScript(text);
  l.text = caps && !shaped ? text.toUpperCase() : text;
  if (shaped) Object.assign(l, { font: 'Poppins', weight: bold ? 700 : poppinsWeight(l.weight), italic: false, uppercase: false, letterSpacing: 0, curve: 0 });
}
function shrinkToHeight(r, l, maxH, minScale) { const base = l.size; l.h = r.fitTextHeight(l); for (let i = 0; i < 50 && l.h > maxH && l.size > base * minScale; i++) { scaleText(l, 0.95); l.h = r.fitTextHeight(l); } return l.h <= maxH + 0.5; }
function shrinkToOneLine(r, l, minScale = 0.5) { const base = l.size; for (let i = 0; i < 50 && r.layoutText(l).lines.length > 1 && l.size > base * minScale; i++) scaleText(l, 0.94); l.h = r.fitTextHeight(l); }

// Builds the card for the current choices. Returns { doc, notes }; `notes` says what the screen should tell the person.
async function compose(app, t, st) {
  const r = app.renderer, doc = JSON.parse(JSON.stringify(await baseDoc(app, t))), notes = {}, lang = st.language;
  const title = findText(doc, ROLE.title), nameL = findText(doc, ROLE.name), msg = findText(doc, ROLE.message);
  const was = (l) => (l ? { y: l.y, h: l.h, size: l.size, ls: l.letterSpacing || 0, text: l.text } : null), o = { title: was(title), name: was(nameL), msg: was(msg) };
  const name = st.name.trim(), age = /^\d{1,3}$/.test(st.age.trim()) ? String(Number(st.age)) : '', body = st.message.trim(), tall = [];

  // Title: a big age number on milestone cards, translated for other languages, otherwise the design's own words.
  const numeric = !!title && /^\d+$/.test(o.title.text.trim());
  if (title && numeric) { setText(title, age || '?'); notes.needsAge = !age; }
  else if (title && lang !== 'en') { setText(title, CARD_TITLES[lang], { caps: isCaps(o.title.text), bold: true }); tall.push([title, o.title.h * 1.35]); }
  const isRole = (l) => Object.values(ROLE).includes(l.name);
  if (lang !== 'en') for (const l of doc.layers) if (l.type === 'text' && !isRole(l)) { // fixed "Happy Birthday" wording in a design
    const raw = l.text.trim();
    if (/^happy$/i.test(raw)) l.visible = false;
    else if (/^happy\s*birthday!?$/i.test(raw)) { const h0 = l.h; setText(l, CARD_TITLES[lang], { caps: isCaps(raw), bold: true }); tall.push([l, h0 * 1.35]); }
  }
  if (nameL) { if (name) setText(nameL, name.slice(0, 40), { caps: isCaps(o.name.text) }); else nameL.visible = false; }
  if (msg) { if (body) setText(msg, body); else msg.visible = false; }
  if (st.color) for (const l of [title, nameL, msg]) if (l) l.color = st.color; // the person's own colour for the words (empty = the design's colours)

  const spot = doc.layers.find((l) => l.type === 'image' && l.placeholder);
  notes.hasSpot = !!spot;
  if (spot && st.photo && app.assets.get(st.photo.id)) fillSlot(spot, st.photo);
  doc.name = (name ? `Birthday card for ${name}` : 'Birthday card').slice(0, 60);

  await r.prepare(doc); // loads any font that was switched (for example Poppins for Hindi) before text is measured
  for (const [l, maxH] of tall) shrinkToHeight(r, l, maxH, 0.45);
  if (title && numeric) shrinkToOneLine(r, title);
  if (nameL && name) shrinkToOneLine(r, nameL);
  if (msg && body) { // the message may grow downwards and is made smaller if it still does not fit
    const top = o.msg.y - o.msg.h / 2, maxH = Math.max(o.msg.h, doc.height * 0.95 - top);
    msg.size = o.msg.size; msg.letterSpacing = o.msg.ls;
    const full = r.fitTextHeight(msg); notes.capacity = Math.max(20, Math.floor(body.length * (maxH / full) * 0.97)); // roughly how many characters fit at full size
    notes.fits = shrinkToHeight(r, msg, maxH, 0.55);
    msg.y = msg.h <= o.msg.h ? o.msg.y : top + msg.h / 2;
    notes.scale = msg.size / o.msg.size;
  }
  notes.title = title?.text || '';
  return { doc, notes };
}

function drawDoc(app, doc, canvas, { w = 0, h: hh = 0, quality = 'final' } = {}) {
  const dpr = Math.min(2, window.devicePixelRatio || 1), k = (w ? w * dpr : hh * dpr * (doc.width / doc.height)) / doc.width;
  canvas.width = Math.max(1, Math.round(doc.width * k)); canvas.height = Math.max(1, Math.round(doc.height * k));
  const g = canvas.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
  app.renderer.renderDoc(g, doc, { scale: k, quality });
}

async function copyText(text, what) {
  try { await navigator.clipboard.writeText(text); toast(`${what} copied.`, { type: 'success' }); return; } catch { /* fall back below */ }
  const ta = h('textarea', { class: 'sr-only', 'aria-hidden': 'true', tabindex: -1, value: text }); document.body.append(ta); ta.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { /* not allowed */ } ta.remove();
  toast(ok ? `${what} copied.` : 'This browser did not allow copying. Select the text and copy it by hand.', { type: ok ? 'success' : 'error' });
}

// ------------------------------------------------------------------ the screen
export async function mount(host, app, { query }) {
  if (CARDS.some((t) => t.id === query.template)) S.templateId = query.template;
  if (S.photo && !app.assets.get(S.photo.id)) S.photo = null;
  let alive = true, token = 0, ideas = [], aiSeed = 1;
  const writerBadge = badge('On your device · Phrase bank', 'off');
  const single = () => window.matchMedia('(max-width: 1100px)').matches;

  // ---- step 1: who is it for
  const nameIn = h('input', { class: 'input', type: 'text', maxlength: 40, autocomplete: 'off', value: S.name, placeholder: 'e.g. Maya', onInput: () => { S.name = nameIn.value; paintIdeas(); schedule(); } });
  const relSel = h('select', { class: 'input', onChange: () => { S.relationship = relSel.value; regen(); } }, RELATIONSHIPS.map(([id, label]) => h('option', { value: id, selected: id === S.relationship }, label)));
  const relHint = h('span', { class: 'field-hint' });
  const langSel = h('select', { class: 'input', onChange: () => { S.language = langSel.value; if (!tonesFor(S.language).some(([id]) => id === S.tone)) S.tone = 'warm'; paintTones(); paintLangUi(); regen(); } }, LANGUAGES.map(([id, label]) => h('option', { value: id, selected: id === S.language }, label)));
  const tones = h('div', { class: 'chips', role: 'group', 'aria-label': 'Tone' });
  const paintTones = () => fill(tones, tonesFor(S.language).map(([id, label]) => h('button', { type: 'button', class: `chip ${S.tone === id ? 'is-on' : ''}`, 'aria-pressed': String(S.tone === id), onClick: () => { S.tone = id; paintTones(); regen(); } }, label)));
  const lengthSeg = segmented({ label: 'Length', options: LENGTHS.map(([value, label]) => ({ value, label })), value: S.length, onChange: (v) => { S.length = v; regen(); } });
  const langNote = h('div', {});
  const paintLangUi = () => {
    const en = usesRelationship(S.language); relSel.disabled = !en; relHint.textContent = en ? '' : 'Relationship wording is only available in English for now.';
    fill(langNote, en ? null : notice('Other languages have fewer phrases than English, three tones and plain, gender-neutral wording. Please read the message through before you send it.', 'info'));
  };
  const regenSoon = debounce(() => regen(), 250);
  const detail = (key, label, props, hint) => { const input = h('input', { class: 'input', type: 'text', autocomplete: 'off', value: S[key], ...props, onInput: () => { S[key] = input.value; regenSoon(); } }); return field(label, input, hint); };
  const ageIn = h('input', { class: 'input', type: 'number', inputmode: 'numeric', min: 2, max: 120, value: S.age, placeholder: 'e.g. 30', onInput: () => { S.age = ageIn.value; regenSoon(); } });
  const touches = h('details', { class: 'grp-details', open: !!(S.age || S.memory || S.loves || S.from) },
    h('summary', {}, 'Personal touches (optional)'),
    h('div', { class: 'studio-grid2' }, field('Age', ageIn, 'Used in the message, and as the big number on milestone cards.'), detail('from', 'Your name (to sign)', { maxlength: 40, placeholder: 'e.g. Sam' }, 'Adds a sign-off.')),
    detail('memory', 'Something you remember together', { maxlength: 80, placeholder: 'e.g. our trip to the lake' }, 'Write it as a short phrase. It is added after “I still smile when I think of …”.'),
    detail('loves', 'Something they love', { maxlength: 80, placeholder: 'e.g. cake, music and the sea' }, 'Added after “I hope today is full of …”.'));
  const form = h('div', { class: 'studio-card studio-form' },
    field('Their name', nameIn, 'Leave it empty for a card without a name.'),
    h('div', { class: 'studio-grid2' }, field('Relationship', relSel, relHint), field('Language', langSel)),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Tone'), tones),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Length'), lengthSeg),
    langNote, touches);

  // ---- step 2: message ideas
  const list = h('div', { class: 'ideas' });
  const use = (i) => {
    S.pick = i; S.message = cardText(ideas[i]); ta.value = S.message; paintIdeas(); paintCount(); schedule();
    toast('Message put on the card.', { type: 'success', timeout: 3500, action: single() ? { label: 'View card', onClick: () => cardBox.scrollIntoView({ behavior: 'smooth', block: 'start' }) } : undefined });
  };
  function paintIdeas() {
    const name = S.name.trim();
    fill(list, ideas.length ? ideas.map((w, i) => h('article', { class: `msg ${S.pick === i ? 'is-on' : ''}` },
      h('p', { class: 'msg-greet' }, fillName(w.greeting, name)), h('p', { class: 'msg-body' }, w.body), w.closing || w.from ? h('p', { class: 'msg-sign' }, [w.closing, w.from].filter(Boolean).join('\n')) : null,
      h('div', { class: 'row' },
        button({ label: S.pick === i ? 'On the card' : 'Use on card', icon: 'check', variant: S.pick === i ? 'ghost' : 'primary', cls: 'btn-sm', disabled: S.pick === i, onClick: () => use(i) }),
        button({ label: 'Copy whole message', icon: 'copy', cls: 'btn-sm', onClick: () => copyText(fullText(w, name), 'Message') })))) : notice('No ideas for these choices. Try another tone or length.', 'warn'));
  }
  function regen({ reseed = false } = {}) {
    if (reseed) S.seed++;
    writerBadge.textContent = 'On your device · Phrase bank';
    writerBadge.className = 'pill off';
    ideas = writeWishes({ relationship: S.relationship, tone: S.tone, language: S.language, length: S.length, age: S.age, memory: S.memory, loves: S.loves, from: S.from, seed: S.seed });
    if (S.pick >= 0 && ideas.length) { S.pick = Math.min(S.pick, ideas.length - 1); S.message = cardText(ideas[S.pick]); ta.value = S.message; }
    paintIdeas(); paintCount(); schedule();
  }
  function writeWithAi() {
    aiSeed++;
    const wishes = aiWriteWishes({
      recipient: S.name.trim(), relationship: S.relationship, tone: S.tone, language: S.language,
      length: S.length, age: S.age.trim(), memory: S.memory.trim(), loves: S.loves.trim(), from: S.from.trim(), seed: aiSeed,
    });
    if (!wishes?.length || !alive) return;
    writerBadge.textContent = 'Inbuilt AI · No API key';
    writerBadge.className = 'pill ok';
    ideas = wishes;
    S.pick = 0; S.message = cardText(ideas[0]); ta.value = S.message;
    paintIdeas(); paintCount(); schedule();
    toast('Inbuilt AI composed 4 fresh wishes on your device. Press again for new variations!', { type: 'success', timeout: 4500 });
  }

  // ---- step 3: the card
  const canvas = h('canvas', { class: 'studio-canvas', role: 'img', 'aria-label': 'Card preview' });
  const stage = h('div', { class: 'studio-stage' }, canvas);
  const notesEl = h('div', {});
  const thumbs = new Map(), strip = h('div', { class: 'strip', role: 'group', 'aria-label': 'Card designs' });
  const paintStrip = () => { for (const [id, b] of thumbs) { const on = id === S.templateId; b.setAttribute('aria-pressed', String(on)); } };
  for (const t of CARDS) {
    const c = h('canvas', { 'aria-hidden': 'true' }), b = h('button', { type: 'button', class: 'strip-item', 'aria-pressed': String(t.id === S.templateId), 'aria-label': `${t.name} design`, title: t.name, onClick: () => { S.templateId = t.id; paintStrip(); schedule(); } }, c, h('span', {}, t.name));
    b.canvas = c; thumbs.set(t.id, b); strip.append(b);
  }
  const ta = h('textarea', { class: 'input', rows: 5, maxlength: MAX_MESSAGE, value: S.message, placeholder: 'Type your own words, or choose an idea on the left.', onInput: () => { S.message = ta.value; S.pick = -1; paintIdeas(); paintCount(); schedule(); } });
  const count = h('span', { class: 'field-hint' }), fit = h('span', { class: 'field-hint' }), paintCount = () => { count.textContent = `${ta.value.length} / ${MAX_MESSAGE} characters.`; };
  const photoRow = h('div', { class: 'stack' });
  const paintPhoto = (hasSpot) => fill(photoRow,
    h('div', { class: 'row' }, button({ label: S.photo ? 'Change photo' : 'Add a photo', icon: 'image', disabled: !hasSpot, onClick: addPhoto }), S.photo ? button({ label: 'Remove photo', icon: 'trash', cls: 'btn-sm', onClick: () => { S.photo = null; schedule(); } }) : null),
    h('p', { class: 'field-hint' }, !hasSpot ? 'This design has no photo spot. Choose another design to use a photo.' : S.photo ? 'The photo is fitted to the frame. You can move and crop it in the editor.' : 'This design has a spot for a photo. You can also drop a picture onto the card.'));
  async function addPhoto(files) {
    files = Array.isArray(files) ? files : await pickFiles({ accept: 'image/*' }); if (!files.length) return;
    const infos = await app.importFiles(files.slice(0, 1)); if (!infos.length || !alive) return; S.photo = infos[0]; schedule();
  }
  enableDrop(stage, (files) => addPhoto(files));
  const busy = (on) => { for (const b of [openBtn, dlBtn]) b.disabled = on; };
  const openBtn = button({ label: 'Open in editor', icon: 'sparkle', variant: 'primary', onClick: async () => {
    busy(true);
    try { const { doc } = await compose(app, TEMPLATE_MAP[S.templateId], S); doc.id = uid('p'); doc.createdAt = doc.updatedAt = Date.now(); await app.openDoc(doc); }
    catch (e) { console.error(e); toast('The card could not be opened: ' + (e.message || e), { type: 'error' }); } finally { busy(false); }
  } });
  const dlBtn = button({ label: 'Download PNG', icon: 'download', onClick: async () => {
    busy(true);
    try { const { doc } = await compose(app, TEMPLATE_MAP[S.templateId], S), out = await exportBlob(app.renderer, doc, { format: 'png', scale: 1 }); downloadBlob(out.blob, fileNameFor(doc, out.ext)); toast('Card saved as a PNG picture.', { type: 'success' }); }
    catch (e) { console.error(e); toast('The picture could not be made: ' + (e.message || e), { type: 'error' }); } finally { busy(false); }
  } });
  const colorPick = colorField({ label: 'Text colour', value: S.color || '#2b2250', swatches: ['#ffffff', '#2b2250', '#000000', '#ff6b8b', '#ffc233', '#2fbf9b', '#4fc3f7', '#7a3cc9', '#e63946'], onInput: (v) => { S.color = v; paintColorReset(); schedule(); }, onChange: (v) => { S.color = v; paintColorReset(); schedule(); } });
  const colorReset = button({ label: 'Use the design’s own colours', icon: 'undo', cls: 'btn-sm', onClick: () => { S.color = ''; paintColorReset(); schedule(); } });
  const paintColorReset = () => { colorReset.hidden = !S.color; };
  const colorRow = h('div', { class: 'stack' }, colorPick, h('p', { class: 'field-hint' }, 'Changes the message, the name and the title.'), colorReset); paintColorReset();
  const cardBox = h('div', { class: 'studio-card stack' },
    stage, notesEl,
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Design'), strip),
    field('Words on the card', ta, undefined), h('p', { class: 'field-hint' }, count, ' ', fit),
    photoRow, colorRow,
    h('p', { class: 'field-hint' }, 'Want a different layout, other decorations or more text? “Open in editor” turns the card into a normal design where every part can be changed.'),
    h('div', { class: 'row' }, openBtn, dlBtn, button({ label: 'Copy card text', icon: 'copy', onClick: () => copyText(S.message, 'Card text') })));

  const paintNotes = (n) => {
    fill(notesEl,
      n.needsAge ? notice('This design shows the age as a big number. Add the age under “Personal touches” in step 1.', 'warn') : null,
      n.fits === false ? notice('This message is too long for this design, even at a small size. Shorten it or pick another design.', 'warn')
        : n.scale < 0.7 ? notice('The text is small to fit this much. Shorten the message, choose a shorter length, or pick another design. In the editor you can also make the text box bigger.', 'warn')
          : n.scale < 0.9 ? notice('The text was made a little smaller to fit this design.', 'info') : null);
    fit.textContent = n.capacity ? `About ${n.capacity} characters fit at full size on this design.` : '';
  };

  const schedule = debounce(paint, 120);
  async function paint() {
    const my = ++token, t = TEMPLATE_MAP[S.templateId];
    let res; try { res = await compose(app, t, S); } catch (e) { console.error(e); if (alive && my === token) fill(notesEl, notice('The preview could not be drawn: ' + (e.message || e), 'error')); return; }
    if (!alive || my !== token) return;
    drawDoc(app, res.doc, canvas, { w: Math.min(520, Math.max(160, stage.clientWidth - 32)) });
    canvas.setAttribute('aria-label', `Preview of the ${t.name} card. ${res.notes.title}. ${S.name.trim() ? 'For ' + S.name.trim() + '. ' : ''}${S.message.trim()}`);
    paintNotes(res.notes); paintPhoto(res.notes.hasSpot);
    for (const c of CARDS) { // each design shown with your words and photo
      const r2 = c.id === t.id ? res : await compose(app, c, S).catch(() => null);
      if (!alive || my !== token) return; if (r2) drawDoc(app, r2.doc, thumbs.get(c.id).canvas, { h: 150, quality: 'draft' });
    }
  }

  host.append(
    h('div', { class: 'section-head', style: { marginTop: 0 } }, h('h1', {}, 'Birthday Wish Studio'), writerBadge),
    h('p', { class: 'field-hint', style: { marginBottom: '16px' } }, 'Write a message with the phrase bank or Inbuilt AI, put it on a card, and finish it in the editor. Everything stays 100% on your device — zero API keys or uploads.'),
    h('div', { class: 'two-col studio-cols' },
      h('div', { class: 'stack' },
        h('h2', { class: 'studio-step' }, h('b', {}, '1'), 'Who is it for?'), form,
        h('div', { class: 'section-head', style: { margin: '8px 0 0' } }, h('h2', { class: 'studio-step' }, h('b', {}, '2'), 'Pick a message'),
          h('div', { class: 'row' },
            button({ label: 'Shuffle', icon: 'shuffle', cls: 'btn-sm', title: 'Show different phrase-bank ideas', onClick: () => regen({ reseed: true }) }),
            button({ label: 'Write with AI', icon: 'sparkle', cls: 'btn-sm', variant: 'soft', title: 'Compose custom wishes locally with Inbuilt AI (no API key)', onClick: writeWithAi }),
          )),
        list, h('p', { class: 'field-hint' }, '“Use on card” puts the message on the card (the card already says Happy Birthday). “Copy whole message” includes the greeting, for pasting into a chat.')),
      h('div', { class: 'stack' }, h('h2', { class: 'studio-step' }, h('b', {}, '3'), 'Make the card'), cardBox)));

  paintTones(); paintLangUi(); regen(); paintPhoto(true);
  const ro = new ResizeObserver(debounce(() => { if (alive) schedule(); }, 200)); ro.observe(stage);
  return () => { alive = false; token++; schedule.cancel(); regenSoon.cancel(); ro.disconnect(); };
}
