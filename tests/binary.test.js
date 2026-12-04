import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync, spawnSync } from 'node:child_process';
import { crc32, sniffImage, readJpegMeta, setPngDpi, setJpegDpi, readDpi, makeZip, safeFileName, bytesToBase64, base64ToBytes } from '../public/js/core/binary.js';
import { openStore } from '../public/js/core/store.js';
import { exportProject, importProject } from '../public/js/core/projectio.js';
import { newDoc, createLayer } from '../public/js/core/doc.js';

const fx = (n) => new Uint8Array(fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url)));

test('crc32 matches zlib', () => {
  const data = new TextEncoder().encode('The quick brown fox jumps over the lazy dog');
  assert.equal(crc32(data), zlib.crc32 ? zlib.crc32(Buffer.from(data)) : 0x414fa339);
  assert.equal(crc32(new Uint8Array(0)), 0);
  const a = data.subarray(0, 10), b = data.subarray(10);
  assert.equal(crc32(b, crc32(a)), crc32(data), 'incremental crc');
});

test('sniffImage identifies types and dimensions from bytes, ignoring file names', () => {
  const cases = [['scene.png', 'png', 1200, 800], ['scene.jpg', 'jpeg', 1200, 800], ['scene.webp', 'webp', 1200, 800], ['tiny.gif', 'gif', 13, 7], ['tiny.bmp', 'bmp', 13, 7], ['tiny.png', 'png', 13, 7], ['tiny.webp', 'webp', 13, 7], ['tiny-lossy.webp', 'webp', 13, 7], ['scene-gps.jpg', 'jpeg', 1200, 800], ['scene-orient6.jpg', 'jpeg', 600, 400]];
  for (const [file, type, w, h] of cases) {
    const s = sniffImage(fx(file));
    assert.ok(s, `${file} not recognised`);
    assert.equal(s.type, type, file); assert.equal(s.width, w, `${file} width`); assert.equal(s.height, h, `${file} height`);
  }
  assert.equal(sniffImage(fx('not-an-image.png')), null, 'html disguised as png is rejected');
  assert.equal(sniffImage(new Uint8Array(4)), null);
  assert.equal(sniffImage(null), null);
  const bomb = sniffImage(fx('bomb.png'));
  assert.equal(bomb.width, 60000); assert.equal(bomb.height, 60000);
  assert.equal(sniffImage(new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0, 0, 0, 0])).type, 'avif');
  assert.equal(sniffImage(new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0])).type, 'heic');
});

test('readJpegMeta finds GPS and orientation without decoding', () => {
  const g = readJpegMeta(fx('scene-gps.jpg'));
  assert.equal(g.hasExif, true); assert.equal(g.hasGps, true); assert.equal(g.orientation, 1);
  const o = readJpegMeta(fx('scene-orient6.jpg'));
  assert.equal(o.hasExif, true); assert.equal(o.hasGps, false); assert.equal(o.orientation, 6);
  const plain = readJpegMeta(fx('scene.jpg'));
  assert.equal(plain.hasGps, false);
  assert.deepEqual(readJpegMeta(fx('scene.png')), { hasExif: false, hasGps: false, orientation: 1 });
});

test('readJpegMeta survives truncated and corrupted data', () => {
  const full = fx('scene-gps.jpg');
  for (const n of [3, 12, 40, 80, 200]) assert.doesNotThrow(() => readJpegMeta(full.subarray(0, n)));
  const bad = full.slice(); for (let i = 20; i < 120; i++) bad[i] = (i * 37) & 255;
  assert.doesNotThrow(() => readJpegMeta(bad));
});

