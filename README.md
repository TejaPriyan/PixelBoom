# PixelBloom Studio

> **A zero-dependency photo editor, 11-engine inbuilt on-device AI studio, collage maker, and interactive HTML5 greeting-card studio — running 100% locally in your browser with zero API keys and zero uploads.**

`Node.js >= 18.17` · `Zero Runtime Dependencies` · `No Build Step` · `100% On-Device AI` · `MIT License`

**Live App (GitHub Pages):** https://tejapriyan.github.io/PixelBoom/

![PixelBloom Studio showcase card preview](public/og-card.png)

## Why PixelBloom Studio?

- **Zero API Keys, Zero Cloud Uploads:** Every pixel operation, neural-inspired segmentation/inpainting pipeline, WebGL2 shader pass, QR generator, and export executes inside your browser. The bundled Node HTTP server serves static files only and returns `410 inbuilt_on_device` on `/api/ai/*` routes so accidental uploads cannot happen.
- **Click-to-Resize & Instant Editing:** Select any photo or layer to resize with one-click buttons (**−25%**, **−10%**, **+10%**, **+25%**, **Small**, **Medium**, **Fit**, **Fill**), drag a smooth **Scale on canvas** slider, type exact pixel dimensions, lock/unlock proportions, and jump directly into **Adjust**, **Filters**, **Crop**, **Cutout**, **Enhance**, **AI Studio**, or **Focus bokeh**.
- **Built-in Generated Studio Photos & Showcase Edit:** Test and edit immediately with zero local files required using 5 procedural studio images (**Golden Alps**, **Sakura Twilight**, **Vintage Harbour B&W**, **Cyber Neon Grid**, **Studio Terrarium**) or the 1-click multi-layer **Showcase Edit**.
- **SEO, GEO, AEO & HTTP Optimized:** Ships with Brotli (`br`) & Gzip compression, weak `ETag` + `304 Not Modified` revalidation, CSS/ES-module preload hints, Open Graph & Twitter cards, Schema.org JSON-LD (`WebApplication`, `FAQPage`, `HowTo`), `robots.txt`, `sitemap.xml`, `llms.txt`, `llms-full.txt`, and `/.well-known/ai-capabilities.json`.

---

## Visual Showcase (Generated & Edited Locally)

All sample artwork below is generated procedurally from code and edited using PixelBloom Studio's own core modules via `npm run showcase` ([render-showcase.mjs](scripts/render-showcase.mjs)):

| Raw B&W → AI Restore & Colorize | AI Cutout, Resize & Poster | Depth Bokeh + Showcase Composite |
| --- | --- | --- |
| ![Vintage Harbour B&W vs AI Colorize](showcase/edit-01-vintage-colorized-split.png) | ![AI Terrarium Cutout & Resize](showcase/edit-02-terrarium-cutout-poster.png) | ![Sakura Depth Showcase Composite](showcase/edit-03-sakura-showcase-composite.png) |
| Split compare: pure B&W vs `aiRestoreOldPhoto` + `aiColorizePhoto` + Curves & clarity | `aiRemoveBackground` clean pot cutout resized to large & miniature cards over Alps dusk | `estimateDepthMap` bokeh backdrop + warm Alps card + Corgi AI sticker + offline QR stamp |

Open [showcase/edit-04-living-card.html](showcase/edit-04-living-card.html) locally in any browser to see the self-contained interactive **Living Envelope Card** with envelope animation, confetti burst, and scratch-off secret strip.

---

## Quick Start

Requires **Node.js 18.17+** and nothing else (`npm install` is not required for runtime):

```bash
npm start
# → http://127.0.0.1:3000
```

Useful development commands:

| Command | Purpose |
| --- | --- |
| `npm start` | Start the local HTTP server with Brotli/Gzip compression and strict security headers |
| `npm run dev` | Start with Node file-watch auto-restart on server changes |
| `npm run check` | Run all 9 static checks (syntax, imports, local assets, CSP safety, zero outside hosts, env/docs parity, font licences, secrets) |
| `npm test` | Run all 9 Node unit test suites |
| `npm run test:e2e` | Run Chromium Playwright end-to-end tests *(requires optional Playwright + Chromium)* |
| `npm run test:all` | Run unit tests + E2E tests when Playwright is installed |
| `npm run showcase` | Re-generate `showcase/` demo PNGs, `showcase/edit-04-living-card.html`, and `public/og-card.png` |

---

## Included Features

### 11 Inbuilt On-Device AI Engines (`public/js/core/local-ai.js` & `public/js/core/vision.js`)
1. **AI Subject Cutout (`aiRemoveBackground`)** — 6-prototype perceptual OKLab border clustering, saliency + elliptical face protection, geodesic step-barrier flood segmentation, Guided Filter contour snapping, and color-fringe decontamination.
2. **AI Object Eraser (`aiEraseObject`)** — Multi-scale coarse-to-fine Pyramid PatchMatch texture synthesis.
3. **AI Magic Replace (`aiMagicReplace`)** — Clean mask erasure paired with lighting-harmonized procedural element synthesis.
4. **AI Super-Resolution 2× (`aiSuperUpscale`)** — Separable Lanczos-3 resampling + Iterative Back-Projection (IBP) + halo-clamped Laplacian crispening.
5. **AI Photo Expand / Outpaint (`aiOutpaintExpand`)** — Horizon- and seam-aware expansion to `16:9`, `3:2`, `1:1`, `4:5`, or `9:16`.
6. **AI Scene Background Generator (`aiGenerateBackgroundCanvas`)** — Prompt-driven 4-octave FBM clouds, sunsets, auroras, bokeh, floral scenes, marble, and peaks.
7. **AI Die-Cut Sticker Synthesizer (`aiMakeStickerCanvas`)** — Illustrated prompt stickers with smooth white vinyl contours via 2D squared Euclidean Distance Transform.
8. **AI Photo Colorizer (`aiColorizePhoto`)** — Spatial sky, botanical, and portrait priors in OKLab with luminance-guided chrominance propagation.
9. **AI Old Photo Restore (`aiRestoreOldPhoto`)** — Morphological narrow scratch/dust detection + inpainting + faded cast recovery.
10. **AI Portrait Retouch (`aiPortraitRetouch`)** — Skin-selective YCbCr frequency separation that evens skin tone while keeping natural pore detail.
11. **AI Multilingual Wish Writer (`aiWriteWishes`)** — Context-weaving card wish composer across 7 languages (`en`, `es`, `fr`, `de`, `pt`, `it`, `hi`), plus face/plate Privacy Scanner, Smart Cover Crop, Reference Grade Transfer, and Monocular Depth Bokeh.

