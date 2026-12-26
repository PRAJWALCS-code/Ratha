// The live view: what one eye in the headset sees, sent to the screens that watch it (src/pages/live.js, through the server).
// It costs the phone nothing while nobody watches. Otherwise a small copy of the picture is made a few times a second and
// packed as video by the phone's own video chip (WebCodecs); a browser that cannot do that sends single JPEG pictures.
//
// One picture is one binary message: byte 0 = 1 if it can be shown without the ones before it, byte 1 = how it is packed
// (see KINDS), then width and height (two bytes each, high byte first), then the data.
import * as THREE from 'three';
import { on } from '../core/state.js';
import { send, sendPicture, waiting } from '../core/net.js';
import { createGrab } from './grab.js';

export const KINDS = ['jpeg', 'h264', 'vp8'], HEAD = 6;
export const CODEC = { h264: 'avc1.42E01F', vp8: 'vp8' };
const STEPS = [{ px: 580_000, fps: 20, rate: 3_000_000 }, { px: 400_000, fps: 15, rate: 1_500_000 }, { px: 190_000, fps: 12, rate: 650_000 }, { px: 120_000, fps: 8, rate: 350_000 }];   // from good to thrifty

/** `slowAt`: a frame that took longer than this (in seconds) was a slow one. `onWatched(n)`: one more screen watches, now n. */
export function createLive(renderer, { kind, title, onWatched, slowAt = 1 / 24, log = () => {} }) {
  const grab = createGrab(renderer); let on_ = false, n = 0, plain = false, t = 0, step = 0, enc = null, how = 0, whole = true, wholeAt = -1e9, count = 0, page = null, paging = false, asked = false, again = 0, busy = false, target = null, slow = 0, late = 0, good = 0, need = 12; const bad = new Set();   // ways of packing that failed on this phone
  const announce = () => send({ type: 'view', view: on_ ? { kind, title: typeof title === 'function' ? title() : title } : null });
  const offs = [
    on('connection', ok => { n = 0; if (ok && on_) announce(); }),
    on('watched', m => { const was = n; n = m.n || 0; plain = !!m.plain; if (n) askWhole(); else shut(); if (!!was !== !!n) log(n ? 'live view: somebody watches' : 'live view: nobody watches any more'); if (n && !was) fresh(); if (n > was) onWatched?.(n); }),
  ];
  const fresh = () => { step = slow = late = good = 0; need = 12; };
  function askWhole() { if (performance.now() - wholeAt > 350) whole = true; else setTimeout(() => { whole = true; }, 350); }

  // ---------- packing ----------
  function shut() { const e = enc; enc = null; try { if (e && e.state !== 'closed') e.close(); } catch { /* it was closed */ } }
  function fail(why) { if (how) { bad.add(how); log(`live view: ${KINDS[how]} does not work here (${why})`); } shut(); how = 0; whole = true; }
  async function open(w, h) {   // the first way of packing that works here
    if (busy) return; busy = true;
    try {
      let found = 0; const S = STEPS[step];
      if (!plain && window.VideoFrame) {
        const ways = [[1, 'prefer-hardware'], [1, 'no-preference'], [2, 'no-preference']].filter(([i]) => !bad.has(i)).map(([i, chip]) => [i, { codec: CODEC[KINDS[i]], width: w, height: h, bitrate: S.rate, framerate: S.fps, latencyMode: 'realtime', hardwareAcceleration: chip, ...(i === 1 ? { avc: { format: 'annexb' } } : {}) }]);
        const can = await Promise.all(ways.map(([, cfg]) => Promise.race([VideoEncoder.isConfigSupported(cfg).then(r => r.supported).catch(() => false), new Promise(r => setTimeout(r, 1200, null))])));   // null: no answer yet
        if (!n || !on_) return; const pick = can.indexOf(true);
        if (pick >= 0) {
          const [i, cfg] = ways[pick], e = new VideoEncoder({ output: c => { if (e !== enc) return; e.seen = true; const m = packed(i, c.type === 'key', w, h, c.byteLength); c.copyTo(m.subarray(HEAD)); if (!sendPicture(m)) whole = true; }, error: x => { if (e === enc) fail(x.message); } });
          e.configure(cfg); Object.assign(e, { w, h, fps: S.fps, fed: 0, t0: 0, seen: false }); shut(); enc = e; found = i;
        } else { shut(); if (can.includes(null)) again = performance.now() + 8000; else { bad.add(1); bad.add(2); } }
      }
      if (how !== found || !count) log(`live view: ${KINDS[found]}, ${w} x ${h}, ${S.fps} a second`); how = found; whole = true;
    } catch (e) { fail(e.message); } finally { busy = false; }
  }
  function packed(i, key, w, h, size) { const m = new Uint8Array(HEAD + size); m[0] = key ? 1 : 0; m[1] = i; m[2] = w >> 8; m[3] = w & 255; m[4] = h >> 8; m[5] = h & 255; return m; }
  function pack(bytes, w, h) {
    if (!n || !on_) return; count++;
    if (!plain && window.VideoEncoder && bad.size < 2 && performance.now() > again) {
      if (!enc || enc.state !== 'configured' || enc.w !== w || enc.h !== h || enc.fps !== STEPS[step].fps) { open(w, h); if (busy || !enc || enc.w !== w || enc.h !== h) return; }
      if (how) {
        const now = performance.now(); if (!enc.fed++) enc.t0 = now; else if (!enc.seen && enc.fed > 8 && now - enc.t0 > 2500) return fail('nothing comes out');
        const key = whole || now - wholeAt > 6000; if (key) { whole = false; wholeAt = now; }
        try { const f = new VideoFrame(bytes, { format: 'RGBX', codedWidth: w, codedHeight: h, timestamp: Math.round(now * 1000) }); enc.encode(f, { keyFrame: key }); f.close(); } catch (e) { fail(e.message); } return;
      }
    }
    if (paging) return; paging = true;   // one at a time
    if (!page) { page = new Worker(new URL('./jpeg.worker.js', import.meta.url), { type: 'module' }); page.onmessage = ({ data: d }) => { paging = false; if (d.error) return log(`live view: ${d.error}`); if (!n) return; const m = packed(0, true, d.w, d.h, d.jpeg.byteLength); m.set(new Uint8Array(d.jpeg), HEAD); sendPicture(m); }; page.onerror = () => { paging = false; }; }
    const px = bytes.slice().buffer; page.postMessage({ px, w, h }, [px]);
  }
  /** Whole blocks of 16 pixels, which every video chip can take. */
  const sizeFor = aspect => { const h = Math.sqrt(STEPS[step].px / aspect); return [Math.max(160, Math.round((h * aspect) / 16) * 16), Math.max(160, Math.round(h / 16) * 16)]; };

  return {
    /** Tells the server whether there is something to see. */
    set(v) {
      if (v === on_) return; on_ = v; if (!v) { n = 0; shut(); } announce();
      if (v && !asked && window.VideoEncoder) { asked = true; VideoEncoder.isConfigSupported({ codec: CODEC.h264, width: 800, height: 720 }).catch(() => {}); }   // the browser may need seconds to answer this for the first time: ask before anybody watches
    },
    get on() { return on_; }, get watched() { return on_ ? n : 0; }, get how() { return KINDS[how]; }, get step() { return step; }, /** It can still save something: as long as that is so, a slow phone should not take it from the wearer's own picture. */ get givesWay() { return on_ && n > 0 && step < 2; }, get sent() { return count; }, retitle() { if (on_) announce(); },
    /** Every frame, with the time since the last one. True when a picture is due; then call `canvas` or draw into `spyOn(…)` and call `texture`. */
    due(dt) {
      grab.poll(); if (!on_ || !n) return false; const S = STEPS[step];
      // the phone comes first: when its own pictures come late or the network is full, the live view gets thriftier
      slow = dt > slowAt ? slow + dt : Math.max(0, slow - dt * 0.5); const full = waiting() > 60_000 || (enc && enc.encodeQueueSize > 2); late = full ? late + dt : Math.max(0, late - dt * 0.3);
      good = full || dt > slowAt ? Math.max(0, good - dt * 4) : good + dt;
      if ((slow > 1.5 && step < 2) || (late > 1.5 && step < STEPS.length - 1)) { step++; slow = late = good = 0; need = Math.min(120, need * 1.6); log(`live view: thriftier, step ${step}`); }
      else if (good > need && step) { step--; good = 0; log(`live view: better again, step ${step}`); }   // the more often it had to save, the longer it waits before it tries again
      t += dt; if (full || grab.busy || busy || t < 1 / S.fps - 0.004) return false; t = t > 0.3 ? 0 : t - 1 / S.fps; return true;
    },
    canvas(x, y, W, H) { const [w, h] = sizeFor(W / H); grab.canvas(x, y, W, H, w, h, pack); },
    spyOn(aspect) { const [w, h] = sizeFor(aspect); if (!target) { target = new THREE.WebGLRenderTarget(w, h, { colorSpace: renderer.outputColorSpace, stencilBuffer: false, samples: 0 }); target.isXRRenderTarget = true; } else if (target.width !== w || target.height !== h) target.setSize(w, h); return target; },   // drawn like the screen, colours and all
    texture() { grab.take(target.texture, target.width, target.height, pack); },
    dispose() { this.set(false); offs.forEach(f => f()); shut(); page?.terminate(); page = null; grab.dispose(); target?.dispose(); },
  };
}
