// In-memory limiter: sliding per-minute window, per-day counter, and a global concurrency cap.
// Good enough for a single instance; put a shared store (Redis etc.) behind this interface to scale out.
export function createLimiter({ perMinute = 20, perDay = 300, maxConcurrent = 4, now = () => Date.now() } = {}) {
  const hits = new Map(); // key -> { stamps: number[], day: number, dayStart: number }
  let active = 0;
  const DAY = 86400000, MIN = 60000;
  const sweep = () => { const t = now(); for (const [k, v] of hits) if (t - v.dayStart > DAY && (!v.stamps.length || t - v.stamps[v.stamps.length - 1] > MIN)) hits.delete(k); };
  const timer = setInterval(sweep, 600000); timer.unref?.();
  return {
    // Returns { ok:true, release } or { ok:false, reason, retryAfter }.
    take(key) {
      const t = now();
      let e = hits.get(key);
      if (!e) { e = { stamps: [], day: 0, dayStart: t }; hits.set(key, e); }
      if (t - e.dayStart >= DAY) { e.day = 0; e.dayStart = t; }
      while (e.stamps.length && t - e.stamps[0] >= MIN) e.stamps.shift();
      if (e.stamps.length >= perMinute) return { ok: false, reason: 'minute', retryAfter: Math.max(1, Math.ceil((MIN - (t - e.stamps[0])) / 1000)) };
      if (e.day >= perDay) return { ok: false, reason: 'day', retryAfter: Math.max(1, Math.ceil((DAY - (t - e.dayStart)) / 1000)) };
      if (active >= maxConcurrent) return { ok: false, reason: 'busy', retryAfter: 3 };
      e.stamps.push(t); e.day++; active++;
      let released = false, refunded = false;
      return {
        ok: true,
        refund() {
          if (refunded) return;
          refunded = true;
          const idx = e.stamps.lastIndexOf(t);
          if (idx !== -1) e.stamps.splice(idx, 1);
          e.day = Math.max(0, e.day - 1);
        },
        release() { if (!released) { released = true; active = Math.max(0, active - 1); } },
      };
    },
    stats() { return { keys: hits.size, active }; },
    stop() { clearInterval(timer); },
  };
}
