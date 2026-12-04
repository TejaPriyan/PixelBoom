#!/usr/bin/env node
// Static sanity checks. They need no browser and no installed packages, and finish in a few seconds:
//   node scripts/check.js        (or: npm run check)
// What they catch: syntax errors, broken imports, missing files, anything that would load from another website,
// settings that are read by the server but not documented, fonts without a licence, and secrets that were pasted into the source.
// What they do not replace: the tests (npm test, npm run test:e2e), which exercise the app itself.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const rel = (p) => path.relative(root, p).split(path.sep).join('/');
const read = (p) => fs.readFileSync(p, 'utf8');
const exists = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
// Good enough for a lint: drop /* block */ and // line comments (a // right after a colon is part of a web address and stays).
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

function walk(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.git')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, exts, out); else if (!exts || exts.includes(path.extname(e.name))) out.push(p);
  }
  return out;
}

const JS = [...walk(path.join(root, 'server'), ['.js', '.mjs']), ...walk(path.join(pub, 'js'), ['.js', '.mjs']), ...walk(path.join(root, 'scripts'), ['.js', '.mjs']), ...walk(path.join(root, 'tests'), ['.js', '.mjs'])];
const APP_JS = JS.filter((f) => !f.startsWith(path.join(root, 'tests')));
const results = [];
const check = async (name, fn) => { const warnings = [], problems = (await fn(warnings)) || []; results.push({ name, problems, warnings }); };

// ---------------------------------------------------------------- 1. every script parses
await check('JavaScript syntax', async () => {
  const bad = [], queue = [...JS];
  const one = (f) => new Promise((res) => { const p = spawn(process.execPath, ['--check', f], { stdio: ['ignore', 'ignore', 'pipe'] }); let err = ''; p.stderr.on('data', (d) => { err += d; }); p.on('close', (code) => { if (code) bad.push(`${rel(f)}: ${err.split('\n').find((l) => /Error/.test(l)) || 'syntax error'}`); res(); }); });
  await Promise.all(Array.from({ length: 8 }, async () => { while (queue.length) await one(queue.shift()); }));
  return bad.sort();
});

// ---------------------------------------------------------------- 2. every relative import points at a real file
await check('Imports resolve to real files', () => {
  const bad = [], re = [
    /(?:^|[\s;}])(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]/g,
    /(?:^|[\s;}])import\s*['"]([^'"]+)['"]/g,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
    /new\s+URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url/g,
  ];
  for (const f of JS) {
    const src = read(f);
    for (const r of re) for (const m of src.matchAll(r)) {
      const spec = m[1];
      if (!/^(\.{1,2}\/|\/)/.test(spec)) continue; // bare names (node:fs, playwright) are not ours to check
      const target = spec.startsWith('/') ? path.join(pub, spec) : path.resolve(path.dirname(f), spec);
      if (spec.startsWith('/') && !f.startsWith(pub) && !f.startsWith(path.join(root, 'tests'))) continue;
      if (!exists(target)) bad.push(`${rel(f)} → ${spec}`);
    }
  }
  return bad;
});

