// Stereo rendering for a phone inside a VR viewer (Cardboard, VR Box and similar).
// Each eye's image is centred under its lens: `sep` is the distance between the two image centres
// in CSS pixels. Headsets differ, so the user sets it once with a slider (saved on the phone).
import * as THREE from 'three';
import { pageZoom } from '../core/phone.js';

// Chrome's "Desktop site" squeezes a 980 px wide page onto the phone, and src/core/phone.js draws it larger again; this is how much smaller a CSS pixel is after both (1 = not at all)
const squeeze = () => Math.min(1, visualViewport?.scale || 1) * pageZoom();
/** The pixel ratio that fills the real screen, pixel for pixel. Beyond 2560 pixels a phone lens shows no difference. */
export const sharpRatio = canvas => Math.min(devicePixelRatio * squeeze(), 2560 / Math.max(1, canvas.clientWidth, canvas.clientHeight));

/** What the wearer has set for the lenses. The spacing is in CSS pixels, which were smaller before version 2 on small phones with Chrome's "Desktop site": there it starts again. */
const KEY = 'ratha.headset';
export function readLenses() { let p = {}; try { p = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* first time */ } if (p.v !== 2 && Math.max(screen.width, screen.height) < 853) delete p.sep; return p; }
export function saveLenses({ sep, fov }) { try { localStorage.setItem(KEY, JSON.stringify({ sep, fov, v: 2 })); } catch { /* full: it still works until the page is left */ } }
// 63 mm (average lens spacing) at the 160 dpi CSS-pixel density of Android phones
export const defaultSep = (W, k = squeeze()) => Math.round(Math.min(W / 2, 63 / 0.1588 / k));

const zee = new THREE.Vector3(0, 0, 1), q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)), eul = new THREE.Euler(), q0 = new THREE.Quaternion();
/** Which way the head looks, from the last `deviceorientation` event. False while the phone has not reported anything. */
export function headQuaternion(e, out) {
  if (!e || e.alpha == null) return false;
  const rad = THREE.MathUtils.degToRad;
  eul.set(rad(e.beta), rad(e.alpha), -rad(e.gamma), 'YXZ'); out.setFromEuler(eul).multiply(q1).multiply(q0.setFromAxisAngle(zee, -rad(screen.orientation?.angle || window.orientation || 0)));
  return true;
}

/** `effects` (optional) may draw something before and after each eye: { before(eye), after(eye) }. */
export function createHeadsetRenderer(renderer, effects = null) {
  const eyes = [new THREE.PerspectiveCamera(), new THREE.PerspectiveCamera()];
  eyes.forEach(e => (e.matrixWorldAutoUpdate = false));
  const size = new THREE.Vector2(), shift = new THREE.Matrix4(), clear = new THREE.Color();
  const cfg = { sep: null, fov: 80, ipd: 0.063 };

  function layout() {
    renderer.getSize(size);
    const W = size.x, H = size.y;
    const sep = THREE.MathUtils.clamp(cfg.sep ?? defaultSep(W), W * 0.25, W * 0.75);
    return { W, H, sep, vw: Math.min(sep, W - sep) };   // viewports never overlap or leave the screen
  }

  /** Where the left eye's picture lies on the canvas, in real pixels. */
  function eyeBox() { const { W, H, sep, vw } = layout(), r = renderer.getPixelRatio(); return { x: (W / 2 - sep / 2 - vw / 2) * r, y: 0, w: vw * r, h: H * r }; }

  function render(scene, camera) {
    const { W, H, sep, vw } = layout();
    camera.updateMatrixWorld();
    const autoShadow = renderer.shadowMap.autoUpdate, alpha = renderer.getClearAlpha();
    renderer.getClearColor(clear);
    renderer.setScissorTest(true);
    renderer.setScissor(0, 0, W, H); renderer.setViewport(0, 0, W, H);
    renderer.setClearColor(0x000000, 1); renderer.clear();          // black outside the two lens areas
    renderer.setClearColor(clear, alpha);
    eyes.forEach((eye, i) => {
      const s = i ? 1 : -1;
      eye.fov = cfg.fov; eye.aspect = vw / H; eye.near = camera.near; eye.far = camera.far; eye.updateProjectionMatrix();
      eye.matrixWorld.copy(camera.matrixWorld).multiply(shift.makeTranslation(s * cfg.ipd / 2, 0, 0));
      eye.matrixWorldInverse.copy(eye.matrixWorld).invert();
      eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
      const x = W / 2 + s * sep / 2 - vw / 2;
      if (effects) { renderer.setScissorTest(false); effects.before(eye); renderer.setScissorTest(true); }
      renderer.setViewport(x, 0, vw, H); renderer.setScissor(x, 0, vw, H);
      if (i === 1 && autoShadow) renderer.shadowMap.autoUpdate = false;              // both eyes share one shadow pass
      renderer.render(scene, eye);
      effects?.after(eye);
    });
    renderer.shadowMap.autoUpdate = autoShadow;
    renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H);
  }

  return { render, cfg, layout, eyeBox };
}
