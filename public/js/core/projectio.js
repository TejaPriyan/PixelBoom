// Project files (.pbloom): a ZIP with project.json and the photos. Lets people back up, move or share a project without any server.
import { makeZip, readZip, sniffImage } from './binary.js';
import { docAssetIds, validateDoc, uid } from './doc.js';

const EXT = { png: 'png', jpeg: 'jpg', webp: 'webp', gif: 'gif', bmp: 'bmp', avif: 'avif' };
const FORMAT = 'pixelbloom-project';
export const MAX_PROJECT_BYTES = 400 * 1024 * 1024;

export async function exportProject(store, assets, doc) {
  const files = [], meta = { format: FORMAT, version: 1, app: 'PixelBloom Studio', exportedAt: new Date().toISOString(), assets: {} };
  for (const id of docAssetIds(doc)) {
    let blob = assets.blob(id), kind = assets.get(id)?.kind || 'image';
    if (!blob) { const rec = await store.getAsset(id); blob = rec?.blob || null; kind = rec?.kind || kind; }
    if (!blob) continue;
    const bytes = new Uint8Array(await blob.arrayBuffer()), info = sniffImage(bytes);
    files.push({ name: `assets/${id}.${EXT[info?.type] || 'bin'}`, data: bytes }); meta.assets[id] = { kind };
  }
  const saved = store ? await store.getProject(doc.id).catch(() => null) : null;
  if (saved?.thumb) {
    const tb = new Uint8Array(await saved.thumb.arrayBuffer()), ti = sniffImage(tb);
    if (ti) files.push({ name: `thumb.${EXT[ti.type] || 'jpg'}`, data: tb });
  }
  files.unshift({ name: 'project.json', data: new TextEncoder().encode(JSON.stringify({ ...meta, doc })) });
  return new Blob([makeZip(files)], { type: 'application/zip' });
}

// Returns the id of the new project. A new id is always used so importing never overwrites an existing project.
export async function importProject(file, store) {
  if (!file || file.size > MAX_PROJECT_BYTES) throw new Error(`Project files can be at most ${Math.round(MAX_PROJECT_BYTES / 1048576)} MB.`);
  const entries = await readZip(new Uint8Array(await file.arrayBuffer()), { maxEntries: 400, maxTotal: MAX_PROJECT_BYTES * 2 });
  const pj = entries.find((e) => e.name === 'project.json'); if (!pj) throw new Error('This is not a PixelBloom project file (project.json is missing).');
  let parsed; try { parsed = JSON.parse(new TextDecoder().decode(pj.data)); } catch { throw new Error('The project data in this file is damaged.'); }
  if (parsed?.format !== FORMAT) throw new Error('This is not a PixelBloom project file.');
  const doc = validateDoc(parsed.doc), want = docAssetIds(doc);
  let loaded = 0;
  for (const e of entries) {
    const m = /^assets\/([A-Za-z0-9_-]{1,64})\.[a-z0-9]+$/.exec(e.name); if (!m || !want.has(m[1])) continue;
    const info = sniffImage(e.data); if (!info) continue; // anything that is not a real image is ignored
    await store.putAsset({ id: m[1], kind: parsed.assets?.[m[1]]?.kind === 'mask' ? 'mask' : 'image', blob: new Blob([e.data], { type: info.mime }), width: info.width, height: info.height }); loaded++;
  }
  const te = entries.find((e) => /^thumb\.[a-z0-9]+$/.test(e.name));
  const ti = te ? sniffImage(te.data) : null;
  const thumb = ti ? new Blob([te.data], { type: ti.mime }) : null;
  doc.id = uid('p'); doc.createdAt = Date.now();
  await store.saveProject(doc, thumb);
  return { id: doc.id, name: doc.name, photos: loaded, expected: want.size, hasThumb: !!thumb };
}
