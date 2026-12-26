// §07 AR in the headset: the phone sits in a viewer whose front is open, the wearer sees the real room and a tank standing in it.
//   look at the floor      an orange ring shows where the vehicle will stand; the trigger puts it there
//   look at the vehicle    the trigger uses what the dot is on: engine deck, turret, gun, hatch, a part of the power pack
//   hold it on the vehicle picks it up where the dot is and carries it along;  the two round handles before it turn and resize it
//   thumb and index finger pinched before the camera do the same as the trigger, on what they point at (src/xr/pinch.js)
//   the bar above it       open up, X-ray, health colours, AI scan, menu;  can be shrunk, moved and pinned (src/xr/menu.js)
//   stick, if there is one turns and resizes the vehicle
// The camera, the room and the two eyes are in src/xr/passthrough.js. Lengths here are real metres; the vehicle itself is always drawn
// at its true size and the wearer is scaled instead (`rig`), so its surfaces, shadows and movements are the same as in the VR base.
import * as THREE from 'three';
import { icon, esc, $, isPhone } from '../core/dom.js';
import { state, on } from '../core/state.js';
import { go } from '../core/router.js';
import { speak } from '../core/voice.js';
import { COMP_NUM, PART_LABELS } from '../three/vehicle.js';
import { RealVehicle, shapeOf } from '../three/realvehicle.js';
import { Batch, SUN, surfaceMaterial, surfaceUniforms } from '../three/surfaces.js';
import { environment } from '../three/base.js';
import { FLEET, VEHICLE_TYPES, COMPONENT_BY_ID, FAULTS, FAULT_BY_ID } from '../../shared/catalog.js';
import { PROC_BY_ID, PROCEDURES, ACT_VERB } from '../../shared/procedures.js';
import { readLenses, saveLenses, sharpRatio } from '../xr/headset.js';
import { canvasPanel, F, drawInfo } from '../xr/panels.js';
import { createMenu, drawIcon, MENU_HELP } from '../xr/menu.js';
import { arcoreReady, createEyes, createRoom, openArcore, openCamera } from '../xr/passthrough.js';
import { createRemote } from '../xr/remote.js';
import { createLive } from '../xr/live.js';
import { createPinch } from '../xr/pinch.js';
import { sound, wakeSound } from '../xr/sounds.js';

const AT = new THREE.Vector3(0, 0, 400);   // where the vehicle stands in the scene: outside the hall of the VR base, whose roof would shade it
const Y = new THREE.Vector3(0, 1, 0), AR_KEY = 'ratha.arview', NOTE_KEY = 'ratha.arnote';
const MIN = 1 / 24, RANGE = Math.log(24), SOFT = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1], ZOOMS = { 1: 'natural', 1.5: 'larger', 2.2: 'largest' };
const clamp = THREE.MathUtils.clamp, near = s => SOFT.find(v => Math.abs(Math.log(s / v)) < 0.035) || s;   // round sizes catch a little
const read = k => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };

