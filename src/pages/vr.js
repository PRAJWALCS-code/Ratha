// §08 VR Maintenance Base: a whole base at 1:1 scale (src/three/base.js) with everything that happens on it (src/three/life.js).
//   Phone headset (Cardboard, VR Box, IRUSU): gyroscope looks, the Bluetooth remote's stick walks, its trigger uses what is looked at,
//                 its other button goes back or opens the menu. Without a remote: tap the screen = trigger, hold = walk.
//   VR headset    controller rays, trigger = use, trigger on the floor = teleport
//   Desktop       mouse-look and WASD, click = use, Q = back, M = menu
import * as THREE from 'three';
import { icon, esc, $, isPhone, healthCss } from '../core/dom.js';
import { state, on } from '../core/state.js';
import { go } from '../core/router.js';
import { toast } from '../core/ui.js';
import { registerVoice, speak } from '../core/voice.js';
import { createStage } from '../three/stage.js';
import { COMP_NUM, PART_LABELS } from '../three/vehicle.js';
import { RealVehicle, LAYER, prepareShape } from '../three/realvehicle.js';
import { Batch, surfaceMaterial } from '../three/surfaces.js';
import { createBase, groundY, PAD, TOWER } from '../three/base.js';
import { createLife } from '../three/life.js';
import { createFx } from '../three/fx.js';
import { FLEET, VEHICLE_TYPES, COMPONENTS, COMPONENT_BY_ID, FAULTS, FAULT_BY_ID } from '../../shared/catalog.js';
import { SYMPTOMS, PRIORS } from '../../shared/knowledge.js';
import { DX_FAULTS, oracle } from '../../shared/diagnosis.js';
import { recordAttempt } from '../features/training.js';
import { createHeadsetRenderer, defaultSep, headQuaternion, readLenses, saveLenses, sharpRatio } from '../xr/headset.js';
import { canvasPanel, F, wrap, plate, drawInfo } from '../xr/panels.js';
import { createMenu, MENU_HELP } from '../xr/menu.js';
import { createRemote } from '../xr/remote.js';
import { createLive } from '../xr/live.js';
import { sound, wakeSound } from '../xr/sounds.js';

// where the twelve fleet vehicles stand: x, z, heading. Six along the back wall, four opposite, two in front of the hall.
const IN = -Math.PI / 2, OUT = Math.PI / 2;
const LAYOUT = [['A01', -40, -17, IN], ['B02', -24, -17, IN], ['B01', -8, -17, IN], ['B03', 8, -17, IN], ['M01', 24, -17, IN], ['A02', 40, -17, IN],
  ['M02', -40, 13, OUT], ['B04', -24, 13, OUT], ['A03', 24, 13, OUT], ['A04', 40, 13, OUT], ['A05', -30, 44, IN], ['M03', 30, 44, IN]];
const EYE = 1.65;
const STATUS_HEX = { FMC: '#3F7A3A', PMC: '#D99A1E', NMC: '#C2361F' };

function drawBoard(p, v, assist) {
  const { c, g } = p, W = c.width, H = c.height;
  plate(g, W, H);
  g.fillStyle = '#4D5A2B'; g.fillRect(8, 8, W - 16, 74);
  g.fillStyle = '#EDE6D3'; F(g, 46, 'Big Shoulders Stencil Display', 800); g.fillText(v ? v.name.toUpperCase() : '—', 28, 62);
  F(g, 26, 'IBM Plex Mono', 500); g.textAlign = 'right'; g.fillText(v ? VEHICLE_TYPES[v.type].name.toUpperCase() : '', W - 28, 58); g.textAlign = 'left';
  if (!v) return (p.tex.needsUpdate = true);
  if (!assist) {
    g.fillStyle = '#1E2117'; F(g, 30, 'Barlow', 500);
    wrap(g, 'Telemetry hidden for this drill. Inspect the vehicle using the crew complaint on the job card.', 28, 140, W - 56, 40);
    return (p.tex.needsUpdate = true);
  }
  g.fillStyle = STATUS_HEX[v.status] || '#555'; g.fillRect(28, 104, 150, 56);
  g.fillStyle = '#fff'; F(g, 40, 'Barlow Condensed', 700); g.fillText(v.status, 56, 146);
  g.fillStyle = '#1E2117'; F(g, 28, 'IBM Plex Mono', 500);
  g.fillText(`HULL ${v.hull} · ${Math.round(v.hours)} h`, 200, 142, W - 220);
  const row = (y, lab, val, frac, col) => {
    F(g, 24, 'Barlow Condensed', 600); g.fillStyle = '#5E604A'; g.fillText(lab.toUpperCase(), 28, y);
    F(g, 40, 'Barlow Condensed', 700); g.fillStyle = '#1E2117'; g.fillText(val, 28, y + 42);
    g.fillStyle = '#D8CFB5'; g.fillRect(260, y + 12, W - 300, 22); g.fillStyle = col; g.fillRect(260, y + 12, (W - 300) * Math.max(0, Math.min(1, frac)), 22);
  };
  row(210, 'Health index', `${Math.round(v.hi * 100)}%`, v.hi, healthCss(v.hi));
  row(300, 'Remaining useful life', v.rul ? `${Math.round(v.rul.mean)} h` : 'No fault', v.rul ? v.rul.mean / 300 : 1, '#4D5A2B');
  F(g, 24, 'Barlow Condensed', 600); g.fillStyle = '#5E604A'; g.fillText('AI DIAGNOSIS', 28, 400);
  F(g, 34, 'Barlow', 600); g.fillStyle = v.top === 'NOM' ? '#3F7A3A' : '#C2361F';
  wrap(g, v.top === 'NOM' ? 'No degradation pattern' : `${FAULT_BY_ID[v.top].name} · ${Math.round(v.topProb * 100)}%`, 28, 442, W - 56, 40);
  g.fillStyle = '#8A8970'; F(g, 20, 'IBM Plex Mono', 500); g.textAlign = 'right'; g.fillText(`ANOMALY ${v.anomaly.score.toFixed(1)}${v.anomaly.alarm ? ' · ALARM' : ''}`, W - 28, 400); g.textAlign = 'left';
  p.tex.needsUpdate = true;
}

