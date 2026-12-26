// Four more vehicles for the AR view: helicopter, jet, drone and rocket launcher. Generic designs, no copies of real ones.
// They have no sensors in the backend and the AI was not trained on them: they are here to be looked at, inside and out.
//   build(node)   node(name, pivot) gives the Batch of a part that moves by itself; `b.tag` names the piece that what follows belongs to
//   the rest      the same form as in kits.js
import * as THREE from 'three';
import { KIND } from './surfaces.js';
import { ALU, BOX, BRASS, COPPER, CREAM, DARKSTEEL, FRAME, FUEL, GLASS, HOTMETAL, RED, RUBBER, SCREEN, SEAT, SHELL, STEEL, V, ball, bolts, both, box, cyl, group, instruments, loft, lugs, radio, rbox, ring, roadWheel, roundOf, seat, shell, towHook, tube, turned, tyre, wheel, wing } from './shapes.js';
import { shafts, steering } from './kits.js';

const paint = (color, rough = 0.8) => ({ color, rough, metal: 0.05, kind: KIND.PAINT }), coat = (color, rough = 0.46) => ({ color, rough, metal: 0.22, kind: KIND.PAINT }), plain = (color, rough = 0.6) => ({ color, rough, metal: 0.1, kind: KIND.METAL });
const HOLE = { color: 0x0b0b09, rough: 1, metal: 0, kind: KIND.RUBBER };   // what is seen where a lid was
const sides = f => Object.fromEntries([['R', 'right', 1], ['L', 'left', -1]].map(a => f(...a)));
/** A section of a body anywhere between two of its sections. */
const sect = (S, x) => { let i = 0; while (i < S.length - 2 && S[i + 1][0] > x) i++; const a = S[i], b = S[i + 1], t = (x - a[0]) / (b[0] - a[0]); return a.map((v, k) => (k ? v + ((b[k] ?? 2) - v) * t : x)); };
const cut = (S, a, b) => [sect(S, a), ...S.filter(s => s[0] < a - 0.01 && s[0] > b + 0.01), sect(S, b)];   // the sections from x = a back to b
const full = S => S.map(s => [s[0], s[1], s[2], s[3], s[4] ?? 2]);
/** The same body with many more sections on a smooth curve through the given ones, without overshooting them. */
function flowing(list, step = 0.2) {
  const S = full(list), n = S.length, t = [0]; for (let i = 1; i < n; i++) t.push(t[i - 1] + Math.hypot(S[i][0] - S[i - 1][0], S[i][2] - S[i - 1][2], S[i][3] - S[i - 1][3]));
  const slopes = S[0].map((_, c) => {
    const d = t.slice(1).map((v, i) => (S[i + 1][c] - S[i][c]) / (v - t[i])), m = S.map((__, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
    if (c === 0) { if (Math.abs(S[1][2] - S[0][2]) > Math.abs(S[1][0] - S[0][0])) m[0] = 0; } return m;   // a blunt nose starts off square to the axis
  });
  const out = []; for (let i = 0; i < n - 1; i++) { const h = t[i + 1] - t[i], k = Math.max(2, Math.round(h / step)); for (let j = 0; j < k; j++) { const u = j / k, a = 1 + u * u * (2 * u - 3), b = u * (1 - u) * (1 - u), e = u * u * (3 - 2 * u), f = u * u * (u - 1); out.push(S[i].map((v, c) => a * v + b * h * slopes[c][i] + e * S[i + 1][c] + f * h * slopes[c][i + 1])); } }
  out.push(S[n - 1]); return out;
}

/** A gas turbine lying along x, its air intake in front: fan, compressor, burner, turbine, exhaust. */
function turbine(b, [x, y, z], L, R, { blades = 14, fan = true } = {}) {
  const at = f => x + L * (0.5 - f), rings = (f0, f1, n, r, look, t = 0.012) => { for (let i = 0; i < n; i++) b.add(ring(r, t, 'x', 5, 26), look, [at(f0 + ((f1 - f0) * i) / Math.max(1, n - 1)), y, z]); };
  b.add(turned([[0.14 * L, 0.01], [0.09 * L, R * 0.2], [0, R * 0.3]], 16), CREAM, [at(0.1), y, z]);
  const blade = box(0.015 * L, R * 0.66, R * 0.2).translate(0, R * 0.62, 0); if (fan) for (let i = 0; i < blades; i++) b.add(blade, ALU, [at(0.09), y, z], [(i / blades) * Math.PI * 2, 0.5, 0]);
  b.add(turned([[at(0.02) - x, R], [at(0.02) - x, R * 0.94], [at(0.2) - x, R * 0.94], [at(0.2) - x, R]], 26), ALU, [x, y, z]);
  b.add(turned([[0.5 - 0.2, R * 0.98], [0.5 - 0.26, R * 0.86], [0.5 - 0.42, R * 0.7], [0.5 - 0.5, R * 0.72]].map(([f, r]) => [f * L, r]), 24), STEEL, [x, y, z]); rings(0.24, 0.42, 5, R * 0.8, DARKSTEEL);
  b.add(turned([[0, R * 0.78], [-0.03, R * 0.84], [-0.15, R * 0.84], [-0.19, R * 0.72]].map(([f, r]) => [f * L, r]), 24), COPPER, [x, y, z]); rings(0.53, 0.65, 2, R * 0.85, BRASS, 0.015);
  b.add(turned([[-0.19, R * 0.74], [-0.24, R * 0.86], [-0.34, R * 0.86], [-0.5, R * 0.64]].map(([f, r]) => [f * L, r]), 24), HOTMETAL, [x, y, z]); rings(0.72, 0.9, 3, R * 0.84, DARKSTEEL);
  b.add(cyl(R * 0.56, R * 0.6, 0.02, 20, 'x'), DARKSTEEL, [at(0.995), y, z]);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; b.add(tube([[at(0.46), y + Math.cos(a) * R * 0.72, z + Math.sin(a) * R * 0.72], [at(0.5), y + Math.cos(a) * R * 0.96, z + Math.sin(a) * R * 0.96], [at(0.56), y + Math.cos(a) * R * 0.86, z + Math.sin(a) * R * 0.86]], R * 0.03, 8, 5), BRASS); }
  b.add(rbox(L * 0.24, R * 0.34, R * 0.7, 0.02), BOX, [at(0.36), y - R * 0.88, z]); both(s => b.add(tube([[at(0.24), y - R * 0.7, z + s * R * 0.5], [at(0.4), y - R * 0.5, z + s * R * 0.86], [at(0.7), y - R * 0.1, z + s * R * 0.9]], R * 0.035, 16, 6), ALU));
}
const boxes = (...list) => list.map(([id, a, b]) => ({ id, a, b }));

// ---------- helicopter ----------
const HB = flowing([[4.35, 1.5, 0.06, 0.08], [4.15, 1.52, 0.36, 0.46, 2.2], [3.5, 1.68, 0.68, 0.86, 2.5], [2.5, 1.92, 0.98, 1.08, 2.8], [0.8, 2.0, 1.06, 1.14, 3.2], [-1.3, 2.0, 1.04, 1.1, 3.2], [-2.5, 2.22, 0.78, 0.78, 2.7], [-3.25, 2.42, 0.5, 0.44, 2.3]]);
const TB = flowing([[-3.2, 2.42, 0.5, 0.44, 2.3], [-5.4, 2.66, 0.31, 0.27, 2.1], [-7.9, 2.92, 0.2, 0.17]]);
const HELI = {
  info: { id: 'HELI', name: 'KESTREL', role: 'Utility Helicopter' }, air: true, camo: [0x353c27, 0x2a2d20], tall: 4.1, turretName: ['Camera ball', 'turn it'],
  spin: { rotor: ['y', 26], tail: ['z', 58] }, engine: 'rotor',
  build(node) {
    const P = coat(0x4d5639), D = coat(0x30342a), h = node('hull'), lamps = { front: [], rear: [] };
    h.add(loft(HB, 56), P); [3.0, 1.9, -1.15, -2.0].forEach(x => { const s = sect(HB, x), n = 22, g = cyl(0.012, 0.012, 0.014, 5); for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, c = Math.cos(a), q = Math.sin(a), e = 2 / s[4]; h.add(g, DARKSTEEL, [x, s[1] + (s[2] + 0.002) * Math.sign(q) * Math.abs(q) ** e, (s[3] + 0.002) * Math.sign(c) * Math.abs(c) ** e]); } });
    h.add(rbox(3.4, 0.05, 0.3, 0.02), D, [0.6, 0.95, 0]); [0.35, -0.35].forEach(z => { h.add(cyl(0.085, 0.085, 0.1, 16, 'x'), DARKSTEEL, [4.14, 1.3, z * 0.7]); lamps.front.push([4.2, 1.3, z * 0.7, 0.07]); }); h.add(cyl(0.012, 0.012, 0.7, 6, 'x'), DARKSTEEL, [4.6, 1.56, 0]);
    h.add(shell(cut(HB, 3.98, 2.46), 25, 155, { n: 18, thick: 0.004, grow: 0.004 }), HOLE); h.tag = 'glass'; h.add(shell(cut(HB, 4.02, 2.42), 22, 158, { n: 18, thick: 0.02, grow: 0.008 }), GLASS); [4.02, 3.3, 2.44].forEach(x => { const s = sect(HB, x); h.add(shell([[x + 0.03, ...s.slice(1)], [x - 0.03, ...s.slice(1)]], 20, 160, { n: 18, thick: 0.035, grow: 0.01 }), P); });
    [22, 66, 114, 158].forEach(a => h.add(shell(cut(HB, 4.02, 2.42), a - 1.6, a + 1.6, { n: 2, thick: 0.035, grow: 0.01 }), P));
    both(s => {
      const k = s > 0 ? 'R' : 'L', A = (a, c) => (s > 0 ? [a, c] : [180 - c, 180 - a]), panel = (x0, x1, a, c, look, thick, grow) => h.add(shell(cut(HB, x0, x1), ...A(a, c), { n: 8, thick, grow }), look);
      h.tag = `door${k}`; panel(1.72, 0.1, -42, 40, P, 0.045, 0.01); panel(1.5, 0.95, 4, 34, GLASS, 0.012, 0.055); panel(0.87, 0.32, 4, 34, GLASS, 0.012, 0.055); h.add(box(0.2, 0.03, 0.03), DARKSTEEL, [0.3, 1.86, s * 1.22]);
      h.tag = `cockpit${k}`; panel(3.12, 1.95, -38, 21, P, 0.04, 0.01); panel(2.95, 2.1, -4, 19, GLASS, 0.012, 0.05); h.add(box(0.14, 0.03, 0.03), DARKSTEEL, [2.1, 1.66, s * 1.17]);
      h.tag = `cowl${k}`; h.add(loft(flowing([[1.15, 3.06, 0.2, 0.26, 2.4], [0.95, 3.12, 0.32, 0.34, 2.6], [-0.9, 3.14, 0.38, 0.38, 2.8], [-1.9, 3.06, 0.28, 0.3, 2.4]]), 36), P, [0, 0, s * 0.5]); h.add(cyl(0.2, 0.24, 0.06, 20, 'x'), DARKSTEEL, [1.12, 3.1, s * 0.5]); h.add(cyl(0.2, 0.17, 0.42, 18, 'x'), HOTMETAL, [-2.05, 3.08, s * 0.56], [0, -s * 0.2, 0]); for (let i = 0; i < 6; i++) h.add(box(0.05, 0.03, 0.3), DARKSTEEL, [-0.1 - i * 0.13, 3.24, s * 0.86], [s * 1.2, 0, 0]);
      h.tag = 'skids'; h.add(tube([[-1.9, 0.12, s * 1.28], [-1.0, 0.07, s * 1.28], [1.9, 0.07, s * 1.28], [2.35, 0.14, s * 1.28], [2.62, 0.4, s * 1.28]], 0.055, 34, 8), DARKSTEEL); h.add(rbox(0.9, 0.025, 0.16), RUBBER, [1.0, 0.36, s * 1.16]); both(o => h.add(cyl(0.015, 0.015, 0.26, 6), DARKSTEEL, [1.0 + o * 0.36, 0.22, s * 1.22]));
      h.tag = `fin`; h.add(wing([{ x: -6.55, y: 2.76, z: s * 0.1, chord: 0.85, thick: 0.11 }, { x: -6.75, y: 2.78, z: s * 1.4, chord: 0.6, thick: 0.05 }], 12), P);
    });
    h.tag = 'skids'; [1.5, -1.1].forEach(x => h.add(tube([[x, 0.09, -1.28], [x, 0.5, -1.12], [x, 0.9, -0.62], [x, 0.93, 0], [x, 0.9, 0.62], [x, 0.5, 1.12], [x, 0.09, 1.28]], 0.05, 36, 8), DARKSTEEL));
    h.tag = 'boom'; h.add(loft(TB, 36), P); h.add(ball(0.19, 24), P, [-7.9, 2.92, 0]); h.add(rbox(4.2, 0.09, 0.2, 0.03), D, [-5.3, 3.0, 0], [0, 0, -0.045]); lamps.rear.push([-8.1, 2.92, 0, 0.05]);
    h.tag = 'fin'; h.add(wing([{ x: -7.05, y: 2.95, z: 0, chord: 1.15, thick: 0.17, up: 'z' }, { x: -7.8, y: 4.6, z: 0, chord: 0.68, thick: 0.08, up: 'z' }], 12), P); h.add(tube([[-7.2, 2.7, 0], [-7.7, 2.3, 0], [-8.15, 2.32, 0]], 0.03, 14), DARKSTEEL);
    const r = node('rotor', [0.1, 3.95, 0]); r.add(cyl(0.2, 0.26, 0.22, 20), DARKSTEEL); r.add(cyl(0.1, 0.13, 0.6, 14), STEEL, [0, -0.35, 0]); r.add(ball(0.16, 14).scale(1, 0.6, 1), D, [0, 0.13, 0]); r.add(ring(0.24, 0.03, 'y', 6, 20), STEEL, [0, -0.28, 0]);
    const blade = wing([{ x: 0.2, y: 0.02, z: 0.75, chord: 0.46, thick: 0.05 }, { x: 0.2, y: -0.06, z: 5.0, chord: 0.46, thick: 0.045 }, { x: 0.12, y: -0.1, z: 5.55, chord: 0.36, thick: 0.03 }], 5), tip = box(0.44, 0.052, 0.12).translate(-0.02, -0.06, 4.86);
    for (let i = 0; i < 4; i++) { const q = [0, (i * Math.PI) / 2 + 0.4, 0]; r.add(blade, plain(0x26271f, 0.75), [0, 0, 0], q); r.add(tip, plain(0xd9a42a), [0, 0, 0], q); r.add(rbox(0.16, 0.09, 0.75, 0.02).translate(0, 0.02, 0.5), STEEL, [0, 0, 0], q); r.add(cyl(0.02, 0.02, 0.24, 6).translate(0.14, -0.14, 0.34), ALU, [0, 0, 0], q); }
    const t = node('tail', [-7.95, 3.85, 0.2]); t.add(cyl(0.09, 0.09, 0.2, 14, 'z'), DARKSTEEL); for (let i = 0; i < 4; i++) t.add(box(0.95, 0.14, 0.03).translate(0.55, 0, 0.06), plain(0x26271f, 0.75), [0, 0, 0], [0, 0, (i * Math.PI) / 2]);
    const c = node('turret', [3.62, 1.02, 0]); c.add(cyl(0.12, 0.14, 0.12, 18), DARKSTEEL, [0, 0, 0]); c.add(ball(0.23, 20), plain(0x3a3c30, 0.5), [0, -0.22, 0]); [[0.2, -0.18, 0.08, 0.075], [0.2, -0.18, -0.09, 0.055], [0.19, -0.31, 0, 0.045]].forEach(([x, y, z, q]) => { c.add(cyl(q, q, 0.05, 16, 'x'), DARKSTEEL, [x, y, z]); c.add(cyl(q * 0.8, q * 0.8, 0.052, 16, 'x'), GLASS, [x + 0.003, y, z]); });
    return lamps;
  },
  boxes: boxes(['body', [-2.6, 0.9, -1.15], [4.2, 3.4, 1.15]], ['body', [-8.1, 2.3, -0.4], [-2.6, 4.5, 0.4]], ['rotor', [-1.4, 3.6, -1.4], [1.6, 4.2, 1.4]]),
  pieces: {
    hull: ['hull', 'Body', 'Ribs with a thin metal skin. Light matters more than anything else here.', [0, 0.7, 0], 0.25], rotor: ['rotor', 'Main rotor', 'Four blades, shaped like long wings. Tilting them lifts the helicopter and steers it.', [0, 3.6, 0], 0],
    tail: ['tail', 'Tail rotor', 'Pushes sideways. Without it the body would turn against the main rotor.', [-1.6, 0.9, 1.5], 0], boom: ['hull', 'Tail boom', 'Holds the tail rotor far away from the body, where a small push is enough.', [-1.2, 0.7, 0], 0.1], fin: ['hull', 'Tail fins', 'Keep the nose straight in fast flight.', [-1.6, 2.2, 0], 0],
    glass: ['hull', 'Windscreen', 'Thick enough to stop a bird at full speed.', [1.6, 1.5, 0], 0], turret: ['turret', 'Camera ball', 'Day camera, heat camera and laser. It stays level while the helicopter moves.', [1.9, 0.1, 0], 0], skids: ['hull', 'Landing skids', 'Simple tubes instead of wheels. They bend in a hard landing and save the cabin.', [0, 0, 0], 0],
    ...sides((k, n, s) => [`door${k}`, ['hull', `Sliding door, ${n}`, 'Opens in flight too, for a winch or to jump out quickly.', [0, 0.7, s * 2.0], 0]]), ...sides((k, n, s) => [`cockpit${k}`, ['hull', `Cockpit door, ${n}`, 'Can be thrown off with one pull if the crew must get out.', [0.5, 0.7, s * 2.0], 0]]),
    ...sides((k, n, s) => [`cowl${k}`, ['hull', `Engine cover, ${n}`, 'Folds down and is strong enough to stand on while working at the engine.', [0, 1.5, s * 1.9], 0.05]]),
  },
  inside(add) {
    add('pilots', 'hull', 'Cockpit', 'Two seats, two sticks, two sets of pedals: either pilot can fly alone.', { to: [6.9, 0], z: 0 }, b => { both(s => { seat(b, [2.2, 1.12, s * 0.45]); b.add(tube([[2.62, 1.14, s * 0.45], [2.68, 1.42, s * 0.45], [2.6, 1.68, s * 0.45]], 0.018, 12), DARKSTEEL); b.add(rbox(0.05, 0.13, 0.05), RED, [2.59, 1.74, s * 0.45]); [-0.1, 0.1].forEach(o => b.add(box(0.03, 0.14, 0.09), STEEL, [3.05, 1.25, s * 0.45 + o], [0, 0, 0.5])); }); instruments(b, [3.18, 1.72, 0], 0, 1.3, 4); b.add(rbox(0.7, 0.16, 0.2, 0.03), BOX, [2.6, 1.22, 0]); for (let i = 0; i < 6; i++) b.add(cyl(0.018, 0.018, 0.02, 8), i % 2 ? CREAM : BRASS, [2.35 + (i % 3) * 0.2, 1.31, i < 3 ? 0.05 : -0.05]); b.add(rbox(1.5, 0.03, 1.6), FRAME, [2.45, 1.1, 0]); });
    add('cabin', 'hull', 'Cabin seats', 'Room for six, or for two stretchers after folding the seats away.', { to: [6.2, 0], z: -2.9 }, b => { [-0.72, 0, 0.72].forEach(z => { seat(b, [-0.85, 1.05, z]); seat(b, [1.1, 1.05, z], Math.PI); }); b.add(rbox(2.6, 0.03, 1.9), FRAME, [0.1, 1.03, 0]); });
    ['R', 'L'].forEach((k, i) => add(`engine${k}`, 'hull', `Engine, ${i ? 'left' : 'right'}`, 'A small gas turbine. One alone is enough to fly home.', { by: [0, 2.5, i ? -1.5 : 1.5] }, b => turbine(b, [-0.45, 3.12, i ? -0.5 : 0.5], 2.3, 0.27, { blades: 10 })));
    add('gearbox', 'hull', 'Main gearbox', 'Turns twenty thousand turns a minute into about three hundred, slow enough for the rotor.', { by: [1.6, 2.2, 0] }, b => { b.add(turned([[-0.42, 0.24], [-0.36, 0.33], [0.1, 0.3], [0.16, 0.2], [0.5, 0.13], [0.62, 0.11]], 26).rotateZ(Math.PI / 2), ALU, [0.1, 2.98, 0]); [-0.34, -0.08, 0.12].forEach(y => b.add(ring(0.32, 0.022, 'y', 6, 26), DARKSTEEL, [0.1, 2.98 + y, 0])); both(s => { b.add(cyl(0.08, 0.08, 0.42, 14, 'x'), STEEL, [-0.25, 2.92, s * 0.26]); [0.5, -0.5].forEach(x => b.add(cyl(0.025, 0.025, 0.6, 8), FRAME, [0.1 + x * 0.7, 2.75, s * 0.32], [s * 0.5, 0, x * 0.7])); }); b.add(rbox(0.3, 0.26, 0.4, 0.03), HOTMETAL, [0.55, 2.8, 0]); b.add(cyl(0.05, 0.05, 0.1, 10), BRASS, [0.36, 3.05, 0.16]); });
    add('tailshaft', 'hull', 'Tail shaft', 'Takes power from the gearbox to the tail rotor, through two small gearboxes.', { by: [-1.2, 2.2, 0] }, b => { b.add(cyl(0.045, 0.045, 5.3, 12, 'x').rotateZ(-0.075), ALU, [-4.3, 2.74, 0]); for (let i = 0; i < 5; i++) b.add(ring(0.055, 0.025, 'x', 6, 12), DARKSTEEL, [-2.1 - i * 1.05, 2.575 + i * 0.079, 0]); b.add(rbox(0.26, 0.24, 0.22, 0.05), BOX, [-7.05, 2.96, 0]); b.add(cyl(0.035, 0.035, 1.15, 10), ALU, [-7.45, 3.4, 0], [0, 0, 0.78]); b.add(rbox(0.22, 0.24, 0.24, 0.05), BOX, [-7.9, 3.84, 0.02]); });
    add('fueltanks', 'hull', 'Fuel tank', 'A soft rubber cell below the floor. It bulges in a crash and does not burst.', { to: [6.2, 0], z: 2.9 }, b => { b.add(rbox(2.1, 0.3, 1.35, 0.1), FUEL, [-0.3, 1.14, 0]); [-0.7, 0, 0.7].forEach(x => b.add(rbox(0.05, 0.32, 1.38, 0.02), DARKSTEEL, [-0.3 + x, 1.14, 0])); b.add(cyl(0.07, 0.07, 0.08, 14), BRASS, [0.55, 1.32, 0.45]); });
    add('avionics', 'hull', 'Electronics', 'Radio, navigation and autopilot, in the nose where they stay cool.', { to: [8.4, 0], z: 0 }, b => { both(s => radio(b, [3.55, 1.45, s * 0.24], 0, [0.36, 0.3, 0.4])); radio(b, [3.5, 1.16, 0], 0, [0.4, 0.18, 0.5]); });
  },
};

