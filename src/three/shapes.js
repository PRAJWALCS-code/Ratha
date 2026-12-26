// Small building blocks for the vehicles: plain shapes, smooth skins for aircraft, and things that turn up in every crew space.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { KIND } from './surfaces.js';

export const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const both = f => [1, -1].forEach(f);   // right and left

// ---------- what things are made of ----------
export const STEEL = { color: 0x5d5f58, rough: 0.5, metal: 0.75, kind: KIND.METAL }, DARKSTEEL = { color: 0x2b2c28, rough: 0.55, metal: 0.6, kind: KIND.METAL }, RUBBER = { color: 0x191a18, rough: 0.92, metal: 0, kind: KIND.RUBBER };
export const GLASS = { color: 0x0d1a1c, rough: 0.08, metal: 0.4, kind: KIND.GLASS }, WOOD = { color: 0x6b4f2c, rough: 0.8, kind: KIND.METAL }, CLOTH = { color: 0x4e4b31, rough: 1, kind: KIND.CANVAS };
const plainMetal = (color, rough = 0.55, metal = 0.25) => ({ color, rough, metal, kind: KIND.METAL });
export const ALU = plainMetal(0xa9aca3, 0.35, 0.7), BRASS = plainMetal(0xb48a3a, 0.35, 0.7), COPPER = plainMetal(0x9a5a34, 0.4, 0.6), HOTMETAL = plainMetal(0x7a4a30, 0.5, 0.6), FUEL = plainMetal(0xa87428, 0.6, 0.15), RED = plainMetal(0xa92f1f, 0.45, 0.1), CREAM = plainMetal(0xd9d0b4, 0.6, 0);
export const SEAT = { color: 0x7a5a34, rough: 0.95, kind: KIND.CANVAS }, FRAME = plainMetal(0x8d9480, 0.6, 0.2), BOX = plainMetal(0x55603f, 0.6, 0.15), SCREEN = plainMetal(0x7fae6a, 0.3, 0), SHELL = plainMetal(0x66703a, 0.5, 0.2);

// ---------- plain shapes ----------
export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
export const rbox = (w, h, d, r = 0.02) => new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
export const cyl = (r1, r2, h, n = 16, axis = 'y') => { const g = new THREE.CylinderGeometry(r1, r2, h, n); if (axis === 'x') g.rotateZ(Math.PI / 2); if (axis === 'z') g.rotateX(Math.PI / 2); return g; };
export const tube = (pts, r, seg = 24, sides = 6) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => V(...p))), seg, r, sides, false);
export const ring = (r, t, axis = 'y', a = 6, b = 20) => { const g = new THREE.TorusGeometry(r, t, a, b); if (axis === 'y') g.rotateX(Math.PI / 2); if (axis === 'x') g.rotateY(Math.PI / 2); return g; };
export const ball = (r, n = 16) => new THREE.SphereGeometry(r, n, Math.round(n * 0.7));
/** Turned on a lathe along x: [[x, radius], …] from front to back or back to front. */
export function turned(line, n = 20) { const g = new THREE.LatheGeometry(line.map(([x, r]) => new THREE.Vector2(Math.max(r, 0.0001), x)), n); g.rotateZ(-Math.PI / 2); return outward(g, p => V(p.x, 0, 0)); }

