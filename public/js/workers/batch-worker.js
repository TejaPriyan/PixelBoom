// Background worker for Batch edit: does the pixel work off the main thread so the page stays responsive and a job can be cancelled.
// It never touches the network or any storage; it only receives pixels and sends edited pixels back.
import { runLook } from '../core/batchjob.js';

self.onmessage = (e) => {
  const m = e.data;
  try { const out = runLook(m); self.postMessage({ id: m.id, ...out }, [out.buffer]); }
  catch (err) { self.postMessage({ id: m.id, error: String(err?.message || err) }); }
};
