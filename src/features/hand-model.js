// The model that finds hands (MediaPipe Hand Landmarker, 7.8 MB). A copy in public/models on the laptop is used if there is one (start.bat fetches it),
// otherwise Google's address: once, after that the browser keeps it for as long as the laptop has the same address.
const PLACES = ['/models/hand_landmarker.task', 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'];

/** Fetches a file, but gives up on a network that does not answer. */
async function load(url) {
  const stop = new AbortController(); let t = setTimeout(() => stop.abort(), 9000);
  try { const r = await fetch(url, { signal: stop.signal }); if (!r.ok) return null; clearTimeout(t); t = setTimeout(() => stop.abort(), 90_000); const b = await r.arrayBuffer(); return b.byteLength > 1e6 ? b : null; /* less is the server's start page instead of the file */ } catch { return null; } finally { clearTimeout(t); }
}
export async function handModel() {
  const store = await globalThis.caches?.open('ratha-models').catch(() => null);
  for (const url of PLACES) {
    const kept = await store?.match(url).catch(() => null); if (kept) return new Uint8Array(await kept.arrayBuffer());
    const b = await load(url); if (!b) continue; await store?.put(url, new Response(b.slice(0))).catch(() => {}); return new Uint8Array(b);
  }
  throw new Error('the hand model could not be loaded: it needs internet once');
}

/** The library reports how it is used to Google every minute (no pictures). Nobody was asked about that here, so it stays off. Call it before the finder is made. */
export function noReports() {
  if (globalThis.fetch.quiet) return; const real = globalThis.fetch;
  globalThis.fetch = Object.assign((what, how) => (new URL(what?.url || what, location.href).hostname === 'odml.pa.googleapis.com' ? Promise.reject(new TypeError('usage reports are off')) : real(what, how)), { quiet: true });
}
