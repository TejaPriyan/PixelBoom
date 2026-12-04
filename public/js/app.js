// Shared application context: storage, photo assets, renderer, the editor model, the AI client, and actions used by several screens.
import { openStore } from './core/store.js';
import { createAssetStore } from './core/assets.js';
import { createRenderer } from './core/render.js';
import { createEditor } from './core/editor.js';
import { createApi } from './core/api.js';
import { newDoc, createLayer, validateDoc, docAssetIds } from './core/doc.js';
import { toast, pickFiles } from './ui/dom.js';
import { LIMITS } from './config.js';

export async function createApp() {
  const store = await openStore();
  const assets = createAssetStore(store);
  const renderer = createRenderer({ assets });
  const editor = createEditor({ assets, renderer, store });
  const api = createApi({ store });
  const app = {
    store, assets, renderer, editor, api, pendingTool: null,
    go(hash) { if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = hash; },

    // Validate + decode picked files. Problems are reported per file and never abort the others.
    async importFiles(files, { quiet = false } = {}) {
      const out = []; let gps = false, shrunk = false;
      for (const f of files.slice(0, LIMITS.batchMax)) {
        try { const info = await assets.addFile(f); gps ||= !!info.meta?.hasGps; shrunk ||= info.resized; out.push(info); }
        catch (e) { toast(`${f.name || 'That file'}: ${e.message}`, { type: 'error', timeout: 8000 }); }
      }
      if (!quiet && gps) toast('This photo has location (GPS) data. PixelBloom never includes it in exports.', { timeout: 7000 });
      if (!quiet && shrunk) toast('A very large photo was reduced to 6000 px on its long side so it edits smoothly.', { timeout: 6000 });
      return out;
    },
    async pickPhotos({ multiple = false } = {}) { const files = await pickFiles({ accept: 'image/*', multiple }); return files.length ? app.importFiles(files) : []; },

    // A design the size of the photo with the photo filling it (the "edit a photo" starting point).
    photoDoc(info, name) {
      const k = Math.min(1, 2400 / Math.max(info.width, info.height)), W = Math.max(16, Math.round(info.width * k)), H = Math.max(16, Math.round(info.height * k));
      const doc = newDoc({ width: W, height: H, kind: 'photo', name: String(name || info.name || 'Photo').replace(/\.[a-z0-9]+$/i, '').slice(0, 60) || 'Photo' });
      doc.layers.push(createLayer('image', { assetId: info.id, srcW: info.width, srcH: info.height, x: W / 2, y: H / 2, w: W, h: H, name: 'Photo' }));
      return doc;
    },
    async openDoc(doc, { select = null, tool = null } = {}) {
      app.pendingTool = tool; const d = validateDoc(doc); assets.prune(docAssetIds(d)); editor.load(d, { select }); await editor.save({ force: true }).catch(() => {}); app.go('#/editor/' + editor.doc.id);
    },
    // Home / templates shortcut: pick a photo, then open it in the editor (optionally straight into a tool).
    async startWithPhoto({ tool = null, files = null } = {}) {
      const infos = files ? await app.importFiles(files) : await app.pickPhotos();
      if (!infos.length) return false;
      await app.openDoc(app.photoDoc(infos[0]), { select: null, tool }); return true;
    },
    async openProject(id) {
      const rec = await store.getProject(id); if (!rec) { toast('That project could not be found.', { type: 'error' }); return false; }
      assets.prune(docAssetIds(rec.doc)); const missing = await assets.ensure([...docAssetIds(rec.doc)]);
      editor.load(rec.doc);
      if (missing.length) toast(`${missing.length} photo${missing.length > 1 ? 's' : ''} used by this project could not be loaded. Affected layers are shown as empty photo spots.`, { type: 'error', timeout: 9000 });
      return true;
    },
  };
  return app;
}