### Pro Editing, Resizing & Creative Publishing
- **Click-to-Resize Layer Controls:** One-click percentage steps (`−25%`, `−10%`, `+10%`, `+25%`), presets (`Small`, `Medium`, `Fit`, `Fill`), continuous scale slider, exact pixel inputs, and proportion lock.
- **WebGL2 GPU Color Pipeline (`public/js/core/gl-pipeline.js`):** Real-time shader grading with CPU parity fallback, RGB & channel Tone Curves, 8-channel HSL mixer, Vibrance, Dehaze, Clarity, live RGB Histogram, and Split-Compare stage curtain.
- **Signature Tools & Exports:** Offline ISO QR Code Generator (`qr.js`), Shareable Style Recipe DNA (`PB1:...`), Photo-Filled Display Text, 4-Shot Photo Booth Strip, Retro Date Stamp, EXIF/GPS-stripped PNG/JPEG/WebP, 300-DPI Print Folded Card Sheet, and self-contained HTML5 Living Cards (`card-export.js`).

### SEO, GEO, AEO & Performance Engineering
- **HTTP Transport (`server/lib/http.js`):** Weak `ETag` + `If-None-Match` (`304 Not Modified`), on-the-fly Brotli (`br`) & Gzip compression via `node:zlib`, `Vary: Accept-Encoding`, and proper `.xml` / `.jsonld` / `.md` MIME types.
- **Crawler & AI Answer Discovery (`public/`):** Full Open Graph & Twitter preview metadata backed by `public/og-card.png`, canonical/preload/modulepreload `<link>` hints, validated inline + standalone [schema.jsonld](public/schema.jsonld) (`WebApplication`, `FAQPage`, `HowTo`), semantic pre-boot `#app` answer markup, [robots.txt](public/robots.txt), [sitemap.xml](public/sitemap.xml), [llms.txt](public/llms.txt), [llms-full.txt](public/llms-full.txt), and `/.well-known/ai-capabilities.json`.

---

## Configuration

All environment variables (optional in `.env`, documented in [.env.example](.env.example)) govern only the local static HTTP server:

| Variable | Default | Description |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Interface to bind (`0.0.0.0` for LAN access). |
| `PORT` | `3000` | HTTP listening port (`0` selects an ephemeral port). |
| `PUBLIC_DIR` | `./public` | Directory served as static web assets. |
| `TRUST_PROXY` | `false` | Set `true` only behind a trusted reverse proxy. |

---

## Project Layout

```text
.github/                   GitHub Actions CI, issue templates, PR template
docs/
  DEVELOPMENT.md           Architecture, testing, extending tools/filters/fonts/templates
  PROVIDERS.md             Detailed notes on all 11 inbuilt on-device AI algorithms
public/
  index.html               App shell, SEO/OG/Twitter metadata, preload hints, JSON-LD, AEO fallback
  robots.txt               Search & AI crawler directives
  sitemap.xml              Crawler route map
  llms.txt / llms-full.txt GEO / LLM retrieval specifications
  schema.jsonld            Standalone Schema.org structured data graph
  og-card.png              1200x630 social & Open Graph card
  css/ & fonts/            Bundled styles and SIL OFL fonts with license files
  js/
    core/                  Editor model, renderer, imaging, WebGL2, local AI, vision, QR, exports
    data/                  Templates, stickers, fonts, wishes, generated studio samples
    editor/                Modular side tools (select/resize, crop, adjust, filters, aistudio, ...)
    screens/               Home, Editor, Templates, Birthday, Projects, Batch, Privacy
server/
  index.js                 HTTP app, /api/health, /api/capabilities, /.well-known/ai-capabilities.json
  lib/                     Config (.env), HTTP compression/ETag/CSP helpers, rate limiter
  providers/               Inbuilt AI readiness manifest
scripts/
  check.js                 9-point static verification suite
  render-showcase.mjs      Generates showcase PNGs, Living Card HTML, and public/og-card.png
  test.js                  Test runner (unit / e2e / all)
showcase/                  Generated raw + edited demo outputs
tests/                     Node unit tests and Playwright E2E tests
```

---

## Documentation & Community

- [Architecture & Development Guide](docs/DEVELOPMENT.md)
- [Inbuilt AI Engines Reference](docs/PROVIDERS.md)
- [Contributing Guidelines](CONTRIBUTING.md)
- [Security Policy](SECURITY.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)
- [Changelog](CHANGELOG.md)
- [MIT License](LICENSE)