// ---------- smooth skins ----------
/** Makes sure all faces look away from the line inside (`inner(p)` gives the nearest point of it). */
function outward(g, inner) {
  g.computeVertexNormals(); const p = g.attributes.position, n = g.attributes.normal, a = V(0, 0, 0), b = V(0, 0, 0); let sum = 0;
  for (let i = 0; i < p.count; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(n, i); sum += b.dot(a.sub(inner(a))); }
  if (sum < 0) { const x = g.index.array; for (let i = 0; i < x.length; i += 3) { const t = x[i]; x[i] = x[i + 1]; x[i + 1] = t; } g.computeVertexNormals(); } return g;
}
/** A closed skin over rings of points; every ring has the same number of them. */
export function skin(rings, inner) {
  const n = rings[0].length, P = [], I = []; rings.forEach(r => r.forEach(p => P.push(p.x, p.y, p.z)));
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < n; k++) { const a = i * n + k, b = i * n + ((k + 1) % n), c = a + n, d = b + n; I.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(I), 1)); outward(g, inner);
  // the two ends get points of their own, so their edges stay sharp
  const N = [...g.attributes.normal.array], X = [...g.index.array], side = V(0, 0, 0), u = V(0, 0, 0), w = V(0, 0, 0);
  [[rings[0], rings[1]], [rings.at(-1), rings.at(-2)]].forEach(([r, next]) => {
    const mid = r.reduce((s, p) => s.add(p), V(0, 0, 0)).divideScalar(n), to = next.reduce((s, p) => s.add(p), V(0, 0, 0)).divideScalar(n), v0 = P.length / 3; side.copy(mid).sub(to).normalize();
    [mid, ...r].forEach(p => { P.push(p.x, p.y, p.z); N.push(side.x, side.y, side.z); });
    for (let k = 0; k < n; k++) { const a = v0 + 1 + k, b = v0 + 1 + ((k + 1) % n); u.copy(r[k]).sub(mid); w.copy(r[(k + 1) % n]).sub(mid); u.cross(w).dot(side) > 0 ? X.push(v0, a, b) : X.push(v0, b, a); }
  });
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(X), 1)); return g;
}
const round = (c, e) => Math.sign(c) * Math.abs(c) ** (2 / e);
const ringAt = ([x, y, h, w, e = 2], a) => V(x, y + h * round(Math.sin(a), e), w * round(Math.cos(a), e));
/** A body along x from sections [x, middle height, half height, half width, squareness (2 = round)]. */
export const loft = (sections, n = 28) => skin(sections.map(s => Array.from({ length: n }, (_, k) => ringAt(s, (k / n) * Math.PI * 2))), p => { const s = near(sections, p.x); return V(p.x, s, 0); });
const near = (S, x) => { const up = S[0][0] < S.at(-1)[0], L = up ? S : [...S].reverse(); let i = 0; while (i < L.length - 2 && L[i + 1][0] < x) i++; const a = L[i], b = L[i + 1], t = THREE.MathUtils.clamp((x - a[0]) / (b[0] - a[0] || 1), 0, 1); return a[1] + (b[1] - a[1]) * t; };
/** A piece of such a body with a thickness: a windscreen, a door. Angles from the right side (0) over the top (90°). */
export function shell(sections, from, to, { n = 12, thick = 0.03, grow = 0.015 } = {}) {
  const f = THREE.MathUtils.degToRad(from), t = THREE.MathUtils.degToRad(to), at = (s, a, d) => ringAt([s[0], s[1], s[2] + d, s[3] + d, s[4]], a);
  const loops = sections.map(s => [...Array.from({ length: n + 1 }, (_, k) => at(s, f + ((t - f) * k) / n, grow + thick)), ...Array.from({ length: n + 1 }, (_, k) => at(s, t - ((t - f) * k) / n, grow))]);
  return skin(loops, p => V(p.x, sections[0][1], 0));
}
/** A wing from sections { x, y, z, chord, thick }: x is its leading edge, the chord runs back from there. */
export function wing(sections, m = 7) {
  const foil = t => 5 * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1036 * t ** 4), rings = sections.map(({ x, y, z, chord, thick, up = 'y' }) => {
    const pts = [], put = (t, s) => { const h = s * foil(t) * thick; pts.push(up === 'y' ? V(x - chord * t, y + h, z) : V(x - chord * t, y, z + h)); };
    for (let i = 0; i <= m; i++) put((i / m) ** 1.6, 1); for (let i = m - 1; i > 0; i--) put((i / m) ** 1.6, -1); return pts;
  });
  const mid = r => r.reduce((s, p) => s.add(p), V(0, 0, 0)).divideScalar(r.length), a = mid(rings[0]), b = mid(rings.at(-1)), d = b.clone().sub(a), l = d.lengthSq();
  return skin(rings, p => { const k = d.dot(V(p.x, p.y, p.z).sub(a)) / l, c = a.clone().addScaledVector(d, k); return sections[0].up === 'z' ? V(p.x, p.y, c.z) : V(p.x, c.y, p.z); });
}