// ---------------------------------------------------------------- 3. files that pages, styles and the manifest point at exist
await check('Pages, styles and manifest point at files that exist', () => {
  const bad = [], seen = new Set();
  const test = (from, ref, base) => {
    if (!ref || /^(data:|#|mailto:|blob:)/.test(ref) || /^https?:/.test(ref)) return;
    const clean = ref.split('#')[0].split('?')[0]; if (!clean) return;
    const target = (clean === '/' || clean === './' || clean === '.') ? path.join(pub, 'index.html') : clean.startsWith('/') ? path.join(pub, clean) : path.resolve(base, clean), key = from + '→' + target; if (seen.has(key)) return; seen.add(key);
    if (!exists(target)) bad.push(`${rel(from)} → ${ref}`);
  };
  const html = path.join(pub, 'index.html'); for (const m of read(html).matchAll(/\b(?:href|src)\s*=\s*"([^"]+)"/g)) test(html, m[1], pub);
  for (const m of read(html).matchAll(/<meta\s[^>]*\b(?:name|property)=["'](?:og:image|twitter:image)["'][^>]*\bcontent=["']([^"']+)["']/gi)) test(html, m[1], pub);
  for (const f of ['robots.txt', 'sitemap.xml', 'llms.txt', 'llms-full.txt', 'schema.jsonld', 'og-card.png']) if (!exists(path.join(pub, f))) bad.push(`public/${f} is missing (needed for SEO/GEO/AEO discovery)`);
  for (const f of walk(path.join(pub, 'css'), ['.css'])) for (const m of read(f).matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) test(f, m[1], path.dirname(f));
  const man = path.join(pub, 'manifest.webmanifest');
  if (exists(man)) {
    const mp = JSON.parse(read(man));
    for (const i of [...(mp.icons || []), ...(mp.screenshots || [])]) test(man, i.src, pub);
  }
  return bad;
});

// ---------------------------------------------------------------- 4. nothing is loaded from another website
await check('No outside hosts: no CDN scripts, web fonts, analytics or remote fetches', (warn) => {
  const bad = [];
  const stripJsonLd = (src) => src.replace(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi, '');
  const html = read(path.join(pub, 'index.html'));
  for (const m of stripJsonLd(html).matchAll(/https?:\/\/[^\s"')]+/g)) if (!/^https?:\/\/www\.w3\.org\//.test(m[0])) bad.push(`public/index.html mentions ${m[0]}`);
  for (const m of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    for (const u of m[1].matchAll(/https?:\/\/[^\s"')]+/g)) if (!/^https?:\/\/(?:schema\.org|opensource\.org|www\.w3\.org)(?:\/|$)/.test(u[0])) bad.push(`public/index.html JSON-LD mentions ${u[0]}`);
  }
  for (const f of [path.join(pub, 'manifest.webmanifest'), ...walk(path.join(pub, 'css'), ['.css'])]) {
    for (const m of read(f).matchAll(/https?:\/\/[^\s"')]+/g)) if (!/^https?:\/\/www\.w3\.org\//.test(m[0])) bad.push(`${rel(f)} mentions ${m[0]}`);
  }
  const links = new Set();
  for (const f of APP_JS) {
    const src = read(f);
    for (const m of src.matchAll(/\b(?:fetch|importScripts|Worker|EventSource|WebSocket|sendBeacon)\(\s*['"`]\s*(?:https?:)?\/\/[^'"`]+/g)) bad.push(`${rel(f)} loads ${m[0].replace(/\s+/g, ' ')}`);
    for (const m of src.matchAll(/\bimport\(\s*['"]https?:[^'"]+/g)) bad.push(`${rel(f)} imports ${m[0]}`);
    for (const m of stripComments(src).matchAll(/https?:\/\/[^\s'"`)]+/g)) if (!/w3\.org|localhost|127\.0\.0\.1|\$\{/.test(m[0])) links.add(`${m[0]} (${rel(f)})`);
  }
  if (links.size) warn.push(`${links.size} outside web address(es) appear in the code as text or links only (nothing is fetched from them): ${[...links].slice(0, 6).join('; ')}`);
  return bad;
});

// ---------------------------------------------------------------- 5. patterns that the Content-Security-Policy would block, or that put secrets in the browser
await check('Browser code is CSP-safe and holds no secrets', () => {
  const bad = [];
  for (const f of walk(path.join(pub, 'js'), ['.js'])) {
    const src = stripComments(read(f));
    if (/\beval\s*\(|new\s+Function\s*\(|\bsetTimeout\(\s*['"`]|\bsetInterval\(\s*['"`]|document\.write\s*\(/.test(src)) bad.push(`${rel(f)} uses eval-style code`);
    if (/\bon(?:click|load|error|input|change|submit)\s*=\s*['"]/.test(src)) bad.push(`${rel(f)} sets an inline event-handler attribute`);
    if (/process\.env|API_KEY|STABILITY_|PHOTOROOM_/.test(src)) bad.push(`${rel(f)} mentions a server secret or environment variable`);
    // innerHTML may only receive our own static SVG markup, never text that came from a person
    for (const m of src.matchAll(/(?:innerHTML|insertAdjacentHTML\([^,]+,)\s*=?\s*([^;\n]{0,80})/g)) if (!/svg|iconSvg/i.test(m[1]) && !/^\s*['"`]{2}\s*$/.test(m[1]) && !/^\s*''/.test(m[1])) bad.push(`${rel(f)} writes HTML: ${m[0].trim().slice(0, 60)}`);
  }
  const html = read(path.join(pub, 'index.html'));
  const stripJsonLd = html.replace(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi, (_, body) => {
    try { JSON.parse(body); } catch { bad.push('public/index.html has invalid JSON-LD structured data'); }
    return '';
  });
  if (/<script(?![^>]*\bsrc=)[^>]*>[^<]/i.test(stripJsonLd)) bad.push('public/index.html has an inline <script> (the policy blocks it)');
  const scPath = path.join(pub, 'schema.jsonld');
  if (exists(scPath)) { try { JSON.parse(read(scPath)); } catch { bad.push('public/schema.jsonld is invalid JSON'); } }
  return bad;
});

// ---------------------------------------------------------------- 6. branding is easy to change and well formed
await check('Branding settings (public/js/config.js)', async (warn) => {
  const bad = [], { BRAND } = await import(pathToFileURL(path.join(pub, 'js', 'config.js')).href), hex = /^#[0-9a-f]{6}$/i;
  for (const k of ['name', 'short', 'tagline']) if (!BRAND[k] || typeof BRAND[k] !== 'string') bad.push(`BRAND.${k} is missing`);
  for (const k of ['primary', 'primaryInk', 'accent', 'sun', 'mint', 'ink']) if (!hex.test(BRAND.colors?.[k] || '')) bad.push(`BRAND.colors.${k} must be a #rrggbb colour`);
  if (!Array.isArray(BRAND.swatches) || BRAND.swatches.length < 8 || BRAND.swatches.some((c) => !hex.test(c))) bad.push('BRAND.swatches must list at least 8 #rrggbb colours');
  const title = /<title>([^<]*)<\/title>/.exec(read(path.join(pub, 'index.html')))?.[1], man = JSON.parse(read(path.join(pub, 'manifest.webmanifest')));
  if (title !== BRAND.name) warn.push(`index.html <title> ("${title}") differs from BRAND.name ("${BRAND.name}"): change both when renaming`);
  if (man.name !== BRAND.name || man.short_name !== BRAND.short) warn.push('manifest.webmanifest name/short_name differ from BRAND: change them when renaming');
  return bad;
});

// ---------------------------------------------------------------- 7. every setting the server reads is documented
await check('Every server setting is listed in .env.example and README.md', (warn) => {
  const bad = [], names = new Set();
  for (const f of walk(path.join(root, 'server'), ['.js'])) for (const m of read(f).matchAll(/\benv\.([A-Z][A-Z0-9_]+)/g)) names.add(m[1]);
  const example = exists(path.join(root, '.env.example')) ? read(path.join(root, '.env.example')) : null, readme = exists(path.join(root, 'README.md')) ? read(path.join(root, 'README.md')) : null;
  if (example === null) bad.push('.env.example is missing'); if (readme === null) bad.push('README.md is missing');
  for (const n of [...names].sort()) {
    if (example !== null && !new RegExp(`^#?\\s*${n}\\s*=`, 'm').test(example)) bad.push(`${n} is read by the server but not in .env.example`);
    if (readme !== null && !readme.includes(n)) bad.push(`${n} is read by the server but not described in README.md`);
  }
  if (example !== null) for (const m of example.matchAll(/^#?\s*([A-Z][A-Z0-9_]+)\s*=/gm)) if (!names.has(m[1])) warn.push(`.env.example lists ${m[1]}, which the server does not read`);
  if (example !== null && /^(?:STABILITY|PHOTOROOM)_API_KEY[ \t]*=[ \t]*\S/m.test(example)) bad.push('.env.example must not contain a real key');
  for (const f of ['docs/PROVIDERS.md', 'docs/DEVELOPMENT.md']) if (!exists(path.join(root, f))) bad.push(`${f} is missing (the app and README point to it)`);
  return bad;
});

// ---------------------------------------------------------------- 8. fonts are bundled with their licences
await check('Fonts are bundled with licences', () => {
  const bad = [], dir = path.join(pub, 'fonts');
  for (const f of fs.readdirSync(dir).filter((n) => /\.(ttf|otf|woff2?)$/i.test(n))) {
    const fam = f.split(/[-_.]/)[0].toLowerCase(), lic = path.join(dir, 'licenses', `OFL-${fam}.txt`);
    if (!exists(lic)) bad.push(`${f} has no licence file (expected public/fonts/licenses/OFL-${fam}.txt)`); else if (!/OPEN FONT LICENSE/i.test(read(lic))) bad.push(`${rel(lic)} does not look like the SIL Open Font License`);
  }
  return bad;
});

// ---------------------------------------------------------------- 9. no secrets in the source, and the usual files are ignored
await check('No secrets in the source; .env is ignored', (warn) => {
  const bad = [], rules = [[/\bsk-[A-Za-z0-9_-]{24,}/, 'looks like an API key (sk-…)'], [/Bearer\s+[A-Za-z0-9._-]{24,}/, 'looks like a bearer token'], [/\bAKIA[0-9A-Z]{16}\b/, 'looks like a cloud access key'], [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'contains a private key']];
  const files = [...walk(root, ['.js', '.mjs', '.md', '.json', '.html', '.css', '.txt', '.webmanifest', '.example', '.py', '.svg']), ...[path.join(root, '.env.example')].filter(exists)];
  for (const f of new Set(files)) { if (rel(f).startsWith('public/fonts/')) continue; const src = read(f); for (const [re, what] of rules) if (re.test(src)) bad.push(`${rel(f)} ${what}`); }
  const gi = exists(path.join(root, '.gitignore')) ? read(path.join(root, '.gitignore')) : '';
  if (!/^\.env\s*$/m.test(gi)) bad.push('.gitignore must list .env');
  if (exists(path.join(root, '.env'))) warn.push('A .env file exists here. It holds your keys: never commit it or send it to anyone (the packaging script leaves it out).');
  return bad;
});

// ---------------------------------------------------------------- report
let failed = 0;
for (const r of results) {
  console.log(`${r.problems.length ? '✗' : '✓'} ${r.name}`);
  for (const p of r.problems) { console.log(`    - ${p}`); failed++; }
  for (const w of r.warnings) console.log(`    ! ${w}`);
}
console.log(failed ? `\n${failed} problem(s) found.` : `\nAll ${results.length} checks passed.`);
process.exit(failed ? 1 : 0);