export async function mount(page, { query = {} } = {}) {
  const quick = !!query.quick, saved = readLenses(), mine = read(AR_KEY);
  if (!state.fleet) { try { state.fleet = await (await fetch('/api/fleet')).json(); } catch { /* the live feed will bring it */ } }
  page.innerHTML = `<div class="xr hs-mode ar-see" data-root><div class="xr-vp" data-vp></div><div class="xr-center" data-center></div></div>`;
  const root = $('[data-root]', page), vp = $('[data-vp]', page), box = $('[data-center]', page);

  // ---------- scene ----------
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.72; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;touch-action:none'; vp.appendChild(renderer.domElement);
  let used = 1;   // part of the screen's real resolution that is drawn: all of it, unless this phone was too slow for that
  const fitCanvas = () => { if (vp.clientWidth && vp.clientHeight) { renderer.setPixelRatio(sharpRatio(vp) * used); renderer.setSize(vp.clientWidth, vp.clientHeight, false); } }, ro = new ResizeObserver(fitCanvas); ro.observe(vp); fitCanvas();
  const scene = new THREE.Scene(); scene.environment = environment(renderer); scene.environmentIntensity = 0.62; surfaceUniforms().uNight.value = 0;
  const sun = new THREE.DirectionalLight(0xfff0dc, 3.6); sun.castShadow = true; sun.position.copy(SUN).multiplyScalar(-26).add(AT); sun.target.position.copy(AT); scene.add(sun, sun.target);
  sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 2, far: 50 }); sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.04; sun.shadow.radius = 4;

  const spot = new THREE.Group(); spot.position.copy(AT); spot.visible = false; scene.add(spot);   // the place on the floor
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(30, 30).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.5, depthWrite: false })); shade.receiveShadow = true; shade.position.y = 0.01; spot.add(shade);
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, uniforms: { uK: { value: 0.62 } }, vertexShader: 'varying vec2 vU; void main(){ vU = uv - 0.5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'uniform float uK; varying vec2 vU; void main(){ vec2 a = 1.0 - smoothstep(0.24, 0.5, abs(vU)); gl_FragColor = vec4(0.02, 0.02, 0.015, uK * a.x * a.y); }' })); contact.position.y = 0.02; contact.renderOrder = 1;
  const turnable = new THREE.Group(); spot.add(turnable); turnable.add(contact);
  const trestle = (() => {
    const p = new Batch(), RUST = { color: 0x6b3a1e, rough: 0.8, metal: 0.4, kind: 0 }, b = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    [-0.75, 0.75].forEach(d => p.add(b(1.5, 0.08, 0.1), RUST, [0, 0.66, d])); [[-0.6, -0.75], [0.6, -0.75], [-0.6, 0.75], [0.6, 0.75]].forEach(([x, z]) => p.add(b(0.08, 0.6, 0.08), RUST, [x, 0.33, z])); [-0.6, 0.6].forEach(x => p.add(b(0.06, 0.06, 1.5), RUST, [x, 0.25, 0]));
    const m = new THREE.Mesh(p.build(), surfaceMaterial({ dust: 0.3 })); m.castShadow = m.receiveShadow = true; m.position.set(-1.4, 0, -4.5); m.visible = false; turnable.add(m); return m;
  })();
  const rig = new THREE.Group(); rig.matrixAutoUpdate = false; scene.add(rig);   // everything measured in the metres of the room
  const room = createRoom(renderer); rig.add(room.mesh, room.hand);
  const eyes = createEyes(renderer, { sep: saved.sep ?? null, fov: saved.fov || 80, ipd: 0.063, zoom: ZOOMS[mine.zoom] ? mine.zoom : 1.5, mono: !isPhone() });

  // ---------- state ----------
  const S = { live: false, id: (FLEET.find(v => v.id === query.vehicle) || FLEET.find(v => v.type === 'MBT')).id, placed: false, moving: false, p: new THREE.Vector3(), from: new THREE.Vector3(), yaw: 0, s: 1 / 8, goal: mine.size >= MIN && mine.size <= 1 ? mine.size : 1 / 8, bar: new THREE.Vector3(), glide: null, handsT: 0, heat: false, sel: null, guide: null, scan: -1, clicks: 0, backs: 0 };
  let model = null, src = null, busy = false, arcore = false, failed = false, plainWorks = false, forVR = null, gone = false, wantFull = false, reset = null, note = '', lock = null; const shadow = { due: true, at: 0 };
  const fleetV = () => state.fleet?.vehicles.find(v => v.id === S.id), nameOf = () => FLEET.find(v => v.id === S.id).name;
  const faultNow = () => { const v = fleetV(); return v && v.top !== 'NOM' ? FAULT_BY_ID[v.top] : null; };
  const keep = v => { try { localStorage.setItem(AR_KEY, JSON.stringify({ ...read(AR_KEY), ...v })); } catch { /* full: it still works until the page is left */ } }, remember = () => keep({ zoom: eyes.cfg.zoom, size: S.goal });

  function setVehicle(id) {
    const f = FLEET.find(v => v.id === id); if (!f) return; if (held) release(true); closeCard(); endGuide(true); const was = model; S.id = id;
    model = new RealVehicle(f.type, { name: f.name, hullNo: f.hull }); model.setNear(true); turnable.add(model.root);
    if (was) { was.root.removeFromParent(); renderer.compile(scene, eyes.eyes[0]); was.dispose(); }   // in this order the new one takes over the finished shaders
    const b = model.nodes.running.userData.mesh.geometry.boundingBox; contact.scale.set(b.max.x - b.min.x + 1.4, 1, b.max.z - b.min.z + 1.6); contact.position.x = (b.max.x + b.min.x) / 2;
    foot.length = b.max.x - b.min.x; foot.width = b.max.z - b.min.z; sound.loop('ar-engine', 'engine', 0); S.scan = -1; colours(); shadow.due = true; live.retitle();
  }
  function colours() { model.setHeat(S.heat ? fleetV()?.health || null : null); }
  const inside = () => model.xray || model.state.pack > 0.9;   // the parts can be seen

  // ---------- things drawn in the room ----------
  const over = (m, order) => { m.renderOrder = order; m.material.depthTest = false; m.visible = false; rig.add(m); return m; }, foot = { length: 7, width: 3.6 };
  const ring = over(new THREE.Mesh(new THREE.RingGeometry(0.075, 0.1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xE8571B, transparent: true, toneMapped: false })), 5);
  const outline = over(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([[-1, -1], [1, -1], [1, -1], [1, 1], [1, 1], [-1, 1], [-1, 1], [-1, -1], [1, -0.4], [1.18, 0], [1.18, 0], [1, 0.4]].map(([x, z]) => new THREE.Vector3(x / 2, 0, z / 2))), new THREE.LineBasicMaterial({ color: 0xE8571B, transparent: true, toneMapped: false })), 5);
  const card = canvasPanel(1.6, 1.4, 300); over(card.mesh, 60);
  const lead = over(new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3)), new THREE.LineBasicMaterial({ color: 0xE8571B, transparent: true, toneMapped: false })), 59); lead.frustumCulled = false;
  const cap = canvasPanel(1.5, 0.3, 480), bar = canvasPanel(0.62, 0.11, 700), aim = canvasPanel(0.62, 0.15, 700); over(cap.mesh, 72); over(bar.mesh, 71); over(aim.mesh, 70);
  const gaze = over(new THREE.Mesh(new THREE.RingGeometry(0.008, 0.012, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, toneMapped: false })), 999); gaze.add(new THREE.Mesh(new THREE.CircleGeometry(0.0035, 12), gaze.material)); gaze.children[0].renderOrder = 999;
  const tip = over(new THREE.Mesh(new THREE.RingGeometry(0.017, 0.022, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, toneMapped: false })), 1000); tip.add(new THREE.Mesh(new THREE.CircleGeometry(0.012, 24), tip.material)); tip.children[0].renderOrder = 1000;   // where thumb and finger are
  const rec = over(new THREE.Mesh(new THREE.CircleGeometry(0.008, 20), new THREE.MeshBasicMaterial({ color: 0xE8571B, transparent: true, toneMapped: false })), 73);   // a small red dot: others see this

  const eye = new THREE.Vector3(), dir = new THREE.Vector3(), pt = new THREE.Vector3(0, 0, -1), up = new THREE.Vector3(), headQ = new THREE.Quaternion(), H = new THREE.Matrix4(), M = new THREE.Matrix4(), one = new THREE.Vector3(), tmp = new THREE.Vector3();
  const face = m => m.quaternion.setFromRotationMatrix(M.lookAt(eye, m.position, Y));
  const upright = (m, dt) => m.quaternion.slerp(headQ, 1 - Math.exp(-dt * 7));   // level for the wearer, also when looking steeply down
  const hang = (m, d, high, k = 1) => { m.position.copy(eye).addScaledVector(dir, d).addScaledVector(up, high * d); m.quaternion.copy(headQ); m.scale.setScalar(k); };
  let capT = 0, barText = '', aimText = '';
  function tell(title, body, keep = 5.5) {
    const { c, g } = cap, W = c.width, h = c.height; g.clearRect(0, 0, W, h); g.fillStyle = 'rgba(16,18,12,.86)'; g.fillRect(0, 0, W, h); g.fillStyle = '#E8571B'; g.fillRect(0, 0, 10, h); F(g, 58, 'Big Shoulders Stencil Display', 800); g.fillStyle = '#EFE8D2'; g.fillText(title.toUpperCase(), 34, 64, W - 50); F(g, 36, 'Barlow Condensed', 600); g.fillStyle = '#F2C48A'; g.fillText(body, 34, 114, W - 50); cap.tex.needsUpdate = true; capT = keep;
  }
  function hud(text) { bar.mesh.visible = !!text; if (!text || text === barText) return; barText = text; const { c, g } = bar, W = c.width, h = c.height; g.clearRect(0, 0, W, h); g.fillStyle = 'rgba(16,18,12,.72)'; g.fillRect(0, 0, W, h); F(g, 40, 'Barlow Condensed', 700); g.fillStyle = '#F2C48A'; g.textAlign = 'center'; g.fillText(text, W / 2, 52, W - 24); g.textAlign = 'left'; bar.tex.needsUpdate = true; }
  function showAim(t) {
    const text = t && labelOf(t), m = aim.mesh; m.visible = !!text; if (!text) return; const key = text.join('|') + press();
    if (key !== aimText) { aimText = key; const { c, g } = aim, W = c.width, h = c.height; g.clearRect(0, 0, W, h); g.fillStyle = 'rgba(16,18,12,.82)'; g.fillRect(0, 0, W, h); g.fillStyle = '#E8571B'; g.fillRect(0, 0, 8, h); F(g, 46, 'Barlow Condensed', 700); g.fillStyle = '#EFE8D2'; g.fillText(text[0].toUpperCase(), 24, 48, W - 36); F(g, 34, 'Barlow Condensed', 600); g.fillStyle = '#F2A24E'; g.fillText((text[2] || `${press()}: `) + text[1], 24, 88, W - 36); aim.tex.needsUpdate = true; }
    const d = THREE.MathUtils.clamp(t.dist * 0.95, 0.5, 4); hang(m, d, -0.26, d * 0.62);
  }

  // what the wearer sees, for the laptop
  const live = createLive(renderer, { kind: 'ar', title: () => nameOf(), log: s => remote.log(s), onWatched: () => setTimeout(() => { if (live.watched) tell('LIVE ON THE LAPTOP', `${live.watched > 1 ? `${live.watched} screens show` : 'Others see'} what you see. Menu, More switches it off.`, 4); }, Math.max(0, capT) * 1000 + 200) }); let share = mine.share !== false;

  // thumb and index finger as a second trigger
  const pinch = createPinch(renderer, { log: s => remote.log(s), onFail: why => { bad = why || true; if (S.live) noFingers(); } }); let fingers = mine.fingers !== false, bad = false, met = false;
  const noFingers = () => tell('FINGER PINCH IS OFF', bad === 'no answer' ? 'The phone did not keep up. The trigger does everything.' : 'Its hand model did not load: the phone needs internet once.', 6), press = () => (pinch.on && pinch.f.seen ? 'PINCH' : 'TRIGGER');

  // ---------- buttons ----------
  const isOpen = () => model.goal.pack > 0 || model.goal.hatch > 0;
  const sizeText = () => { const n = 1 / S.goal; return `${S.goal > 0.99 ? 'Full size' : `1:${n < 10 ? n.toFixed(1).replace('.0', '') : Math.round(n)}`} · ${(foot.length * S.goal).toFixed(S.goal < 0.2 ? 2 : 1)} m`; };
  const degrees = () => ((Math.round(THREE.MathUtils.radToDeg(S.yaw)) % 360) + 360) % 360;
  function glideTo(way, gap) { S.moving = false; looseAnchor(); tmp.copy(way).setY(0); if (tmp.lengthSq() < 0.01) tmp.copy(up).setY(0); S.glide = tmp.normalize().multiplyScalar(Math.max(0.9, (foot.length / 2) * S.goal + gap)).add(eye).setY(S.p.y).clone(); sound.motor(0.8); }
  const act = {
    open(open = !isOpen()) { model.goal.hatch = open ? 1 : 0; model.setPack(open); sound.clunk(); sound.motor(3.2); if (!open && held) release(true); if (open) tell('POWER PACK COMING OUT', 'Click a part to see how it is.'); },
    apart() { const apart = !model.explodeTarget; model.setExplode(apart); if (apart) model.goal.hatch = 1; sound.motor(1.2); },
    xray() { model.setXray(!model.xray); colours(); },
    heat() { S.heat = !S.heat; if (S.heat && !inside() && !model.goal.pack) model.setXray(true); colours(); if (S.heat) tell('HEALTH COLOURS', 'Green is good, amber is worn, red needs repair.', 4); },
    scan() { if (S.scan >= 0) return; endGuide(true); closeCard(); S.scan = 0; sound.motor(3); tell('AI SCAN', 'Reading the sensors of ' + nameOf(), 3); },
    engine() { model.setEngineRunning(!model.engine); sound.loop('ar-engine', 'engine', model.engine ? 0.22 : 0); },
    next(d) { const i = FLEET.findIndex(v => v.id === S.id); setVehicle(FLEET[(i + d + FLEET.length) % FLEET.length].id); tell(nameOf(), VEHICLE_TYPES[model.type].name, 3); },
    size(k) { S.goal = clamp(k, MIN, 1); remember(); }, turn(a) { S.yaw += a; },
    move() { tuck(); lift(); tell('LOOK WHERE IT SHOULD STAND', 'Trigger: put it down.', 4); },
    /** Lets it glide to a comfortable place in front of the wearer. */
    fetch() { tuck(); if (held) release(true); if (!S.guide) closeCard(); glideTo(dir, 0.8); },
    /** As large as the real one. It moves back while it grows, so that one stands before it and not inside it. */
    full() { tuck(); if (held) release(true); if (!S.guide) closeCard(); act.size(1); glideTo(one.copy(S.p).sub(eye), 1.2); if (ground !== null && S.glide.y - ground > 0.3) S.glide.y = ground; /* down from the table */ tell('FULL SIZE', 'As big as the real one. Walk round it.', 4); },
    lens(by) { const { css, sep } = eyes.layout(src); eyes.cfg.sep = clamp(sep + by * css, css * 0.3, css * 0.62); saveLenses(eyes.cfg); },
    share() { share = !share; keep({ share }); live.set(share); tell(share ? 'LIVE VIEW ON' : 'LIVE VIEW OFF', share ? 'The laptop can show what you see.' : 'Nobody else sees what you see.', 3); },
    fingers() { fingers = !fingers || !!bad; keep({ fingers }); bad = false; pinch.set(fingers); tell(fingers ? 'FINGER PINCH ON' : 'FINGER PINCH OFF', fingers ? 'Hold a hand up before the phone, thumb and finger together.' : 'The trigger still does everything.', 4); },
    zoom() { const z = Object.keys(ZOOMS).map(Number).sort((a, b) => a - b); eyes.cfg.zoom = z[(z.indexOf(eyes.cfg.zoom) + 1) % z.length]; remember(); },
  };
  const B = (label, icon, run, on, more) => ({ label, icon, run, on, ...more });
  const OPEN = B(() => (isOpen() ? 'Close up' : 'Open up'), 'package-open', () => act.open(), isOpen), XRAY = B('X-ray', 'scan-eye', act.xray, () => model.xray), HEALTH = B('Health', 'heart-pulse', act.heat, () => S.heat), SCAN = B('AI scan', 'scan-line', () => { tuck(); act.scan(); }, () => S.scan >= 0), MENU = B('Menu', 'layout-grid', () => showMenu(), () => menu.isOpen);
  const QUICK = [OPEN, XRAY, HEALTH, SCAN, MENU];
  const GUIDE = [B('Back', 'arrow-left', () => step(-1)), B(() => (S.guide?.i === S.guide?.proc.steps.length - 1 ? 'Done' : 'Next'), 'arrow-right', () => step(1)), B('Say it', 'volume-2', () => say()), B('End', 'x', () => endGuide()), MENU];
  const SIZE = { label: 'Size', text: sizeText, get: () => Math.log(S.goal / MIN) / RANGE, set: v => act.size(near(MIN * Math.exp(v * RANGE))), step: d => act.size(S.goal * 1.05 ** d), run: (d, dt) => act.size(S.goal * Math.exp(d * dt * 0.4)) };
  const TURN = { label: 'Turn', text: () => `${degrees()}°`, get: () => degrees() / 360, set: v => { const a = Math.min(v, 0.997) * Math.PI * 2 - S.yaw; S.yaw += Math.atan2(Math.sin(a), Math.cos(a)); }, step: d => act.turn((d * Math.PI) / 36), run: (d, dt) => act.turn(d * dt * 0.9) };
  const BOARD = { label: 'Menu size', text: () => `${Math.round(menu.size * 100)}%`, get: () => menu.size - 0.6, set: v => menu.setSize(menu.size + (0.6 + v - menu.size) * 0.2), step: d => menu.setSize(menu.size + d * 0.05), run: (d, dt) => menu.setSize(menu.size + d * dt * 0.4) };
  const spread = () => { if (!src) return 0.5; const { css, sep } = eyes.layout(src); return sep / css; };
  const LENS = { label: 'Image spacing', text: () => `${Math.round(spread() * 100)}%`, get: () => (spread() - 0.3) / 0.32, set: v => act.lens(0.3 + v * 0.32 - spread()), step: d => act.lens(d * 0.004), run: (d, dt) => act.lens(d * dt * 0.03) };
  const PAGES = [
    { name: 'Look', icon: 'eye', items: [OPEN, B('Take apart', 'expand', act.apart, () => model.explodeTarget), XRAY, HEALTH, SCAN, B('Repair guide', 'wrench', () => { tuck(); startGuide(); }, () => !!S.guide)] },
    { name: 'Vehicle', icon: 'truck', items: [
      B('Previous vehicle', 'chevron-left', () => act.next(-1)), B('Next vehicle', 'chevron-right', () => act.next(1)), B('Lights', 'lightbulb', () => { model.goal.lights = model.goal.lights ? 0 : 1; }, () => model.goal.lights),
      B(() => (model.engine ? 'Stop engine' : 'Start engine'), 'power', act.engine, () => model.engine), B('Turn turret', 'rotate-3d', () => { if (model.nodes.turret && model.use('turret')) sound.motor(1.4); }), B('Raise gun', 'crosshair', () => { if (model.nodes.gun && model.use('gun')) sound.motor(1.4); }, () => model.goal.gun)] },
    { name: 'Place', icon: 'move', sliders: [SIZE, TURN], items: [B('Move it', 'move', act.move), B('Bring to me', 'locate-fixed', act.fetch), B('Full size', 'maximize', act.full, () => S.goal > 0.99)] },
    { name: 'Settings', icon: 'settings', sliders: [BOARD, LENS], items: [
      B(() => `Room ${ZOOMS[eyes.cfg.zoom]}`, 'zoom-in', act.zoom),
      B(() => (remote.learning ? 'Press trigger…' : 'Learn trigger'), 'mouse-pointer-click', () => setTimeout(() => remote.learn(), 400)), B('Exit', 'log-out', () => leave())] },
    { name: 'More', icon: 'ellipsis', items: [B(() => (share ? 'Live view on' : 'Live view off'), 'monitor-play', act.share, () => share), B(() => (fingers && !bad ? 'Finger pinch on' : 'Finger pinch off'), 'hand', act.fingers, () => fingers && !bad), B('Go to VR base', 'glasses', () => { leave(); location.href = '/vr'; })] },
  ];
  const menu = createMenu({ parent: rig, pages: PAGES, bar: () => (S.guide ? GUIDE : QUICK), slots: 5, title: nameOf, sound });
  /** Opens the menu over the vehicle, so what it changes stays in view; where one looks if the vehicle is elsewhere. */
  function showMenu() { tmp.copy(S.bar).sub(eye).normalize(); if (S.placed && tmp.angleTo(dir) < 0.6) menu.open({ at: tmp, up: clamp(Math.asin(tmp.y) + menu.halfHigh, -0.6, 0.35) }); else menu.open(); }
  const tuck = () => { if (!menu.pinned) menu.close(); };   // for buttons after which one looks at the vehicle

  // ---------- the vehicle in the hand: two handles on the floor before it, or the vehicle itself ----------
  const hands = [['turn', 'rotate-3d', -1], ['size', 'move-diagonal-2', 1]].map(([kind, icon, side]) => {
    const p = canvasPanel(1, 1, 128), { g } = p; g.fillStyle = 'rgba(20,23,15,.9)'; g.beginPath(); g.arc(64, 64, 58, 0, 7); g.fill(); g.lineWidth = 7; g.strokeStyle = '#E8571B'; g.stroke(); drawIcon(g, icon, 64, 64, 66, '#F2C14E', 2.2); p.tex.needsUpdate = true;
    const m = over(p.mesh, 58); m.userData = { hand: kind, side, k: 0 }; return m;
  });
  let grab = null;   // { kind: 'move' | 'turn' | 'size' | 'part', … } while the trigger is held on it
  const level = (h, out) => { const y = Math.min(pt.y, -0.05), t = (h - eye.y) / y, l = Math.hypot(pt.x, pt.z) || 1, d = Math.min(l * t, 6); return out.set(eye.x + (pt.x / l) * d, h, eye.z + (pt.z / l) * d); };   // where the line of sight, or of the fingers, meets a level plane
  /** The point of the floor the thing in the hand belongs over. A level line of sight would throw a large vehicle metres to and fro, so there the distance changes gently with the angle. */
  const under = (g, h, out) => { if (!g.flat) return level(h, out); const l = Math.hypot(pt.x, pt.z) || 1, d = clamp(g.flat * Math.exp((pitchOf(pt) - g.p) * 2.5), 0.6, 8); return out.set(eye.x + (pt.x / l) * d, h, eye.z + (pt.z / l) * d); };
  function grip(t) {
    const kind = t.obj.userData.hand || 'move', p = pitchOf(pt); S.glide = null; if (held) release(true); if (kind === 'move') { lift(); S.moving = false; const h = Math.min(eye.y + pt.y * t.dist, eye.y - 0.4) - S.p.y; grab = { kind, h, p, flat: p > -0.35 ? Math.max(0.6, t.dist * Math.cos(p)) : 0, y: S.p.y, floor: S.p.y }; grab.gap = under(grab, S.p.y + h, new THREE.Vector3()).sub(S.p).setY(0).negate(); S.from.copy(S.p); looseAnchor(); }
    else grab = { kind, yaw: S.yaw, size: S.goal, a: Math.atan2(pt.x, pt.z), p }; sound.take(); navigator.vibrate?.(20);
  }
  function carry(dt) {
    const g = grab; if (!g) return; S.handsT = 4;
    if (g.kind === 'move') { if (lastHit && Math.abs(lastHit.point.y - g.floor) > 0.06 && (by !== 'hand' || under(g, Math.min(lastHit.point.y + g.h, eye.y - 0.3), target).add(g.gap).setY(lastHit.point.y).distanceTo(lastHit.point) < Math.max(0.5, foot.length * S.goal * 0.5))) g.floor = lastHit.point.y; /* the phone only knows the surface in the middle of the view: it counts if the vehicle would stand there */ g.y += (g.floor - g.y) * (1 - Math.exp(-dt * 6)); under(g, Math.min(g.y + g.h, eye.y - 0.3), target).add(g.gap).setY(g.y); keepOff(target); S.p.lerp(target, 1 - Math.exp(-dt * (by === 'hand' ? 16 : 10))); }
    else if (g.kind === 'turn') { const a = Math.atan2(pt.x, pt.z) - g.a; S.yaw = g.yaw - Math.atan2(Math.sin(a), Math.cos(a)) * 3; }   // the side with the handle comes along
    else if (g.kind === 'size') S.goal = near(clamp(g.size * Math.exp((pitchOf(pt) - g.p) * 4), MIN, 1));
  }
  const keepOff = p => { const x = p.x - eye.x, z = p.z - eye.z, d = Math.hypot(x, z) || 0.01; if (d < 0.45) { p.x = eye.x + (x / d) * 0.45; p.z = eye.z + (z / d) * 0.45; } };   // not onto the wearer's own feet
  /** Let go of it: what was carried goes down onto the surface that was last below it. */
  function letGo() { if (!grab) return; const { kind, floor } = grab; grab = null; if (kind === 'move') { sound.clunk(); navigator.vibrate?.(30); if (Math.abs(S.p.y - floor) > 0.01) S.glide = S.p.clone().setY(floor); else { S.p.y = floor; fixTo(); } } else if (kind === 'part') release(); else { sound.tick(); remember(); } shadow.due = true; }

  // ---------- one card for everything there is to read ----------
  /** `at`: the thing it is about. The card then hangs beside it, on the side away from the middle of the vehicle, otherwise above the buttons. */
  const middle = (o, out) => { if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); return o.localToWorld(out.copy(o.geometry.boundingSphere.center)).applyMatrix4(M.copy(rig.matrix).invert()); };
  function show(info, at = null) { drawInfo(card, info); card.mesh.visible = true; S.cardAt = at; if (at) { middle(at, home).sub(S.p); one.crossVectors(dir, Y); S.side = home.dot(one) < 0 ? -1 : 1; } }
  function closeCard() { card.mesh.visible = lead.visible = false; S.sel = null; S.cardAt = null; model?.highlight(S.guide ? [S.guide.proc.steps[S.guide.i].part] : []); }
  function select(obj) {
    const comp = obj.userData.comp, part = obj.userData.part, v = fleetV(), C = COMPONENT_BY_ID[comp]; if (!C) return; S.sel = obj; model.highlight([part]);
    const f = v && FAULTS.find(x => x.comp === comp && v.probs?.[x.id] > 0.2);
    show({ kicker: `${COMP_NUM[comp]} · ${C.name.toUpperCase()} · ${nameOf()}`, title: obj.userData.zone ? C.name : PART_LABELS[part] || C.name, body: C.desc, health: v?.health?.[comp], foot: f ? `AI: ${f.name} ${Math.round(v.probs[f.id] * 100)}% → ${f.proc}` : v ? 'AI: nothing wrong here' : '', footColor: f ? '#E8571B' : '#7FB069' }, obj);
    sound.tick(); speak(obj.userData.zone ? C.name : PART_LABELS[part] || C.name);
  }
  function report() {
    const v = fleetV(); if (!v) return tell('NO DATA', 'The backend does not answer. Is it running on the laptop?'); const f = faultNow(); S.heat = true; if (!inside()) model.setXray(true); colours(); if (f) model.highlight([f.comp]);
    show({ kicker: `AI SCAN · ${v.name}`, title: f ? f.name : 'No fault found', body: f ? `The AI is ${Math.round(v.topProb * 100)}% sure. ${v.rul ? `About ${Math.round(v.rul.mean)} hours left before failure. ` : ''}Open the menu for the repair guide.` : 'All sensors are in their normal range.', health: v.hi, foot: { FMC: 'Ready for duty', PMC: 'Partly ready', NMC: 'Not ready: repair it first' }[v.status] || `Status ${v.status}`, footColor: f ? '#E8571B' : '#7FB069' });
    speak(f ? `Scan complete. ${v.name}. ${f.name}.` : `Scan complete. ${v.name} is healthy.`);
  }

  // ---------- repair guide ----------
  function startGuide(proc = null, i = 0) {
    const f = faultNow(); proc = proc || PROC_BY_ID[f?.proc] || PROCEDURES.find(p => p.steps.some(s => s.act === 'remove')); if (!proc) return; closeCard(); if (held) release(true); S.scan = -1; model.setScan(null);
    S.guide = { proc, i: 0 }; S.heat = false; model.setXray(false); colours(); model.setExplode(false); model.setPack(true); model.goal.hatch = 1; sound.motor(3.2); showStep(THREE.MathUtils.clamp(i, 0, proc.steps.length - 1));
  }
  function showStep(i) {
    const { proc } = S.guide, s = proc.steps[i]; S.guide.i = i; model.resetParts(); const out = {};
    proc.steps.slice(0, i + 1).forEach(q => { if (q.act === 'remove' && q.anim) { out[q.part] = q.anim; model.movePart(q.part, q.anim.dir, q.anim.dist, true); } if (q.act === 'install' && out[q.part]) model.movePart(q.part, out[q.part].dir, out[q.part].dist, false); });
    model.highlight([s.part]); const warn = s.warn || s.caution;
    show({ kicker: `${proc.id} · STEP ${i + 1} OF ${proc.steps.length} · ${ACT_VERB[s.act].toUpperCase()}`, title: PART_LABELS[s.part] || s.part, body: s.t, foot: warn ? `${s.warn ? 'WARNING' : 'CAUTION'}: ${warn}` : [s.tool, s.spec].filter(Boolean).join(' · '), footColor: warn ? '#E8571B' : '#A6A488' }, model.parts.get(s.part) || null); say();
  }
  function say() { const g = S.guide; if (g) speak(`Step ${g.i + 1}. ${g.proc.steps[g.i].t}`); }
  function step(d) { const g = S.guide; if (!g) return; if (g.i + d < 0) return; if (g.i + d >= g.proc.steps.length) { const f = faultNow(); endGuide(true); if (f && f.proc === g.proc.id) repair(f); else tell('GUIDE FINISHED', g.proc.title); return; } sound.tick(); showStep(g.i + d); }
  function endGuide(quiet) { if (!S.guide) return; S.guide = null; model.resetParts(); closeCard(); if (!quiet) tell('GUIDE CLOSED', 'Open it again from the menu.', 3); }
  async function repair(fault) {
    const id = S.id, name = nameOf();
    try {
      const q = await fetch(`/api/vehicles/${id}/repair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fault: fault.id }) }); if (!q.ok) throw new Error(q.status);
      state.fleet = await (await fetch('/api/fleet')).json(); if (S.id === id) colours(); sound.good(); show({ kicker: `REPAIR COMPLETE · ${name}`, title: 'New part fitted', body: `${fault.name} cleared, ${name} is back in service.`, health: fleetV()?.hi ?? 1, foot: 'Saved on the laptop', footColor: '#7FB069' }); speak(`New part fitted. ${name} is back in service.`);
    } catch { show({ kicker: 'REPAIR', title: 'Not saved', body: 'The backend did not answer. Check that it is running on the laptop.' }); }
  }

  // ---------- a part in the hand ----------
  let held = null; const returning = [], home = new THREE.Vector3(), q1 = new THREE.Quaternion(), turned = new THREE.Euler();
  function take(obj) { if (held) release(true); closeCard(); sound.take(); navigator.vibrate?.(25); scene.attach(obj); obj.userData.held = true; held = { obj, model, size: 0.13 / obj.geometry.boundingSphere.radius, turn: 0 }; }
  /** Puts the part back; if it is the faulty one, a new part goes in and the vehicle is repaired on the server. */
  function release(quiet) { if (!held) return; const { obj } = held, f = faultNow(); returning.push({ ...held, t: 0 }); held = null; sound.take(); if (!quiet && f && f.comp === obj.userData.comp) repair(f); }
  function carryParts(dt) {
    const k = 1 - Math.exp(-dt * 9);
    if (held) { const o = held.obj, mine = grab?.kind === 'part'; tmp.copy(eye).addScaledVector(mine ? pt : dir, 0.55).addScaledVector(up, mine ? 0.02 : -0.05).applyMatrix4(rig.matrix); o.position.lerp(tmp, k); o.scale.setScalar(o.scale.x + (held.size / S.s - o.scale.x) * k); held.turn += dt * 0.8; o.quaternion.slerp(q1.setFromEuler(turned.set(0.25, held.turn, 0)), k); }
    for (let i = returning.length - 1; i >= 0; i--) {
      const r = returning[i], o = r.obj; r.t += dt; if (r.model !== model) { o.removeFromParent(); returning.splice(i, 1); continue; }
      r.model.pack.localToWorld(home.copy(o.userData.home)); o.position.lerp(home, k); o.scale.setScalar(o.scale.x + (1 - o.scale.x) * k); o.quaternion.slerp(r.model.root.getWorldQuaternion(q1), k);
      if (r.t > 0.8) { r.model.pack.attach(o); o.position.copy(o.userData.home); o.quaternion.identity(); o.scale.setScalar(1); o.userData.held = false; r.model.moving = true; returning.splice(i, 1); sound.clunk(); }
    }
  }

  // ---------- what is looked at ----------
  const ray = new THREE.Raycaster();
  const look = () => menu.target || seek(pt);
  /** The thing in this direction, apart from the menu. */
  function seek(way) {
    ray.ray.origin.copy(eye).applyMatrix4(rig.matrix); ray.ray.direction.copy(way); ray.near = 0; ray.far = 80 / S.s; const first = list => ray.intersectObjects(list, false).find(h => h.object.visible), T = (kind, h) => ({ kind, obj: h.object, dist: h.distance * S.s });
    let h; if (S.moving || !S.placed) return null; if (held) return { kind: 'held', obj: held.obj, dist: 0.55 };
    if ((h = card.mesh.visible && card.mesh.material.visible && first([card.mesh]))) return T('card', h);
    if (inside() && (h = first([...model.parts.values()].filter(p => !p.userData.held)))) return T('part', h); if ((h = first(hands))) return T('hand', h);
    if ((h = first(model.zones))) return T('zone', h); return null;
  }
  const onStep = t => t.obj.userData.part === S.guide.proc.steps[S.guide.i].part;
  function labelOf(t) {
    if (t.kind === 'menu') return null; if (t.kind === 'hand') return t.obj.userData.hand === 'turn' ? (viaHand ? ['Turn it', 'pull sideways', 'PINCH: '] : ['Turn it', 'look left or right', 'HOLD: ']) : viaHand ? ['Size', 'pull up or down', 'PINCH: '] : ['Size', 'look up or down', 'HOLD: '];
    if (t.kind === 'held') { const f = faultNow(); return [PART_LABELS[t.obj.userData.part] || 'Part', f && f.comp === t.obj.userData.comp ? 'fit a NEW part' : 'put it back']; }
    if (t.kind === 'card') return S.guide ? ['Repair guide', 'next step'] : ['Information', 'close it'];
    if (S.guide) return t.kind === 'part' ? [PART_LABELS[t.obj.userData.part] || 'Part', onStep(t) ? 'done, next step' : 'not this one'] : null;
    if (t.kind === 'part') return [PART_LABELS[t.obj.userData.part] || 'Part', t.obj === S.sel ? 'take it in your hand' : 'inspect']; if (t.kind !== 'zone') return null;
    const z = t.obj.userData.zone; if (z === 'drive') return model.nodes.hatch ? ['Crew hatch', model.goal.hatch ? 'close it' : 'open it'] : ['Cab', model.goal.lights ? 'lights off' : 'lights on']; return model.zoneLabel(z);
  }
  function click(t) {
    if (t?.kind === 'menu') { menu.press(t); menu.drop(); return; }
    if (!S.placed || S.moving) { if (ring.visible && !S.astray) put(); else sound.bad(); return; } if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(18); if (!t) return;
    if (t.kind === 'hand') tell(t.obj.userData.hand === 'turn' ? 'TURN' : 'SIZE', `Keep ${by === 'hand' ? 'the fingers together and pull' : 'the trigger down and look'} ${t.obj.userData.hand === 'turn' ? 'left or right' : 'up or down'}.`, 4); else if (t.kind === 'held') release(); else if (t.kind === 'card') { if (S.guide) step(1); else closeCard(); }
    else if (S.guide) { if (t.kind === 'part' && onStep(t)) step(1); else tell('REPAIR GUIDE', 'It is about the orange part. "End" closes the guide.', 3); }
    else if (t.kind === 'part') { if (t.obj === S.sel) take(t.obj); else select(t.obj); }
    else if (t.kind === 'zone') { const z = t.obj.userData.zone; if (z === 'deck') act.open(!model.goal.pack); else if (z === 'running') select(t.obj); else if (z === 'drive') { if (model.nodes.hatch) { model.goal.hatch = model.goal.hatch ? 0 : 1; sound.clunk(); } else { model.goal.lights = model.goal.lights ? 0 : 1; sound.tick(); } } else if (model.use(z)) sound.motor(1.4); }
  }
  function back() {
    if (S.astray) { if (dark > 4 || !S.placed) return leave(); return tell('STILL LOOKING FOR ITS PLACE', 'Look at the floor, move slowly. In a few seconds the back button closes AR.', 3); }   // the menu needs a pose to be aimed at
    if (grab) { const g = grab; grab = null; if (g.kind === 'move') { S.p.copy(S.from); fixTo(); } else if (g.kind === 'part') release(true); else { S.yaw = g.yaw; S.goal = g.size; } sound.tick(); return; }   // as it was before it was gripped
    if (menu.facing) return menu.close(); if (S.moving) { S.moving = false; S.p.copy(S.from); return; } if (held) return release(true); if (S.guide) return endGuide(); if (card.mesh.visible) return closeCard(); if (S.placed) showMenu(); else leave();
  }

  // ---------- standing on the floor ----------
  let anchor = null, anchorGap = null, lastHit = null, blind = 0, dark = 0, floorY = null, ground = null, known = false, tallest = -Infinity, sawRoom = false, wasBare = false, wasTracked = false; const target = new THREE.Vector3(), looseAnchor = () => { try { anchor?.delete(); } catch { /* the session is over */ } anchor = anchorGap = null; };
  function lift() { if (!S.guide) closeCard(); S.glide = null; S.from.copy(S.p); S.moving = true; }
  function put() {
    const first = !S.placed; S.p.copy(ring.position); if (first) S.yaw = Math.atan2(S.p.x - eye.x, S.p.z - eye.z) + 0.4;   // side-on, the engine comes out towards the wearer
    S.placed = true; S.moving = false; S.glide = null; if (first) remote.log('AR: vehicle placed'); sound.clunk(); navigator.vibrate?.(30); fixTo(); shadow.due = true; if (first) { S.s = S.goal * 0.05; S.handsT = 7; tell(nameOf(), pinch.on && pinch.ready ? 'Pinch it with thumb and finger, or hold the trigger on it: it comes along.' : 'Trigger: use what the dot is on. Hold it on the vehicle: move it.', 8); speak(nameOf()); }
  }
  /** Ties the vehicle to a point the phone keeps following, so it does not drift while one walks round it. */
  function fixTo() { looseAnchor(); const s = src; lastHit?.result?.createAnchor?.()?.then(a => { if (src === s && !S.moving) anchor = a; else a.delete(); }).catch(() => {}); }

  // ---------- trigger: the menu and the handles take it when it goes down; on the vehicle a short press is a click, a long one picks it up ----------
  let touched = 0, lastClick = 0, was = false, spent = false, since = 0, last = null, lastAt = 0; const from = new THREE.Vector3(); const tap = () => { const n = performance.now(); if (n - lastClick < 280) return; lastClick = n; if (wantFull && navigator.userActivation?.isActive) fullScreen(); if (S.live) S.clicks++; else if (!busy) enter(plainWorks); };   // one press can arrive as a key and as a touch
  const onPress = () => { touched = performance.now(); }, onRelease = () => { if (touched && !spent) tap(); touched = 0; }, onDrag = () => { if (!spent) touched = 0; };
  const remote = createRemote({ hold: true, mouse: isPhone(), onSelect: () => { if (!spent) tap(); }, onBack: () => { if (S.live) S.backs++; }, onSeen: () => remoteLine() });

  // ---------- thumb and finger ----------
  // They choose what lies behind them. If there is nothing, the dot chooses, and pinching anywhere before the camera uses that: as on a headset that
  // follows the eyes. Once closed, the thing goes with the hand, also when the hand is not in front of it.
  let by = null, pick = null, tapped, viaHand = false, whose = 0; const tipAt = new THREE.Vector3(0, 0, -1), aimed = new THREE.Vector3(0, 0, -1), shift = { yaw: 0, pitch: 0 }, yawOf = v => Math.atan2(-v.x, -v.z), pitchOf = v => Math.asin(clamp(v.y, -1, 1));
  const other = () => remote.down || !!touched, pressed = () => (by === 'hand' ? pinch.f.down : other() || (!by && pinch.f.down));
  function point(dt) {
    const f = pinch.f; viaHand = by === 'hand'; if (!viaHand) pt.copy(dir); if (!pinch.on || !f.seen) return;
    if (whose !== f.hand) { whose = f.hand; tipAt.copy(pinch.dir); aimed.copy(tipAt); } else tipAt.lerp(pinch.dir, 1 - Math.exp(-dt * 24)).normalize();
    if (viaHand) { const y = yawOf(tipAt) + shift.yaw, p = clamp(pitchOf(tipAt) + shift.pitch, -1.5, 1.5); pt.set(-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)); return; }
    if (f.close < 0.5 || aimed.angleTo(tipAt) > 0.09) aimed.copy(tipAt);   // closing the fingers moves them a little: what they were on before counts
    if (by || other() || S.astray) return;
    if (S.placed && !S.moving && !held) viaHand = !!menu.hit(eye, aimed)?.part || (!menu.hit(eye, dir)?.part && !!seek(aimed)); if (viaHand) pt.copy(aimed);
    if (f.down) { shift.yaw = yawOf(pt) - yawOf(tipAt); shift.pitch = pitchOf(pt) - pitchOf(tipAt); }
  }
  /** Fingers closed: buttons and handles at once; on the vehicle a short pinch is a click, pulling or holding on takes it along. */
  function pinched(now) {
    const t = pick, far = from.angleTo(pt), long = now - since;
    if (pinch.f.down) { if (!spent && !S.astray && (t?.kind === 'zone' || t?.kind === 'part') && (far > 0.028 || long > 320)) { spent = true; if (t.kind === 'part' && !S.guide) { take(t.obj); grab = { kind: 'part' }; } else grip(t); if (grab) grab.still = far <= 0.028; } return; }
    const lost = pinch.f.lost, short = !lost && ((t?.kind !== 'zone' && t?.kind !== 'part') || (long < 600 && far < 0.045));   // where nothing can be pulled, a long pinch is a click too
    if (lost && grab?.kind === 'part') { grab = null; release(true); }   // the hand left the picture: that is not putting a new part in
    else if (grab?.still && short) { const g = grab; grab = null; if (g.kind === 'part') release(true); else { S.p.copy(S.from); fixTo(); } tapped = t; } else if (grab) letGo(); else if (!spent && short) tapped = t;
    by = null; was = spent = false;
  }

  function trigger(astray) {
    if (by === 'hand') return pinched(performance.now());
    const down = pressed(), now = performance.now(); if (S.target) { last = S.target; lastAt = now; } const t = S.target || (now - lastAt < 80 ? last : null);   // pressing can shake the dot off a button
    if (down && !was) { since = now; from.copy(pt); spent = false; by = other() ? 'trigger' : 'hand'; pick = t; if (t && !astray && t.kind === 'menu' && (by === 'hand' || isPhone() || remote.down || ['grab', 'corner', 'track'].includes(t.part?.kind))) { spent = true; menu.press(t, by === 'hand'); } else if (t && !astray && t.kind === 'hand') { spent = true; grip(t); } if (by === 'hand') navigator.userActivation?.hasBeenActive && navigator.vibrate?.(12); }
    else if (down && !spent && !astray && t) {
      const ms = remote.down ? remote.heldFor() : now - since;   // a key counts until it was let go, not until the remote is sure that it was
      if ((t.kind === 'zone' || t.kind === 'part') && (ms > 280 || (ms > 200 && from.angleTo(dir) > 0.05))) { spent = true; pick = t; grip(t); }   // gripped where the dot is, so it does not jump
      else if (t.kind === 'menu' && t.part?.item?.hold && ms > 250) { spent = true; menu.press(t); }   // a mouse: the same button may be the start of a drag to look round, so only holding it runs it
    }
    if (spent && down) remote.claim(); if (!down && was) { if (spent && wantFull && navigator.userActivation?.isActive) fullScreen(); letGo(); spent = false; by = null; } was = down;
  }

  // ---------- every frame ----------
  let slow = 0, thrift = 0, stable = 0, pushed = 0, smooth = 0; const rate = { n: 0, t: 0, logs: 0 }, inRoom = [spot, ...menu.groups, ...hands, ring, outline, card.mesh, lead, aim.mesh, gaze, tip];
  function tick(f) {
    if (!src) return; const dt = f.dt, now = performance.now(); remote.live = true; remote.autoWalk = 0; const stick = remote.poll();   // "next track" walks in the VR base; here it would only make the vehicle grow
    eyes.head(src, f.pose, H); eye.setFromMatrixPosition(H); headQ.setFromRotationMatrix(H); dir.set(0, 0, -1).applyQuaternion(headQ); up.set(0, 1, 0).applyQuaternion(headQ); stable += f.tracked ? dt : 0;
    pinch.update(f, eyes.angle, thrift ? 0.12 : 0); point(dt);
    // the floor: measured, or guessed until the phone has found it
    lastHit = f.hit && f.hit.point.y < eye.y - 0.25 ? f.hit : null; if (lastHit && !known) { known = true; remote.log('AR: floor found'); } blind = lastHit || !stable ? 0 : blind + dt; if (f.tracked) tallest = Math.max(tallest, eye.y); if (lastHit && lastHit.point.y > tallest - 2.1) ground = Math.min(ground ?? Infinity, lastHit.point.y);   // the lowest surface seen is the floor of the room
    const guess = src.kind === 'camera' ? 0 : (stable ? tallest : eye.y) - 1.5;   // the phone has no pose at first, and is lifted to the eyes after that: the highest it has been is a standing person
    if (floorY === null || stable <= dt) floorY = lastHit ? lastHit.point.y : guess; const wantFloor = S.placed && !S.moving ? S.p.y : lastHit ? lastHit.point.y : known ? floorY : guess; floorY += (wantFloor - floorY) * (1 - Math.exp(-dt * 6));

    // no camera picture for the page: the phone has lost its place. Chrome's own picture, one for both eyes, is shown until it is back
    // (Before the first picture both eyes get the plain olive room, so it is two pictures from the start.)
    dark = f.texture || src.kind !== 'arcore' ? 0 : dark + dt; if (f.texture && !sawRoom) { sawRoom = true; remote.log('AR: camera picture in both eyes'); }
    const bare = sawRoom ? dark > 0.3 : f.tracked && dark > 3, astray = S.astray = bare && !f.tracked;
    if (bare !== wasBare) { wasBare = bare; remote.log(bare ? `AR: no camera picture, tracked ${f.tracked}` : 'AR: camera picture is back'); } if (f.tracked !== wasTracked) { wasTracked = f.tracked; remote.log(`AR: ${f.tracked ? 'knows' : 'does not know'} where it is`); }

    const aiming = !S.placed || S.moving; let spotOn = false;
    if (aiming) {
      if (lastHit) { target.copy(lastHit.point); spotOn = true; } else if (blind > (S.placed ? 0.4 : 5) && dir.y < -0.15) { target.copy(eye).addScaledVector(dir, (floorY - eye.y) / dir.y); spotOn = true; }   // no surface found: take the floor as level
      if (spotOn && target.distanceTo(eye) > 7) spotOn = false; if (spotOn) ring.position.lerp(target, ring.visible ? 1 - Math.exp(-dt * 14) : 1); else if (S.moving && S.placed) { spotOn = ring.visible; }
      if (S.moving && S.placed && spotOn) S.p.lerp(ring.position, 1 - Math.exp(-dt * 10));
    } else if (grab) carry(dt);
    else if (S.glide) { S.p.lerp(S.glide, 1 - Math.exp(-dt * 3.5)); if (S.p.distanceTo(S.glide) < 0.01) { S.glide = null; S.handsT = 5; fixTo(); } }
    else if (anchor && f.frame) {
      const a = f.frame.trackedAnchors?.has(anchor) === false ? null : f.frame.getPose(anchor.anchorSpace, src.space); if (a) { const o = a.transform.position; tmp.set(o.x, o.y, o.z); if (!anchorGap) anchorGap = S.p.clone().sub(tmp); S.p.lerp(tmp.add(anchorGap), 1 - Math.exp(-dt * 8)); }
    }
    ring.visible = aiming && spotOn; if (ring.visible) ring.scale.setScalar(1 + 0.06 * Math.sin(now / 160));
    const carried = grab?.kind === 'move'; outline.visible = carried || (ring.visible && !S.placed); if (outline.visible) { outline.position.copy(carried ? S.p : ring.position); outline.rotation.y = carried ? turnable.rotation.y : Math.atan2(ring.position.x - eye.x, ring.position.z - eye.z) + 0.4; outline.scale.set(foot.length * S.goal, 1, foot.width * S.goal); }

    if (S.placed && !menu.busy) { S.yaw -= stick.x * dt * 1.5; pushed = !remote.down && Math.abs(stick.y) > 0.6 ? pushed + dt : 0; if (pushed > 0.3) { S.goal = clamp(S.goal * Math.exp(stick.y * dt * 0.5), MIN, 1); S.sized = 1; } }
    if (S.sized && (S.sized -= dt) <= 0) { S.sized = 0; remember(); }
    if (S.placed) { S.s *= Math.exp(Math.log(S.goal / S.s) * (1 - Math.exp(-dt * 7))); }
    const at = S.placed ? S.p : tmp.set(eye.x, floorY, eye.z); rig.matrix.makeScale(1 / S.s, 1 / S.s, 1 / S.s).setPosition(AT.x - at.x / S.s, AT.y - at.y / S.s, AT.z - at.z / S.s); rig.matrixWorldNeedsUpdate = true;
    spot.visible = S.placed; const yawNow = turnable.rotation.y, gap = Math.atan2(Math.sin(S.yaw - yawNow), Math.cos(S.yaw - yawNow)); if (Math.abs(gap) > 1e-4) { turnable.rotation.y += gap * (1 - Math.exp(-dt * 8)); shadow.due = true; }
    const up1 = (grab?.kind === 'move' ? 0.035 : 0) / S.s; if (Math.abs(up1 - turnable.position.y) > 1e-4) { turnable.position.y += (up1 - turnable.position.y) * (1 - Math.exp(-dt * 12)); contact.position.y = 0.02 - turnable.position.y; shadow.due = true; }   // a little off the floor while it is carried
    if (S.scan >= 0) { S.scan += dt / 3; model.setScan(3.4 - 3.5 * S.scan); if (S.scan >= 1) { S.scan = -1; model.setScan(null); report(); } }
    contact.material.uniforms.uK.value = model.xray ? 0.28 : 0.62; model.update(dt); trestle.visible = model.state.pack > 0.35; carryParts(dt);
    if (model.changed || held || returning.length) shadow.due = true; if (shadow.due && spot.visible && !astray && (thrift < 2 || now - shadow.at > 500)) { shadow.due = false; shadow.at = now; renderer.shadowMap.needsUpdate = true; }   // on a slow phone twice a second, and always once at the end

    // the bar stands above the vehicle: as large as one can read it up to 1.7 m, smaller from further away
    const away = tmp.copy(S.p).sub(eye), far = Math.hypot(away.x, away.z) || 1, reach = (foot.length / 2) * S.s, d = clamp(far - reach * 0.5, 0.7, 3.6), top = Math.min(((away.y + 3.1 * S.s) * d) / far + 0.11 * Math.min(d, 1.7), -0.12 * d);
    S.bar.set(eye.x + (away.x * d) / far, eye.y + top, eye.z + (away.z * d) / far); const resting = S.placed && !S.moving && !grab && !held;
    menu.update(dt, { eye, dir, point: pt, fingers: viaHand, tips: pinch.on && pinch.f.seen ? tipAt : null, quat: headQ, down: pressed(), stick: menu.busy ? stick.y : 0, rest: { pos: S.bar, show: resting && !astray }, lens: 1 / eyes.cfg.zoom, veil: !!grab });
    // two handles on the floor before it: there after it was put down and while one looks at its foot
    S.handsT = Math.max(0, S.handsT - dt); one.set(eye.x - S.p.x, 0, eye.z - S.p.z); const gapTo = one.length() || 1; one.divideScalar(gapTo); const edge = Math.min(reach * 0.72 + 0.1 * Math.min(1.5, gapTo), gapTo - 0.45), hd = Math.hypot(gapTo - edge, eye.y - S.p.y);
    tmp.copy(S.p).addScaledVector(one, edge); const atFoot = home.copy(tmp).sub(eye).angleTo(dir) < 0.24 / eyes.cfg.zoom + 0.1; one.set(-one.z, 0, one.x);
    hands.forEach(m => { const u = m.userData, mine = grab?.kind === u.hand, want = S.placed && !S.moving && !held && !S.guide && edge > 0 && (grab ? mine : S.handsT > 0 || (atFoot && S.target?.kind !== 'part')); u.k += ((want ? 1 : 0) - u.k) * (1 - Math.exp(-dt * 12)); m.visible = u.k > 0.03; if (!m.visible) return; m.material.opacity = u.k; if (!mine) m.position.copy(tmp).addScaledVector(one, -u.side * 0.1 * hd); m.position.y = S.p.y + 0.03 * hd; m.scale.setScalar((0.085 * hd * (mine || S.target?.obj === m ? 1.25 : 1) * (0.6 + 0.4 * u.k)) / eyes.cfg.zoom ** 0.5); face(m); });
    if (card.mesh.visible) {
      const c = card.mesh, at = S.cardAt, shown = S.placed && !S.moving && !(menu.isOpen && !menu.pinned); c.material.visible = shown; lead.visible = !!at && shown;
      if (at) {
        middle(at, home); one.copy(home).sub(eye); const n = THREE.MathUtils.clamp(one.length(), 0.6, 1.9); one.normalize(); tmp.crossVectors(one, Y).normalize(); c.position.copy(eye).addScaledVector(one, n).addScaledVector(tmp, S.side * n * 0.33); c.position.y += n * 0.09; upright(c, dt); c.scale.setScalar(n * 0.27);
        const p = lead.geometry.attributes.position; p.setXYZ(0, home.x, home.y, home.z); one.set(-S.side * 0.8, -0.2, 0).multiplyScalar(n * 0.27).applyQuaternion(c.quaternion).add(c.position); p.setXYZ(1, one.x, one.y, one.z); p.needsUpdate = true;
      } else { const n = Math.min(S.bar.distanceTo(eye), 1.7) * 0.255; c.position.copy(S.bar); c.position.y += n * 0.95; upright(c, dt); c.scale.setScalar(n); }
    } else lead.visible = false;

    // what is looked at, and what the trigger does with it
    scene.updateMatrixWorld(); const t = astray ? null : look(), old = S.target; S.target = t; if (t?.obj !== old?.obj && (t?.part || t?.kind === 'hand')) navigator.userActivation?.hasBeenActive && navigator.vibrate?.(8);
    trigger(astray); if (!src) return; while (S.backs) { S.backs--; back(); if (!src) return; } while (S.clicks) { S.clicks--; click(S.target); if (!src) return; }
    if (tapped !== undefined) { const t = tapped; tapped = undefined; by = 'hand'; click(t); by = null; if (!src) return; }
    const lost = !f.tracked && stable > 1; showAim(S.moving || grab || menu.busy || lost ? null : S.target && labelOf(S.target) ? S.target : null);
    capT -= dt; cap.mesh.visible = capT > 0 && !S.target?.part && (!menu.facing || menu.pinned || astray); if (cap.mesh.visible) hang(cap.mesh, 2.2, Math.min(0.42, (Math.tan(THREE.MathUtils.degToRad(eyes.cfg.fov / 2)) / eyes.cfg.zoom) * 0.75));
    if (!S.placed && capT <= 0) { if (!f.tracked) tell('ONE MOMENT', dark > 6 ? 'Is the front cover off? More light helps. The back button closes AR.' : 'The phone is finding its place. Turn your head slowly.', 1); else if (!ring.visible) tell('LOOK AT THE FLOOR', 'Move your head slowly from side to side until the ring shows.', 1); }
    if (S.placed && dark > 4 && capT <= 0) tell('STILL LOOKING FOR ITS PLACE', 'Look at the floor, move slowly. The back button closes AR.', 1);
    hud(lost ? 'TRACKING LOST: LOOK AT THE FLOOR' : !S.placed ? (ring.visible ? `${press()}: PUT THE VEHICLE HERE` : '') : S.moving ? `${press()}: PUT IT DOWN` : grab ? (grab.kind === 'move' ? 'LET GO: PUT IT DOWN' : grab.kind === 'turn' ? `${degrees()}°` : grab.kind === 'size' ? sizeText().toUpperCase() : held ? `LET GO: ${labelOf({ kind: 'held', obj: held.obj })[1].toUpperCase()}` : '') : S.sized ? sizeText().toUpperCase() : ''); if (bar.mesh.visible) hang(bar.mesh, 1.6, -0.27, 1.1);
    const seen = S.target, usable = !!seen, gd = THREE.MathUtils.clamp(aiming && ring.visible ? ring.position.distanceTo(eye) : seen?.dist ?? 2.5, 0.45, 6); gaze.visible = true; hang(gaze, gd * 0.98, 0, ((seen?.kind === 'menu' ? 0.55 : usable ? 1.2 : 0.9) * gd) / 0.75); gaze.material.color.set(usable ? 0xF07A3A : 0xEFE8D2); if (viaHand) gaze.visible = false;
    const f1 = pinch.f, hand = pinch.on && f1.seen; tip.visible = hand; if (hand) {
      const on = by === 'hand' ? !!pick : viaHand, d = grab?.kind === 'move' ? clamp(S.p.distanceTo(eye), 0.6, 5) : on && usable ? gd : 1.4; tip.position.copy(eye).addScaledVector(viaHand ? pt : tipAt, d * 0.97); tip.quaternion.copy(headQ); tip.scale.setScalar(d * (1.25 - 0.55 * f1.close)); tip.children[0].visible = f1.down; tip.material.color.set(on ? 0xF07A3A : 0xEFE8D2);
      if (!met && S.placed && !S.moving && capT <= 0) { met = true; remote.log('AR: a hand was seen'); tell('YOUR HAND IS SEEN', 'Thumb and finger together: take it. Apart: let it go.', 5); }
    }
    rec.visible = live.watched > 0; if (rec.visible) { hang(rec, 1.5, Math.min(0.3, (Math.tan(THREE.MathUtils.degToRad(eyes.cfg.fov / 2)) / eyes.cfg.zoom) * 0.55), 1.5); rec.material.opacity = 0.6 + 0.4 * Math.sin(now / 400); }
    room.cover(f, hand && !bare && thrift < 4 ? pinch.points : null, pinch.unit);

    room.settle(eye, floorY); room.update(f); room.mesh.visible = !bare; const off = astray ? inRoom.filter(o => o.visible) : []; off.forEach(o => (o.visible = false));   // without a pose they would stick to the wearer's face
    eyes.render(scene, src, H, rig.matrix, bare ? 0 : 1); off.forEach(o => (o.visible = true));
    if (live.due(dt)) { eyes.spy(scene, H, rig.matrix, live.spyOn(clamp(eyes.aspect(src), 0.8, 1.8))); live.texture(); }
    // keep it smooth on a slow phone: a smaller live view first, then fewer brush strokes and looks at the hand, then no moving shadows, then a coarser picture next time, the hand in front of the vehicle last
    if (dt > 1 / 22 && !live.givesWay) slow += dt; else slow = Math.max(0, slow - dt * 0.5);
    if (slow > 3) { slow = 0; thrift++; if (thrift === 1) room.paintEvery = 6; if (thrift === 3) nextScale(-0.15); remote.log(`AR picture: slow, step ${thrift}`); }
    rate.n++; if ((rate.t += dt) > (rate.logs ? 20 : 5) && rate.logs < 20) { remote.log(`AR: ${Math.round(rate.n / rate.t)} pictures a second at ${src.W} x ${src.H}, camera ${f.size.x} x ${f.size.y}`); rate.logs++; rate.n = rate.t = 0; }
    if (!thrift && smooth < 60 && dt < 1 / 28 && (smooth += dt) >= 60) nextScale(0.15);   // a good minute: sharper again next time
  }

  function nextScale(by) { keep({ sharp: THREE.MathUtils.clamp(used + by, 0.7, 1) }); }

  // ---------- start screen ----------
  let listening = 0;
  function remoteLine() { const e = $('[data-remote]', page); if (!e) return; e.classList.toggle('ok', !!remote.kind); e.innerHTML = remote.kind ? `<b>Remote works (${esc(remote.last)}).</b>` : '<b>Remote: no signal yet.</b> A tap on the screen works as the trigger too.'; }
  function startScreen() {
    if (gone) return; remote.enable(true);
    box.innerHTML = `<div class="vr-tap ar-tap">${quick ? '' : `<a class="btn sm" data-out>${icon('arrow-left', 'sm')}Back</a>`}
      <button data-tap>${arcore ? 'Enter AR' : 'Enter AR (simple)'}</button>
      <span>${isPhone() || arcore ? 'Take the front cover off the headset. Tap, allow the camera, put the phone in.' : 'On a computer: drag to look round, click to use things, Esc for the menu.'}</span>
      ${note ? `<p class="ar-note">${esc(note)}</p>` : ''}${arcore && failed ? '<a class="btn sm" data-simple>Simple view, without walking</a>' : ''}<label class="ar-share"><input type="checkbox" data-share${share ? ' checked' : ''}> The laptop may show what I see</label><em data-remote></em>
      <details><summary>Help</summary><p><b>${arcore ? 'Start.</b> Look at the floor until an orange ring shows and press the trigger: the vehicle stands there. Walk round it.' : isPhone() ? 'Simple view.</b> This phone or browser offers no AR tracking: you can turn your head, but not walk round the vehicle.' : 'Made for a phone.</b> The picture then splits in two, one for each eye.'}</p>
        <p><b>Vehicle.</b> Hold the trigger on it to carry it. The two round handles on the floor turn it and change its size.</p><p><b>Fingers.</b> Hold a hand up before the phone, about 40 cm away. Thumb and index finger together take the vehicle, a part or a handle; pull it where you want it and open them. A short pinch is a click, on the menu too. Good light helps.</p>${MENU_HELP}<p><b>Without the headset.</b> The screen splits in two, one picture for each eye. Hold the phone sideways; a tap on the screen is the trigger.</p><p><b>Careful.</b> Keep an eye on the real room: the picture is small and a little late.</p></details>${quick || forVR !== null ? `<a class="ar-other" href="/vr${forVR ? '?vehicle=' + encodeURIComponent(forVR) : ''}">Go to the VR base instead</a>` : ''}</div>`;
    clearInterval(listening); listening = setInterval(() => { if (S.live) clearInterval(listening); else remote.poll(); }, 60);   // a gamepad only answers when asked
    remoteLine(); $('[data-share]', box).onchange = e => { share = e.target.checked; keep({ share }); }; $('[data-tap]', box).onclick = () => enter(); const simple = $('[data-simple]', box); if (simple) simple.onclick = () => enter(true); const out = $('[data-out]', box); if (out) out.onclick = () => go('ar');
  }
  const here = location.href; let guarded = !!history.state?.arGuard;   // one entry in the history takes Android's back button while the plain view is open
  const fullScreen = () => { wantFull = false; const ask = async () => { try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await screen.orientation.lock('landscape'); } catch { /* */ } }; return Promise.race([ask(), new Promise(r => setTimeout(r, 1500))]); };   // where it is refused it stays in the browser window
  const letSleep = () => { lock?.release?.().catch(() => {}); lock = null; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); };
  async function enter(plain = false) {
    if (busy || S.live || gone) return; if (reset) return reset(); busy = true; note = ''; wakeSound(); remote.listenToMediaKeys(); used = read(AR_KEY).sharp || 1; fitCanvas(); const hooks = { root, scale: used, onFrame: tick, onPress, onRelease, onDrag, onEnd: ended };
    try {
      let s = null;
      if (arcore && !plain) s = await openArcore(renderer, hooks);
      else {
        if (isPhone()) { if (!guarded) { guarded = true; history.pushState({ arGuard: 1 }, '', here); } await fullScreen(); }
        try { lock = await navigator.wakeLock.request('screen'); } catch { /* optional */ }
        s = await openCamera(renderer, { ...hooks, video: isPhone() ? null : await webcam() });
      }
      if (gone) { s.stop(); letSleep(); return; }   // the page was left while the browser was still asking
      Object.assign(S, { live: true, placed: false, moving: false, clicks: 0, backs: 0, target: null }); floorY = ground = null; known = sawRoom = wasBare = wasTracked = wantFull = was = spent = false; grab = S.glide = null; eyes.cfg.mono = s.kind !== 'arcore' && !isPhone(); plainWorks = plain; if (s.kind === 'arcore') failed = false; tallest = -Infinity; blind = dark = stable = slow = smooth = thrift = touched = rate.n = rate.t = rate.logs = 0; room.paintEvery = 3; shadow.due = true; looseAnchor(); room.forget(); menu.close(); if (!S.guide) closeCard();
      box.innerHTML = ''; root.classList.add('ar-live'); root.classList.toggle('in-session', s.kind === 'arcore'); src = s; live.set(share); by = null; tapped = undefined; pinch.set(fingers && !bad); if (fingers && bad) setTimeout(() => { if (S.live && bad) noFingers(); }, 7500); remote.log(`AR in the headset: ${s.kind}, ${s.W} x ${s.H}, ${eyes.cfg.mono ? 'one picture' : 'two pictures'}`);
      tell('LOOK AT THE FLOOR', 'Turn your head slowly until the orange ring shows.', 7);
    } catch (e) {
      remote.log(`AR in the headset: ${e.name}: ${e.message}`); letSleep(); if (gone) return;
      if (e.name === 'SecurityError') note = 'The browser wants a touch on the screen for this. Tap the button once.';
      else if (arcore && !plain && e.name === 'NotSupportedError') { failed = true; note = 'Chrome did not start AR. Allow the camera when it asks, and update Chrome and "Google Play Services for AR" in the Play Store. Then tap Enter AR again.'; }   // Chrome gives every reason this one name
      else note = e.name === 'NotAllowedError' ? 'The camera was not allowed. Tap the lock beside the address, allow the camera, and try again.' : `It did not start: ${e.message}`;
      startScreen();
    } finally { busy = false; }
  }
  /** On a computer without a webcam the view still opens, with an empty room. */
  async function webcam() { const v = document.createElement('video'); v.muted = v.playsInline = true; try { v.srcObject = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); await v.play(); } catch { /* no camera here */ } return v; }
  function ended() { if (S.live) { src = null; stopped(); note = 'AR was closed. Tap to go back in.'; startScreen(); } }
  function stopped() { live.set(false); pinch.set(false); room.cover({}, null); S.live = was = spent = false; by = null; grab = S.glide = null; touched = 0; remote.enable(false); if (held) release(true); menu.hide(); looseAnchor(); sound.silence(); model.setEngineRunning(false); root.classList.remove('ar-live', 'in-session'); letSleep(); fitCanvas(); }
  function leave() { const s = src; src = null; stopped(); s?.stop(); note = ''; startScreen(); }

  // the panels are drawn once, so their letters have to be there first
  const letters = Promise.all(['800 40px "Big Shoulders Stencil Display"', '700 40px "Barlow Condensed"', '600 40px "Barlow Condensed"', '500 30px "Barlow"', '500 24px "IBM Plex Mono"'].map(f => document.fonts?.load(f).catch(() => {})));
  try { note = sessionStorage.getItem(NOTE_KEY) || ''; sessionStorage.removeItem(NOTE_KEY); } catch { /* no note */ }
  setVehicle(S.id); [arcore] = await Promise.all([arcoreReady(), Promise.race([letters, new Promise(r => setTimeout(r, 1500))])]); startScreen();
  /** Everything that shows up later is handed to the graphics chip while the start screen is up, so nothing stutters in the headset. */
  function warm() {
    if (S.live || busy) return; const all = [...menu.groups, ...hands, card.mesh, lead, cap.mesh, bar.mesh, aim.mesh, ring, outline, gaze, tip, room.hand, rec, spot, trestle], before = all.map(o => o.visible); all.forEach(o => (o.visible = true)); menu.warm(renderer);
    hands.forEach(m => renderer.initTexture(m.material.map)); [card, cap, bar, aim].forEach(p => renderer.initTexture(p.tex));
    model.makeParts(); renderer.compile(scene, eyes.eyes[0]); model.setXray(true); model.update(0.016); renderer.compile(scene, eyes.eyes[0]); model.setXray(false); model.update(0.016); all.forEach((o, i) => (o.visible = before[i]));
    if (fingers) pinch.load(); ['MBT', 'APC', 'TRK'].forEach(shapeOf);   // the other types are ready before somebody asks for them
  }
  const early = setTimeout(warm, 300); remote.log(`AR page: tracking ${arcore ? 'yes' : 'no'}, phone ${isPhone() ? 'yes' : 'no'}, window ${innerWidth} x ${innerHeight}, screen ${screen.width} x ${screen.height}`);
  const onError = e => remote.log(`AR error: ${e.message || e.reason?.message || e.reason}`); addEventListener('error', onError); addEventListener('unhandledrejection', onError);
  const offF = on('fleet', () => { if (S.heat) colours(); });
  const offC = on('cast', m => {
    const p = m.payload || {}; if (p.view === 'vr') { const n = FLEET.find(v => v.id === p.vehicle)?.name || 'A vehicle'; if (S.live) tell(n, 'Sent for the VR base: Menu, More, Go to VR base.', 8); else if (!busy) { forVR = p.vehicle || ''; note = `${n} was sent for the VR base.`; startScreen(); } return; }
    if (p.vehicle && p.vehicle !== S.id) setVehicle(p.vehicle); if (p.proc && PROC_BY_ID[p.proc]) startGuide(PROC_BY_ID[p.proc], p.step || 0); else if (p.comp) { endGuide(true); model.makeParts(); if (!inside()) model.setXray(true); const o = [...model.parts.values()].find(x => x.userData.comp === p.comp); if (o) select(o); }
  });
  const onHide = () => { touched = 0; }; addEventListener('blur', onHide);
  // the remote's "back" may be Android's own: it first leaves the full screen and then the page. (In an ARCore session it ends the session.)
  const plainPhone = () => S.live && src?.kind === 'camera' && isPhone(); let wasFull = false;
  const onPop = () => { if (location.href !== here) return; if (plainPhone()) { history.pushState({ arGuard: 1 }, '', here); S.backs++; } else if (guarded && !history.state?.arGuard) { guarded = false; history.back(); } }, onFull = () => { const full = !!document.fullscreenElement; if (wasFull && !full && plainPhone()) { S.backs++; wantFull = true; } wasFull = full; };
  // a phone may reset its graphics chip; the pictures drawn before are gone then, and only a fresh page is whole again
  const afresh = () => { try { sessionStorage.setItem(NOTE_KEY, 'The phone reset its graphics. Tap to go back in.'); } catch { /* without the note then */ } location.reload(); };
  renderer.domElement.addEventListener('webglcontextlost', () => { if (gone) return; if (S.live) { leave(); setTimeout(afresh, 400); } reset = afresh; });
  addEventListener('popstate', onPop); document.addEventListener('fullscreenchange', onFull);
  if (query.debug) window.rathaAR = { THREE, S, renderer, scene, rig, room, eyes, remote, live, pinch, point: { pt, tipAt, get by() { return by; }, get viaHand() { return viaHand; } }, act, click, back, tap, warm, enter, leave, look, get model() { return model; }, get src() { return src; }, get arcore() { return arcore; }, card, cap, menu, PAGES, showMenu, hands, grip, get grab() { return grab; }, foot, startGuide, setVehicle, take, get held() { return held; } };

  return () => {
    gone = true; clearTimeout(early); clearInterval(listening); const s = src; src = null; if (S.live) stopped(); s?.stop(); offF(); offC(); removeEventListener('blur', onHide); removeEventListener('error', onError); removeEventListener('unhandledrejection', onError); removeEventListener('popstate', onPop); document.removeEventListener('fullscreenchange', onFull); remote.enable(false); remote.dispose(); ro.disconnect(); renderer.setAnimationLoop(null);
    live.dispose(); pinch.dispose(); room.dispose(); menu.dispose(); model.dispose(); scene.environment?.dispose(); scene.traverse(o => { if (o.material?.map) o.material.map.dispose(); }); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
  };
}
