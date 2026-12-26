// The menu in the headset, the same one for the VR base and the AR view. It behaves like the windows of a standalone headset:
//   bar     a small row of buttons at rest (AR: above the vehicle), over it, if wanted, the name of the vehicle between two arrows. It fades
//           when one looks elsewhere, "–" shrinks it to a chip. Its pin, "–" and line hang outside on it and are seen only while one looks at it.
//   window  the whole menu. Not pinned: it comes along when one walks and closes by itself when one looks away.
//           Pinned: it stays where it is in the room at its real size, so it gets smaller as one walks away.
//   handles the line under it moves it, the corner makes it larger or smaller; both follow the eyes while the trigger is held.
// A button acts when the trigger goes down; one with `hold` runs smoothly for as long as the trigger stays down.
// Lengths are metres of `parent`; the drawing is made for a distance of REF metres and scaled for any other.
import * as THREE from 'three';
import { icons } from 'lucide';
import { canvasPanel, F } from './panels.js';

const PX = 1100, REF = 1.3, KEY = 'ratha.menu', rad = THREE.MathUtils.degToRad, clamp = THREE.MathUtils.clamp;
/** How the menu is used, for the start screens. */
export const MENU_HELP = '<p><b>Menu.</b> The pin fixes it in the room; without the pin it comes along. The minus puts it away. Hold the line under it to move it, hold its corner to make it larger or smaller.</p>';
export const FEEL = {
  leash: 0.18,            // metres one may move before an unpinned window comes along
  follow: 4, move: 10,    // how quickly it closes in on its place, per second: coming along, being carried
  away: rad(22), awayFor: 1.5,   // looking this far past its edge for so many seconds closes an unpinned window
  near: rad(9), far: rad(30),    // the bar at rest is solid up to the first angle and gone beyond the second
  close: rad(4), closeFor: 0.4,  // its pin, minus and line come once one has looked at it, or this close to its edge, for so many seconds
  dim: 0.6, size: [0.6, 1.6], reach: [0.55, 4],
  hold: 0.28,             // seconds after which a press on a `hold` button starts to run
};
const INK = '#EFE8D2', HOT = '#F2C14E', SIGNAL = '#E8571B', PLATE = 'rgba(20,23,15,.93)', TILE = 'rgba(52,59,38,.96)';
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

const drawn = new Map();
/** A line icon of the set the website uses, `s` pixels wide around x, y. */
export function drawIcon(g, name, x, y, s, color = INK, width = 2) {
  let paths = drawn.get(name);
  if (!paths) {
    const node = icons[name.replace(/(^|-)([a-z0-9])/g, (_, __, c) => c.toUpperCase())] || icons.Circle;
    drawn.set(name, paths = node.map(([tag, a]) => {
      const p = new Path2D(), n = k => +a[k] || 0; if (tag === 'path') return new Path2D(a.d);
      if (tag === 'circle') p.arc(n('cx'), n('cy'), n('r'), 0, 7); else if (tag === 'ellipse') p.ellipse(n('cx'), n('cy'), n('rx'), n('ry'), 0, 0, 7); else if (tag === 'rect') p.roundRect(n('x'), n('y'), n('width'), n('height'), n('rx'));
      else if (tag === 'line') { p.moveTo(n('x1'), n('y1')); p.lineTo(n('x2'), n('y2')); } else (a.points || '').trim().split(/\s+/).forEach((q, i, all) => { const [u, v] = q.includes(',') ? q.split(',').map(Number) : [+q, +all[i + 1]]; if (q.includes(',') || !(i % 2)) p[i ? 'lineTo' : 'moveTo'](u, v); });
      return p;
    }));
  }
  g.save(); g.translate(x - s / 2, y - s / 2); g.scale(s / 24, s / 24); g.strokeStyle = color; g.lineWidth = width; g.lineCap = g.lineJoin = 'round'; paths.forEach(p => g.stroke(p)); g.restore();
}
/** A plate with two cut corners, the shape of all buttons of the project. */
function cut(g, x, y, w, h, c) { g.beginPath(); g.moveTo(x + c, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h - c); g.lineTo(x + w - c, y + h); g.lineTo(x, y + h); g.lineTo(x, y + c); g.closePath(); }
const val = (v, ...a) => (typeof v === 'function' ? v(...a) : v);

/** pages: [{ name, icon, sliders: [{ label, text(), get(), set(0..1), step(dir), run(dir, dt) }], items: [{ label, icon, run, on, hold(dt, t) }], paint(g, W, H), key() }]
 *  bar(): the items of the small row, at most `slots` of them, empty places are left out; none for no bar. `title()` is written on top of the window.
 *  nav: { name(), kind(), run(-1 or 1), show() } puts a row over them that goes to the vehicle before and after this one, for as long as show() is true. */
