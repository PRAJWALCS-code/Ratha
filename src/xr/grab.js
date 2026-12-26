// Small copies of pictures that lie on the graphics chip, for the live view on the laptop and for finding hands in the camera picture.
// Reading them at once would make the phone wait for its graphics chip. So a copy is asked for in one frame and picked up in a later one.
import * as THREE from 'three';

export function createGrab(renderer) {
  const gl = renderer.getContext(), cam = new THREE.Camera(), scene = new THREE.Scene(), u = { uT: { value: null }, uTurn: { value: new THREE.Vector2(1, 0) }, uD: { value: new THREE.Vector2() } };
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: u, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
    // upside down, because the graphics chip counts lines from below
    vertexShader: 'uniform vec2 uTurn; varying vec2 vU; void main(){ vec2 p = vec2(position.x, -position.y); vU = 0.5 + 0.5 * vec2(uTurn.x * p.x - uTurn.y * p.y, uTurn.y * p.x + uTurn.x * p.y); gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D uT; uniform vec2 uD; varying vec2 vU; void main(){ gl_FragColor = vec4(0.25 * (texture2D(uT, vU + uD).rgb + texture2D(uT, vU - uD).rgb + texture2D(uT, vU + vec2(uD.x, -uD.y)).rgb + texture2D(uT, vU + vec2(-uD.x, uD.y)).rgb), 1.0); }',
  })); quad.frustumCulled = false; scene.add(quad);
  const lost = () => { pbo = sync = done = null; room = 0; }; renderer.domElement.addEventListener('webglcontextrestored', lost);   // the graphics chip was reset: what belonged to it is gone
  let rt = null, pbo = null, bytes = null, room = 0, sync = null, done = null, stolen = null;

  /** Asks for `texture` at w x h. `cb` gets the bytes (RGBA, first line on top) from a later `poll`; they are only good until the next `take`.
   *  `turn` = [cos, sin] of a quarter turn: the picture is taken as somebody sees it whose head is turned that way. */
  function take(texture, w, h, cb, turn = [1, 0]) {
    if (sync) return false;
    if (!rt) rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: false }); else if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
    if (room !== w * h * 4) { room = w * h * 4; bytes = new Uint8Array(room); if (pbo) gl.deleteBuffer(pbo); pbo = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, room, gl.STREAM_READ); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); }
    const before = renderer.getRenderTarget(), auto = renderer.autoClear; u.uT.value = texture; u.uTurn.value.fromArray(turn); u.uD.value.set(0.25 / w, 0.25 / h); renderer.autoClear = false;
    renderer.setRenderTarget(rt); renderer.render(scene, cam);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    renderer.setRenderTarget(before); renderer.autoClear = auto; u.uT.value = null;
    sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); done = cb; return true;
  }
  /** The same for a part of the page's canvas (in real pixels, from below), in the frame in which it was drawn. */
  function canvas(x, y, W, H, w, h, cb) {
    if (sync) return false; W = Math.round(W); H = Math.round(H);
    if (stolen?.image.width !== W || stolen?.image.height !== H) { stolen?.dispose(); stolen = new THREE.FramebufferTexture(W, H); stolen.minFilter = stolen.magFilter = THREE.LinearFilter; }
    renderer.copyFramebufferToTexture(stolen, one.set(Math.round(x), Math.round(y))); return take(stolen, w, h, cb);
  }
  const one = new THREE.Vector2();
  function poll() {
    if (!sync) return; const s = gl.clientWaitSync(sync, 0, 0); if (s === gl.TIMEOUT_EXPIRED) return;
    gl.deleteSync(sync); sync = null; const cb = done; done = null; if (s === gl.WAIT_FAILED) return;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, bytes); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); cb(bytes, rt.width, rt.height);
  }
  return {
    take, canvas, poll, get busy() { return !!sync; }, forget() { done = () => {}; },
    dispose() { renderer.domElement.removeEventListener('webglcontextrestored', lost); if (sync) gl.deleteSync(sync); if (pbo) gl.deleteBuffer(pbo); sync = pbo = null; room = 0; rt?.dispose(); stolen?.dispose(); quad.geometry.dispose(); quad.material.dispose(); },
  };
}
