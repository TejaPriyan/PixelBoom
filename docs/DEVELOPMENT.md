# Development guide

How the app is put together, how to run the tests, and where to plug things in.

## Principles

- **No build step, no runtime dependencies.** The browser loads the ES modules in `public/` as they are; the server (`server/`) uses only Node's standard library. Node 18.17 or newer.
- **One renderer.** The editor, the export, the template thumbnails, the batch worker and the birthday preview all draw documents through the same 2D-canvas code (`public/js/core/render.js`), so what you see is what you export.
- **Local first.** Edits, inbuilt AI, saving and exporting happen 100% in the browser. The server only serves static files and reports capability status (`/api/capabilities`).
- **Honest UI.** Every inbuilt AI and editing tool works immediately without API keys. `window.__pb` (the app object) is exposed for tests and the console.
- **CSP-safe.** The server sends a strict Content-Security-Policy (no inline scripts, no outside hosts). Build DOM with the `h()` helper in `public/js/ui/dom.js`; never put text that came from a person into `innerHTML`. `npm run check` scans for both.

## Running

```bash
npm start          # http://127.0.0.1:3000
npm run dev        # restarts the server when server files change (front-end files are re-read on reload anyway)
```

The front-end is served with `Cache-Control: no-cache`, so a plain reload picks up edits.

## Checks and tests

| Command | What it does | Needs |
| --- | --- | --- |
| `npm run check` | Syntax of every script, imports resolve, files referenced by the pages exist, nothing is loaded from another site, browser code has no secrets or eval, branding is well formed, every server setting is in `.env.example` and the README, fonts have licences, no keys in the source. A few seconds. | Node only |
| `npm test` | Unit tests (`tests/*.test.js`): imaging maths, document model, binary/EXIF parsing, ZIP, cutout, regions, batch job, birthday writer, and the whole server (static files, AI proxy, limits, consent, errors) against a fake provider. | Node only |
| `npm run test:e2e` | Browser tests (`tests/e2e/*.test.mjs`): the real app in headless Chromium. | Playwright + Chromium |
| `npm run test:all` | Both. Skips the browser tests with a clear message if Playwright is missing. | |

Pass a word to run only matching files (`node scripts/test.js e2e mobile`) and extra flags go to `node --test` (`--test-name-pattern="…"`).

### Browser tests

Playwright is a **test-only** tool, not a dependency of the app. Install it wherever you run the tests:

```bash
npm install --no-save playwright      # or: npm i -D playwright
npx playwright install chromium
npm run test:e2e
```

