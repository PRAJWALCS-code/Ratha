// What thumb and index finger do, from the 21 points of a hand (MediaPipe's numbering). No drawing and no three.js in here: `npm test` runs it.
//
// A pinch begins when the two tips meet and ends when they part a good deal wider, so a trembling hand does not let go.
// The gap is measured against the size of the palm, which makes it the same for near and far, large and small hands.
// The limits come from open hand-tracking projects (see README) and were checked on photos of real hands: pinches measure 0.19 to 0.39 with `curl` 1.03 to 1.39,
// open hands 0.57 to 1.10, and fists have a `curl` of 0.83 to 0.87. What MediaPipe calls "world" points are used to see a hand that points away from the eye.
export const PINCH = {
  near: 0.37, sure: 0.24,         // gap / palm at which it closes (twice running), and at which once is enough
  wide: [0.47, 0.55], more: 0.24, // it opens this much wider than its tightest moment, within these limits
  ready: 0.45,                    // the hand has to be this open once before its first pinch: a fist that comes into view is none
  start: 0.68,                    // from here the ring begins to close
  curl: 0.95,                     // index tip to wrist / index knuckle to wrist: below this the finger is rolled in, as in a fist
  again: 250,                     // milliseconds after which the next pinch may begin: a single one is sometimes seen as two
  lost: 400, gone: 250,           // milliseconds without a hand: a pinch survives this long, an open hand is forgotten
  reach: [0.12, 0.95],            // metres from the camera: the wearer's own hand
  slip: 0.14,                     // this far open again, the fingers are about to let go: what they hold stands still
  leap: 0.34,                     // a jump by this part of the picture within one result is another hand
};
const THUMB = 4, INDEX = 8, WRIST = 0, KNUCKLE = 5, MIDDLE = 9;
const gap3 = (p, a, b) => Math.hypot(p[3 * a] - p[3 * b], p[3 * a + 1] - p[3 * b + 1], p[3 * a + 2] - p[3 * b + 2]);

/** Measures one hand. `at`: points in the picture, 0..1; `size`: the same in metres; W, H: the picture; focal: its focal length in pixels. */
export function measure({ at, size }, W, H, focal) {
  let ax = 0, ay = 0, bx = 0, by = 0; for (let i = 0; i < 21; i++) { ax += at[3 * i] * W; ay += at[3 * i + 1] * H; bx += size[3 * i]; by += size[3 * i + 1]; } ax /= 21; ay /= 21; bx /= 21; by /= 21;
  let up = 0, down = 0; for (let i = 0; i < 21; i++) { const x = size[3 * i] - bx, y = size[3 * i + 1] - by; up += (at[3 * i] * W - ax) * x + (at[3 * i + 1] * H - ay) * y; down += x * x + y * y; }
  const scale = up / (down || 1), palm = gap3(size, WRIST, MIDDLE) || 0.09;   // scale: pixels per metre at the hand
  const flat = Math.hypot((at[3 * THUMB] - at[3 * INDEX]) * W, (at[3 * THUMB + 1] - at[3 * INDEX + 1]) * H) / Math.max(1, scale);
  return { gap: (0.6 * flat + 0.4 * gap3(size, THUMB, INDEX)) / palm, away: focal / Math.max(1, scale), scale, curl: gap3(size, INDEX, WRIST) / (gap3(size, KNUCKLE, WRIST) || 1),
    x: 0.6 * at[3 * THUMB] + 0.4 * at[3 * INDEX], y: 0.6 * at[3 * THUMB + 1] + 0.4 * at[3 * INDEX + 1], cx: ax / W, cy: ay / H };   // the thumb is the steadier one of the two
}

/** Follows one hand from result to result. `see(t, m)`: t in milliseconds, m from `measure` or null. */
export function createFingers(P = PINCH) {
  const f = { seen: false, down: false, lost: false, close: 0, gap: 1, slipping: false, since: 0, ended: -1e9, edge: false }; let last = -1e9, ready = false, hits = 0, tight = 1, prev = 1, x = 0, y = 0, id = 0;
  const forget = () => { f.seen = f.slipping = f.edge = false; f.close = 0; ready = false; hits = 0; };
  f.see = (t, m) => {
    if (m && (m.away < P.reach[0] || m.away > P.reach[1])) m = null; if (m && f.seen && t - last < 400 && Math.hypot(m.cx - x, m.cy - y) > P.leap) { if (f.down) m = null; else forget(); }
    if (!m) return false; if (!f.seen) id++;
    last = t; x = m.cx; y = m.cy; f.seen = true; f.gap = m.gap; f.close = Math.min(1, Math.max(0, (P.start - m.gap) / (P.start - P.near))); f.edge = Math.min(m.x, m.y, 1 - m.x, 1 - m.y) < 0.06;
    if (!f.down) {
      if (m.gap > P.ready) ready = true; const shut = ready && t - f.ended > P.again && m.gap <= P.near && m.curl > P.curl; hits = shut ? hits + 1 : 0;
      if (shut && (hits > 1 || (m.gap <= P.sure && prev <= P.ready + 0.1))) { f.down = true; f.lost = false; f.since = t; tight = m.gap; hits = 0; }
    } else {
      if (m.gap < tight) tight = m.gap; else tight += (Math.min(m.gap, tight + 0.1) - tight) * 0.04; const wide = Math.min(P.wide[1], Math.max(P.wide[0], tight + P.more)); f.slipping = m.gap > tight + P.slip;
      hits = m.gap >= wide ? hits + 1 : 0; if (hits > 1 || m.gap >= wide + 0.15) { f.down = f.slipping = false; f.ended = t; hits = 0; }
    }
    prev = m.gap; return true;
  };
  /** Every frame: has the hand been away for too long? */
  f.wait = t => { if (!f.seen) return; const away = t - last; if (f.down) { if (away > P.lost) { f.down = false; f.lost = true; f.ended = t; forget(); } } else if (away > P.gone) forget(); };
  f.reset = () => { f.down = false; f.lost = true; forget(); }; Object.defineProperty(f, 'hand', { get: () => id }); return f;
}

/** The One Euro filter (Casiez, Roussel, Vogel 2012): calm while the hand rests, quick when it moves. Works on a list of numbers. */
export function createCalm({ rest = 0.9, beta = 4, speed = 1 } = {}) {
  let v = null, d = null, at = 0; const a = (cut, dt) => { const r = 2 * Math.PI * cut * dt; return r / (r + 1); };
  return { reset() { v = null; }, next(t, now) {
    if (!v || t - at > 500) { v = [...now]; d = now.map(() => 0); at = t; return v; } const dt = Math.max(0.005, (t - at) / 1000); at = t;
    d = d.map((o, i) => o + ((now[i] - v[i]) / dt - o) * a(speed, dt)); const k = a(rest + beta * Math.hypot(...d), dt); return (v = v.map((o, i) => o + (now[i] - o) * k));
  } };
}