test('setPngDpi writes a valid pHYs chunk and replaces an existing one', () => {
  const png = fx('scene.png'), out = setPngDpi(png, 300);
  assert.equal(readDpi(out), 300);
  assert.equal(readDpi(setPngDpi(out, 150)), 150);
  assert.equal(sniffImage(out).width, 1200);
  const n = [...Buffer.from(out).toString('latin1').matchAll(/pHYs/g)].length; assert.equal(n, 1);
  const r = spawnSync('python3', ['-c', 'import sys;from PIL import Image;im=Image.open(sys.argv[1]);im.load();print(im.size, im.info.get("dpi"))', writeTmp('dpi.png', out)], { encoding: 'utf8' });
  if (r.status === 0) assert.match(r.stdout, /\(1200, 800\) \(299\.9\d*, 299\.9\d*\)|\(1200, 800\) \(300/);
});

test('setJpegDpi patches or inserts JFIF density and the file still decodes', () => {
  const jpg = fx('scene.jpg'), out = setJpegDpi(jpg, 300);
  assert.equal(readDpi(out), 300);
  const noJfif = fx('scene-gps.jpg'), out2 = setJpegDpi(noJfif, 220);
  assert.equal(readDpi(out2), 220);
  assert.equal(readJpegMeta(out2).hasGps, true, 'EXIF kept (we only change density)');
  const r = spawnSync('python3', ['-c', 'import sys;from PIL import Image;im=Image.open(sys.argv[1]);im.load();print(im.size, im.info.get("dpi"))', writeTmp('dpi.jpg', out2)], { encoding: 'utf8' });
  if (r.status === 0) assert.match(r.stdout, /\(1200, 800\)/);
});

function writeTmp(name, bytes) { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pbz-')); const p = path.join(d, name); fs.writeFileSync(p, bytes); return p; }

test('makeZip produces an archive that standard tools accept', () => {
  const files = [{ name: 'a.txt', data: new TextEncoder().encode('hello') }, { name: 'dir/b.bin', data: fx('tiny.png') }, { name: 'ünï.txt', data: new TextEncoder().encode('utf8 name') }, { name: 'empty.txt', data: new Uint8Array(0) }];
  const zipPath = writeTmp('t.zip', makeZip(files, new Date(2026, 10, 21, 12, 30, 10)));
  const un = spawnSync('unzip', ['-t', zipPath], { encoding: 'utf8' });
  if (un.error) { console.log('unzip not installed - skipping external check'); return; }
  assert.equal(un.status, 0, un.stdout + un.stderr);
  assert.match(un.stdout, /No errors detected/);
  const listing = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8' }).split('\n').filter(Boolean);
  assert.deepEqual(listing.sort(), ['a.txt', 'dir/b.bin', 'empty.txt', 'ünï.txt'].sort());
  const py = spawnSync('python3', ['-c', 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(z.read("a.txt").decode(), z.testzip())', zipPath], { encoding: 'utf8' });
  if (py.status === 0) assert.equal(py.stdout.trim(), 'hello None');
});

test('safeFileName strips path tricks and de-duplicates', () => {
  const used = new Set();
  assert.equal(safeFileName('../../etc/passwd', used), '.._.._etc_passwd'.replace(/^\.+/, ''));
  assert.equal(safeFileName('a:b*c?.png', used), 'a_b_c_.png');
  assert.equal(safeFileName('photo.png', used), 'photo.png');
  assert.equal(safeFileName('Photo.png', used), 'Photo-2.png');
  assert.equal(safeFileName('', used), 'image');
  assert.equal(safeFileName('.hidden', used), 'hidden');
});

test('base64 helpers round-trip large buffers', () => {
  const big = new Uint8Array(200000); for (let i = 0; i < big.length; i++) big[i] = (i * 31) & 255;
  assert.deepEqual(base64ToBytes(bytesToBase64(big)), big);
});

import { readZip } from '../public/js/core/binary.js';

test('readZip round-trips our own archives and verifies CRCs', async () => {
  const files = [{ name: 'project.json', data: new TextEncoder().encode('{"a":1}') }, { name: 'assets/a1.png', data: fx('tiny.png') }, { name: 'empty.txt', data: new Uint8Array(0) }];
  const out = await readZip(makeZip(files));
  assert.deepEqual(out.map((f) => f.name), ['project.json', 'assets/a1.png', 'empty.txt']);
  assert.deepEqual(out[1].data, fx('tiny.png'));
  const bad = makeZip(files); bad[bad.indexOf(0x7b) + 2] ^= 0xff; // corrupt a payload byte
  await assert.rejects(() => readZip(bad), /damaged/);
});

test('readZip opens deflate archives made by other tools and rejects junk, encrypted and oversized archives', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pbz-'));
  const py = spawnSync('python3', ['-c', 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_DEFLATED);z.writestr("hello.txt","hello "*500);z.writestr("sub/b.txt","bee");z.close()', path.join(d, 'x.zip')]);
  if (py.status === 0) {
    const out = await readZip(new Uint8Array(fs.readFileSync(path.join(d, 'x.zip'))));
    assert.equal(new TextDecoder().decode(out[0].data), 'hello '.repeat(500)); assert.equal(out[1].name, 'sub/b.txt');
    await assert.rejects(() => readZip(new Uint8Array(fs.readFileSync(path.join(d, 'x.zip'))), { maxTotal: 100 }), /too large/);
  }
  await assert.rejects(() => readZip(new Uint8Array(100)), /not a valid ZIP/);
  await assert.rejects(() => readZip(makeZip([{ name: 'a', data: new Uint8Array(5) }, { name: 'b', data: new Uint8Array(5) }]), { maxEntries: 1 }), /not supported/);
});

test('exportProject and importProject preserve project thumbnails and assets', async () => {
  const s1 = await openStore();
  const imgBytes = fx('tiny.png');
  const imgBlob = new Blob([imgBytes], { type: 'image/png' });
  const thumbBlob = new Blob([imgBytes], { type: 'image/png' });
  await s1.putAsset({ id: 'a1', kind: 'image', blob: imgBlob, width: 13, height: 7 });
  const doc = newDoc({ width: 400, height: 400, name: 'Thumb Check' });
  doc.layers.push(createLayer('image', { assetId: 'a1', srcW: 13, srcH: 7, x: 200, y: 200, w: 200, h: 108 }));
  await s1.saveProject(doc, thumbBlob);

  const memAssets = { blob: (id) => (id === 'a1' ? imgBlob : null), get: (id) => (id === 'a1' ? { kind: 'image' } : null) };
  const archive = await exportProject(s1, memAssets, doc);

  const s2 = await openStore();
  const res = await importProject(archive, s2);
  assert.equal(res.hasThumb, true);
  assert.equal(res.photos, 1);
  const imported = await s2.getProject(res.id);
  assert.ok(imported.thumb && imported.thumb.size === imgBytes.length);
  assert.ok(await s2.getAsset('a1'));
});