`tests/e2e/harness.mjs` starts the real server on a random port (optionally with environment variables, for example a fake provider's address), opens a page, and records page errors, console errors and failed requests. Tests assert that this list is empty, so a silent error anywhere fails the test. `tests/helpers.js` has `startMockProvider`, a small HTTP server that stands in for Stability AI or Photoroom and records every request it receives.

What is covered: upload and validation; adjustments, filters and compare; text, shapes, stickers, frames and backgrounds; layers; undo and redo; export formats, sizes and "no GPS"; saving, reopening, renaming, duplicating, importing and deleting projects; the Birthday Wish Studio; the template browser; batch editing; every AI tool against the fake provider; a sweep that clicks every button of every tool to prove none is dead; the security rules (CSP, same origin); and phone-sized touch behaviour (bottom tool bar and sheet, finger targets, drag, pinch, double-tap, dialogs that fit, landscape phone).

### Test photos

`scripts/make-fixtures.py` (Python 3 with Pillow) draws small synthetic photos, including ones with GPS tags, an EXIF-rotated one and a decompression-bomb header. They are committed in `tests/fixtures/`, so you only run the script to change them.

## Layout

```
server/index.js            HTTP server: static files, /api/health, /api/capabilities
server/lib/                config (+ .env reader), http helpers and security headers, rate limiter
server/providers/          inbuilt AI capability manifest (index.js)

public/js/main.js          boot: store, API client, router
public/js/app.js           app object: open/save projects, import photos, routing helpers
public/js/config.js        BRAND (name, colours) and limits
public/js/core/            doc.js (document model, validation, collage layouts, sizes)
                           editor.js (state + undo/redo + layer operations)   history.js
                           render.js (the renderer)   imaging.js, gl-pipeline.js, vision.js, local-ai.js
                           imagelayer.js, regions.js, cutout.js (colour cutout, heal)   export.js, card-export.js
                           qr.js, recipe-dna.js, assets.js, store.js, projectio.js, binary.js, batchjob.js, api.js
public/js/editor/          tools/*.js (one file per tool), layers-panel.js, export-dialog.js, helpers.js
public/js/screens/         home, editor, templates, birthday, projects, batch, privacy
public/js/data/            templates.js + template-kit.js, stickers.js, fonts.js, wishes.js
public/js/ui/              dom.js (h(), controls, dialogs, toasts), shell.js, stage.js, consent.js, newdesign.js
public/js/workers/         batch-worker.js
```

## The document model

A design is plain JSON (`newDoc()` in `core/doc.js`): `{ id, name, width, height, background, layers[], physical?, meta }`. Each layer has a `type` (`image`, `text`, `shape`, `sticker`, `frame`), a centre-based box (`x, y, w, h`), `rotation`, `opacity`, `visible`, `locked`, and type-specific fields (a photo has `assetId`, `crop`, `adjust`, `filter`, `maskId`, `regions`…). Photos and masks are not inside the JSON: they are stored as blobs by id in the asset store and referenced by `assetId` / `maskId`. `validateDoc()` cleans anything loaded from disk or a `.pbloom` file, so a damaged or hostile file cannot put the editor into a bad state.

`createEditor()` (`core/editor.js`) owns the current document. Change it with `mutate(fn, { label, coalesce })` (one undo step; repeated mutations with the same `coalesce` key within a moment merge, which is how slider drags and arrow-key nudges become one step), or the helpers (`update`, `addPhoto`, `setPhoto`, `replaceSource`, `move`, `duplicate`, `remove`, `align`, `flip`, `setBackground`…). It emits `change`, `select`, `history`, `load`, `restore`, `saved`. Saving is debounced and writes to the store.

## Adding a tool

A tool is a module in `public/js/editor/tools/` that default-exports:

```js
export default {
  id: 'mytool', label: 'My tool', title: 'My tool', icon: 'wand', group: 'Photo', help: 'One line shown under the title.',
  panel(ctx) { return h('div', {}, section('Options', slider({ ... }))); },   // returns DOM; re-run by ctx.refresh()
  // optional: enter(ctx), exit(ctx), cancel(ctx), onChange(ctx), overlay(g, stage), pointer: { down, move, up, hover },
  //           cursor, hideSelection, lockView, selectionAware
};
```

then import it and add it to `TOOLS` in `tools/index.js` (the order is the order in the tool bar). `ctx` gives you `editor`, `assets`, `stage`, `renderer`, `photo()` (the photo to work on), `refresh()`, `setTool(id)`, `hint(text)`, `addPhotos()`, `ai(id)` (is an AI tool connected?) and `aiRun(id, …)` (consent, progress, request). `helpers.js` has `live(ctx, id, label)` for sliders (drag updates live without history; release records one undo step), `withPhoto`, `shadowEditor`, `strokeEditor`.

If the tool needs a service, follow `aistudio.js`: read `ctx.ai(id)`; disable the button and show `aiStatus(info)` when it is not available; call `ctx.aiRun`; validate what comes back before applying it; label the result as generated; make it one undo step. Then add a test beside `tests/e2e/ai-tools.test.mjs`.

## Adding a template, sticker, filter, font or language

- **Template:** in `data/templates.js` add `T(id, name, category, sizeId, tags, (b) => { … })`. The builder (`b.bg`, `b.text`, `b.shape`, `b.sticker`, `b.photo`, `b.frame`) works in fractions of the canvas, and sizes written for a 1000 px design are scaled. Give text the roles `ROLE.title`, `ROLE.name`, `ROLE.message` on a birthday card and the Birthday Wish Studio fills them in. Photo spots are `b.photo()` (placeholder layers) and are filled by "Use with my photo".
- **Sticker:** in `data/stickers.js`, add inline SVG drawn in code (no external art). Keep it original.
- **Filter:** add an entry to `FILTERS` in `core/imaging.js` (a recipe of adjustments plus optional tint/duotone), in one of the existing groups.
- **Font:** copy the `.ttf` to `public/fonts/`, add an `@font-face` rule in `css/fonts.css`, list it in `data/fonts.js`, and add its licence as `public/fonts/licenses/OFL-<family>.txt` (`npm run check` fails without it). Only use fonts whose licence lets you bundle them. Remember that most fonts lack Devanagari, Arabic and other scripts. Of the bundled fonts only Poppins has Devanagari, so the Birthday Wish Studio switches Hindi cards to Poppins; in the editor, choose Poppins for Hindi text.
- **Birthday language:** add phrase banks to `data/wishes.js` (follow an existing language: greetings, closings, tones, optional details) and a title in `CARD_TITLES`; keep wording gender-neutral where the language has gendered forms; add the language to the `LANGUAGES` list; extend `tests/wishes.test.js`. Complex scripts skip letter-spacing and curved text in the renderer: if your script needs shaping, check it in the editor.
- **Canvas size:** add to `SIZES` in `core/doc.js`.

## Adding cloud storage

There is none today, and the app does not pretend otherwise (no share links, no accounts). The seam is `public/js/core/store.js`: `openStore()` returns an object with `listProjects`, `getProject`, `saveProject`, `renameProject`, `duplicateProject`, `deleteProject`, `putAsset`, `getAsset`, `gc`, presets, settings, `clearAll`, `usage`. Everything else (editor, projects screen, batch, privacy) talks only to that object. To add a backend:

1. Implement the same methods against your service (for example Supabase tables for project JSON and a Storage bucket for photos and masks, keyed by user), keep IndexedDB as the offline cache, and sync in the background.
2. Add authentication and per-user access rules on the backend (for Supabase: Row Level Security so a user can only read and write their own rows and files). Keep service keys on the server; the browser may only hold the public anon key and the user's session.
3. Update the Privacy screen and `README.md`: say what is stored where, how long, and how to delete it. Add a real "Delete my cloud data" action. The spec's rule applies: **offer a share or copy-link option only when the project is actually stored and shareable.** Until then the export dialog's note that designs are only stored in the browser must stay true.
4. Ask for consent before the first upload of a photo to your storage, and do not use photos for any model training.

## Debugging

- `window.__pb` is the app object: `__pb.editor.doc` (the current design), `__pb.current.stage`, `__pb.store`, `__pb.api`.
- The status table on the Privacy screen and `GET /api/capabilities` show which AI tools the server believes are connected.
- The server prints one line per AI job (tool, provider, status, sizes, time), never content. Pass a `log` function to `createApp()` to capture them in tests.
- If something looks wrong in the editor, `npm run test:e2e -- mobile` or any other keyword reruns just that area.
