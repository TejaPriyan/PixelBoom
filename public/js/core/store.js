// Local persistence: projects, photos/masks, style recipes and settings, kept in this browser's IndexedDB.
// If IndexedDB is unavailable (some private modes) everything falls back to memory and `persistent` is false so the UI can say so.
import { docAssetIds, validateDoc, uid } from './doc.js';

const DB_NAME = 'pixelbloom', DB_VER = 1, STORES = ['projects', 'assets', 'presets', 'kv'];

function promisify(req) { return new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); }); }

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
    let req; try { req = indexedDB.open(DB_NAME, DB_VER); } catch (e) { return reject(e); }
    req.onupgradeneeded = () => { const db = req.result; for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: s === 'kv' ? 'key' : 'id' }); };
    req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); req.onblocked = () => reject(new Error('blocked'));
    setTimeout(() => reject(new Error('IndexedDB timeout')), 4000);
  });
}

function dbBackend(db) {
  const tx = (store, mode = 'readonly') => db.transaction(store, mode).objectStore(store);
  return {
    persistent: true,
    get: (s, k) => promisify(tx(s).get(k)), put: (s, v) => promisify(tx(s, 'readwrite').put(v)), del: (s, k) => promisify(tx(s, 'readwrite').delete(k)),
    all: (s) => promisify(tx(s).getAll()), keys: (s) => promisify(tx(s).getAllKeys()), clear: (s) => promisify(tx(s, 'readwrite').clear()),
  };
}
function memBackend() {
  const m = Object.fromEntries(STORES.map((s) => [s, new Map()])), keyOf = (s, v) => (s === 'kv' ? v.key : v.id);
  return {
    persistent: false,
    get: async (s, k) => m[s].get(k), put: async (s, v) => { m[s].set(keyOf(s, v), v); }, del: async (s, k) => { m[s].delete(k); },
    all: async (s) => [...m[s].values()], keys: async (s) => [...m[s].keys()], clear: async (s) => { m[s].clear(); },
  };
}

export async function openStore() {
  let be; try { be = dbBackend(await openDb()); await be.keys('kv'); } catch { be = memBackend(); }
  const saved = new Set(); // asset ids known to be in the store (avoid rewriting big blobs on every autosave)

  const api = {
    get persistent() { return be.persistent; },
    // ---- projects
    async listProjects() {
      const rows = await be.all('projects');
      return rows.map((r) => ({ id: r.id, name: r.doc.name, updatedAt: r.updatedAt, createdAt: r.doc.createdAt, width: r.doc.width, height: r.doc.height, kind: r.doc.kind, thumb: r.thumb || null, layers: r.doc.layers.length })).sort((a, b) => b.updatedAt - a.updatedAt);
    },
    async getProject(id) { const r = await be.get('projects', id); if (!r) return null; return { ...r, doc: validateDoc(r.doc) }; },
    async saveProject(doc, thumb) {
      const prev = await be.get('projects', doc.id); doc.updatedAt = Date.now();
      await be.put('projects', { id: doc.id, doc: JSON.parse(JSON.stringify(doc)), thumb: thumb || prev?.thumb || null, updatedAt: doc.updatedAt });
    },
    async renameProject(id, name) { const r = await be.get('projects', id); if (!r) return; r.doc.name = String(name).slice(0, 80) || 'Untitled design'; r.updatedAt = Date.now(); await be.put('projects', r); },
    async duplicateProject(id) {
      const r = await be.get('projects', id); if (!r) return null; const doc = validateDoc(r.doc); doc.id = uid('p'); doc.name = (doc.name + ' copy').slice(0, 80); doc.createdAt = Date.now();
      await api.saveProject(doc, r.thumb); return doc.id;
    },
    async deleteProject(id) { await be.del('projects', id); await api.gc(); },
    // ---- assets
    async putAsset(rec) { if (saved.has(rec.id)) return; await be.put('assets', { id: rec.id, kind: rec.kind, blob: rec.blob, width: rec.width, height: rec.height }); saved.add(rec.id); },
    async getAsset(id) { const r = await be.get('assets', id); if (r) saved.add(id); return r || null; },
    // Remove stored photos/masks that no saved project references any more.
    async gc() {
      const keep = new Set(); for (const r of await be.all('projects')) for (const id of docAssetIds(validateDoc(r.doc))) keep.add(id);
      for (const id of await be.keys('assets')) if (!keep.has(id)) { await be.del('assets', id); saved.delete(id); }
    },
    // ---- style recipes
    async listPresets() { return (await be.all('presets')).sort((a, b) => a.createdAt - b.createdAt); },
    async savePreset(p) { const rec = { id: p.id || uid('r'), name: String(p.name || 'My recipe').slice(0, 40), createdAt: p.createdAt || Date.now(), adjust: p.adjust || {}, filter: p.filter || { id: 'none', amount: 100 }, curves: p.curves || null, hsl: p.hsl || null }; await be.put('presets', rec); return rec; },
    async deletePreset(id) { await be.del('presets', id); },
    // ---- settings
    async getSetting(key, fallback = null) { const r = await be.get('kv', key); return r ? r.value : fallback; },
    async setSetting(key, value) { await be.put('kv', { key, value }); },
    // ---- privacy
    async clearAll() { for (const s of STORES) await be.clear(s); saved.clear(); },
    async usage() {
      let estimate = null; try { estimate = await navigator.storage?.estimate?.(); } catch { /* not supported */ }
      const projects = (await be.keys('projects')).length, assets = (await be.all('assets')).reduce((n, a) => n + (a.blob?.size || 0), 0);
      return { projects, assetBytes: assets, quota: estimate?.quota || null, used: estimate?.usage || null };
    },
  };
  return api;
}