// ---------- jet ----------
const JN = flowing([[7.3, 1.98, 0.015, 0.015], [6.9, 1.98, 0.1, 0.11], [6.2, 2.0, 0.27, 0.29], [5.25, 2.04, 0.47, 0.5, 2.1], [4.2, 2.15, 0.62, 0.62, 2.2], [3.0, 2.2, 0.72, 0.84, 2.6], [1.6, 2.15, 0.72, 1.16, 3.2], [-1.5, 2.12, 0.7, 1.24, 3.2], [-4.0, 2.12, 0.62, 1.05, 2.8], [-5.5, 2.12, 0.55, 0.62, 2.2]]), JB = cut(JN, 5.25, -5.5);
const JET = {
  info: { id: 'JET', name: 'SABLE', role: 'Fighter Jet' }, air: true, camo: [0x62686d, 0x7b8185], tall: 4.5, hatchOpen: 0.75, hatchName: 'Canopy', engine: 'fire',
  build(node) {
    const P = coat(0x8d9499, 0.42), D = coat(0x4c5154, 0.42), h = node('hull'), lamps = { front: [], rear: [] };
    h.add(loft(JB, 56), P);
    h.add(loft(flowing([[2.62, 2.8, 0.16, 0.2], [1.6, 2.8, 0.2, 0.32], [-1.5, 2.76, 0.18, 0.34], [-4.0, 2.7, 0.1, 0.2], [-5.0, 2.66, 0.03, 0.06]]), 28), P); h.add(rbox(0.5, 0.05, 0.05), CREAM, [-5.6, 2.62, 0]);
    both(s => {
      const k = s > 0 ? 'R' : 'L'; h.tag = ''; h.add(loft(flowing([[3.55, 2.0, 0.4, 0.24, 4.5], [2.6, 2.02, 0.46, 0.3, 4.5], [1.2, 2.06, 0.5, 0.36, 4], [-0.6, 2.08, 0.42, 0.3, 3.4], [-2.6, 2.1, 0.2, 0.12, 2.6]]), 40), P, [0, 0, s * 0.98]); h.add(rbox(0.05, 0.68, 0.38, 0.06), { ...HOLE, kind: KIND.METAL }, [3.545, 2.0, s * 0.98]);
      h.tag = `wing${k}`; const top = [{ x: 1.95, y: 2.1, z: s * 1.02, chord: 4.7, thick: 0.24 }, { x: -1.9, y: 2.04, z: s * 5.0, chord: 1.35, thick: 0.08 }]; h.add(wing(top, 14), P);
      h.add(cyl(0.05, 0.05, 1.7, 10, 'x'), DARKSTEEL, [-2.5, 2.04, s * 5.03]); h.add(ball(0.05, 10), s > 0 ? plain(0x3f8a3c) : RED, [-1.66, 2.04, s * 5.03]);
      h.tag = `tank${k}`; h.add(rbox(1.3, 0.34, 0.09, 0.02), P, [-0.7, 1.86, s * 2.6]); h.add(loft(flowing([[1.35, 1.5, 0.02, 0.02], [0.9, 1.5, 0.2, 0.2], [0.2, 1.5, 0.28, 0.28], [-1.4, 1.5, 0.28, 0.28], [-2.2, 1.5, 0.15, 0.15], [-2.5, 1.5, 0.03, 0.03]]), 32), P, [0, 0, s * 2.6]); [0, 1, 2].forEach(i => h.add(box(0.4, 0.26, 0.02).translate(0, 0.24, 0), D, [-2.15, 1.5, s * 2.6], [i * 2.094, 0, 0])); h.add(ring(0.282, 0.01, 'x', 5, 22), DARKSTEEL, [-0.5, 1.5, s * 2.6]);
      h.tag = `tail${k}`; h.add(wing([{ x: -3.9, y: 2.1, z: s * 0.85, chord: 2.0, thick: 0.13 }, { x: -5.5, y: 2.05, z: s * 2.65, chord: 0.8, thick: 0.05 }], 12), P);
      h.tag = `fin${k}`; h.add(wing([{ x: -2.9, y: 2.62, z: s * 0.72, chord: 2.3, thick: 0.15, up: 'z' }, { x: -4.65, y: 4.45, z: s * 1.3, chord: 0.95, thick: 0.05, up: 'z' }], 12), P); h.add(box(0.7, 0.05, 0.07), D, [-5.05, 4.44, s * 1.3]);
      h.tag = 'gear'; h.add(cyl(0.06, 0.07, 1.15, 14), ALU, [-1.0, 1.0, s * 1.05]); h.add(cyl(0.04, 0.04, 0.9, 10), STEEL, [-0.65, 1.1, s * 1.0], [0, 0, -0.6]); wheel(h, [-1.0, 0.42, s * 1.24], 0.42, 0.24); h.add(rbox(1.0, 0.03, 0.42), P, [-1.0, 1.28, s * 1.42], [s * 1.2, 0, 0]);
      h.tag = 'gear'; h.add(rbox(0.7, 0.03, 0.24), P, [4.0, 1.3, s * 0.26], [s * 1.3, 0, 0]); wheel(h, [4.05, 0.3, s * 0.11], 0.3, 0.13);
    });
    h.tag = 'gear'; h.add(cyl(0.05, 0.06, 1.2, 14), ALU, [4.05, 0.9, 0]); h.add(cyl(0.03, 0.03, 0.8, 10), STEEL, [3.75, 1.1, 0], [0, 0, -0.7]); h.add(cyl(0.07, 0.07, 0.07, 14, 'x'), DARKSTEEL, [4.13, 1.0, 0]); lamps.front.push([4.17, 1.0, 0, 0.06]);
    h.tag = 'radome'; h.add(loft(cut(JN, 7.3, 5.27), 56), D); h.add(cyl(0.012, 0.02, 0.6, 8, 'x'), DARKSTEEL, [7.5, 1.98, 0]);
    h.tag = 'nozzle'; h.add(turned([[-5.45, 0.54], [-5.6, 0.57], [-6.05, 0.53], [-6.5, 0.42], [-6.48, 0.38], [-5.9, 0.46]], 44), DARKSTEEL, [0, 2.12, 0]); for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; h.add(box(0.85, 0.018, 0.045).translate(0, 0.505, 0), STEEL, [-6.06, 2.12, 0], [a, 0, 0]); } h.add(cyl(0.4, 0.4, 0.03, 22, 'x'), HOTMETAL, [-5.9, 2.12, 0]); lamps.rear.push([-6.52, 2.12, 0, 0.1]);
    const C = flowing([[4.75, 2.52, 0.1, 0.12], [4.3, 2.58, 0.38, 0.34], [3.5, 2.66, 0.52, 0.41], [2.7, 2.76, 0.36, 0.37], [2.35, 2.84, 0.1, 0.16]]), c = node('hatch', [2.4, 2.72, 0]), rel = S => S.map(([x, y, ...q]) => [x - 2.4, y - 2.72, ...q]);
    c.add(shell(rel(C), 0, 180, { n: 32, thick: 0.025, grow: 0 }), GLASS); [4.28, 3.3, 2.5].forEach(x => { const s = sect(C, x); c.add(shell(rel([[x + 0.035, ...s.slice(1)], [x - 0.035, ...s.slice(1)]]), 0, 180, { n: 20, thick: 0.04, grow: 0 }), D); }); both(s => c.add(tube([[2.2, -0.16, s * 0.16], [1.6, -0.12, s * 0.36], [1.0, -0.05, s * 0.41], [0.3, 0.02, s * 0.37], [0, 0.1, s * 0.18]], 0.03, 24), D));
    return lamps;
  },
  boxes: boxes(['body', [-6.4, 1.4, -1.25], [6.9, 3.2, 1.25]], ['body', [-3.2, 1.8, -4.6], [1.0, 2.3, 4.6]], ['body', [-5.6, 2.6, -1.4], [-3.0, 4.4, 1.4]]),
  pieces: {
    hull: ['hull', 'Fuselage', 'Mostly fuel and engine. The two openings beside it swallow the air.', [0, 0.9, 0], 0.3], radome: ['hull', 'Nose cone', 'Not metal: the radar behind it has to look through.', [2.4, 0.9, 0], 0], hatch: ['hatch', 'Canopy', 'One piece of clear plastic as strong as a windscreen. It is blown off before the seat fires.', [0.6, 3.4, 0], 0],
    nozzle: ['hull', 'Exhaust nozzle', 'Its metal leaves open and close like a flower to make the most of the thrust.', [-2.0, 0.9, 0], 0], gear: ['hull', 'Landing gear', 'Three legs with gas springs. They fold into the body after take-off.', [0, 0, 0], 0],
    ...sides((k, n, s) => [`wing${k}`, ['hull', `Wing, ${n}`, 'Thin and swept back for fast flight. It is also a fuel tank.', [0, 0.9, s * 1.9], 0.1]]), ...sides((k, n, s) => [`tank${k}`, ['hull', `Extra fuel tank, ${n}`, 'For the way there. It is dropped when it is empty.', [0, -0.2, s * 3.0], 0]]),
    ...sides((k, n, s) => [`tail${k}`, ['hull', `Tailplane, ${n}`, 'Turns as a whole to lift or lower the nose.', [-1.4, 0.9, s * 1.6], 0]]), ...sides((k, n, s) => [`fin${k}`, ['hull', `Fin, ${n}`, 'Keeps the jet pointing forward. The leaning shape scatters radar waves.', [-1.2, 1.9, s * 1.7], 0]]),
  },
  inside(add) {
    add('pilots', 'hull', 'Ejection seat', 'A rocket under it throws the pilot clear in half a second, even from the ground.', { by: [0.9, 2.7, 0] }, b => { seat(b, [3.35, 1.72, 0], 0, { h: 0.28 }); [-0.16, 0.16].forEach(z => b.add(cyl(0.025, 0.025, 1.25, 8), STEEL, [2.98, 2.35, z], [0, 0, 0.14])); b.add(rbox(0.16, 0.26, 0.36, 0.03), BOX, [2.98, 2.94, 0]); both(s => b.add(ring(0.045, 0.014, 'z', 6, 14), plain(0xe0b020), [3.55, 2.1, s * 0.09])); instruments(b, [4.12, 2.34, 0], 0, 0.6, 3); b.add(cyl(0.018, 0.018, 0.3, 8), DARKSTEEL, [3.75, 2.1, 0.24]); b.add(rbox(0.05, 0.12, 0.05), RED, [3.75, 2.28, 0.24]); });
    add('radar', 'hull', 'Radar', 'Sees other aircraft further away than any eye could.', { by: [1.5, 0.9, 0] }, b => { b.add(cyl(0.34, 0.34, 0.05, 30, 'x'), CREAM, [5.95, 2.02, 0], [0, 0, 0.12]); for (let i = -3; i <= 3; i++) b.add(box(0.012, 0.02, 2 * Math.sqrt(0.32 ** 2 - (i * 0.085) ** 2)), DARKSTEEL, [5.982 - i * 0.01, 2.02 + i * 0.085, 0]); b.add(cyl(0.1, 0.16, 0.24, 16, 'x'), STEEL, [5.8, 2.02, 0]); b.add(cyl(0.3, 0.3, 0.3, 24, 'x'), BOX, [5.5, 2.02, 0]); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; b.add(cyl(0.02, 0.02, 0.03, 8, 'x'), BRASS, [5.66, 2.02 + Math.cos(a) * 0.24, Math.sin(a) * 0.24]); } });
    add('avionics', 'hull', 'Electronics', 'The jet cannot fly straight by itself. A computer corrects it forty times a second.', { by: [0.2, 2.9, -1.6] }, b => { for (let i = 0; i < 2; i++) both(s => radio(b, [2.25 - i * 0.44, 2.3, s * 0.27], 0, [0.38, 0.36, 0.44])); });
    add('fueltanks', 'hull', 'Main fuel tank', 'Behind the pilot, close to the middle, so the jet stays in balance as it empties.', { by: [0.3, 2.9, 0] }, b => { b.add(rbox(1.7, 0.72, 1.3, 0.14), FUEL, [0.65, 2.14, 0]); [-0.55, 0, 0.55].forEach(x => b.add(rbox(0.05, 0.75, 1.33, 0.03), DARKSTEEL, [0.65 + x, 2.14, 0])); b.add(tube([[-0.2, 2.0, 0.4], [-0.8, 1.9, 0.5], [-1.6, 1.75, 0.45]], 0.035, 16), COPPER); });
    add('engine', 'hull', 'Jet engine', 'The fan in front sucks air in, the middle squeezes it, fuel burns in the copper part, and the hot gas pushes.', { by: [0, 3.3, 0] }, b => turbine(b, [-3.1, 2.12, 0], 4.5, 0.5, { blades: 22 }));
    add('cannon', 'hull', 'Cannon', 'Six barrels that turn, so none of them gets too hot. The drum holds the rounds.', { by: [0.9, 2.3, 2.6] }, b => { for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; b.add(cyl(0.022, 0.022, 1.5, 8, 'x'), DARKSTEEL, [2.9, 2.36 + Math.cos(a) * 0.06, 0.62 + Math.sin(a) * 0.06]); } [2.3, 2.9, 3.5].forEach(x => b.add(cyl(0.095, 0.095, 0.05, 16, 'x'), STEEL, [x, 2.36, 0.62])); b.add(rbox(0.4, 0.24, 0.24, 0.03), STEEL, [2.02, 2.36, 0.62]); b.add(cyl(0.24, 0.24, 0.6, 22, 'x'), SHELL, [1.52, 2.3, 0.6]); [-0.3, 0.3].forEach(x => b.add(ring(0.24, 0.018, 'x', 6, 22), DARKSTEEL, [1.52 + x, 2.3, 0.6])); });
  },
};

