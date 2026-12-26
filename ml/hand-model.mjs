// A made-up hand for the tests: 21 joints like MediaPipe's, in metres, with thumb and index finger `gap` metres apart.
// The wrist is below, the palm looks at the camera, y points down as in a picture.
const PALM = [[0, 0], [-0.022, -0.02], [-0.04, -0.042], [0, 0], [0, 0], [-0.026, -0.088], [0, 0], [0, 0], [0, 0], [-0.004, -0.092], [-0.004, -0.135], [-0.004, -0.16], [-0.004, -0.18], [0.016, -0.086], [0.018, -0.125], [0.019, -0.15], [0.02, -0.168], [0.034, -0.076], [0.04, -0.105], [0.043, -0.124], [0.045, -0.14]];
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
/** fist: all fingers rolled in, their tips near the palm. turn: radians round the forearm, `lean`: round the line of sight. */
export function handModel({ gap = 0.06, fist = false, turn = 0, lean = 0, size = 1 } = {}) {
  const p = PALM.map(([x, y]) => [x, y, 0]), meet = [-0.045, -0.125, -0.045], half = gap / 2;
  p[4] = [meet[0] - half * 0.8, meet[1] + half * 0.6, meet[2]]; p[8] = [meet[0] + half * 0.8, meet[1] - half * 0.6, meet[2]]; p[3] = mix(p[2], p[4], 0.55); p[6] = mix(p[5], p[8], 0.45); p[6][1] -= 0.014; p[7] = mix(p[6], p[8], 0.55); p[7][1] -= 0.006;
  if (fist) { [5, 9, 13, 17].forEach(k => { const [x, y] = p[k]; p[k + 1] = [x, y + 0.004, -0.035]; p[k + 2] = [x, y + 0.03, -0.034]; p[k + 3] = [x, y + 0.034, -0.012]; }); p[3] = [-0.03, -0.06, -0.035]; p[4] = [-0.014, -0.062, -0.042]; }
  const ct = Math.cos(turn), st = Math.sin(turn), cl = Math.cos(lean), sl = Math.sin(lean);
  return p.map(([x, y, z]) => { const X = (x * ct + z * st) * size, Z = (z * ct - x * st) * size, Y = y * size; return [X * cl - Y * sl, X * sl + Y * cl, Z]; });
}
/** The same hand as the detector would report it, held at (x, y, away) metres before a camera with `focal` pixels, W x H; `noise` in pixels. */
export function handResult(joints, { x = 0, y = 0.05, away = 0.4, W = 320, H = 180, focal = 230, noise = 0, rnd = Math.random } = {}) {
  const at = new Float32Array(63), size = new Float32Array(63), r = () => (rnd() - 0.5) * 2 * noise;
  joints.forEach(([a, b, c], i) => { const d = away + c; at.set([((a + x) / d * focal + W / 2 + r()) / W, ((b + y) / d * focal + H / 2 + r()) / H, c], 3 * i); size.set([a + r() * 0.0005, b + r() * 0.0005, c + r() * 0.001], 3 * i); });
  return { at, size };
}
