# Security Policy

## Privacy & Architecture Model

PixelBloom Studio processes all photos, AI filters, masks, exports, and project storage **100% inside the user's browser**:

- **Strict Content Security Policy:** `default-src 'self'`, `script-src 'self'`, `connect-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`.
- **No External AI Uploads:** `/api/ai/*` endpoints explicitly reject requests with HTTP `410 inbuilt_on_device`.
- **Safe Static File Resolution:** `resolveStatic` in `server/lib/http.js` normalizes paths and blocks directory traversal, null bytes, backslashes, and escapes outside `PUBLIC_DIR`.
- **Clean Exports:** Raster downloads re-encode canvases cleanly without preserving camera EXIF or GPS coordinates.
- **No Unescaped User HTML:** Static CSP checks (`npm run check`) scan client JS for `innerHTML`, `eval`, inline handlers, and accidental secret tokens.

## Reporting a Vulnerability

If you discover a security issue (such as XSS in template/SVG/HTML export sanitization, path traversal in `server/lib/http.js`, CSP bypasses, or unsafe file validation):

1. Please **do not** disclose exploit details in a public issue before a fix is ready.
2. Report privately via the repository's **GitHub Security Advisories** tab (*Security → Advisories → Report a vulnerability*) or contact the repository maintainer directly.
3. Include steps to reproduce, the affected file/version, and potential impact. We will acknowledge receipt promptly and ship a tested fix as quickly as possible.