// ---------- drone ----------
const UB = flowing([[3.6, 1.36, 0.03, 0.03], [3.35, 1.4, 0.26, 0.24], [2.6, 1.5, 0.45, 0.36, 2.2], [1.5, 1.47, 0.41, 0.34, 2.3], [-1.6, 1.4, 0.34, 0.32, 2.3], [-3.0, 1.42, 0.3, 0.28], [-3.4, 1.42, 0.2, 0.2]]);
const UAV = {
  info: { id: 'UAV', name: 'WISP', role: 'Surveillance Drone' }, air: true, camo: null, tall: 2.9, spin: { prop: ['x', 42] }, turretName: ['Camera ball', 'turn it'], engine: 'engine',
  build(node) {
    const P = coat(0x9fa4a5, 0.4), D = coat(0x5b6062, 0.42), h = node('hull'), lamps = { front: [], rear: [] };
    h.add(loft(UB, 44), P); h.add(rbox(0.6, 0.12, 0.3, 0.05), D, [-2.4, 1.75, 0]); h.add(cyl(0.09, 0.09, 0.05, 16, 'x'), DARKSTEEL, [-2.08, 1.76, 0]); h.add(cyl(0.012, 0.012, 0.6, 6), DARKSTEEL, [-0.6, 2.0, 0]);
    both(s => {
      const k = s > 0 ? 'R' : 'L'; h.tag = `wing${k}`; h.add(wing([{ x: 0.62, y: 1.58, z: s * 0.27, chord: 1.1, thick: 0.17 }, { x: 0.36, y: 1.74, z: s * 5.4, chord: 0.52, thick: 0.06 }], 14), P); h.add(ball(0.04, 10), s > 0 ? plain(0x3f8a3c) : RED, [0.16, 1.74, s * 5.42]);
      h.tag = `tail${k}`; h.add(wing([{ x: -2.3, y: 1.62, z: s * 0.12, chord: 0.85, thick: 0.1 }, { x: -2.85, y: 2.75, z: s * 1.15, chord: 0.5, thick: 0.05 }], 12), P);
      h.tag = 'gear'; h.add(tube([[-0.5, 1.12, s * 0.2], [-0.55, 0.7, s * 0.72], [-0.55, 0.28, s * 0.86]], 0.035, 14, 8), ALU); wheel(h, [-0.55, 0.22, s * 0.95], 0.22, 0.12);
    });
    h.tag = 'gear'; h.add(cyl(0.03, 0.035, 0.85, 12), ALU, [2.2, 0.66, 0]); wheel(h, [2.2, 0.2, 0], 0.2, 0.1); h.add(cyl(0.045, 0.045, 0.05, 12, 'x'), DARKSTEEL, [2.25, 0.8, 0]); lamps.front.push([2.278, 0.8, 0, 0.038]);
    h.tag = 'dome'; h.add(shell(cut(UB, 3.45, 1.55), 18, 162, { n: 16, thick: 0.03, grow: 0.006 }), CREAM); h.tag = ''; h.add(cyl(0.012, 0.02, 0.4, 8, 'x'), DARKSTEEL, [3.75, 1.36, 0]);
    const p = node('prop', [-3.5, 1.42, 0]); p.add(turned([[-0.26, 0.01], [-0.16, 0.09], [0.06, 0.13], [0.1, 0.13]], 18), D); for (let i = 0; i < 3; i++) p.add(box(0.035, 0.86, 0.13).translate(0, 0.5, 0), plain(0x24251d, 0.7), [0, 0, 0], [(i * Math.PI * 2) / 3, 0.35, 0]); lamps.rear.push([-3.46, 1.66, 0, 0.03]);
    const c = node('turret', [2.45, 1.06, 0]); c.add(cyl(0.12, 0.15, 0.1, 18), DARKSTEEL, [0, 0, 0]); c.add(ball(0.22, 20), plain(0x3a3c30, 0.5), [0, -0.2, 0]); [[0.19, -0.16, 0.08, 0.07], [0.19, -0.16, -0.085, 0.055], [0.18, -0.29, 0, 0.045]].forEach(([x, y, z, q]) => { c.add(cyl(q, q, 0.05, 16, 'x'), DARKSTEEL, [x, y, z]); c.add(cyl(q * 0.8, q * 0.8, 0.052, 16, 'x'), GLASS, [x + 0.003, y, z]); });
    return lamps;
  },
  boxes: boxes(['body', [-3.4, 1.0, -0.4], [3.5, 2.0, 0.4]], ['body', [-0.6, 1.4, -5.2], [0.7, 1.9, 5.2]], ['body', [-3.2, 1.7, -1.1], [-2.2, 2.7, 1.1]]),
  pieces: {
    hull: ['hull', 'Body', 'Made of carbon fibre: light and stiff. There is no room for a pilot, who sits on the ground.', [0, 0.6, 0], 0.25], dome: ['hull', 'Antenna cover', 'Lets radio waves through to the dish below it.', [0.3, 2.3, 0], 0], turret: ['turret', 'Camera ball', 'Follows a car from several kilometres away, day and night.', [1.6, 0.1, 0], 0], prop: ['prop', 'Propeller', 'It pushes from behind, so the camera in front has a clear view.', [-1.5, 0.6, 0], 0], gear: ['hull', 'Landing gear', 'Light legs that bend a little when it touches down.', [0, 0, 0], 0],
    ...sides((k, n, s) => [`wing${k}`, ['hull', `Wing, ${n}`, 'Long and narrow, like that of a glider: it stays in the air for a whole day.', [0, 0.6, s * 1.2], 0.1]]), ...sides((k, n, s) => [`tail${k}`, ['hull', `Tail, ${n}`, 'Two leaning surfaces do the work of three.', [-0.6, 1.4, s * 0.9], 0]]),
  },
  inside(add) {
    add('dish', 'hull', 'Satellite dish', 'Keeps pointing at a satellite, so the drone can be flown from the other side of the world.', { by: [0.3, 1.5, 0] }, b => { [THREE.FrontSide, THREE.BackSide].forEach(side => { const g = new THREE.SphereGeometry(0.42, 24, 8, 0, Math.PI * 2, 0, 0.75).scale(1, 0.55, 1).rotateX(Math.PI); if (side === THREE.BackSide) { g.index.array.reverse(); g.attributes.normal.array.forEach((v, i, a) => (a[i] = -v)); } b.add(g, CREAM, [2.75, 1.78, 0], [0, 0, 0.25]); }); b.add(ring(0.287, 0.014, 'y', 6, 28), DARKSTEEL, [2.71, 1.62, 0], [0, 0, 0.25]); b.add(cyl(0.012, 0.012, 0.24, 6), STEEL, [2.7, 1.7, 0], [0, 0, 0.25]); b.add(ball(0.035, 10), BRASS, [2.67, 1.82, 0]); b.add(cyl(0.05, 0.09, 0.2, 14), STEEL, [2.75, 1.42, 0]); b.add(cyl(0.16, 0.16, 0.05, 20), BOX, [2.75, 1.32, 0]); });
    add('avionics', 'hull', 'Computers', 'The autopilot. It flies home by itself if the radio link breaks.', { by: [0.9, 2.1, 0] }, b => { radio(b, [1.85, 1.5, 0], 0, [0.34, 0.3, 0.42]); radio(b, [1.42, 1.48, 0], 0, [0.3, 0.26, 0.4]); });
    add('battery', 'hull', 'Battery', 'Runs the computers and the radio if the engine stops.', { by: [0.2, 2.1, 0] }, b => { b.add(rbox(0.4, 0.24, 0.4, 0.02), BOX, [0.95, 1.4, 0]); [-0.12, 0.12].forEach((z, i) => b.add(cyl(0.025, 0.025, 0.05, 10), i ? RED : DARKSTEEL, [0.95, 1.545, z])); b.add(tube([[0.95, 1.57, 0.12], [1.1, 1.66, 0.1], [1.25, 1.55, 0.05]], 0.012, 10), RED); });
    add('fueltanks', 'hull', 'Fuel tank', 'In the middle under the wings, so the balance stays the same as it empties.', { by: [-0.2, 2.1, 0] }, b => { b.add(rbox(1.5, 0.42, 0.44, 0.1), FUEL, [-0.25, 1.42, 0]); [-0.4, 0.4].forEach(x => b.add(rbox(0.04, 0.45, 0.47, 0.03), DARKSTEEL, [-0.25 + x, 1.42, 0])); b.add(cyl(0.04, 0.04, 0.05, 12), BRASS, [0.25, 1.65, 0]); });
    add('engine', 'hull', 'Engine', 'Four cylinders lying flat, much like in a small aeroplane.', { by: [-0.8, 2.1, 0] }, b => { b.add(rbox(0.75, 0.26, 0.24, 0.05), ALU, [-2.35, 1.42, 0]); b.add(cyl(0.05, 0.05, 0.5, 12, 'x'), STEEL, [-2.95, 1.42, 0]); b.add(cyl(0.1, 0.1, 0.05, 18, 'x'), DARKSTEEL, [-3.18, 1.42, 0]); [-0.19, 0.19].forEach(x => both(s => { b.add(cyl(0.085, 0.085, 0.13, 16, 'z'), STEEL, [-2.35 + x, 1.42, s * 0.18]); for (let i = 0; i < 4; i++) b.add(cyl(0.1, 0.1, 0.008, 16, 'z'), ALU, [-2.35 + x, 1.42, s * (0.14 + i * 0.026)]); b.add(tube([[-2.35 + x, 1.34, s * 0.2], [-2.35 + x, 1.22, s * 0.2], [-2.6, 1.2, s * 0.12]], 0.02, 12), COPPER); })); b.add(cyl(0.07, 0.07, 0.16, 14, 'x'), DARKSTEEL, [-1.92, 1.52, 0]); });
  },
};

