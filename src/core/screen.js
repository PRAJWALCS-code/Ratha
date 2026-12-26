// Shows the live view of a headset on a canvas: takes the binary pictures of src/xr/live.js apart and unpacks them.
import { on } from './state.js';
import { send } from './net.js';
import { CODEC, HEAD, KINDS } from '../xr/live.js';

export function createScreen(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  let plain = !window.VideoDecoder, failed = 0;   // over plain http from another computer the browser offers no video decoder: ask for single pictures
  let id = null, dec = null, asked = 0, last = 0, stamp = 0, n = 0;
  const ask = () => { if (!id || performance.now() - asked < 600) return; asked = performance.now(); send({ type: 'watch', id, plain }); };
  const drop = () => { const d = dec; dec = null; try { if (d && d.state !== 'closed') d.close(); } catch { /* it was closed */ } };
  /** The decoder is there but does not manage this video. After a few tries: single pictures. */
  function fail() { drop(); if (++failed >= 3) { plain = true; asked = -1e9; } ask(); }
  function draw(picture, w, h) { if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } ctx.drawImage(picture, 0, 0, w, h); picture.close(); last = performance.now(); n++; }
  function feed(buf) {
    if (!id) return; const b = new Uint8Array(buf); if (b.length <= HEAD) return; const key = !!(b[0] & 1), kind = KINDS[b[1]], w = (b[2] << 8) | b[3], h = (b[4] << 8) | b[5], data = b.subarray(HEAD), mine = id;
    if (kind === 'jpeg') { drop(); createImageBitmap(new Blob([data], { type: 'image/jpeg' })).then(p => (id === mine ? draw(p, w, h) : p.close())).catch(() => {}); return; }
    if (!CODEC[kind]) return;
    if (!dec || dec.state !== 'configured' || dec.kind !== kind || dec.w !== w || dec.h !== h || dec.decodeQueueSize > 12) {   // new, changed, or so far behind that it had better start again
      if (!key) return ask(); drop(); if (plain) return ask();
      try { const d = new VideoDecoder({ output: f => { if (d !== dec) return f.close(); failed = d.fed = 0; draw(f, w, h); }, error: () => { if (d === dec) fail(); } }); d.configure({ codec: CODEC[kind], optimizeForLatency: true, ...(kind === 'h264' ? { hardwareAcceleration: 'prefer-software' } : {}) });   // the video chip of a Windows laptop may hold a few pictures back
        dec = Object.assign(d, { kind, w, h, fed: 0 }); } catch { return fail(); }
    }
    try { dec.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: (stamp += 33_000), data })); if (++dec.fed > 60) fail(); } catch { fail(); }
  }
  const off = on('picture', feed);
  return {
    /** Which headset to show, or null. */
    watch(v) { if (v === id) return; drop(); id = v; last = 0; asked = -1e9; if (v) ask(); else send({ type: 'watch', id: null }); },
    /** The server forgot everything about this screen: say it again. */
    again() { const v = id; id = null; if (v) this.watch(v); },
    get id() { return id; }, get pictures() { return n; }, /** Milliseconds since the last picture; Infinity before the first. */ get age() { return last ? performance.now() - last : Infinity; }, ask,
    dispose() { off(); if (id) send({ type: 'watch', id: null }); id = null; drop(); },
  };
}