export function createMenu({ parent, pages, bar: barItems = null, slots: n = 0, nav = null, title = () => '', sound, onPin }) {
  let kept = {}; try { kept = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* first time */ }
  const user = { size: clamp(kept.size || 1, ...FEEL.size), mini: !!kept.mini }, save = () => localStorage.setItem(KEY, JSON.stringify(user));
  const E = new THREE.Vector3(), D = new THREE.Vector3(0, 0, -1), Y = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4(), q0 = new THREE.Quaternion(), v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
  let lens = 1, page = 0, drag = null, run = null, target = null, away = 0, speed = 0;

  // ---------- boards and what is on them ----------
  const boards = [];
  function board(name, W, H) {
    const g = new THREE.Group(); g.visible = false; parent.add(g);
    const b = { name, g, W, H, parts: [], at: new THREE.Vector3(), goal: new THREE.Vector3(), leash: new THREE.Vector3(), quat: new THREE.Quaternion(), k: 1, shown: false, alpha: 0, want: 1, pinned: false, fresh: true, extra: [], cy: 0, look: 0 };   // cy: how far the middle of the plate is above `at`
    boards.push(b); return b;
  }
  function flat(b, w, h, color, order = 65, geo = new THREE.PlaneGeometry(w, h)) { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, depthTest: false, toneMapped: false, fog: false })); m.renderOrder = order; b.g.add(m); b.extra.push(m); return m; }
  /** Something that can be looked at. `draw(g, W, H, hot)` paints it when `state()` has changed. */
  function part(b, kind, x, y, w, h, draw, state, more = {}) {
    const q = { b, kind, x, y, w, h, draw, state, key: null, item: null, pop: 0, dip: 0, live: true, seen: 1, lift: 0.02, ...more };
    if (draw) { q.p = canvasPanel(w, h, PX); q.m = q.p.mesh; q.m.renderOrder = more.order || 66; q.m.material.depthTest = false; b.g.add(q.m); } b.parts.push(q); return q;
  }
  function label(g, text, x, y, wide, size, lines = 2) {   // centred, on one line in larger letters if it fits, otherwise on two
    F(g, size * 1.25, 'Barlow Condensed', 700); if (g.measureText(text).width <= wide) size *= 1.25; else F(g, size, 'Barlow Condensed', 700); const words = text.split(' '), out = ['']; words.forEach(w => { const t = out.at(-1) ? `${out.at(-1)} ${w}` : w; if (g.measureText(t).width > wide && out.at(-1) && out.length < lines) out.push(w); else out[out.length - 1] = t; });
    g.textAlign = 'center'; g.textBaseline = 'middle'; out.forEach((t, i) => g.fillText(t, x, y + (i - (out.length - 1) / 2) * size * 1.02, wide)); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  }
  const lit = q => !!q.item?.on?.();
  const tile = (g, W, H, q) => { const on = lit(q), it = q.item; g.fillStyle = on ? SIGNAL : TILE; cut(g, 2, 2, W - 4, H - 4, 12); g.fill(); drawIcon(g, val(it.icon) || 'circle', W / 2, H * 0.33, H * 0.36, on ? '#fff' : HOT, 2); g.fillStyle = INK; label(g, val(it.label).toUpperCase(), W / 2, H * 0.74, W - 16, Math.min(32, H * 0.24)); };
  const tileKey = q => `${val(q.item.label)}|${val(q.item.icon)}|${lit(q)}`;
  const tool = name => [(g, W, H, q) => { const on = lit(q); g.fillStyle = on ? SIGNAL : 'rgba(239,232,210,.13)'; cut(g, 2, 2, W - 4, H - 4, 10); g.fill(); drawIcon(g, val(name), W / 2, H / 2, H * 0.6, on ? '#fff' : INK, 2.2); }, q => `${val(name)}|${lit(q)}`];
  const line = (b, y, w = 0.2) => { const bar = flat(b, w, 0.011, 0xEFE8D2); bar.position.set(0, y, 0.002); const q = part(b, 'grab', 0, y, w + 0.12, 0.052, null, null, { hint: 'Hold and look: move it', bar }); return q; };

  // the window: tabs on the left, a grid of nine on the right, sliders take whole rows of it
  const TAB = 0.178, CELL = [0.172, 0.12], GAP = 0.01, GRID = 3 * CELL[0] + 2 * GAP, IN = 0.022, HEAD = 0.066, BODY = 3 * CELL[1] + 2 * GAP;
  const W = TAB + GRID + 3 * IN, H = HEAD + BODY + IN * 1.6, win = board('window', W, H), top = H / 2, gx = -W / 2 + 2 * IN + TAB, gy = top - HEAD - IN * 0.4;
  const back = (b, W = b.W, H = b.H) => {   // on a canvas that may be larger than the plate, which stands at the bottom of it: the one of the bar changes its size
    const p = canvasPanel(W, H, 500), { c, g } = p; p.mesh.renderOrder = 64; p.mesh.material.depthTest = false; p.mesh.position.y = (H - b.H) / 2; b.g.add(p.mesh); b.extra.push(p.mesh);
    const draw = () => { const w = Math.round(b.W * 500), h = Math.round(b.H * 500), x = (c.width - w) >> 1, y = c.height - h; g.clearRect(0, 0, c.width, c.height); g.fillStyle = PLATE; cut(g, x + 1, y + 1, w - 2, h - 2, 16); g.fill(); g.strokeStyle = 'rgba(239,232,210,.32)'; g.lineWidth = 2; g.stroke(); g.fillStyle = SIGNAL; g.fillRect(x + 17, y, w - 18, 4); p.tex.needsUpdate = true; }; draw(); return draw;
  }; back(win);
  let hint = '';
  part(win, 'text', -0.045 - 0.02, top - HEAD / 2 - 0.004, W - 0.13 - 0.05, 0.05, (g, w, h) => { g.clearRect(0, 0, w, h); F(g, 36, 'Big Shoulders Stencil Display', 800); g.fillStyle = hint ? HOT : INK; g.textBaseline = 'middle'; g.fillText((hint || title()).toUpperCase(), 4, h / 2 + 2, w - 8); g.textBaseline = 'alphabetic'; }, () => hint || title(), { dead: true });
  const pinTool = b => ({ on: () => b.pinned, run: () => pin(b, !b.pinned) });
  part(win, 'tool', W / 2 - 0.102, top - HEAD / 2 - 0.004, 0.062, 0.052, ...tool('pin'), { item: pinTool(win), hint: () => (win.pinned ? 'Unpin: it comes along' : 'Pin it to this place') });
  part(win, 'tool', W / 2 - 0.038, top - HEAD / 2 - 0.004, 0.062, 0.052, ...tool('minus'), { item: { run: () => close() }, hint: 'Put it away' });
  const tabH = BODY / Math.max(5, pages.length);
  pages.forEach((p, i) => part(win, 'tab', -W / 2 + IN + TAB / 2, gy - tabH * (i + 0.5), TAB, tabH - 0.006, (g, w, h, q) => { const on = lit(q); if (on) { g.fillStyle = 'rgba(232,87,27,.95)'; cut(g, 2, 2, w - 4, h - 4, 10); g.fill(); } drawIcon(g, p.icon, 32, h / 2, 32, on ? '#fff' : HOT, 2); F(g, 31, 'Barlow Condensed', 700); g.fillStyle = INK; g.textBaseline = 'middle'; g.fillText(val(p.name).toUpperCase(), 60, h / 2 + 1, w - 68); g.textBaseline = 'alphabetic'; }, q => `${val(p.name)}|${lit(q)}`, { item: { on: () => page === i, run: () => show(i) } }));
  const tiles = Array.from({ length: 9 }, () => part(win, 'tile', 0, 0, ...CELL, tile, tileKey, { live: false }));
  const sheet = part(win, 'sheet', gx + GRID / 2, gy - BODY / 2, GRID, BODY, (g, w, h) => pages[page].paint?.(g, w, h), () => `${page}|${val(pages[page].key) ?? ''}`, { live: false, dead: true });
  const small = 0.084, trackW = GRID - 2 * small - 2 * GAP - 0.03;
  const sliders = Array.from({ length: 2 }, (_, i) => {
    const s = { def: null, v: 0, parts: [] }, cx = gx + GRID / 2, mk = (dir, x, name) => part(win, 'tool', x, 0, small, CELL[1] - 0.012, ...tool(name), { live: false, item: { run: () => s.def.step(dir), hold: dt => s.def.run(dir, dt) }, dir });
    s.parts.push(mk(-1, gx + small / 2, 'minus'), mk(1, gx + GRID - small / 2, 'plus'));
    s.text = part(win, 'text', cx, 0, trackW + 0.03, 0.05, (g, w, h) => { F(g, 32, 'Barlow Condensed', 700); g.fillStyle = HOT; g.fillText(val(s.def.label).toUpperCase(), 4, h - 16, w * 0.5); g.fillStyle = INK; g.textAlign = 'right'; g.fillText(s.def.text(), w - 4, h - 16, w * 0.62); g.textAlign = 'left'; }, () => `${val(s.def.label)}|${s.def.text()}`, { live: false, dead: true });
    s.rail = flat(win, trackW, 0.01, 0x6b7050); s.fill = flat(win, 1, 0.01, 0xE8571B, 66); s.knob = flat(win, 0, 0, 0xEFE8D2, 67, new THREE.CircleGeometry(0.016, 24));
    s.track = part(win, 'track', cx, 0, trackW + 0.03, 0.06, null, null, { live: false, slider: s, hint: 'Hold and look left or right', cx }); s.parts.push(s.text, s.track); return s;
  });
  const winLine = line(win, -top - 0.026);
  const corner = part(win, 'corner', W / 2 + 0.012, -top - 0.012, 0.085, 0.085, null, null, { hint: 'Hold and look out or in: size' }), arc = flat(win, 0, 0, 0xEFE8D2, 65, new THREE.RingGeometry(0.05, 0.06, 20, 1, -Math.PI / 2, Math.PI / 2)); arc.position.set(W / 2 - 0.035, -top + 0.035, 0.002);

  // the bar at rest and the chip it shrinks to
  const BC = [0.142, 0.112], PAD = 0.018, wideFor = m => m * (BC[0] + GAP) - GAP + 2 * PAD, BH = BC[1] + 0.026, NAV = { least: 0.62, h: 0.08 }, SIDE = { gap: 0.012, w: 0.054, h: 0.052, below: 0.052 }, bar = board('bar', wideFor(n), BH), chip = board('chip', 0.17, 0.062), barTiles = [], arrows = [], aside = [];
  let plate = null, sign = null;
  if (n) {
    const most = nav ? Math.max(bar.W, NAV.least) : bar.W; plate = back(bar, most, nav ? BH + GAP + NAV.h : BH); for (let i = 0; i < n; i++) barTiles.push(part(bar, 'tile', 0, 0, ...BC, tile, tileKey));
    if (nav) {
      for (const dir of [-1, 1]) arrows.push(part(bar, 'tile', 0, 0, BC[0], NAV.h, (g, w, h) => { g.fillStyle = TILE; cut(g, 2, 2, w - 4, h - 4, 12); g.fill(); drawIcon(g, dir < 0 ? 'chevron-left' : 'chevron-right', w / 2, h / 2, h * 0.9, HOT, 2.4); }, () => 'arrow', { dir, item: { run: () => nav.run(dir) } }));
      const room = W => W - 2 * (PAD + BC[0] + GAP), fit = (g, text, x, y, wide, size, ...font) => { F(g, size, ...font); const k = wide / g.measureText(text).width; if (k < 1) F(g, size * Math.max(0.8, k), ...font); g.fillText(text, x, y, wide); };   // a long one in smaller letters, a very long one in narrower ones
      sign = part(bar, 'text', 0, 0, room(most), NAV.h, (g, w, h) => { const kind = nav.kind() || '', r = room(bar.W) * PX - 8; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = INK; fit(g, (nav.name() || '').toUpperCase(), w / 2, kind ? h * 0.34 : h / 2 + 2, r, 52, 'Big Shoulders Stencil Display', 800); g.fillStyle = HOT; fit(g, kind, w / 2, h * 0.8, r, 31, 'Barlow Condensed', 600); }, () => `${nav.name()}|${nav.kind()}|${bar.W}`, { dead: true });
    }
    // outside of the plate they need a dark ground of their own
    const dark = icon => { const [draw, key] = tool(icon); return [(g, w, h, q) => { g.fillStyle = PLATE; cut(g, 2, 2, w - 4, h - 4, 10); g.fill(); draw(g, w, h, q); }, key]; };
    aside.push(part(bar, 'tool', 0, 0.029, SIDE.w, SIDE.h, ...dark('pin'), { item: pinTool(bar) }), part(bar, 'tool', 0, -0.029, SIDE.w, SIDE.h, ...dark('minus'), { item: { run: () => mini(true) } }), line(bar, -BH / 2 - 0.026, 0.16)); aside.forEach(q => (q.seen = 0));
    part(chip, 'tile', 0, 0, 0.17, 0.062, (g, w, h) => { g.fillStyle = PLATE; cut(g, 2, 2, w - 4, h - 4, 12); g.fill(); g.strokeStyle = SIGNAL; g.lineWidth = 3; g.stroke(); drawIcon(g, 'menu', 34, h / 2, 36, HOT, 2.4); F(g, 36, 'Barlow Condensed', 700); g.fillStyle = INK; g.textBaseline = 'middle'; g.fillText('MENU', 66, h / 2 + 2); g.textBaseline = 'alphabetic'; }, () => 'chip', { item: { run: () => mini(false) } });
  }
  /** What is on the bar now and where: side by side in the middle. The plate grows upwards, its lower edge stays where it is above the vehicle. */
  function lay() {
    const items = barItems().filter(Boolean).slice(0, n), m = items.length, row = !!nav?.show(); barTiles.forEach((q, i) => { q.item = items[i] || null; q.live = !!q.item; }); if (bar.count === m && bar.row === row) return;
    const under = m ? BC[1] + GAP : 0, y = -BH / 2 + 0.013 + under + NAV.h / 2; bar.count = m; bar.row = row; bar.W = Math.max(wideFor(row ? n : m), row ? NAV.least : 0); /* with arrows always as wide as for all tiles: the next click has to meet the same arrow */ bar.H = 0.026 + (row ? under + NAV.h : BC[1]); bar.cy = (bar.H - BH) / 2;
    barTiles.forEach((q, i) => (q.x = (i - (m - 1) / 2) * (BC[0] + GAP))); arrows.forEach(q => { q.live = row; q.x = q.dir * (bar.W / 2 - PAD - BC[0] / 2); q.y = y; }); if (sign) { sign.live = row; sign.y = y; } aside[0].x = aside[1].x = bar.W / 2 + SIDE.gap + SIDE.w / 2; plate();
  }
  // a border that glides from button to button: four thin planes, so it keeps its thickness at any size
  const glow = new THREE.Group(), edges = [0, 1, 2, 3].map(() => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xF2C14E, transparent: true, depthTest: false, toneMapped: false, fog: false })); m.renderOrder = 69; glow.add(m); return m; });
  const box = { x: 0, y: 0, w: 0, h: 0, a: 0, b: null }; parent.add(glow); glow.visible = false;

  // ---------- pages ----------
  function show(i) {
    page = i; const p = pages[page], sl = p.sliders || [], items = p.items || [];
    sliders.forEach((s, k) => { s.def = sl[k] || null; const y = gy - CELL[1] / 2 - k * (CELL[1] + GAP); s.parts.forEach(q => { q.live = !!s.def; q.y = q === s.text ? y + 0.03 : q === s.track ? y - 0.022 : y; }); [s.rail, s.fill, s.knob].forEach(m => { m.visible = !!s.def; m.position.set(0, y - 0.022, 0.003); }); if (s.def) { s.rail.position.x = s.track.cx; s.v = s.def.get(); } });
    tiles.forEach((q, k) => { const it = items[k] || null, r = sl.length + Math.floor(k / 3); q.item = it; q.live = !!it; q.key = null; q.pop = 0; q.x = gx + CELL[0] / 2 + (k % 3) * (CELL[0] + GAP); q.y = gy - CELL[1] / 2 - r * (CELL[1] + GAP); });
    sheet.live = !!p.paint;
  }

  // ---------- opening, closing, pinning ----------
  const aimAt = (out, yaw, pitch) => out.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)), yawOf = d => Math.atan2(-d.x, -d.z), pitchOf = d => Math.asin(clamp(d.y, -1, 1));
  const fair = (b, d) => (lens * clamp(d, ...FEEL.reach)) / REF;   // the scale at which it looks as large as at REF
  /** `at`: a direction to open in, otherwise where one looks. `up`: level to look at (radians), otherwise a little below the eyes at most. */
  function open({ at = null, up = null, tab = null } = {}) {
    const d = at || D, yaw = Math.hypot(d.x, d.z) < 0.15 ? yawOf(v0.set(0, 1, 0).applyQuaternion(headQ)) : yawOf(d), pitch = up ?? clamp(pitchOf(d), -0.5, 0.06), dist = REF * lens ** 0.25;
    if (tab !== null) page = tab; show(page); win.pinned = false; aimAt(win.goal, yaw, pitch).multiplyScalar(dist); win.leash.copy(E); win.at.copy(E).add(win.goal); win.k = fair(win, dist); win.shown = true; win.fresh = false; away = 0; turn(win, 1);
  }
  function close() { if (drag?.q.b === win) drag = null; win.shown = win.pinned = false; away = 0; }
  /** Gone at once, for when nothing is drawn any more. */
  function hide() { drag = run = target = null; close(); boards.forEach(b => { b.pinned = b.shown = b.g.visible = false; b.alpha = 0; b.fresh = true; b.look = 0; }); aside.forEach(q => (q.seen = 0)); glow.visible = false; }
  function mini(v) { user.mini = v; save(); bar.pinned = false; chip.at.copy(bar.at); }
  function pin(b, v) {
    b.pinned = v; if (v) { b.goal.copy(b.at); onPin?.(b.name); return; }
    if (b === win) { v0.copy(b.at).sub(E); const d = clamp(v0.length(), 0.9, 1.6); b.goal.copy(v0.setLength(d)); b.leash.copy(E); b.k = fair(b, d); away = 0; }
  }
  const headQ = new THREE.Quaternion();
  const turn = (b, k) => { q0.setFromRotationMatrix(M.lookAt(E, b.at, Y)); b.quat.slerp(q0, k); };   // level, facing the wearer

  // ---------- where the eyes meet a board ----------
  const local = (b, o, d, out) => { q0.copy(b.quat).invert(); v1.copy(o).sub(b.at).applyQuaternion(q0); v2.copy(d).applyQuaternion(q0); const s = b.k * user.size, t = -v1.z / v2.z; if (!(v2.z < -0.02) || t < 0) return false; out.x = (v1.x + v2.x * t) / s; out.y = (v1.y + v2.y * t) / s; out.t = t; return true; };
  const spot = { x: 0, y: 0, t: 0 };
  function hit(o, d) {
    for (const b of [win, bar, chip]) {
      if (!b.shown || b.alpha < 0.25 || !local(b, o, d, spot)) continue; const inside = (q, m) => q.live && !q.dead && q.seen > 0.9 && Math.abs(spot.x - q.x) < q.w / 2 + m && Math.abs(spot.y - q.y) < q.h / 2 + m;
      const q = target?.b === b && target.part && inside(target.part, 0.012) ? target.part : b.parts.find(p => inside(p, 0.004)) || null;   // the one under the dot keeps it a little longer: no flicker between two
      if (q || (Math.abs(spot.x) < b.W / 2 + 0.01 && Math.abs(spot.y - b.cy) < b.H / 2 + 0.01)) return { kind: 'menu', b, part: q, obj: q || b, dist: spot.t };
    }
    return null;
  }
  /** Angle from the line of sight to the nearest edge of a board, which may be taken larger at the right and below. */
  function offBy(b, right = 0, below = 0) {
    v0.copy(b.at).sub(E); const s = b.k * user.size, q = q0.copy(b.quat).invert(), t = v0.length(); v1.copy(D).multiplyScalar(t).sub(v0).applyQuaternion(q);
    v2.set(clamp(v1.x, (-b.W / 2) * s, (b.W / 2 + right) * s), clamp(v1.y, (b.cy - b.H / 2 - below) * s, (b.cy + b.H / 2) * s), 0).applyQuaternion(b.quat).add(v0); return v2.angleTo(D);
  }

  // ---------- the trigger ----------
  /** Trigger down on something found by `hit`. Returns true when it wants the trigger to stay down (a handle, a slider, a button that runs). */
  function press(t = target) {
    const q = t?.part; if (!q) return false; q.dip = 1; const b = q.b;
    if (q.kind === 'grab') { const d = v0.copy(b.at).sub(E), dist = d.length(); d.normalize(); drag = { q, yaw: yawOf(d) - yawOf(D), pitch: pitchOf(d) - pitchOf(D), dist }; sound.take(); return true; }
    if (q.kind === 'corner') { local(b, E, D, spot); drag = { q, r: Math.max(0.1, Math.hypot(spot.x, spot.y)) * user.size, size: user.size }; sound.take(); return true; }
    if (q.kind === 'track') { drag = { q }; sound.tick(); return true; }
    if (q.item?.hold) { run = { q, t: 0, on: false }; return true; }
    sound.tick(); q.item?.run?.(); return false;
  }
  function drop() {
    if (run) { const { q, on } = run; run = null; if (!on) { sound.tick(); q.item?.run?.(); } }
    if (!drag) return; const { q } = drag; drag = null; if (q.kind === 'grab') { sound.clunk(); pin(q.b, true); } else save();
  }
  function dragOn(dt, stick) {
    const { q } = drag, b = q.b;
    if (q.kind === 'grab') {
      if (Math.abs(stick) > 0.3) drag.dist = clamp(drag.dist * Math.exp(stick * dt), ...FEEL.reach);
      aimAt(b.goal, drag.yaw + yawOf(D), clamp(drag.pitch + pitchOf(D), -1.05, 0.8)).multiplyScalar(drag.dist).add(E); b.at.lerp(b.goal, ease(FEEL.move, dt)); b.k += (fair(b, drag.dist) - b.k) * ease(FEEL.move, dt); turn(b, ease(FEEL.move, dt));
    } else if (q.kind === 'corner') { if (local(b, E, D, spot)) { const want = clamp((drag.size * Math.hypot(spot.x, spot.y) * user.size) / drag.r, ...FEEL.size); user.size += (want - user.size) * ease(15, dt); } } else if (local(b, E, D, spot)) { const s = q.slider; s.def.set(clamp((spot.x - q.cx) / trackW + 0.5, 0, 1)); }
  }

  // ---------- every picture ----------
  /** eye, dir, quat: the head in the metres of `parent`. down: trigger held. stick: forward/back. rest: { pos, show } for the bar.
   *  lens: how much smaller than usual everything has to be. veil: something is being carried, what is not pinned gets out of the way until it is put down. */
  function update(dt, { eye, dir, quat, down, stick = 0, rest = null, lens: l = 1, veil = false }) {
    speed += (Math.min(10, E.distanceTo(eye) / Math.max(dt, 0.004)) - speed) * ease(8, dt); E.copy(eye); D.copy(dir); headQ.copy(quat); lens = l;
    if (!down && (drag || run)) drop(); if (drag) dragOn(dt, stick);
    if (run) { run.t += dt; if (run.t > FEEL.hold) { run.on = true; run.q.item.hold(dt, run.t - FEEL.hold); } }
    if (win.shown && !win.pinned && drag?.q.b !== win) {
      const far = v0.copy(E).sub(win.leash), d = far.length(); if (d > 4) win.leash.copy(E); else if (d > FEEL.leash) win.leash.add(far.setLength(d - FEEL.leash)); v1.copy(win.leash).add(win.goal); win.at.lerp(v1, ease(FEEL.follow + 6 * speed, dt)); win.k += (fair(win, win.goal.length()) - win.k) * ease(8, dt);
      turn(win, ease(8, dt)); away = !veil && offBy(win) > FEEL.away ? away + dt : 0; if (away > FEEL.awayFor) close();
    }
    // a pinned window keeps its place, and turns only when it is seen from the side: from behind it could not be seen at all
    if (win.shown && win.pinned && drag?.q.b !== win) { const side = v0.set(0, 0, 1).applyQuaternion(win.quat).angleTo(v1.copy(E).sub(win.at)); if (side > rad(50)) win.swing = true; else if (side < rad(6)) win.swing = false; if (win.swing) turn(win, ease(4, dt)); }
    if (n) lay(); const showBar = n && !!rest?.show && (bar.count > 0 || bar.row);
    for (const b of [bar, chip]) {
      const was = b.shown; b.shown = !!showBar && (b.pinned || !win.shown || win.pinned) && (b === chip) === user.mini; if (!b.shown) { b.fresh = b.alpha < 0.02; continue; } if (drag?.q.b === b) { b.want = 1; continue; }
      if (!b.pinned) { if (b.fresh || (!was && b.alpha < 0.02)) { b.at.copy(rest.pos); turn(b, 1); b.fresh = false; } b.at.lerp(rest.pos, ease(FEEL.follow * 1.6, dt)); const d = b.at.distanceTo(E); b.k = fair(b, clamp(d, 0.7, 1.7)); }
      turn(b, ease(8, dt)); const a = offBy(b), near = FEEL.near * lens, far = FEEL.far * lens; b.want = b.pinned || a < near ? 1 : FEEL.dim * (1 - clamp((a - near * 1.6) / (far - near * 1.6), 0, 1));
    }
    if (n) {   // what hangs on the bar comes after a moment, and stays while one looks at it there
      const by = bar.shown && (drag?.q.b === bar || offBy(bar) < FEEL.close * lens || offBy(bar, SIDE.gap + SIDE.w, SIDE.below) < rad(1) * lens); bar.look = by ? bar.look + dt : 0;
      aside.forEach((q, i) => { const to = bar.look > FEEL.closeFor || (!i && bar.pinned) ? 1 : 0; q.seen += (to - q.seen) * ease(10, dt); if (Math.abs(to - q.seen) < 0.004) q.seen = to; });
    }
    for (const b of boards) {
      const to = b.shown && (!veil || b.pinned) ? (b === win ? 1 : b.want) : 0; b.alpha += (to - b.alpha) * ease(to ? 10 : 20, dt); if (Math.abs(to - b.alpha) < 0.004) b.alpha = to; b.g.visible = b.alpha > 0.01; if (!b.g.visible) continue;
      b.g.position.copy(b.at); b.g.quaternion.copy(b.quat); b.g.scale.setScalar(b.k * user.size * (b.shown ? 0.92 + 0.08 * Math.min(1, b.alpha / Math.max(0.01, b.want)) : 0.92));
    }
    target = drag ? { kind: 'menu', b: drag.q.b, part: drag.q, obj: drag.q, dist: drag.q.b.at.distanceTo(E) } : hit(E, D); const hot = target?.part || null;
    const say = val(hot?.hint) || ''; hint = hot?.b === win || !hot ? say : '';
    for (const b of boards) {
      if (!b.g.visible) continue; b.extra.forEach(m => (m.material.opacity = b.alpha));
      for (const q of b.parts) {
        const on = q === hot; q.pop += ((on ? 1 : 0) - q.pop) * ease(on ? 18 : 9, dt); q.dip = Math.max(0, q.dip - dt * 6);
        if (q.bar) { q.bar.scale.set(1 + 0.12 * q.pop, 1 + 0.7 * q.pop, 1); q.bar.material.color.set(q.pop > 0.4 ? 0xF2C14E : 0xEFE8D2); q.bar.material.opacity = b.alpha * q.seen; } if (!q.m) continue; q.m.visible = q.live && q.seen > 0.01 && (q.item !== null || !!q.dead); if (!q.m.visible) continue;
        paint(q); const z = q.dead ? 0.003 : 0.004 + q.lift * q.pop - 0.012 * q.dip; q.m.position.set(q.x, q.y, z); q.m.scale.setScalar(q.dead ? 1 : 1 + 0.05 * q.pop - 0.06 * q.dip); q.m.renderOrder = on ? 68 : 66; q.m.material.opacity = b.alpha * q.seen;
      }
    }
    if (win.g.visible) { arc.material.color.set(corner.pop > 0.4 ? 0xF2C14E : 0xEFE8D2); arc.scale.setScalar(1 + 0.12 * corner.pop); sliders.forEach(s => { if (!s.def) return; s.v += (clamp(s.def.get(), 0, 1) - s.v) * ease(20, dt); const w = Math.max(0.001, s.v * trackW), x0 = s.track.cx - trackW / 2; s.fill.scale.x = w; s.fill.position.x = x0 + w / 2; s.knob.position.x = x0 + w; s.knob.scale.setScalar(1 + 0.45 * s.track.pop); }); }
    border(dt, hot);
  }
  function border(dt, q) {
    const ok = q?.m && !q.dead; box.a += ((ok ? 1 : 0) - box.a) * ease(18, dt); glow.visible = box.a > 0.02 && !!box.b?.g.visible; if (ok) { const k = box.b === q.b && box.a > 0.15 ? ease(24, dt) : 1; box.b = q.b; for (const c of ['x', 'y', 'w', 'h']) box[c] += (q[c] - box[c]) * k; glow.visible = true; } if (!glow.visible) return;
    const g = box.b.g, t = 0.0045, w = box.w * 1.05, h = box.h * 1.05; glow.quaternion.copy(g.quaternion); glow.scale.copy(g.scale); glow.position.set(box.x, box.y, 0.026).multiplyScalar(g.scale.x).applyQuaternion(g.quaternion).add(g.position);
    [[0, h / 2, w + t, t], [0, -h / 2, w + t, t], [-w / 2, 0, t, h], [w / 2, 0, t, h]].forEach(([x, y, sx, sy], i) => { edges[i].position.set(x, y, 0); edges[i].scale.set(sx, sy, 1); edges[i].material.opacity = box.a * box.b.alpha; });
  }
  function paint(q) { const k = q.state(q); if (q.key === k) return; q.key = k; const { c, g, tex } = q.p; g.clearRect(0, 0, c.width, c.height); q.draw(g, c.width, c.height, q); tex.needsUpdate = true; }

  show(0);
  return {
    update, hit, press, drop, open, close, hide, show, mini, user, boards, groups: [...boards.map(b => b.g), glow],
    get target() { return target; }, get isOpen() { return win.shown; }, get pinned() { return win.pinned; }, get busy() { return !!(drag || run); }, get page() { return page; },
    /** The window is open and more or less in view. One that was pinned somewhere and left behind does not count. */
    get facing() { return win.shown && !this.far && offBy(win) < rad(30); }, get far() { return win.pinned && E.distanceTo(win.at) > FEEL.reach[1] + 1; },
    /** From the middle of the window to the middle of a bar that has room below it, as an angle. */
    get halfHigh() { return Math.atan(((H / 2 + 0.13 + 2 * bar.cy) * user.size * lens) / REF); }, get size() { return user.size; },
    setSize(v) { user.size = clamp(v, ...FEEL.size); save(); }, redraw() { boards.forEach(b => b.parts.forEach(q => (q.key = null))); },
    /** Draws everything once, so that nothing has to be built when the menu first opens. */
    warm(renderer) { pages.forEach((_, i) => { show(i); win.parts.forEach(q => { if (q.p && q.live && (q.item || q.dead)) paint(q); }); }); show(page = 0); if (n) { lay(); [...bar.parts, ...chip.parts].forEach(q => q.p && (q.item || q.dead) && paint(q)); } boards.forEach(b => b.g.traverse(o => o.material?.map && renderer.initTexture(o.material.map))); },
    dispose() { [glow, ...boards.map(b => b.g)].forEach(g => { g.removeFromParent(); g.traverse(o => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); }); }); },
  };
}