// ---------- rocket launcher ----------
const AX = [3.15, -1.55, -2.95], POD = V(-3.75, 1.78, 0);
const MLR = {
  info: { id: 'MLR', name: 'HAMMER', role: 'Rocket Launcher' }, camo: [0x353b22, 0x5b4a2c], tall: 3.1, raise: 0.75, turretName: ['Launcher', 'turn it'], gunName: ['Rocket pod', 'raise it', 'lower it'], engine: 'engine', power: 'TRK', packHome: [1.35, 1.5, 0], pack: [7.2, 1.05, 0],
  build(node) {
    const P = paint(0x666c42), D = paint(0x40452a), h = node('hull'), lamps = { front: [], rear: [] };
    both(s => { h.add(rbox(8.3, 0.26, 0.14, 0.02), D, [0.1, 0.98, s * 0.48]); lamps.rear.push([-4.1, 1.0, s * 0.9, 0.05]); h.add(cyl(0.06, 0.06, 0.05, 12, 'x'), DARKSTEEL, [-4.07, 1.0, s * 0.9]); towHook(h, [4.55, 0.85, s * 0.55], 'z'); h.add(rbox(1.0, 0.5, 0.4, 0.04), D, [0.35, 0.92, s * 0.95]); [-0.3, 0.3].forEach(x => h.add(box(0.06, 0.1, 0.03), DARKSTEEL, [0.35 + x, 1.08, s * 1.16])); }); [3.4, 1.8, 0, -2.2, -3.8].forEach(x => h.add(rbox(0.14, 0.2, 0.9, 0.02), D, [x, 0.98, 0])); h.add(rbox(3.4, 0.05, 2.3, 0.01), D, [-2.35, 1.24, 0]);
    both(s => AX.forEach((x, i) => { h.tag = `wheel${s > 0 ? 'R' : 'L'}${i + 1}`; const z = s * 1.08; h.add(tyre(0.6, 0.42), RUBBER, [x, 0.6, z]); h.add(roadWheel(0.58, 0.4), D, [x, 0.6, z], [s > 0 ? 0 : Math.PI, 0, 0]); h.add(cyl(0.12, 0.14, 0.36, 14, 'z'), STEEL, [x, 0.6, z]); lugs(h, x, 0.6, z, 0.6, 0.44); }));
    h.tag = 'cab'; const c = new THREE.ExtrudeGeometry(new THREE.Shape([[2.2, 1.15], [4.35, 1.15], [4.5, 1.75], [4.12, 2.85], [2.2, 2.85]].map(p => new THREE.Vector2(...p))), { depth: 2.2, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 1 }); c.translate(0, 0, -1.1); h.add(c, P);
    h.add(rbox(0.03, 0.78, 1.95, 0.02), GLASS, [4.4, 2.32, 0], [0, 0, 0.333]); h.add(rbox(0.05, 0.82, 0.07, 0.01), P, [4.41, 2.32, 0], [0, 0, 0.333]); h.add(rbox(0.05, 0.4, 1.2, 0.02), D, [4.5, 1.5, 0]); for (let i = 0; i < 7; i++) h.add(box(0.03, 0.34, 0.03), DARKSTEEL, [4.54, 1.5, -0.5 + i * 0.166]); h.add(rbox(0.24, 0.24, 2.45, 0.04), D, [4.55, 1.08, 0]);
    both(s => { h.add(rbox(0.95, 0.62, 0.02), GLASS, [3.25, 2.36, s * 1.16]); h.add(rbox(1.2, 1.55, 0.02), D, [3.25, 2.0, s * 1.145]); h.add(box(0.16, 0.035, 0.05), DARKSTEEL, [2.82, 1.92, s * 1.18]); h.add(cyl(0.11, 0.11, 0.1, 18, 'x'), DARKSTEEL, [4.54, 1.35, s * 0.88]); lamps.front.push([4.6, 1.35, s * 0.88, 0.09]); h.add(tube([[4.1, 2.75, s * 1.12], [4.3, 2.72, s * 1.4], [4.3, 2.5, s * 1.42]], 0.014, 14), DARKSTEEL); h.add(rbox(0.05, 0.34, 0.2, 0.015), D, [4.3, 2.4, s * 1.42]); h.add(rbox(0.6, 0.05, 0.24), DARKSTEEL, [3.3, 0.8, s * 1.12], [0, 0, 0]); h.add(new THREE.TorusGeometry(0.7, 0.05, 6, 20, Math.PI), D, [3.15, 0.66, s * 1.12]); });
    h.add(cyl(0.3, 0.32, 0.06, 24), P, [2.9, 2.92, 0.45]); bolts(h, [2.4, 2.91, -0.95], [4.0, 2.91, -0.95], 8, 'y');
    h.tag = 'engine cover'; h.add(rbox(1.35, 0.9, 1.9, 0.05), P, [1.4, 1.72, 0]); both(s => { for (let i = 0; i < 7; i++) h.add(box(0.13, 0.03, 0.03), DARKSTEEL, [0.92 + i * 0.16, 1.72, s * 0.96]); h.add(box(1.15, 0.5, 0.012), DARKSTEEL, [1.4, 1.75, s * 0.952]); for (let i = 0; i < 6; i++) h.add(box(1.12, 0.03, 0.05), D, [1.4, 1.55 + i * 0.08, s * 0.965], [s * 0.6, 0, 0]); }); h.add(cyl(0.07, 0.07, 1.1, 14), DARKSTEEL, [0.85, 2.6, -0.8]);
    h.tag = 'jacks'; both(s => { h.add(cyl(0.09, 0.09, 0.6, 16), STEEL, [-3.95, 1.0, s * 1.05]); h.add(cyl(0.06, 0.06, 0.4, 14), ALU, [-3.95, 0.6, s * 1.05]); h.add(cyl(0.2, 0.22, 0.06, 20), DARKSTEEL, [-3.95, 0.38, s * 1.05]); }); h.add(rbox(0.16, 0.16, 2.1, 0.02), D, [-3.95, 1.16, 0]);
    const t = node('turret', [-2.3, 1.28, 0]); t.add(cyl(0.85, 0.9, 0.14, 36), DARKSTEEL, [0, 0.06, 0]); t.add(rbox(2.7, 0.14, 1.3, 0.03), P, [-0.35, 0.2, 0]); both(s => { t.add(rbox(0.5, 0.46, 0.1, 0.02), P, [-1.45, 0.42, s * 0.6]); t.add(cyl(0.09, 0.09, 0.06, 16, 'z'), STEEL, [-1.45, 0.5, s * 0.67]); });
    const g = node('gun', POD.toArray()), W = 2.3, HH = 0.86, L = 4.2, y0 = 0.5; both(s => { g.add(rbox(L, HH, 0.05, 0.01), P, [L / 2, y0, (s * W) / 2]); g.add(rbox(L, 0.05, W, 0.01), P, [L / 2, y0 + (s * HH) / 2, 0]); }); [0.02, 1.4, 2.8, L - 0.02].forEach(x => { both(s => { g.add(rbox(0.09, HH + 0.1, 0.09, 0.015), D, [x, y0, (s * W) / 2]); g.add(rbox(0.09, 0.09, W + 0.1, 0.015), D, [x, y0 + (s * HH) / 2, 0]); }); });
    for (let r = 0; r < 2; r++) for (let i = 0; i < 6; i++) { const z = (i - 2.5) * 0.375, y = y0 + (r - 0.5) * 0.41; [0.01, L - 0.01].forEach((x, k) => { g.add(ring(0.165, 0.022, 'x', 6, 22), DARKSTEEL, [x, y, z]); g.add(cyl(0.16, 0.16, 0.02, 20, 'x'), k ? plain(0x8c7a3e) : { color: 0x080807, rough: 1, kind: KIND.RUBBER }, [x + (k ? -0.02 : 0.02), y, z]); }); }
    both(k => g.add(box(0.02, HH, W), D, [k > 0 ? L - 0.06 : 0.06, y0, 0])); both(s => g.add(rbox(1.4, 0.14, 0.1, 0.02), D, [0.7, 0.02, s * 0.5]));
    return lamps;
  },
  boxes: boxes(['drive', [2.1, 1.0, -1.2], [4.6, 2.95, 1.2]], ['body', [-4.2, 0.4, -1.3], [2.1, 1.3, 1.3]], ['body', [0.6, 1.3, -1.0], [2.1, 2.2, 1.0]]),
  pieces: {
    hull: ['hull', 'Chassis', 'Two steel rails that carry the cab, the engine and the launcher.', [0, 0.55, 0], 0.3], cab: ['hull', 'Cab', 'The crew stays inside while it fires. Shutters cover the windscreen then.', [1.0, 1.9, 0], 0], 'engine cover': ['hull', 'Engine cover', 'Behind the cab. It lifts off in one piece.', [0.6, 2.3, 0], 0],
    turret: ['turret', 'Turntable', 'Turns the launcher to either side without moving the truck.', [0, 1.4, 0], 0.15], gun: ['gun', 'Rocket pod', 'Twelve tubes. The empty pod is swapped for a full one in a few minutes.', [0, 2.9, 0], 0], jacks: ['hull', 'Support legs', 'Pressed onto the ground before firing, so the truck does not rock.', [-1.2, 0, 0], 0],
    ...Object.fromEntries([1, 2, 3].flatMap(i => [['R', 'right', 1], ['L', 'left', -1]].map(([k, n, s]) => [`wheel${k}${i}`, ['hull', `Wheel ${i}, ${n}`, 'Large tyre for soft ground. Its pressure can be changed while driving.', [0, 0, s * (1.4 + 0.12 * i)], 0.08 * i]]))),
  },
  inside(add) {
    add('pilots', 'hull', 'Seats and steering', 'Driver, commander and gunner sit side by side.', { by: [1.6, 0.7, 0] }, b => { [-0.68, 0, 0.68].forEach(z => seat(b, [2.85, 1.2, z], 0, { h: 0.42 })); steering(b, [3.55, 2.02, 0.68], 0.22); instruments(b, [3.95, 1.92, 0], 0, 1.9, 4); b.add(rbox(1.9, 0.04, 2.0), FRAME, [3.2, 1.19, 0]); });
    add('rockets', 'gun', 'Rockets', 'Each has a motor at the back and folding fins that spring out as it leaves the tube.', { by: [4.9, 2.9, 0] }, b => { for (let r = 0; r < 2; r++) for (let i = 0; i < 6; i++) { const z = (i - 2.5) * 0.375, y = 0.5 + (r - 0.5) * 0.41; b.add(turned([[1.92, 0.005], [1.6, 0.075], [1.2, 0.118], [1.1, 0.125], [-1.8, 0.125], [-1.84, 0.1]], 16), SHELL, [2.1, y, z]); b.add(cyl(0.128, 0.128, 0.1, 16, 'x'), BRASS, [3.2, y, z]); b.add(cyl(0.128, 0.128, 0.06, 16, 'x'), RED, [2.4, y, z]); b.add(cyl(0.09, 0.11, 0.1, 14, 'x'), HOTMETAL, [0.22, y, z]); [0, 1, 2, 3].forEach(k => b.add(box(0.34, 0.03, 0.012).translate(0, 0.137, 0), DARKSTEEL, [0.5, y, z], [(k * Math.PI) / 2 + 0.4, 0, 0])); } });
    add('lift', 'turret', 'Lifting rams', 'Two oil cylinders push the pod up. Five seconds from flat to steep.', { by: [0.2, 1.75, 0] }, b => both(s => { b.add(cyl(0.1, 0.1, 1.2, 18, 'x'), STEEL, [0.0, 0.38, s * 0.42], [0, 0, 0.1]); b.add(cyl(0.055, 0.055, 0.8, 14, 'x'), ALU, [-0.75, 0.31, s * 0.42], [0, 0, 0.1]); b.add(ring(0.1, 0.02, 'x', 6, 18), DARKSTEEL, [-0.58, 0.32, s * 0.42]); [0.62, -1.15].forEach(x => b.add(ring(0.07, 0.03, 'z', 6, 16), DARKSTEEL, [x, 0.38 + x * 0.09, s * 0.42])); b.add(tube([[0.5, 0.5, s * 0.42], [0.65, 0.36, s * 0.2], [0.55, 0.3, 0]], 0.018, 12), RUBBER); }));
    add('computer', 'hull', 'Aiming computer', 'Knows where the truck stands from satellites and works out the angle for each rocket.', { to: [6.2, 0], z: 2.7 }, b => { both(s => radio(b, [2.42, 1.5, s * 0.55], Math.PI, [0.34, 0.5, 0.6])); });
    add('shafts', 'hull', 'Axles and drive shaft', 'Take the power of the engine to all six wheels.', { by: [0, 0, 0] }, b => shafts(b, AX, 0.6, 0.9));
  },
};

export const MORE = { HELI, JET, UAV, MLR };