export async function mount(page, { query = {} } = {}) {
  const quick = !!query.quick;   // opened through /vr: straight into the headset view
  if (!state.fleet) { try { state.fleet = await (await fetch('/api/fleet')).json(); } catch { /* the live feed will bring it */ } }
  page.innerHTML = `<div class="xr" data-root>
    <div class="xr-vp" data-vp></div>
    <div class="xr-top"><button class="btn icon sm" data-back>${icon('arrow-left', 'sm')}</button><span class="ttl">VR Maintenance Base</span><span class="tag signal hidden" data-modetag></span><span class="sp"></span>
      <div class="seg" data-scn><button data-s="free" class="on">Free inspection</button><button data-s="drill">Fault drill</button></div></div>
    <div class="xr-center" data-center></div>
    <div class="vr-hud hidden" data-cross></div>
    <div class="vr-panel hidden" data-panel></div>
    <div class="xr-bottom" data-bottom style="pointer-events:none"><div class="row wrap" style="gap:6px;pointer-events:auto" data-acts></div><div class="mono" style="font-size:11px;color:#A6A488" data-help></div></div>
  </div>`;
  const root = $('[data-root]', page), vp = $('[data-vp]', page);

  // ---------- the base ----------
  const stage = createStage(vp, { xr: true, floor: true, orbit: false, fov: 70 }), { scene, camera, renderer } = stage;
  const world = new THREE.Group(); scene.add(world);
  const standAt = ([, x, z, a]) => ({ x: x - 1.4 * Math.cos(a) - 4.5 * Math.sin(a), z: z + 1.4 * Math.sin(a) - 4.5 * Math.cos(a) });
  const base = createBase(stage, { stands: LAYOUT.map(standAt) }), fx = createFx(scene);
  const haze = scene.fog; stage.onTheme(() => { scene.fog = haze; });
  const drawPlain = (sc, cam) => { cam.updateMatrixWorld(); base.before(cam); renderer.render(sc, cam); base.after(cam); };
  camera.position.set(0, EYE, 6);
  let yaw = 0, pitch = 0.04, locked = false, orient = null, touchMove = false; const yawOffset = { v: 0 };
  const life = createLife({ stage, base, fx, sound, tell: (a, b) => tell(a, b), duty: (a, b) => duty(a, b), addYaw: d => { yawOffset.v += d; yaw += d; }, onScanned: b => scanned(b) });

  // ---------- signs ----------
  const sign = (w, h, x, y, z, ry, ppm = 90) => { const p = canvasPanel(w, h, ppm); p.mesh.position.set(x, y, z); p.mesh.rotation.y = ry; p.mesh.material.color.setScalar(0.62); world.add(p.mesh); return p; };
  const doorSign = sign(26, 2.6, 0, 15.2, 30.32, 0, 50), safety = sign(16, 4, -47.7, 11.4, 0, Math.PI / 2, 60), ready = sign(16, 4, 47.7, 11.4, 0, -Math.PI / 2, 60), wall = sign(32, 7, 0, 12.6, -28.9, 0, 62);
  const lettering = (p, big, small) => {
    const { c, g } = p, W = c.width, H = c.height;
    g.fillStyle = '#2B3319'; g.fillRect(0, 0, W, H); g.strokeStyle = '#E8571B'; g.lineWidth = 10; g.strokeRect(10, 10, W - 20, H - 20);
    g.textAlign = 'center'; g.fillStyle = '#EDE6D3'; F(g, small ? H * 0.42 : H * 0.62, 'Big Shoulders Stencil Display', 800); g.fillText(big, W / 2, small ? H * 0.5 : H * 0.72, W - 60);
    if (small) { F(g, H * 0.16, 'Barlow Condensed', 700); g.fillStyle = '#E8C21B'; g.fillText(small, W / 2, H * 0.78, W - 60); }
    g.textAlign = 'left'; p.tex.needsUpdate = true;
  };
  function drawWall() {   // the whole fleet, live, 32 metres wide
    const { c, g } = wall, W = c.width, H = c.height, vs = state.fleet?.vehicles || []; g.fillStyle = '#12150d'; g.fillRect(0, 0, W, H); g.fillStyle = '#E8571B'; g.fillRect(0, 0, W, 8);
    g.fillStyle = '#EDE6D3'; F(g, 60, 'Big Shoulders Stencil Display', 800); g.fillText('FLEET STATUS · LIVE', 34, 74); F(g, 40, 'Barlow Condensed', 700); g.textAlign = 'right'; g.fillStyle = '#E8C21B';
    if (state.fleet) g.fillText(`READINESS ${Math.round(state.fleet.readiness * 100)}%   ·   ${state.fleet.counts.FMC} READY   ${state.fleet.counts.PMC} LIMITED   ${state.fleet.counts.NMC} GROUNDED`, W - 34, 68); g.textAlign = 'left';
    vs.slice(0, 12).forEach((v, i) => {
      const cw = (W - 68) / 6, x = 34 + (i % 6) * cw, y = 100 + ((i / 6) | 0) * 162, drill = S.scenario === 'drill', col = drill ? '#5a5d48' : STATUS_HEX[v.status]; g.fillStyle = '#20251a'; g.fillRect(x, y, cw - 12, 148); g.fillStyle = col; g.fillRect(x, y, 12, 148);
      g.fillStyle = '#EDE6D3'; F(g, 38, 'Barlow Condensed', 700); g.fillText(v.name, x + 28, y + 42); F(g, 30, 'Barlow Condensed', 700); g.fillStyle = drill ? '#8a8970' : { FMC: '#8CC27A', PMC: '#F0B642', NMC: '#F0664A' }[v.status]; g.fillText(drill ? 'HIDDEN' : `${v.status}  ${Math.round(v.hi * 100)}%`, x + 28, y + 80);
      if (!drill) { g.fillStyle = '#3a4030'; g.fillRect(x + 28, y + 92, cw - 64, 10); g.fillStyle = col; g.fillRect(x + 28, y + 92, (cw - 64) * v.hi, 10); g.fillStyle = '#C9C3A4'; F(g, 24, 'Barlow Condensed', 600); g.fillText(v.top === 'NOM' ? 'No fault pattern' : FAULT_BY_ID[v.top].name, x + 28, y + 132, cw - 60); }
    }); wall.tex.needsUpdate = true;
  }
  const drawSigns = () => {
    lettering(doorSign, 'RATHA · PREDICTIVE MAINTENANCE BASE'); lettering(safety, 'SAFETY FIRST', 'LOCK OUT, TAG OUT BEFORE TOUCHING ANY PART');
    lettering(ready, state.fleet ? `READINESS ${Math.round(state.fleet.readiness * 100)}%` : 'READINESS', state.fleet ? `${state.fleet.counts.FMC} READY · ${state.fleet.counts.PMC} LIMITED · ${state.fleet.counts.NMC} GROUNDED` : 'LIVE FROM THE FLEET'); drawWall();
  };
  // canvas text needs the web fonts loaded first; repaint every canvas panel once they are
  Promise.all(['800 40px "Big Shoulders Stencil Display"', '700 40px "Barlow Condensed"', '500 30px "Barlow"', '500 24px "IBM Plex Mono"'].map(f => document.fonts.load(f))).then(() => { refreshBoards(); jobCard(); menu.redraw(); }).catch(() => {});

  // ---------- the twelve fleet vehicles and their status boards ----------
  const asked = FLEET.find(v => v.id === query.vehicle);   // sent from the laptop
  const boardPosts = new Batch(), POST = { color: 0x33362a, rough: 0.5, metal: 0.5, kind: 0 };
  const bays = LAYOUT.map(row => {
    const [vid, x, z, a] = row, f = FLEET.find(v => v.id === vid), b = life.place(new RealVehicle(f.type, { name: f.name, hullNo: f.hull }), x, z, a), m = b.model;
    Object.assign(b, { fleet: true, vid, home: [x, z, a], stand: standAt(row), board: canvasPanel(2.2, 1.6, 230) });
    base.setObstacle(x, z, new THREE.Box3().setFromObject(m.nodes.running).union(new THREE.Box3().setFromObject(m.nodes.hull)));
    const at = m.root.localToWorld(new THREE.Vector3(3.2, 0, -3.7)), ry = a + Math.PI / 2 - 0.35; b.board.mesh.position.set(at.x, 2.0, at.z); b.board.mesh.rotation.y = ry; world.add(b.board.mesh);
    const back = new THREE.Vector3(0, 0, -0.045).applyAxisAngle(camera.up, ry); boardPosts.add(new THREE.CylinderGeometry(0.045, 0.045, 1.3, 10), POST, [at.x + back.x, 0.65, at.z + back.z]); boardPosts.add(new THREE.BoxGeometry(2.3, 1.7, 0.06), POST, [at.x + back.x, 2.0, at.z + back.z], [0, ry, 0]); boardPosts.add(new THREE.CylinderGeometry(0.3, 0.34, 0.06, 16), POST, [at.x + back.x, 0.03, at.z + back.z]);
    return b;
  });
  { const m = new THREE.Mesh(boardPosts.build(), surfaceMaterial({ dust: 0.3 })); m.castShadow = m.receiveShadow = true; m.layers.enable(LAYER.MIRROR); world.add(m); }

  const info = canvasPanel(1.6, 1.1, 300); info.mesh.visible = false; scene.add(info.mesh);
  const worst = () => bays.map((b, i) => [fleetV(b.vid)?.hi ?? 1, i]).filter(([, i]) => i < 6).sort((p, q) => p[0] - q[0])[0][1];

  // ---------- state ----------
  const fleetV = id => state.fleet?.vehicles.find(v => v.id === id);
  const S = { mode: null, scenario: 'free', heat: false, selected: null, drill: null, focus: asked ? bays.findIndex(b => b.vid === asked.id) : worst(), perch: false };
  const now = () => bays[S.focus];
  function refreshBoards() {
    drawSigns();
    bays.forEach(b => { const v = fleetV(b.vid); drawBoard(b.board, v, S.scenario !== 'drill'); b.model.setHeat((S.heat || b.scanned) && S.scenario !== 'drill' && v ? v.health : null); if (S.selected?.bay === b) b.model.highlight([S.selected.comp]); });
  }

  // ---------- duties: something to do for every feature ----------
  const DUTY = { engine: 'Lift out a power pack', part: 'Replace a faulty part', drone: 'Inspect with the drone', fire: 'Put out an engine fire', drive: 'Drive a vehicle 150 m', hits: 'Hit 3 targets on the range', heli: 'Fly in the helicopter', tower: 'Go up the control tower', scramble: 'Sound the scramble alarm', drill: 'Solve a fault drill' }, done = new Set();
  function duty(id, n) { if (!DUTY[id] || done.has(id) || (id === 'hits' && n < 3)) return; done.add(id); sound.good(); setTimeout(() => tell(`DUTY ${done.size} OF ${Object.keys(DUTY).length} DONE`, DUTY[id]), 2600); }

  // ---------- messages: a caption that floats above the line of sight for a few seconds ----------
  const cap = canvasPanel(1.5, 0.3, 480); cap.mesh.visible = false; cap.mesh.renderOrder = 72; cap.mesh.material.depthTest = false; scene.add(cap.mesh); let capT = 0;
  function tell(title, body, keep = 5.5) {
    const { c, g } = cap, W = c.width, H = c.height; g.clearRect(0, 0, W, H); g.fillStyle = 'rgba(16,18,12,.86)'; g.fillRect(0, 0, W, H); g.fillStyle = '#E8571B'; g.fillRect(0, 0, 10, H); F(g, 58, 'Big Shoulders Stencil Display', 800); g.fillStyle = '#EFE8D2'; g.fillText(title.toUpperCase(), 34, 64, W - 50); F(g, 36, 'Barlow Condensed', 600); g.fillStyle = '#F2C48A'; g.fillText(body, 34, 114, W - 50); cap.tex.needsUpdate = true; cap.mesh.visible = S.mode !== null; capT = keep;
  }
  const bar = canvasPanel(0.62, 0.11, 700); bar.mesh.visible = false; bar.mesh.renderOrder = 71; bar.mesh.material.depthTest = false; scene.add(bar.mesh); let barKey = '';
  function hud(text) { bar.mesh.visible = !!text; if (!text || text === barKey) return; barKey = text; const { c, g } = bar, W = c.width, H = c.height; g.clearRect(0, 0, W, H); g.fillStyle = 'rgba(16,18,12,.72)'; g.fillRect(0, 0, W, H); F(g, 40, 'Barlow Condensed', 700); g.fillStyle = '#F2C48A'; g.textAlign = 'center'; g.fillText(text, W / 2, 52, W - 24); g.textAlign = 'left'; bar.tex.needsUpdate = true; }
  const dirNow = new THREE.Vector3(), upNow = new THREE.Vector3();
  const hang = (mesh, d, up, scale = 1) => { mesh.position.copy(camera.position).addScaledVector(dirNow, d).addScaledVector(upNow, up * d); mesh.quaternion.copy(camera.quaternion); mesh.scale.setScalar(scale); };

  // ---------- selection ----------
  function showInfo(p, near = false) {
    const camP = renderer.xr.isPresenting ? renderer.xr.getCamera().getWorldPosition(new THREE.Vector3()) : camera.position, look = p.clone().sub(camP).setY(0).normalize();
    if (S.mode === 'xr' && !near) info.mesh.position.copy(p).addScaledVector(look, -0.9).setY(Math.max(1.4, Math.min(2.4, p.y + 0.6)));
    else info.mesh.position.copy(camP).addScaledVector(look, 1.8).addScaledVector(new THREE.Vector3().crossVectors(look, camera.up).normalize(), 0.72);
    info.mesh.scale.setScalar(S.mode === 'xr' ? 1 : 0.52); info.mesh.lookAt(camP.x, info.mesh.position.y, camP.z); info.mesh.visible = true;
  }
  function select(hit) {
    const obj = hit?.object, comp = obj?.userData.comp, bay = obj && bays.find(b => b.model.pickables.includes(obj));
    bays.forEach(b => b.model.highlight([]));
    if (!bay || !comp || comp === 'hull') { S.selected = null; info.mesh.visible = false; renderPanel(); return; }
    S.selected = { bay, comp }; S.focus = bays.indexOf(bay); bay.model.highlight([comp]);
    const v = fleetV(bay.vid), C = COMPONENT_BY_ID[comp], h = v?.health?.[comp], name = obj.userData.zone ? C.name : PART_LABELS[obj.userData.part] || C.name; let foot = '', footColor;
    if (S.drill && !S.drill.done) {
      const d = S.drill;
      if (bay.vid !== d.vehicle) { foot = 'Wrong vehicle. Check the job card.'; footColor = '#E8571B'; d.wrong++; }
      else if (comp === FAULT_BY_ID[d.fault].comp) { finishDrill(true); foot = `FOUND IT: ${FAULT_BY_ID[d.fault].name}. Score ${d.points}.`; footColor = '#7FB069'; }
      else { foot = 'Not this assembly. Think about the complaint.'; footColor = '#E8571B'; d.wrong++; }
    } else if (v) { const f = FAULTS.find(x => x.comp === comp && v.probs?.[x.id] > 0.2); if (f) { foot = `AI: ${f.name} ${Math.round(v.probs[f.id] * 100)}% → ${f.proc}`; footColor = '#E8571B'; } }
    drawInfo(info, { kicker: `${COMP_NUM[comp]} · ${C.name.toUpperCase()} · ${v?.name || ''}`, title: name, body: C.desc, health: S.scenario === 'drill' ? null : h, foot, footColor });
    showInfo(hit.point ? hit.point.clone() : new THREE.Vector3(bay.x, 2, bay.z)); renderPanel(foot); if (S.mode !== 'xr') speak(name);
  }
  function scanned(b) {   // the drone is back: what the AI makes of the sensors
    const v = fleetV(b.vid); b.scanned = true; setTimeout(() => { b.scanned = false; refreshBoards(); }, 30000); b.model.makeParts(); refreshBoards(); if (!v) return;
    const f = v.top !== 'NOM' ? FAULT_BY_ID[v.top] : null; if (S.scenario === 'drill') return tell('SCAN COMPLETE', 'Results stay hidden during a drill.');
    drawInfo(info, { kicker: `DRONE REPORT · ${v.name}`, title: f ? f.name : 'No fault found', body: f ? `The AI is ${Math.round(v.topProb * 100)}% sure. ${v.rul ? `About ${Math.round(v.rul.mean)} hours left before failure. ` : ''}Lift out the power pack and replace the ${COMPONENT_BY_ID[f.comp].name.toLowerCase()} part.` : 'All sensors are in their normal range.', health: v.hi, foot: `Status ${v.status}`, footColor: f ? '#E8571B' : '#7FB069' });
    showInfo(new THREE.Vector3(b.x, 2, b.z)); speak(f ? `Scan complete. ${v.name}. ${f.name}.` : `Scan complete. ${v.name} is healthy.`);
  }

  function renderPanel(foot) {
    const box = $('[data-panel]', page), d = S.drill;
    if (!S.selected && !d) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden'); let html = '';
    if (d) html += `<div class="xr-card" style="margin-bottom:8px;max-width:none"><span class="mono" style="font-size:11px;color:var(--signal)">JOB CARD · ${d.done ? (d.ok ? 'COMPLETE' : 'ENDED') : 'OPEN'} · ${Math.round(((d.end || performance.now()) - d.t0) / 1000)} s</span><h4>${esc(fleetV(d.vehicle)?.name || d.vehicle)}</h4><p>“${esc(d.complaint)}”</p><p class="mono" style="font-size:11px;margin-top:6px">Wrong selections: ${d.wrong}</p></div>`;
    if (S.selected) { const C = COMPONENT_BY_ID[S.selected.comp]; html += `<div class="xr-card" style="max-width:none"><span class="mono" style="font-size:11px;color:var(--signal)">${COMP_NUM[S.selected.comp]} · ${C.code}</span><h4>${esc(C.name)}</h4><p>${esc(C.desc)}</p>${foot ? `<p style="margin-top:6px;color:#EFE8D2"><b>${esc(foot)}</b></p>` : ''}</div>`; }
    box.innerHTML = html;
  }

  // ---------- drill ----------
  function startDrill() {
    const faults = DX_FAULTS; let r = Math.random() * faults.reduce((a, f) => a + PRIORS[f], 0), fault = faults[0];
    for (const f of faults) { r -= PRIORS[f]; if (r <= 0) { fault = f; break; } }
    const free = bays.map((b, i) => i).filter(i => i < 10 && bays[i] !== life.driver), bay = bays[free[Math.floor(Math.random() * free.length)]];
    const present = SYMPTOMS.filter(s => oracle(s.id, fault)).sort((a, b) => (b.lik[fault] || 0) - (a.lik[fault] || 0)).slice(0, 2), complaint = present.length ? present.map(s => s.label).join('; ') : 'Vehicle feels wrong under load';
    bays.forEach(b => b !== bay && b.model.setPack(false)); bay.model.setPack(true); S.focus = bays.indexOf(bay);
    S.drill = { fault, vehicle: bay.vid, complaint, t0: performance.now(), wrong: 0, done: false, points: 0 }; S.selected = null; info.mesh.visible = false;
    refreshBoards(); renderPanel(); jobCard(); if (S.mode === 'desktop' || S.mode === 'cardboard') walkTo(S.focus);
    speak(`Job card. ${fleetV(bay.vid)?.name || ''}. Crew reports: ${complaint}. Find the faulty assembly.`);
  }
  async function finishDrill(ok) {
    const d = S.drill; if (!d || d.done) return;
    d.done = true; d.ok = ok; d.end = performance.now(); const secs = (d.end - d.t0) / 1000; d.points = ok ? Math.max(100, Math.round(1000 - secs * 4 - d.wrong * 120)) : 0; jobCard(); if (ok) duty('drill');
    await recordAttempt({ kind: 'vr-drill', mode: 'drill', truth: d.fault, correct: ok, wrong: d.wrong, seconds: Math.round(secs), points: d.points, score: ok ? d.points / 1000 : 0 });
    toast({ title: ok ? 'Fault located' : 'Drill ended', body: `${esc(FAULT_BY_ID[d.fault].name)} · ${d.points} pts`, level: ok ? 'ok' : 'warning' }); if (ok) speak(`Correct. ${FAULT_BY_ID[d.fault].name}. ${d.points} points.`); renderActs();
  }
  const job = canvasPanel(2.6, 1.5, 300); job.mesh.visible = false; scene.add(job.mesh);
  function jobCard() {
    const d = S.drill; job.mesh.visible = !!d; if (!d) return; const { c, g } = job, W = c.width, b = bays.find(q => q.vid === d.vehicle), at = b.model.root.localToWorld(new THREE.Vector3(3.4, 2.1, 4.6)); job.mesh.position.copy(at); job.mesh.rotation.y = b.a + Math.PI / 2 + 0.3;
    plate(g, W, c.height); g.fillStyle = '#E8571B'; g.fillRect(8, 8, W - 16, 70);
    g.fillStyle = '#fff'; F(g, 44, 'Big Shoulders Stencil Display', 800); g.fillText(d.done ? (d.ok ? 'JOB COMPLETE' : 'JOB ENDED') : 'JOB CARD · FAULT DRILL', 28, 58);
    g.fillStyle = '#1E2117'; F(g, 40, 'Barlow Condensed', 700); g.fillText(`VEHICLE: ${(fleetV(d.vehicle)?.name || d.vehicle).toUpperCase()}`, 28, 140); F(g, 30, 'Barlow', 500); g.fillStyle = '#3A3D2C';
    const y = wrap(g, `Crew report: “${d.complaint}.”`, 28, 196, W - 56, 40); F(g, 28, 'Barlow', 500); g.fillStyle = '#5E604A';
    wrap(g, d.done ? `${FAULT_BY_ID[d.fault].name} → ${FAULT_BY_ID[d.fault].proc}. Score ${d.points}.` : 'Look at the parts on the stand and click the one most likely at fault.', 28, y + 10, W - 56, 36); job.tex.needsUpdate = true;
  }

  // ---------- controls: one stick, one trigger, one back button, whatever they come from ----------
  const keys = new Set(), center = new THREE.Vector2(0, 0), ray = new THREE.Raycaster(); camera.rotation.order = 'YXZ'; ray.far = 60;
  const hs = { on: false, live: false, stereo: null, down: 0, target: null, dist: 8, centered: false, lock: null, taken: false, slow: 0, fast: 0, res: 1, raised: false, rate: { n: 0, t: 0, logs: 0 }, pulse: 0, cfg: readLenses() };
  const onKey = e => { if (S.mode !== 'desktop') return; const k = e.key.toLowerCase(); if (e.type === 'keydown') { keys.add(k); if (e.repeat) return; if (k === 'enter' || k === ' ') { e.preventDefault(); activate(hs.target); } if (k === 'q') back(); if (k === 'm') showMenu(!(menu.isOpen && (menu.facing || !menu.pinned))); if (k === 'x') toggle('xray'); if (k === 'h') toggle('heat'); } else keys.delete(k); };
  addEventListener('keydown', onKey); addEventListener('keyup', onKey);
  const onMouse = e => { if (!locked) return; yaw -= e.movementX * 0.0022; pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.0022, -1.4, 1.4); }; document.addEventListener('mousemove', onMouse);
  const onLock = () => { locked = document.pointerLockElement === renderer.domElement; $('[data-help]', page).textContent = S.mode === 'desktop' ? (locked ? 'WASD move · Shift run · mouse look · click use · Q back / step out · M menu · X x-ray · H heat · Esc release' : 'Click the view to look around') : ''; }; document.addEventListener('pointerlockchange', onLock);
  let drag = null;
  renderer.domElement.addEventListener('pointerdown', e => { if (S.mode === 'desktop') { hs.mouse = locked; if (locked && hs.target?.kind === 'menu') { hs.taken = true; activate(hs.target); } if (!locked && !isPhone()) renderer.domElement.requestPointerLock?.()?.catch?.(() => {}); drag = { x: e.clientX, y: e.clientY, moved: false }; } if (S.mode === 'cardboard' && hs.live) { hs.down = performance.now(); if (hs.target?.kind === 'menu') { hs.taken = true; activate(hs.target); } } });   // the menu acts when the trigger goes down, so its handles can be held
  renderer.domElement.addEventListener('pointermove', e => { if (drag && !locked) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true; yaw -= dx * 0.004; pitch = THREE.MathUtils.clamp(pitch - dy * 0.004, -1.4, 1.4); drag.x = e.clientX; drag.y = e.clientY; } });
  const onUp = e => {
    if (S.mode === 'desktop' && drag) { if (locked && hs.mouse) { if (!hs.taken) activate(hs.target); } else if (!locked && !drag.moved) { const q = renderer.domElement.getBoundingClientRect(); activate(pickAt(new THREE.Vector2(((e.clientX - q.left) / q.width) * 2 - 1, 1 - ((e.clientY - q.top) / q.height) * 2))); } }
    if (S.mode === 'cardboard' && hs.down) { if (!hs.taken && performance.now() - hs.down < 350) { hs.pulse = 0.7; activate(hs.target); } hs.down = 0; } drag = null; touchMove = hs.taken = hs.mouse = false;
  };
  addEventListener('pointerup', onUp);
  function onOrient(e) { orient = e; }
  const qy = new THREE.Quaternion(), orientQuat = out => headQuaternion(orient, out);
  function showRemote(learned) {
    const e = $('[data-remote]', page); if (!e) return; const ok = remote.stickKinds.size > 0; e.classList.toggle('ok', ok);
    e.innerHTML = learned ? '<b>That button is now your trigger.</b>' : ok ? '<b>Stick works.</b> Tap Enter VR.' : remote.kind ? `<b>Button received (${esc(remote.last)}).</b> Now move the stick.` : '<b>Remote: no signal yet.</b> Pair it in the Bluetooth settings.';
  }
  const remote = createRemote({
    onSelect: () => { if (hs.live) { hs.pulse = 0.35; activate(hs.target); } }, onBack: () => { if (hs.live) back(); },
onSeen: (kind, what, learned) => showRemote(learned), spray: () => !!life.blaze.held || hs.target?.kind === 'menu',
  });

  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), oq = new THREE.Quaternion(), was = new THREE.Vector3(), stick = { x: 0, y: 0 }; let strideLeft = 0.78, jog = 0;
  function readStick() {
    stick.x = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0); stick.y = (keys.has('w') || keys.has('arrowup') || touchMove ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
    remote.live = !!(hs.on && hs.live); if (remote.live) { const s = remote.poll(); stick.x = THREE.MathUtils.clamp(stick.x + s.x, -1, 1); stick.y = THREE.MathUtils.clamp(stick.y + s.y, -1, 1); }
    hs.push = stick.y; if (menu.busy) stick.x = stick.y = 0;   // the stick brings a held menu nearer or further away
  }
  function walk(dt) {   // after a second at full stick the walk becomes a run: the base is 300 m across
    const l = Math.hypot(stick.x, stick.y); jog = l > 0.85 ? Math.min(1, jog + dt * 0.7) : Math.max(0, jog - dt * 3); if (l < 0.05) return;
    const sp = (2.6 + 4.6 * Math.max(0, jog - 0.45) / 0.55 + (keys.has('shift') ? 6 : 0)) * dt, p = camera.position; was.copy(p); p.addScaledVector(fwd, stick.y * sp).addScaledVector(right, stick.x * sp * 0.8);
    if (S.perch) { const dx = p.x - TOWER.x, dz = p.z - TOWER.z, d = Math.hypot(dx, dz) || 1, r = THREE.MathUtils.clamp(d, 4.2, 5.5); p.x = TOWER.x + (dx / d) * r; p.z = TOWER.z + (dz / d) * r; }
    else {
      life.push(p, 0.42); for (const b of bays) if (b.model.state.pack > 0.6) { const dx = p.x - b.stand.x, dz = p.z - b.stand.z, d = Math.hypot(dx, dz), m = 1.45; if (d < m && d > 1e-3) { p.x += (dx / d) * (m - d); p.z += (dz / d) * (m - d); } }
      p.x = THREE.MathUtils.clamp(p.x, -160, 160); p.z = THREE.MathUtils.clamp(p.z, -80, 205);
    }
    strideLeft -= Math.hypot(p.x - was.x, p.z - was.z); if (strideLeft < 0) { strideLeft = 0.78 + jog * 0.4; sound.step(); }
  }
  stage.onTick(dt => { hs.dt = dt;
    const active = S.mode === 'desktop' || (S.mode === 'cardboard' && (hs.live || !hs.on || orient));
    if (S.mode === 'desktop' || S.mode === 'cardboard') {
      if (S.mode === 'cardboard' && orientQuat(oq)) camera.quaternion.copy(oq).premultiply(qy.setFromAxisAngle(camera.up, yawOffset.v)); else camera.rotation.set(pitch, yaw, 0);
      camera.getWorldDirection(dirNow); fwd.copy(dirNow).setY(0).normalize(); right.crossVectors(fwd, camera.up).normalize(); readStick();
      if (hs.down && performance.now() - hs.down > 350 && !hs.taken && !life.blaze.held) touchMove = true;   // without a remote: hold a finger on the screen to walk
      Object.assign(life.fly.stick, stick); life.fly.look.copy(dirNow); if (life.driver) life.driveTick(dt, stick, dirNow); else if (!life.fly.ride) { if (active) walk(dt); camera.position.y = (S.perch ? TOWER.y : groundY(camera.position.x, camera.position.z)) + EYE; }
    }
    hs.pulse = Math.max(0, hs.pulse - dt);
    life.update(dt, { live: S.mode === 'desktop' || (hs.on && hs.live), trigger: !menu.busy && hs.target?.kind !== 'menu' && (remote.down || hs.pulse > 0 || (locked && !!drag) || (hs.down && life.blaze.held)) }); if (held || returning.length) { carry(dt); base.shadows(); }
    base.update(dt, camera.position); fx.lit.setScalar(THREE.MathUtils.lerp(1, 0.16, base.U.uNight.value)); fx.update(dt, renderer.domElement.height);
    camera.updateMatrixWorld(); camera.getWorldDirection(dirNow); upNow.set(0, 1, 0).applyQuaternion(camera.quaternion);
    if (capT > 0) { capT -= dt; if (capT <= 0) cap.mesh.visible = false; else { cap.mesh.visible = !menu.facing || menu.pinned; hang(cap.mesh, 2.4, 0.27); } }
    const d = life.driver; hud(d ? `${Math.round(life.speed)} km/h  ·  ${d.model.type === 'MBT' ? (life.reload > 0 ? 'RELOADING' : 'TRIGGER: FIRE') : 'STICK: DRIVE'}  ·  BACK: STEP OUT` : life.fly.ride ? `${Math.round(life.heli.position.y)} m  ·  ${life.fly.auto ? 'TRIGGER: FLY IT' : life.heli.position.y > 1.5 ? `${Math.round(Math.hypot(life.fly.v.x, life.fly.v.z) * 3.6)} km/h  ·  LOOK DOWN: LAND` : 'STICK: FLY  ·  TRIGGER: TOUR'}  ·  BACK: GET OUT` : life.blaze.held ? `FIRE ${Math.round(life.blaze.hp * 100)}%  ·  HOLD TRIGGER TO SPRAY` : S.perch ? 'BACK: DOWN TO THE GROUND' : ''); if (bar.mesh.visible) hang(bar.mesh, 1.6, -0.27, 1.25);
    if (S.mode === 'desktop' || S.mode === 'cardboard') tickGaze(dt);
    if (S.drill && !S.drill.done && S.mode !== 'xr') { const q = $('[data-panel] .mono', page); if (q) q.textContent = `JOB CARD · OPEN · ${Math.round((performance.now() - S.drill.t0) / 1000)} s`; }
  });

  // ---------- taking parts in the hand ----------
  let held = null; const returning = [], handAt = new THREE.Vector3(), homeAt = new THREE.Vector3(), upright = new THREE.Quaternion();
  const faultOn = bay => { const v = fleetV(bay.vid), f = v && v.top !== 'NOM' ? FAULT_BY_ID[v.top] : null; return f && S.scenario !== 'drill' ? f : null; };
  function take(hit) {
    const obj = hit.object, bay = bays.find(b => b.model.pickables.includes(obj)); if (!bay) return; if (held) release(true);
    select(hit); S.selected = null; bay.model.highlight([]); sound.take(); navigator.vibrate?.(25); scene.attach(obj); obj.userData.held = true;
    held = { obj, bay, size: Math.min(1, 0.27 / obj.geometry.boundingSphere.radius), turn: 0 }; aim.key = '';
  }
  /** Puts the part back. If it is the faulty assembly, a new part goes in and the vehicle is repaired on the server. */
  function release(quiet) {
    if (!held) return; const { obj, bay } = held, fault = faultOn(bay); held = null; returning.push({ obj, bay, t: 0 }); sound.take(); aim.key = '';
    if (!quiet && fault && fault.comp === obj.userData.comp) {
      const name = fleetV(bay.vid)?.name || 'Vehicle';
      fetch(`/api/vehicles/${bay.vid}/repair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fault: fault.id }) }).then(async q => {
        if (!q.ok) throw new Error(q.status);
        state.fleet = await (await fetch('/api/fleet')).json(); refreshBoards(); sound.good(); duty('part');
        drawInfo(info, { kicker: `REPAIR COMPLETE · ${name}`, title: 'New part fitted', body: `${PART_LABELS[obj.userData.part]} replaced. ${fault.name} cleared, ${name} is back in service.`, health: 1, foot: 'Status board updated', footColor: '#7FB069' }); info.mesh.visible = true;
        speak(`New part fitted. ${name} is back in service.`);
      }).catch(() => { drawInfo(info, { kicker: 'REPAIR', title: 'Not saved', body: 'The backend did not answer. Check that it is running on the laptop.' }); info.mesh.visible = true; });
    } else { S.selected = null; info.mesh.visible = false; renderPanel(); }
  }
  function carry(dt) {
    const k = 1 - Math.exp(-dt * 9);
    if (held) { const o = held.obj; camera.getWorldDirection(handAt); o.position.lerp(handAt.multiplyScalar(0.8).add(camera.position).addScaledVector(upNow, -0.1), k); o.scale.setScalar(o.scale.x + (held.size - o.scale.x) * k); held.turn += dt * 0.8; upright.setFromEuler(new THREE.Euler(0.25, held.turn, 0)); o.quaternion.slerp(upright, k); }
    for (let i = returning.length - 1; i >= 0; i--) {
      const q = returning[i], o = q.obj; q.t += dt; q.bay.model.pack.localToWorld(homeAt.copy(o.userData.home)); o.position.lerp(homeAt, k); o.scale.setScalar(o.scale.x + (1 - o.scale.x) * k); o.quaternion.slerp(upright.copy(q.bay.model.root.quaternion), k);
      if (q.t > 0.8) { q.bay.model.pack.attach(o); o.position.copy(o.userData.home); o.quaternion.identity(); o.scale.setScalar(1); o.userData.held = false; q.bay.model.moving = true; returning.splice(i, 1); sound.clunk(); }
    }
  }
  function pack(b) { const m = b.model; if (b === life.driver || Math.hypot(b.x - b.home[0], b.z - b.home[1]) > 1) return tell('NOT IN ITS BAY', 'The engine can only be lifted out in the bay.'); m.setPack(!m.goal.pack); sound.clunk(); sound.motor(3.2); if (m.goal.pack) { duty('engine'); speak('Power pack coming out. Take any part in your hand.'); } else if (held?.bay === b) release(true); refreshBoards(); aim.key = ''; renderActs(); }

  // ---------- what is being looked at, and what the trigger does with it ----------
  const reading = () => [info.mesh, job.mesh, ...bays.filter(b => b.model.near).map(b => b.board.mesh)];
  function pickAt(ndc) {
    ray.setFromCamera(ndc, camera);
    const onMenu = ndc === center ? menu.target : menu.hit(ray.ray.origin, ray.ray.direction); if (onMenu) { hs.dist = onMenu.dist; return onMenu; }
    if (life.driver || life.fly.ride || life.blaze.held) { hs.dist = life.driver ? 40 : 6; return { kind: life.driver ? 'gun' : life.fly.ride ? 'pilot' : 'none', obj: camera }; }
    if (held) { hs.dist = 0.8; return { kind: 'held', obj: held.obj }; }
    const near = life.near(), list = [...reading(), ...life.actors.filter(a => !a.off).map(a => a.mesh), base.floor, base.walkPlane];
    for (const b of near) list.push(...(b.fleet && b.model.state.pack > 0.97 ? b.model.pickables : b.model.zones));
    return targetFrom(ray.intersectObjects(list, false).find(x => x.object.visible));
  }
  function targetFrom(h) {
    hs.dist = h ? Math.min(h.distance, 40) : 40; if (!h) return null; const o = h.object, d = o.userData;
    if (reading().includes(o)) return { kind: 'panel', obj: o };
    if (d.floor) return { kind: 'floor', obj: o, point: h.point };
    if (d.actor) return h.distance < 9 ? { kind: 'actor', obj: o, actor: d.actor } : null;
    return h.distance > 11 ? null : { kind: d.zone ? 'zone' : 'part', obj: o, hit: h, bay: life.bodies.find(b => b.model.pickables.includes(o)) };
  }
  const zoneOf = t => { const z = t.obj.userData.zone; return t.bay.driveOnly && z !== 'turret' && z !== 'gun' ? 'drive' : z; };
  function activate(t) {
    if (!t) return; if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(18);
    if (hs.wantFull && navigator.userActivation?.isActive) { hs.wantFull = false; document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {}); }
    if (t.kind === 'menu') menu.press(t);
    else if (t.kind === 'gun') life.shoot();
    else if (t.kind === 'pilot') life.swapPilot();
    else if (t.kind === 'held') release();
    else if (t.kind === 'panel') { if (t.obj === info.mesh) select(null); }
    else if (t.kind === 'actor') { sound.tick(); t.actor.run(); }
    else if (t.kind === 'part') { if (S.scenario === 'drill') select(t.hit); else take(t.hit); }
    else if (t.kind === 'zone') {
      const z = zoneOf(t), b = t.bay; if (b.fleet) S.focus = bays.indexOf(b);
      if (z === 'drive') enter(b); else if (z === 'deck') { if (S.scenario !== 'drill') pack(b); else sound.tick(); } else if (z === 'running') { if (b.fleet) select(t.hit); } else if (b.model.use(z)) { sound.motor(1.4); renderActs(); }
    }
    else if (t.kind === 'floor') { if (S.mode === 'xr') teleport(t.point); }
    aim.key = '';
  }
  function enter(b) { life.leave(); tuck(); if (S.scenario === 'drill') return tell('DRILL RUNNING', 'Finish or end the fault drill first.'); if (held) release(true); S.perch = false; life.drop(); if (!life.drive(b)) return; select(null); face(b.x + Math.cos(b.a) * 20, b.z - Math.sin(b.a) * 20); tell(b.model.type === 'MBT' ? 'YOU ARE THE COMMANDER' : 'YOU ARE DRIVING', b.model.type === 'MBT' ? 'Stick drives. The gun follows your eyes. Fire on the range.' : 'Stick drives, back button steps out.'); }
  function back() {
    if (menu.facing && !(menu.pinned && (life.driver || life.fly.ride))) return menu.close(); if (life.driver) { life.stepOut(); refreshBoards(); return; } if (life.fly.ride) { life.leave(); return tell('YOU ARE OUT', 'Click the helicopter to fly again.', 3); } if (held) return release(true);
    if (life.blaze.held) return life.drop();
    if (S.perch) { S.perch = false; camera.position.set(TOWER.x, EYE, TOWER.z - 6); return; } if (info.mesh.visible) return select(null); showMenu(true);
  }
  life.climb = () => { life.leave(); if (life.driver) life.stepOut(); life.drop(); if (held) release(true); S.perch = true; camera.position.set(TOWER.x, TOWER.y + EYE, TOWER.z - 5); face(0, 40); duty('tower'); sound.motor(1.5); tell('CONTROL TOWER', 'The whole base below you. Walk round the balcony.'); };

  // name of what is being pointed at and what the trigger will do, just under the dot
  const aim = { p: canvasPanel(0.62, 0.15, 700), key: '' }; aim.p.mesh.visible = false; aim.p.mesh.renderOrder = 70; aim.p.mesh.material.depthTest = false; scene.add(aim.p.mesh); info.mesh.renderOrder = 60; info.mesh.material.depthTest = false;
  function showAim(t) {
    const m = aim.p.mesh; let text = null;
    if (t?.kind === 'held') { const f = faultOn(held.bay); text = [PART_LABELS[held.obj.userData.part], f && f.comp === held.obj.userData.comp ? 'fit a NEW part' : 'put it back']; }
    else if (t?.kind === 'part') text = [PART_LABELS[t.obj.userData.part], S.scenario === 'drill' ? 'this is the fault' : 'take it in your hand'];
    else if (t?.kind === 'actor') text = t.actor.label;
    else if (t?.kind === 'zone') text = t.bay.model.zoneLabel(zoneOf(t));
    m.visible = !!text && !menu.busy; if (!m.visible) return; const key = text.join('|');
    if (key !== aim.key) { aim.key = key; const { c, g } = aim.p, W = c.width, H = c.height; g.clearRect(0, 0, W, H); g.fillStyle = 'rgba(16,18,12,.82)'; g.fillRect(0, 0, W, H); g.fillStyle = '#E8571B'; g.fillRect(0, 0, 8, H); F(g, 46, 'Barlow Condensed', 700); g.fillStyle = '#EFE8D2'; g.fillText(text[0].toUpperCase(), 24, 48, W - 36); F(g, 34, 'Barlow Condensed', 600); g.fillStyle = '#F2A24E'; g.fillText((S.mode === 'desktop' ? 'CLICK: ' : 'TRIGGER: ') + text[1], 24, 88, W - 36); aim.p.tex.needsUpdate = true; }
    const d = THREE.MathUtils.clamp(hs.dist * 0.96, 0.7, 14); hang(m, d, -0.12, d * 0.56);
  }
  const gaze = new THREE.Mesh(new THREE.RingGeometry(0.008, 0.012, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, fog: false, toneMapped: false })); gaze.renderOrder = 999; gaze.visible = false; camera.add(gaze); scene.add(camera);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0035, 12), gaze.material); dot.renderOrder = 999; gaze.add(dot);
  function tickGaze(dt) {
    if (S.mode === 'cardboard' && !hs.centered && orientQuat(oq)) { face(0, -17); hs.centered = true; } gaze.visible = S.mode === 'desktop' || hs.live; if (!gaze.visible) return;
    menu.update(dt, { eye: camera.position, dir: dirNow, quat: camera.quaternion, down: remote.down || hs.taken || keys.has('enter') || keys.has(' '), stick: hs.push || 0 });
    const t = pickAt(center), w = hs.target; hs.target = t;
    // looking down brings the menu up, looking ahead again puts it away
    if (S.mode === 'cardboard') {
      if (dirNow.y > -0.2) { hs.lowReady = true; hs.lowT = 0; if (hs.lowMenu && !menu.pinned && !menu.busy && (hs.upT = (hs.upT || 0) + dt) > 0.5) showMenu(false); } else hs.upT = 0;
      const part = t && dirNow.y > -0.85 && ['part', 'zone', 'actor'].includes(t.kind);
      if (hs.lowReady && dirNow.y < -0.58 && !menu.facing && (!menu.pinned || menu.far) && !part && !held && !life.driver && !life.fly.ride && !life.blaze.held && Math.hypot(stick.x, stick.y) < 0.1) { hs.lowT = (hs.lowT || 0) + dt; if (hs.lowT > 0.45) { hs.lowReady = false; showMenu(true, true); } } else if (dirNow.y >= -0.58) hs.lowT = 0;
    } if (t?.obj !== w?.obj && t?.part && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(8); showAim(t);
    // keep it smooth: give up the costliest effects first on a slow phone
    const real = performance.now(), step = Math.min(0.25, (real - (hs.last || real)) / 1000); hs.last = real; if (step > 0 && hs.on) { if (step > 1 / 38) { if (!live.givesWay) hs.slow += step; hs.fast = 0; } else hs.fast += step; if (hs.fast > 4) hs.slow = 0; if (hs.slow > 2.5) { hs.slow = 0; easeOff(); } else if (hs.fast > 20 && hs.res < 1 && !hs.raised) { hs.raised = true; hs.fast = 0; hs.res = Math.min(1, hs.res + 0.15); keepPicture(); }
      const r = hs.rate; r.n++; if ((r.t += step) > (r.logs ? 20 : 5) && r.logs < 20) { const c = renderer.domElement; remote.log(`VR: ${Math.round(r.n / r.t)} pictures a second at ${c.width} x ${c.height}, effects level ${base.quality}`); r.logs++; r.n = r.t = 0; } }
    // the dot sits at the depth of what you look at: any nearer and each eye would see its own dot
    const usable = t && t.kind !== 'floor' && t.kind !== 'panel' && t.kind !== 'none' && t.kind !== 'pilot', d = THREE.MathUtils.clamp(hs.dist * 0.98, 0.6, 30); gaze.position.z = -d; gaze.scale.setScalar(((t?.kind === 'menu' ? 0.75 : usable ? 1.35 : 1) * d) / 0.6); gaze.material.color.set(usable ? 0xF07A3A : 0xEFE8D2);
  }
  function easeOff() {
    const q = base.quality; if (q < 2) base.setQuality(q + 1); else if (hs.res > 0.9) hs.res = 0.85; else if (q < 3) base.setQuality(3); else if (hs.res > 0.6) hs.res -= 0.13; else return;   // a sharp picture matters more than glow and mirrors
    keepPicture();
  }
  function keepPicture() { fitPicture(); localStorage.setItem('ratha.picture', JSON.stringify({ q: base.quality, res: hs.res })); remote.log(`picture: effects level ${base.quality}, ${Math.round(hs.res * 100)} % of the screen's resolution`); }
  /** Every pixel of the screen, or the part of them this phone can manage. Again after each turn of the phone. */
  function fitPicture() { if (!hs.on) return; renderer.setPixelRatio(sharpRatio(renderer.domElement) * hs.res); stage.resize(); }
  addEventListener('resize', fitPicture); visualViewport?.addEventListener('resize', fitPicture);

  // what one eye sees, for the laptop
  const live = createLive(renderer, { kind: 'vr', title: '', slowAt: 1 / 36, log: s => remote.log(s), onWatched: () => setTimeout(() => { if (live.watched) tell('LIVE ON THE LAPTOP', 'Others see what you see.', 4); }, Math.max(0, capT) * 1000 + 200) });   // after the text that is being read

  // ---------- menu: opened with the back button or by looking down (src/xr/menu.js) ----------
  const m = () => now().model, B = (label, icon, run, on, more) => ({ label, icon, run, on, ...more });
  const place = (label, icon, x, z, fx2, fz) => B(label, icon, () => jump(x, z, fx2, fz)), ev = (label, icon, id) => B(label, icon, () => { tuck(); life.run[id](); });
  const spacing = () => { const s = hs.stereo; return s ? s.layout().sep / renderer.domElement.clientWidth : 0.5; };
  const PAGES = [
    { name: 'Look', icon: 'eye', items: [
      B(() => (m().goal.pack ? 'Pack back in' : 'Lift out engine'), 'package-open', () => pack(now()), () => m().goal.pack), B('Take apart', 'expand', () => { if (!m().goal.pack) pack(now()); toggle('explode'); sound.motor(1.2); }, () => m().explodeTarget), B('X-ray', 'scan-eye', () => toggle('xray'), () => m().xray),
      B('Health colours', 'heart-pulse', () => toggle('heat'), () => S.heat), B('Drone scan', 'scan-line', () => { life.scanStart(now()); tuck(); }), B('Close info', 'x', () => select(null))] },
    { name: 'Vehicle', icon: 'truck', items: [
      B('Previous vehicle', 'chevron-left', () => walkTo((S.focus + bays.length - 1) % bays.length)), B('Next vehicle', 'chevron-right', () => walkTo((S.focus + 1) % bays.length)), B('Drive this one', 'gamepad-2', () => enter(now())),
      B(() => (m().engine ? 'Stop engine' : 'Start engine'), 'power', () => { const on = !m().engine; bays.forEach(b => b.model.setEngineRunning(false)); m().setEngineRunning(on); }, () => m().engine), B('Turn turret', 'rotate-3d', () => { if (m().use('turret')) sound.motor(1.4); }), B('Lights', 'lightbulb', () => { const g = m().goal; g.lights = g.lights ? 0 : 1; }, () => m().goal.lights),
      B(() => (S.scenario === 'drill' ? 'End fault drill' : 'Fault drill'), 'target', () => { tuck(); setScenario(S.scenario === 'drill' ? 'free' : 'drill'); }, () => S.scenario === 'drill')] },
    { name: 'Events', icon: 'siren', items: [
      ev('Scramble', 'siren', 'scramble'), ev('Engine fire', 'flame', 'fire'), ev('Flypast', 'plane', 'jets'), ev('Range salvo', 'bomb', 'salvo'), ev('Dust storm', 'wind', 'storm'), B(() => (base.night ? 'Make it day' : 'Make it night'), () => (base.night ? 'sun' : 'moon'), () => { base.night = base.night ? 0 : 1; }, () => base.night),
      B('Fly helicopter', 'helicopter', () => { jump(PAD.x - 6, PAD.z + 6, 0, 178); life.board(); }), B('Fire tank gun', 'crosshair', () => enter(life.bodies.find(b => b.driveOnly && b.model.root.name === 'BASTION-R'))), B('New fault drill', 'refresh-cw', () => { tuck(); if (S.scenario === 'drill') startDrill(); else setScenario('drill'); })] },
    { name: 'Go to', icon: 'compass', items: [
      place('Hall', 'warehouse', 0, 6, 0, -17), place('Hall door', 'door-open', 9, 33, 0, 90), place('Yard flag', 'flag', -6, 64, 0, 56), place('Tank parade', 'truck', -32, 77, -70, 77), place('Helipad', 'circle-parking', PAD.x - 11, PAD.z - 12, PAD.x, PAD.z), B('Tower top', 'tower-control', () => { tuck(); life.climb(); }),
      place('Firing range', 'target', 8, 172, 4, 260), place('Ring road', 'route', 6, 141, -40, 150), place('Fuel depot', 'fuel', -62, 122, -80, 136)] },
    { name: () => `Duties ${done.size}/${Object.keys(DUTY).length}`, icon: 'clipboard-list', key: () => done.size, paint(g, W, H) {
      const all = Object.entries(DUTY), row = H / all.length; g.clearRect(0, 0, W, H); all.forEach(([id, t], i) => { const y = row * (i + 0.5), ok = done.has(id); g.strokeStyle = ok ? '#7FB069' : '#C9C3A4'; g.lineWidth = 2.5; g.strokeRect(8, y - 11, 22, 22); if (ok) { g.fillStyle = '#7FB069'; g.fillRect(12, y - 7, 14, 14); } g.fillStyle = ok ? '#7FB069' : '#EFE8D2'; F(g, 33, 'Barlow Condensed', 600); g.textBaseline = 'middle'; g.fillText(t, 48, y + 1, W - 60); g.textBaseline = 'alphabetic'; });
    } },
    { name: 'Settings', icon: 'settings', sliders: [{ label: 'Image spacing', text: () => `${Math.round(spacing() * 100)}%`, get: () => (spacing() - 0.3) / 0.32, set: v => fit(0.3 + v * 0.32 - spacing()), step: d => fit(d * 0.004), run: (d, dt) => fit(d * dt * 0.03) }], items: [
      B('Recenter', 'locate-fixed', () => { face(now().x, now().z); tuck(); }), B(() => `Zoom ${{ 100: 'far', 90: 'wide', 80: 'normal', 70: 'near' }[hs.stereo?.cfg.fov] || ''}`, 'zoom-in', () => { const c = hs.stereo?.cfg; if (!c) return; c.fov = c.fov <= 70 ? 100 : Math.round(c.fov / 10) * 10 - 10; fit(0); }), B(() => (remote.learning ? 'Press trigger…' : 'Learn trigger'), 'mouse-pointer-click', () => setTimeout(() => remote.learn(), 400)),
      B(() => `Stick turned ${remote.turn * 90}°`, 'rotate-cw', () => remote.rotate()), B('AR: my own room', 'scan', () => { location.href = quick ? '/ar' : '#/arvr'; }), B('Exit VR', 'log-out', () => { menu.close(); if (life.driver) life.stepOut(); if (quick) quickPause(); else launch(); })] },
  ];
  const menu = createMenu({ parent: scene, pages: PAGES, title: () => fleetV(now().vid)?.name || now().vid, sound, onPin: () => { hs.lowMenu = false; } });
  const tuck = () => { if (!menu.pinned) menu.close(); };   // for buttons after which one looks at something else
  /** `low`: opened by looking down; it then closes when one looks up again. */
  function showMenu(on2, low) { hs.lowMenu = !!(on2 && low); hs.upT = 0; if (!on2) return menu.close(); const b = hs.target?.bay; if (b?.fleet) S.focus = bays.indexOf(b); menu.open(low ? { up: -0.56 } : {}); }
  /** Moves the two images together or apart by a share of the screen width, and remembers it. */
  function fit(by) { if (!hs.stereo) return; const c = hs.stereo.cfg, W = renderer.domElement.clientWidth; c.sep = THREE.MathUtils.clamp(hs.stereo.layout().sep + by * W, W * 0.3, W * 0.62); hs.cfg = { sep: c.sep, fov: c.fov }; saveLenses(hs.cfg); }
  function setScenario(s) {
    if (life.driver) life.stepOut(); life.leave(); if (held) release(true); S.scenario = s; root.querySelectorAll('[data-scn] button').forEach(b => b.classList.toggle('on', b.dataset.s === s));
    if (s === 'drill') startDrill(); else { bays.forEach(b => b.model.setPack(false)); S.drill = null; jobCard(); renderPanel(); refreshBoards(); } renderActs();
  }

  // ---------- getting about ----------
  /** Turns the view towards a point. */
  function face(tx, tz) { const want = Math.atan2(-(tx - camera.position.x), -(tz - camera.position.z)); if (S.mode === 'cardboard' && orientQuat(oq)) yawOffset.v = want - new THREE.Euler().setFromQuaternion(oq, 'YXZ').y; else { yaw = want; pitch = 0.02; } }
  function jump(x, z, tx, tz) { life.leave(); if (life.driver) life.stepOut(); if (held) release(true); life.drop(); S.perch = false; tuck(); camera.position.set(x, groundY(x, z) + EYE, z); face(tx, tz); renderActs(); }
  function walkTo(i) { S.focus = i; const b = bays[i], c = Math.cos(b.a), s = -Math.sin(b.a); jump(b.x + c * 8.4 - s * 1.6, b.z + s * 8.4 + c * 1.6, b.x, b.z); }

  const onFs = () => { if (hs.on && !document.fullscreenElement && hs.wasFull) { if (quick) hs.wantFull = true; else launch(); } };   // the remote's "back" button must not throw the visitor out
  const onPop = () => { if (quick && hs.live) { history.pushState(null, '', location.href); remote.log('browser back'); back(); } };
  addEventListener('popstate', onPop); document.addEventListener('fullscreenchange', onFs);

  // ---------- /vr: no chooser and no set-up. One tap makes it full screen. ----------
  const REMOTE_HELP = `<details><summary>Help</summary><p><b>Remote.</b> Stick: walk. Trigger: use what the dot is on. Back button, or looking down: menu.</p>${MENU_HELP}<p><b>The stick does nothing?</b> Move it now: the line above must say <b>Stick works</b>. If only the buttons arrive, switch the remote to its cursor mode (hold <b>@</b> and press <b>A</b>, <b>B</b>, <b>C</b> or <b>D</b> until a cursor shows). In any mode, holding the trigger also walks.</p><p><b>No remote?</b> Tap the screen to click, hold to walk.</p></details>`;
  function listen() { remote.enable(true); showRemote(); clearInterval(hs.listen); hs.listen = setInterval(() => { if (!hs.live) remote.poll(); else clearInterval(hs.listen); }, 60); }
  /** Prepares every material now, while the phone is being put in the headset, so the first steps are smooth. */
  function warm() {
    const off = []; scene.traverse(o => { if (!o.visible && !o.isLight) { off.push(o); o.visible = true; } });
    menu.warm(renderer); try { renderer.compile(scene, camera); } finally { off.forEach(o => (o.visible = false)); }
    const rest = (function* () { for (const t of ['MBT', 'APC', 'TRK']) yield* prepareShape(t); })();   // what X-ray shows inside them, a little at a time
    (function more() { const until = performance.now() + 12; while (performance.now() < until) if (rest.next().done) return; if (!hs.live) setTimeout(more, 8); })();
  }
  function goLive() {
    remote.learning = false; face(now().x, now().z); hs.live = true; tell('WELCOME TO THE BASE', 'Stick: walk. Trigger: use what you look at. Look down: menu.', 8);
    setTimeout(() => { if (!hs.live || remote.stickKinds.size) return; if (!remote.kind) tell('NO SIGNAL FROM THE REMOTE', 'Pair it again. Until then: tap the screen to click, hold to walk.', 12); else tell('THE STICK SENDS NOTHING', 'Hold the trigger to walk, or switch the remote to its cursor mode.', 12); }, 14000);
  }
  function quickHint() {
    $('[data-center]', page).innerHTML = `<div class="vr-tap"><button data-tap>Enter VR</button><span>then put the phone in the headset</span><em data-remote></em>${REMOTE_HELP}<a class="ar-other" href="/ar">AR instead: a tank in your own room</a></div>`; listen();
    $('[data-tap]', page).onclick = async () => {
      $('[data-center]', page).innerHTML = ''; wakeSound(); remote.lockMouse(true); remote.listenToMediaKeys(); history.pushState(null, '', location.href);
      try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); hs.wasFull = true; } catch { /* stays in the browser window */ }
      try { await screen.orientation.lock('landscape'); } catch { /* the user turns the phone */ }
      try { hs.lock = await navigator.wakeLock.request('screen'); } catch { /* optional */ }
      setTimeout(warm, 500); setTimeout(() => face(now().x, now().z), 1200); setTimeout(goLive, 5000);   // the phone sits in the headset now
      if (!orient) setTimeout(() => { if (!orient) toast({ title: 'No motion sensor', body: 'Open the https address of the laptop in Chrome on the phone.', level: 'warning', timeout: 9000 }); }, 1500);
    };
  }
  function quickPause() { hs.live = false; hs.wasFull = false; menu.hide(); sound.silence(); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); quickHint(); }
  function stereoOn() {
    let kept = {}; try { kept = JSON.parse(localStorage.getItem('ratha.picture')) || {}; } catch { /* first time */ }   // start one step better than what this phone managed last time
    hs.stereo = createHeadsetRenderer(renderer, base); Object.assign(hs.stereo.cfg, hs.cfg); base.setQuality(Math.max(0, (kept.q || 0) - (kept.res < 1 ? 0 : 1))); hs.res = Math.min(1, (kept.res || 1) + 0.13); hs.raised = false; hs.slow = hs.fast = 0;
    stage.setRender((sc, cam) => { hs.stereo.render(sc, cam); live.set(hs.live); if (live.due(hs.dt)) { const e = hs.stereo.eyeBox(); live.canvas(e.x, e.y, e.w, e.h); } });
    root.classList.add('hs-mode'); hs.on = true; hs.live = false; hs.centered = false; fitPicture();
  }
  function quickStart() { S.mode = 'cardboard'; addEventListener('deviceorientation', onOrient); stereoOn(); root.classList.add('hs-on'); face(now().x, now().z); quickHint(); }
  async function hsStart() {
    if (typeof DeviceOrientationEvent.requestPermission === 'function') await DeviceOrientationEvent.requestPermission().catch(() => {});
    addEventListener('deviceorientation', onOrient); hs.wasFull = false;
    try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); hs.wasFull = !!document.fullscreenElement; await screen.orientation?.lock?.('landscape'); } catch { /* not every browser allows it */ }
    try { hs.lock = await navigator.wakeLock?.request('screen'); } catch { /* optional */ }
    stereoOn(); hsSetup();
  }
  function hsSetup() {
    const box = $('[data-center]', page), W = () => renderer.domElement.clientWidth;
    box.innerHTML = `<div class="hs-setup">
      <i class="hs-cross" data-l></i><i class="hs-cross" data-r></i>
      <div class="hs-turn">${icon('rotate-cw')}<b>Turn the phone sideways</b><span>The headset needs landscape.</span></div>
      <div class="hs-card">
        <p><b>Fit check:</b> put the phone in the headset and look. If you see <b>two</b> crosses, take it out and move <b>Lens spacing</b> until they become one. Then press <b>Start</b> and put the phone in within 5 seconds.</p>
        <p class="mono" data-remote>Remote: no signal yet. Move its stick.</p>
        <div class="hs-row"><label>Lens spacing<input type="range" data-sep step="1"></label><label>Zoom<input type="range" data-fov min="60" max="100" step="1"></label>
          <button class="btn sm" data-hsx>Cancel</button><button class="btn sm primary" data-hsgo>Start</button></div>
      </div>
      <div class="hs-count hidden" data-count></div>
    </div>`; listen();
    const sep = $('[data-sep]', box), fov = $('[data-fov]', box), cfg = hs.stereo.cfg;
    const place = () => { const w = W(), s = hs.stereo.layout().sep; $('[data-l]', box).style.left = `${w / 2 - s / 2}px`; $('[data-r]', box).style.left = `${w / 2 + s / 2}px`; };
    const sync = () => { const w = W(); sep.min = Math.round(w * 0.3); sep.max = Math.round(w * 0.62); sep.value = cfg.sep ?? defaultSep(w); fov.value = cfg.fov; place(); };
    const save = () => { hs.cfg = { sep: cfg.sep, fov: cfg.fov }; saveLenses(hs.cfg); place(); };
    sep.oninput = () => { cfg.sep = +sep.value; save(); }; fov.oninput = () => { cfg.fov = +fov.value; save(); };
    addEventListener('resize', sync); hs.unsync = () => removeEventListener('resize', sync); sync();
    $('[data-hsx]', box).onclick = () => launch();
    $('[data-hsgo]', box).onclick = () => {
      wakeSound(); remote.listenToMediaKeys(); $('.hs-card', box).classList.add('hidden'); let n = 5; const cnt = $('[data-count]', box); cnt.classList.remove('hidden'); cnt.textContent = n; speak('Put the phone in the headset.');
      hs.countT = setInterval(() => { n -= 1; cnt.textContent = n; if (n > 0) return; clearInterval(hs.countT); hs.unsync?.(); box.innerHTML = ''; root.classList.add('hs-on'); goLive(); }, 1000);
    };
  }
  function hsStop() { live.set(false);
    if (!hs.on) return; clearInterval(hs.countT); clearInterval(hs.listen); remote.enable(false); if (held) release(true); if (life.driver) life.stepOut(); aim.p.mesh.visible = cap.mesh.visible = bar.mesh.visible = false; hs.unsync?.();
    hs.on = hs.live = hs.taken = false; hs.down = 0; root.classList.remove('hs-on', 'hs-mode'); menu.hide(); hs.lock?.release?.().catch(() => {}); hs.lock = null;
    try { screen.orientation?.unlock?.(); } catch { /* ignore */ }
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    removeEventListener('deviceorientation', onOrient); renderer.setPixelRatio(Math.min(2, devicePixelRatio)); stage.setRender(drawPlain); base.setQuality(0); stage.resize(); gaze.visible = false;
  }

  // ---------- WebXR VR ----------
  let xrSession = null, baseRef = null;
  async function startXR() {
    xrSession = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] });
    renderer.xr.setReferenceSpaceType('local-floor'); await renderer.xr.setSession(xrSession); baseRef = renderer.xr.getReferenceSpace(); base.setQuality(2); teleport(new THREE.Vector3(0, 0, 6));
    const marker = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.28, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xE8571B })); marker.visible = false; scene.add(marker);
    const rot = new THREE.Matrix4(), rc = new THREE.Raycaster(); rc.far = 40;
    const rayFrom = c => { rot.identity().extractRotation(c.matrixWorld); rc.ray.origin.setFromMatrixPosition(c.matrixWorld); rc.ray.direction.set(0, 0, -1).applyMatrix4(rot); return rc.intersectObjects([...life.near().filter(b => b.fleet).flatMap(b => (b.model.state.pack > 0.97 ? b.model.pickables : b.model.zones)), ...life.actors.filter(a => !a.off && a.label[0] !== 'Helicopter' && a.label[0] !== 'Fire extinguisher').map(a => a.mesh), base.floor, base.walkPlane], false).find(h => h.object.visible) || null; };
    const ctrls = [0, 1].map(i => {
      const c = renderer.xr.getController(i), line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0xE8571B })); line.scale.z = 8; c.add(line); scene.add(c);
      const grip = renderer.xr.getControllerGrip(i); grip.add(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.12), new THREE.MeshStandardMaterial({ color: 0x2B3319 }))); scene.add(grip);
      c.addEventListener('selectstart', () => (c.userData.sel = true));
      c.addEventListener('selectend', () => { c.userData.sel = false; const h = rayFrom(c); if (!h) return select(null); const t = targetFrom(h); if (t && (t.kind === 'part' || (t.kind === 'zone' && zoneOf(t) === 'drive'))) select(h); else activate(t); });
      c.addEventListener('squeezeend', () => toggle('explode')); return { c, line, grip };
    });
    const offT = stage.onTick(() => { let show = false; ctrls.forEach(({ c, line }) => { const h = rayFrom(c); line.scale.z = h ? h.distance : 8; if (h?.object.userData.floor && c.userData.sel) { marker.position.copy(h.point).setY(h.point.y + 0.02); show = true; } }); marker.visible = show; renderer.xr.getCamera().getWorldPosition(camera.position); });
    xrSession.addEventListener('end', () => { offT(); ctrls.forEach(({ c, grip }) => { scene.remove(c); scene.remove(grip); }); scene.remove(marker); xrSession = null; base.setQuality(0); if (S.mode === 'xr') launch(); });
  }
  function teleport(p) {
    if (!baseRef) return; const head = new THREE.Vector3().setFromMatrixPosition(renderer.xr.getCamera().matrixWorld), q = { x: THREE.MathUtils.clamp(p.x, -150, 150), z: THREE.MathUtils.clamp(p.z, -70, 190) }; life.push(q, 0.42);
    const off = { x: q.x - (head.x - (teleport.ox || 0)), z: q.z - (head.z - (teleport.oz || 0)) }; teleport.ox = off.x; teleport.oz = off.z; renderer.xr.setReferenceSpace(baseRef.getOffsetReferenceSpace(new XRRigidTransform({ x: -off.x, y: 0, z: -off.z, w: 1 })));
  }

  // ---------- modes ----------
  function toggle(k) { const b = now().model; if (k === 'explode') b.setExplode(!b.explodeTarget); if (k === 'xray') { b.setXray(!b.xray); refreshBoards(); } if (k === 'heat') { S.heat = !S.heat; if (S.heat) b.makeParts(); refreshBoards(); } renderActs(); }
  function renderActs() {
    const b = now(); $('[data-acts]', page).innerHTML = !S.mode ? '' : `<button class="btn sm" data-step="-1">${icon('arrow-left', 'sm')}</button><span class="tag signal">${esc(fleetV(b.vid)?.name || b.vid)}</span><button class="btn sm" data-step="1">${icon('chevron-right', 'sm')}</button><button class="btn sm" data-drive>${icon('navigation', 'sm')}Drive</button>
      <button class="btn sm ${b.model.explodeTarget ? 'on' : ''}" data-tog="explode">${icon('expand', 'sm')}Explode</button><button class="btn sm ${b.model.xray ? 'on' : ''}" data-tog="xray">${icon('scan-eye', 'sm')}X-ray</button>${S.scenario !== 'drill' ? `<button class="btn sm ${S.heat ? 'on' : ''}" data-tog="heat">${icon('flame', 'sm')}Heat</button>` : `<button class="btn sm accent" data-drill>${icon('rotate-ccw', 'sm')}${S.drill?.done ? 'New job' : 'Restart'}</button>`}
      <button class="btn sm" data-exit>${icon('log-out', 'sm')}Exit</button>`;
  }
  root.addEventListener('click', e => {
    const t = e.target; if (t.closest('[data-back]')) return S.mode ? launch() : go('');
    const st = t.closest('[data-step]'); if (st) walkTo((S.focus + +st.dataset.step + bays.length) % bays.length); if (t.closest('[data-drive]')) enter(now());
    const tg = t.closest('[data-tog]'); if (tg) toggle(tg.dataset.tog); if (t.closest('[data-drill]')) startDrill(); if (t.closest('[data-exit]')) launch();
    const sc = t.closest('[data-scn] button'); if (sc) setScenario(sc.dataset.s);
  });

  async function launch() {
    if (xrSession) { await xrSession.end().catch(() => {}); }
    if (document.pointerLockElement) document.exitPointerLock();
    hsStop(); if (life.driver) life.stepOut(); life.leave(); sound.silence(); capT = 0; S.mode = null; keys.clear(); gaze.visible = cap.mesh.visible = bar.mesh.visible = aim.p.mesh.visible = false; menu.hide(); camera.position.set(0, EYE, 6); yaw = 0; pitch = 0.05; camera.rotation.set(pitch, yaw, 0);
    $('[data-modetag]', page).classList.add('hidden'); $('[data-help]', page).textContent = ''; renderActs();
    let vrOK = false; try { vrOK = !!(navigator.xr && await navigator.xr.isSessionSupported('immersive-vr')); } catch { /* none */ }
    const gyro = 'DeviceOrientationEvent' in window && isPhone();
    $('[data-center]', page).innerHTML = `<div class="xr-launch">
      <div class="hero-kicker">XR-2 · Virtual reality</div><div class="vname" style="font-size:30px;color:#EFE8D2">Enter the maintenance base</div>
      <p style="color:#A6A488;margin:0;font-size:14px">A whole base at 1:1 scale with more than 60 vehicles: the twelve fleet vehicles with live AI status in the hall, and outside a tank parade, a firing range, a helipad and a control tower. Drive, fire, fly, repair.</p>
      <button class="xr-mode ${vrOK ? '' : 'disabled'}" data-m="xr">${icon('glasses')}<div><h4>VR headset</h4><p>${vrOK ? 'WebXR immersive VR. Point and pull the trigger, point at the floor to teleport.' : 'No WebXR VR device detected (Quest browser / PC VR).'}</p></div>${icon('chevron-right')}</button>
      <button class="xr-mode ${gyro ? '' : 'disabled'}" data-m="cardboard">${icon('smartphone')}<div><h4>Phone headset</h4><p>${gyro ? 'Cardboard, VR Box, IRUSU. Turn your head to look, walk with the remote\'s stick, press its trigger to use what you look at.' : 'Open this page on the phone (QR, top bar), then put the phone in the headset.'}</p></div>${icon('chevron-right')}</button>
      <button class="xr-mode" data-m="desktop">${icon('mouse-pointer-2')}<div><h4>Desktop walk-through</h4><p>Mouse-look and WASD, click to use. Works everywhere.</p></div>${icon('chevron-right')}</button>
    </div>`;
    $('[data-center]', page).onclick = async e => {
      const b = e.target.closest('[data-m]'); if (!b || b.classList.contains('disabled')) return;
      $('[data-center]', page).innerHTML = ''; $('[data-center]', page).onclick = null; S.mode = b.dataset.m; wakeSound();
      $('[data-modetag]', page).textContent = { xr: 'Headset', cardboard: 'Phone headset', desktop: 'Desktop' }[S.mode]; $('[data-modetag]', page).classList.remove('hidden');
      try { if (S.mode === 'xr') await startXR(); if (S.mode === 'cardboard') await hsStart(); if (S.mode === 'desktop') { onLock(); tell('WELCOME TO THE BASE', 'WASD: walk. Click: use what you look at. M: menu.', 8); } renderActs(); }
      catch (err) { toast({ title: 'Could not start', body: esc(err.message), level: 'warning' }); launch(); }
    };
  }

  const offF = on('fleet', refreshBoards); let lastAlert = -60000;
  const offA = on('alert', a => { if (a.level === 'info' || a.level === 'caution' || S.scenario === 'drill' || performance.now() - lastAlert < 45000 || !S.mode) return; lastAlert = performance.now(); tell(`${a.level === 'critical' ? 'ALARM' : 'WARNING'} · ${a.name}`, a.text, 8); sound.bad(); if (!life.busy) { base.setAlarm(true); setTimeout(() => { if (!life.busy) base.setAlarm(false); }, 5000); } });
  const offV = registerVoice([
    { phrases: ['explode'], label: 'explode', run: () => toggle('explode') },
    { phrases: ['x-ray', 'xray', 'x ray'], label: 'x-ray', run: () => toggle('xray') },
    { re: /^(go to|walk to) (.+)$/, label: 'go to <vehicle>', run: q => { const i = bays.findIndex(b => (fleetV(b.vid)?.name || '').toLowerCase().includes(q[2]) || VEHICLE_TYPES[b.model.type].name.toLowerCase().includes(q[2])); if (i >= 0) walkTo(i); } },
    { phrases: ['new job', 'start drill'], label: 'start drill', run: () => setScenario('drill') },
    { phrases: ['recenter', 're-center'], label: 'recenter', run: () => face(now().x, now().z) },
  ]);
  if (query.debug) window.rathaVR = { THREE, S, hs, live, bays, camera, base, life, fx, remote, renderer, scene, info, cap, menu, done, take, release, activate, back, enter, jump, walkTo, showMenu, pickAt, yawOffset, goLive, tell, look: (y, p = 0) => { yaw = y; pitch = p; } };
  stage.setRender(drawPlain); refreshBoards(); if (quick) quickStart(); else launch();
  return () => {
    offF(); offA(); offV(); xrSession?.end().catch(() => {}); hsStop(); sound.silence(); remote.dispose(); live.dispose(); menu.dispose(); base.dispose(); removeEventListener('resize', fitPicture); visualViewport?.removeEventListener('resize', fitPicture); removeEventListener('popstate', onPop); document.removeEventListener('fullscreenchange', onFs);
    removeEventListener('pointerup', onUp); removeEventListener('keydown', onKey); removeEventListener('keyup', onKey); removeEventListener('deviceorientation', onOrient); document.removeEventListener('mousemove', onMouse); document.removeEventListener('pointerlockchange', onLock);
    if (document.pointerLockElement) document.exitPointerLock(); stage.dispose();
  };
}