// ---------- wheels ----------
export function roadWheel(r, w) {   // dished steel disc with a rubber tyre
  const p = [[0.05, w * 0.5], [r * 0.28, w * 0.5], [r * 0.34, w * 0.3], [r * 0.62, w * 0.22], [r * 0.74, w * 0.46], [r * 0.8, w * 0.46]].reverse().map(a => new THREE.Vector2(...a));
  return new THREE.LatheGeometry(p, 24).rotateX(Math.PI / 2);
}
export const tyre = (r, w) => new THREE.LatheGeometry([[r * 0.78, -w / 2], [r * 0.97, -w / 2], [r, -w * 0.38], [r, w * 0.38], [r * 0.97, w / 2], [r * 0.78, w / 2]].map(a => new THREE.Vector2(...a)), 28).rotateX(Math.PI / 2);
/** A small wheel of an aircraft or a gun carriage, its axle along z. */
export function wheel(b, at, r, w) { b.add(tyre(r, w), RUBBER, at); b.add(cyl(r * 0.8, r * 0.8, w * 0.7, 20, 'z'), ALU, at); b.add(cyl(r * 0.22, r * 0.22, w * 1.15, 12, 'z'), DARKSTEEL, at); }
export function lugs(b, x, y, z, r, w) {   // tyre tread and wheel nuts
  const g = box(0.07, 0.05, w * 0.42);
  for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2; both(s => b.add(g, RUBBER, [x + Math.cos(a) * r, y + Math.sin(a) * r, z + s * w * 0.22], [0, s * 0.35 * Math.cos(a), a + Math.PI / 2])); }
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; both(s => b.add(cyl(0.018, 0.018, 0.03, 6, 'z'), DARKSTEEL, [x + Math.cos(a) * r * 0.36, y + Math.sin(a) * r * 0.36, z + s * w * 0.36])); }
}

// ---------- small detail ----------
export function bolts(b, from, to, n, normalAxis, look = DARKSTEEL) {
  const g = cyl(0.018, 0.02, 0.022, 6, normalAxis);
  for (let i = 0; i < n; i++) { const t = n === 1 ? 0.5 : i / (n - 1); b.add(g, look, from.map((a, k) => a + (to[k] - a) * t)); }
}
export function jerrycan(b, at, rot) { const L = { color: 0x4a5230, rough: 0.75, metal: 0.1, kind: KIND.PAINT }; b.add(rbox(0.32, 0.44, 0.16, 0.03), L, at, rot); b.add(cyl(0.035, 0.035, 0.05, 10), DARKSTEEL, [at[0] + 0.1, at[1] + 0.24, at[2]], rot); b.add(tube([[at[0] - 0.1, at[1] + 0.22, at[2]], [at[0] - 0.05, at[1] + 0.29, at[2]], [at[0] + 0.03, at[1] + 0.22, at[2]]], 0.012, 8), DARKSTEEL); }
export function towHook(b, at, axis) { b.add(ring(0.09, 0.028, axis, 6, 16), STEEL, at); b.add(box(0.12, 0.08, 0.1), DARKSTEEL, at); }

// ---------- inside ----------
const MM = new THREE.Matrix4(), QQ = new THREE.Quaternion(), EE = new THREE.Euler(), ONE = V(1, 1, 1);
/** Everything added to what this returns is placed relative to `at` and turned by `yaw`. */
export function group(b, at, yaw = 0, k = 1) {
  const base = new THREE.Matrix4().compose(V(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), V(k, k, k));
  return { add(geo, look, p = [0, 0, 0], r = null) { MM.compose(V(...p), r ? QQ.setFromEuler(EE.set(...r)) : QQ.identity(), ONE); b.addMatrix(geo, look, base.clone().multiply(MM)); return this; } };
}
/** A seat facing forward (+x), `at` is the floor below it. */
export function seat(b, at, yaw = 0, { h = 0.36, look = SEAT, head = true } = {}) {
  const s = group(b, at, yaw); s.add(rbox(0.44, 0.1, 0.44, 0.04), look, [0, h, 0]); s.add(rbox(0.1, 0.56, 0.42, 0.04), look, [-0.25, h + 0.32, 0], [0, 0, 0.14]); if (head) s.add(rbox(0.08, 0.17, 0.26, 0.03), look, [-0.33, h + 0.7, 0], [0, 0, 0.14]);
  both(z => { s.add(cyl(0.018, 0.018, h, 6), FRAME, [0.14, h / 2, z * 0.17]); s.add(cyl(0.018, 0.018, h, 6), FRAME, [-0.16, h / 2, z * 0.17]); }); s.add(box(0.4, 0.025, 0.04), RED, [-0.16, h + 0.32, 0.09], [0, 0, 1.6]); s.add(box(0.4, 0.025, 0.04), RED, [-0.16, h + 0.32, -0.09], [0, 0, 1.6]);
}
/** A desk of instruments, its face towards -x. */
export function instruments(b, at, yaw = 0, w = 0.6, screens = 2) {
  const s = group(b, at, yaw); s.add(rbox(0.16, 0.3, w, 0.03), BOX, [0, 0, 0], [0, 0, 0.25]); const n = screens; for (let i = 0; i < n; i++) s.add(box(0.012, 0.15, (w / n) * 0.7), SCREEN, [-0.078, 0.035, (i - (n - 1) / 2) * (w / n)], [0, 0, 0.25]);
  for (let i = 0; i < 5; i++) s.add(cyl(0.022, 0.022, 0.02, 10, 'x'), CREAM, [-0.092, -0.09, (i - 2) * (w / 5.5)], [0, 0, 0.25]);
}
/** A steel box of electronics with a front of plugs, looking towards -x. */
export function radio(b, at, yaw = 0, [w, h, d] = [0.34, 0.26, 0.46]) { const s = group(b, at, yaw); s.add(rbox(w, h, d, 0.02), BOX); s.add(box(0.012, h * 0.4, d * 0.5), SCREEN, [-w / 2 - 0.004, h * 0.15, -d * 0.16]); for (let i = 0; i < 4; i++) s.add(cyl(0.02, 0.02, 0.03, 8, 'x'), i % 2 ? CREAM : BRASS, [-w / 2 - 0.012, -h * 0.25, (i - 1.5) * d * 0.2]); s.add(cyl(0.022, 0.022, 0.03, 10, 'x'), RED, [-w / 2 - 0.012, h * 0.18, d * 0.34]); }
/** One round of ammunition lying along x, its tip forward. */
export function roundOf(b, at, len, r, tip = SHELL) { b.add(cyl(r, r, len * 0.55, 14, 'x'), BRASS, [at[0] - len * 0.225, at[1], at[2]]); b.add(ring(r * 1.02, r * 0.08, 'x', 5, 14), STEEL, [at[0] - len * 0.495, at[1], at[2]]); b.add(turned([[0.05, r * 0.92], [0.18, r * 0.92], [0.3, r * 0.74], [0.42, r * 0.4], [0.5, 0.004]].map(([x, q]) => [x * len, q]), 14), tip, at); b.add(cyl(r * 0.95, r * 0.95, len * 0.03, 14, 'x'), COPPER, [at[0] + len * 0.08, at[1], at[2]]); }
export function bottle(b, at, look = RED, h = 0.5, r = 0.085) { b.add(cyl(r, r, h, 14), look, at); b.add(ball(r, 12), look, [at[0], at[1] + h / 2, at[2]]); b.add(cyl(0.025, 0.03, 0.1, 8), BRASS, [at[0], at[1] + h / 2 + 0.1, at[2]]); b.add(ring(r * 1.03, 0.008, 'y', 5, 16), DARKSTEEL, [at[0], at[1] + h * 0.2, at[2]]); }

