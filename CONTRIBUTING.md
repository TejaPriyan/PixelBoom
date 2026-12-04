# Contributing to PixelBloom Studio

Thank you for helping improve PixelBloom Studio! Because the studio is intentionally **zero-dependency, build-free, and 100% local-first**, please keep the architecture constraints below in mind before submitting changes.

## Core Principles

1. **Zero external runtime dependencies:** Use standard browser ES Modules (`public/`) and Node.js built-in modules (`server/`, `scripts/`).
2. **Zero external hosts or API keys:** Never add third-party CDNs, analytics snippets, external web fonts, cloud AI calls, or API keys in `public/` or `server/`.
3. **Strict CSP & XSS safety:** Never inject untrusted text via `innerHTML`, `eval`, `new Function`, or inline executable `<script>` tags. Build DOM nodes with `h()` from `public/js/ui/dom.js`.
4. **Offline fonts require licenses:** Any bundled font in `public/fonts/` must include a matching SIL Open Font License text file under `public/fonts/licenses/OFL-<family>.txt`.
5. **Keep docs & `.env.example` synchronized:** Any new server `env.VAR` reference must be added to `.env.example` and `README.md`.

## Local Development Workflow

```bash
# 1. Start the local server (no install needed)
npm start

# 2. Verify all static security, asset, import, and CSP checks
npm run check

# 3. Run the Node unit test suite
npm test

# 4. Re-generate showcase PNGs and Open Graph image when changing samples or local AI
npm run showcase
```

For deeper guides on adding editor tools, filters, templates, fonts, or languages, see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Pull Request Checklist

- Changes stay build-free and dependency-free.
- `npm run check` passes cleanly (`0` problems).
- `npm test` passes across all unit test files.
- Relevant unit tests were added or updated for new behavior or bug fixes.
