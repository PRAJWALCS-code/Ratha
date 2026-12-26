// Thumb and index finger as a pointer in the AR view: takes small copies of the camera picture, has the hand found in them (hand.worker.js)
// and says where the pinch is in the room. Each result is turned into a direction with the place the camera had when that picture was taken,
// so turning the head while the hand is being looked for does not move the pointer.
import * as THREE from 'three';
import { createGrab } from './grab.js';
import { createCalm, createFingers, measure } from './fingers.js';

const LONG = 320;   // pixels along the long side; the model itself looks at 224 x 224
export function createPinch(renderer, { log = () => {}, gpu = false, onReady, onFail } = {}) {
  const grab = createGrab(renderer), F = createFingers(), calm = createCalm(), dir = new THREE.Vector3(0, 0, -1), eye = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), points = Array.from({ length: 21 }, () => new THREE.Vector3());
  let worker = null, ready = false, busy = false, wants = false, sentAt = 0, spare = null, job = null, ms = 60, watch = 0, tries = 0, seen = false, count = 0, told = 0; const inv = new THREE.Matrix4(), turn = [1, 0], ahead = new THREE.Vector3(), o = new THREE.Vector4();

  function load() {
    if (worker) return; const w = worker = new Worker(new URL('./hand.worker.js', import.meta.url), { type: 'module' }); const failed = why => { if (w !== worker) return; stop(); log(`finger pinch: ${why}`); onFail?.(why); };
    w.onmessage = ({ data: d }) => {
      if (w !== worker) return; if (d.failed) return failed(d.failed); if (d.ready) { ready = true; busy = false; log('finger pinch: ready'); onReady?.(); return; }
      busy = false; spare = d.px; ms += (d.ms - ms) * 0.2; count++; if (d.error) { if (!told++) log(`finger pinch: ${d.error}`); return; } if (job && wants) result(d.hand); if (count === 30 || count === 400) log(`finger pinch: ${Math.round(ms)} ms for one picture`);
    };
    w.onerror = e => failed(e.message || 'the worker did not start'); w.postMessage({ start: true, gpu });
  }
  function stop() { worker?.terminate(); worker = null; ready = busy = false; spare = job = null; F.reset(); seen = false; }

  const ray = (x, y, out) => { const u = 2 * x - 1, v = 1 - 2 * y, nx = turn[0] * u - turn[1] * v, ny = turn[1] * u + turn[0] * v; a.set(nx, ny, -1).applyMatrix4(inv); return out.set(nx, ny, 0.9).applyMatrix4(inv).sub(a).normalize(); };   // a point of the picture as a direction in the room
  function result(hand) {
    const { w, h, t } = job; inv.copy(job.inv); turn[0] = job.c; turn[1] = job.s; job = null; const now = performance.now(); let m = null;
    if (hand) { ray(0.5, 0.5, ahead); const half = Math.tan(ray(1, 0.5, b).angleTo(ahead)); m = measure(hand, w, h, w / 2 / half); } const was = F.hand, held = F.down;
    if (!F.see(now, m)) return; if (F.hand !== was) calm.reset(); o.set(0, 0, 1, 0).applyMatrix4(inv); eye.set(o.x, o.y, o.z).divideScalar(o.w);   // where the camera was
    const d = calm.next(t, ray(m.x, m.y, b).toArray()); if (!F.slipping && !(held && !F.down)) dir.fromArray(d).normalize(); seen = true;   // what the fingers held stays where it was when they began to open
    for (let i = 0; i < 21; i++) { ray(hand.at[3 * i], hand.at[3 * i + 1], points[i]); points[i].multiplyScalar(m.away / Math.max(0.3, points[i].dot(ahead))).add(eye); } api.unit = (2 * m.scale) / (turn[0] ? h : w); api.away = m.away;
  }
  const api = {
    /** `seen`: a hand is there; `down`: it pinches; `lost`: the last pinch ended because the hand left the picture; `close` 0..1: how far the fingers are shut. */
    f: F, dir, points, unit: 1, away: 0, get ready() { return ready; }, get on() { return wants; }, get ms() { return ms; }, get count() { return count; },
    set(v) { wants = v; if (v) load(); else F.reset(); }, load,
    /** Every frame, inside of it (the camera picture is only there then). angle: how the picture has to be turned to stand upright. atLeast: seconds between two pictures, for a slow phone. */
    update(f, angle, atLeast = 0) {
      grab.poll(); const now = performance.now(); F.wait(now - ms); if (!wants || !ready || !f.texture || !f.tracked) return;
      if (busy) { if (now - watch > 4000) { log('finger pinch: no answer, starting again'); stop(); if (++tries < 3) load(); else onFail?.('no answer'); } return; }
      const every = Math.max(F.seen ? 45 : 150, ms * 1.25, atLeast * 1000); if (grab.busy || now - sentAt < every) return; sentAt = now;
      const c = Math.round(Math.cos(angle)), s = Math.round(Math.sin(angle)), side = !c, W = side ? f.size.y : f.size.x, H = side ? f.size.x : f.size.y, k = LONG / Math.max(W, H), w = Math.round((W * k) / 4) * 4, h = Math.round((H * k) / 4) * 4;
      const next = { w, h, c, s, t: now, inv: f.camVP.clone().invert() };
      grab.take(f.texture, w, h, bytes => { if (!ready || busy || !wants) return; const px = spare?.byteLength === bytes.length ? spare : new ArrayBuffer(bytes.length); new Uint8Array(px).set(bytes); spare = null; job = next; busy = true; watch = performance.now(); worker.postMessage({ px, w, h, t: next.t }, [px]); }, [c, s]);
    },
    dispose() { wants = false; stop(); grab.dispose(); },
  };
  return api;
}
