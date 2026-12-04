# Changelog

All notable changes to PixelBloom Studio are documented in this file.

## [0.2.0] - 2026-12-04

### Added
- **Click-to-Resize & Quick Photo Controls:** Added `scaleLayer`, `setLayerSize`, and `fitLayerToCanvas` in `public/js/core/editor.js`, one-click floating canvas toolbar actions (`Make smaller`, `Fit`, `Make larger`, `Adjust`, `Crop`), and a full **Size & fit** + **Edit this photo** launcher in `public/js/editor/tools/select.js`.
- **Built-in Generated Studio Photos & Showcase Edit:** Added `public/js/data/samples.js` (`Golden Alps`, `Sakura Twilight`, `Vintage Harbour B&W`, `Cyber Neon Grid`, `Studio Terrarium`, plus 1-click multi-layer Showcase Edit) wired into Home and Editor panels.
- **Showcase Renderer (`scripts/render-showcase.mjs`):** Generates `showcase/` demonstration PNGs, interactive Living Envelope HTML card (`showcase/edit-04-living-card.html`), and `public/og-card.png`.
- **SEO, GEO, AEO & HTTP Optimization:**
  - Added Brotli (`br`) / Gzip compression, weak `ETag` + `304 Not Modified`, `Vary: Accept-Encoding`, and `.xml` / `.jsonld` / `.md` MIME types in `server/lib/http.js`.
  - Exposed `/.well-known/ai-capabilities.json` in `server/index.js`.
  - Added `public/robots.txt`, `public/sitemap.xml`, `public/llms.txt`, `public/llms-full.txt`, `public/schema.jsonld`, rich `<meta>` / Open Graph / Twitter tags, preload/modulepreload hints, inline validated Schema.org JSON-LD, semantic pre-boot `#app` answer summary, and route-aware metadata syncing in `public/js/main.js`.
- **GitHub Repository Suite:** Added `.github/workflows/ci.yml`, issue templates, PR template, `.editorconfig`, `.gitattributes`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, and updated `README.md`.

### Fixed
- **Clean AI Subject Cutout (`aiRemoveBackground`):** Replaced the rectangular `faceProtect` bounding box with an elliptical inner face core gated away from backdrop colors, eliminating rectangular white background halos next to cutouts.
- **Headless Text Layer Safety (`editor.js`):** Guarded `textFontsThen` when `document` is undefined so Node unit tests and SSR environments safely load text layers without unhandled rejections.

## [0.1.0] - 2026-11-30

### Added
- Initial release with local-first photo editor, WebGL2 GPU color pipeline + CPU fallback, 11 inbuilt on-device AI engines (zero API keys), offline ISO QR stamps, Recipe DNA presets, 7-language Birthday Wish Studio, offline Living Envelope HTML cards, Batch Studio, and Node stdlib HTTP server.
