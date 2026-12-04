#!/usr/bin/env node
// Runs the tests with Node's built-in test runner. No packages are needed for the unit tests.
//
//   npm test                         unit tests: fast, no browser, no packages
//   npm run test:e2e                 browser tests: drive the real app in headless Chromium (needs Playwright, see docs/DEVELOPMENT.md)
//   npm run test:all                 both
//   node scripts/test.js e2e mobile  only the browser test files whose name contains "mobile"
//   node scripts/test.js unit --test-name-pattern="auto enhance"   extra flags go to `node --test`
//
// Each test file runs in its own Node process, a few at a time; the output of a file is shown when it finishes, in full if it failed.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), mode = ['unit', 'e2e', 'all'].includes(args[0]) ? args.shift() : 'all';
const flags = args.filter((a) => a.startsWith('-')), filters = args.filter((a) => !a.startsWith('-'));
const list = (dir, re) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => re.test(f)).sort().map((f) => path.join(dir, f)) : []);
const pick = (files) => files.filter((f) => !filters.length || filters.some((x) => path.relative(root, f).includes(x)));

const hasPlaywright = (() => { try { createRequire(import.meta.url).resolve('playwright'); return true; } catch { return false; } })();
const groups = [];
if (mode !== 'e2e') groups.push({ name: 'unit tests', files: pick(list(path.join(root, 'tests'), /\.test\.(js|mjs)$/)), parallel: Math.max(1, Math.min(4, os.cpus().length)) });
if (mode !== 'unit') {
  if (hasPlaywright) groups.push({ name: 'browser tests', files: pick(list(path.join(root, 'tests', 'e2e'), /\.test\.mjs$/)), parallel: Math.max(1, Math.min(3, Math.floor(os.cpus().length / 2))) });
  else if (mode === 'e2e') { console.error('The browser tests need Playwright and a Chromium build, which are not installed.\nSee "Browser tests" in docs/DEVELOPMENT.md (npm i -D playwright && npx playwright install chromium).'); process.exit(2); }
  else console.log('Browser tests SKIPPED: Playwright is not installed (see docs/DEVELOPMENT.md). Only the unit tests were run.\n');
}

const runFile = (file) => new Promise((resolve) => {
  const started = Date.now(), p = spawn(process.execPath, ['--test', '--test-reporter=spec', ...flags, file], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  p.on('close', (code) => resolve({ file, code, out, secs: (Date.now() - started) / 1000 }));
});

let failed = 0, total = 0;
for (const g of groups) {
  if (!g.files.length) { console.log(`No ${g.name} matched.`); continue; }
  console.log(`Running ${g.files.length} file(s) of ${g.name}…`);
  const queue = [...g.files];
  await Promise.all(Array.from({ length: g.parallel }, async () => {
    while (queue.length) {
      const r = await runFile(queue.shift()); total++;
      console.log(`${r.code ? '✗' : '✓'} ${path.relative(root, r.file)} (${r.secs.toFixed(1)}s)`);
      if (r.code) { failed++; console.log(r.out.split('\n').map((l) => '    ' + l).join('\n')); }
    }
  }));
}
console.log(failed ? `\n${failed} of ${total} test file(s) failed.` : `\nAll ${total} test file(s) passed.`);
process.exit(failed ? 1 : 0);
