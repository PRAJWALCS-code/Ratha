// Finds one hand in small camera pictures (MediaPipe Hand Landmarker, on this device; no picture leaves it, and its usage reports are off).
// It runs beside the page, because one picture can take longer than one frame of the headset.
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { handModel, noReports } from '../features/hand-model.js';

let finder = null, lastT = 0;

const flat = list => { const f = new Float32Array(63); list.forEach((p, i) => { f[3 * i] = p.x; f[3 * i + 1] = p.y; f[3 * i + 2] = p.z; }); return f; };
function find(px, w, h, t) { lastT = Math.max(lastT + 1, Math.round(t)); return finder.detectForVideo(new ImageData(new Uint8ClampedArray(px), w, h), lastT); }

onmessage = async ({ data: m }) => {
  if (m.start) {
    try {
      noReports();
      const [files, bytes] = await Promise.all([FilesetResolver.forVisionTasks('/vendor/mediapipe', true), handModel()]);
      finder = await HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetBuffer: bytes, delegate: m.gpu ? 'GPU' : 'CPU' }, runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: 0.45, minHandPresenceConfidence: 0.4, minTrackingConfidence: 0.4 /* it is less sure when fingers touch */ });
      find(new Uint8ClampedArray(64 * 64 * 4), 64, 64, 1);   // the first one is slow
      postMessage({ ready: true });
    } catch (e) { postMessage({ failed: String(e?.message || e) }); } return;
  }
  const t0 = performance.now(); let hand = null, error = '';
  try { const r = find(m.px, m.w, m.h, m.t); if (r.landmarks[0]) hand = { at: flat(r.landmarks[0]), size: flat(r.worldLandmarks[0]), side: r.handedness?.[0]?.[0]?.categoryName || '' }; } catch (e) { error = String(e?.message || e); }
  postMessage({ hand, error, ms: performance.now() - t0, px: m.px }, [m.px]);
};