// ---------- cutting and joining what a Batch has built ----------
const COPY = [['position', 3], ['normal', 3], ['color', 3], ['aSurf', 4]];
/** The part of a built shape that was added under this tag, with only the points it needs; null if there is none. */
export function cutOut(geo, tag) {
  const cuts = (geo.userData.cuts || []).filter(c => c.tag === tag); if (!cuts.length) return null; const nv = cuts.reduce((s, c) => s + c.v1 - c.v0, 0), ni = cuts.reduce((s, c) => s + c.i1 - c.i0, 0), out = new THREE.BufferGeometry(), idx = new Uint32Array(ni);
  for (const [name, k] of COPY) { const src = geo.attributes[name].array, a = new Float32Array(nv * k); let o = 0; for (const c of cuts) { a.set(src.subarray(c.v0 * k, c.v1 * k), o); o += (c.v1 - c.v0) * k; } out.setAttribute(name, new THREE.BufferAttribute(a, k)); }
  let v = 0, i = 0; for (const c of cuts) { for (let q = c.i0; q < c.i1; q++) idx[i++] = geo.index.array[q] - c.v0 + v; v += c.v1 - c.v0; } out.setIndex(new THREE.BufferAttribute(idx, 1)); return out;
}
/** Several built shapes as one: [{ geo, at }]. */
export function joinBuilt(list) {
  const nv = list.reduce((s, x) => s + x.geo.attributes.position.count, 0), ni = list.reduce((s, x) => s + x.geo.index.count, 0), out = new THREE.BufferGeometry(), idx = new Uint32Array(ni);
  for (const [name, k] of COPY) { const a = new Float32Array(nv * k); let o = 0; for (const { geo, at } of list) { const s = geo.attributes[name].array; a.set(s, o); if (name === 'position' && at) for (let i = 0; i < s.length; i += 3) { a[o + i] += at.x; a[o + i + 1] += at.y; a[o + i + 2] += at.z; } o += s.length; } out.setAttribute(name, new THREE.BufferAttribute(a, k)); }
  let v = 0, i = 0; for (const { geo } of list) { const s = geo.index.array; for (let q = 0; q < s.length; q++) idx[i++] = s[q] + v; v += geo.attributes.position.count; } out.setIndex(new THREE.BufferAttribute(idx, 1)); return out;
}
