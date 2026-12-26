// RATHA self-test — `npm test`
// Exercises the shipped model bundle and the diagnosis engine end-to-end on freshly
// simulated data (different seeds from training). No server, no browser needed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PdMEngine } from '../shared/pdm.js';
import { FAULTS, SIM } from '../shared/catalog.js';
import { makeRng, sampleCondition, readSensors } from '../shared/sim.js';
import { Diagnoser, DX_FAULTS, oracle, optimalPath, parseSymptoms } from '../shared/diagnosis.js';
import { createCalm, createFingers, measure } from '../src/xr/fingers.js';
import { handModel, handResult } from './hand-model.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0, passed = 0;
const check = (name, ok, detail = '') => {
  (ok ? passed++ : failed++);
  console.log(`${ok ? '  PASS' : '  FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

// ---------- 1. model bundle ----------
console.log('\n[1] Predictive-maintenance model bundle');
const bundlePath = path.join(ROOT, 'public/models/pdm.json');
check('bundle exists (run `npm run train` if not)', fs.existsSync(bundlePath));
if (!fs.existsSync(bundlePath)) process.exit(1);
const engine = new PdMEngine(JSON.parse(fs.readFileSync(bundlePath, 'utf8')));

function window(fault, d, seed) {
  const rng = makeRng(seed);
  const win = [];
  for (let i = 0; i < SIM.WINDOW; i++) {
    const cond = sampleCondition(rng, 'patrol', 'temperate', i * SIM.DT_HOURS);
    win.push(readSensors(cond, fault === 'NOM' ? {} : { [fault]: d }, rng));
  }
  return win;
}

// classification on unseen seeds, clearly-developed faults (d = 0.55)
let right = 0, total = 0;
const per = {};
for (const f of FAULTS) {
  per[f.id] = 0;
  for (let k = 0; k < 6; k++) {
    const a = engine.assess(window(f.id, 0.55, 90_000 + k * 31 + f.id.length));
    total++; if (a.top === f.id) { right++; per[f.id]++; }
  }
}
const acc = right / total;
check('classifier accuracy on unseen units ≥ 85%', acc >= 0.85, `${(acc * 100).toFixed(1)}% (${right}/${total})`);
const weak = Object.entries(per).filter(([, n]) => n < 4).map(([k]) => k);
check('every fault class recognised in ≥ 4/6 cases', weak.length === 0, weak.length ? 'weak: ' + weak.join(', ') : '');

// anomaly detector: healthy quiet, severe fault loud
const healthy = [0, 1, 2, 3, 4, 5].map(k => engine.assess(window('NOM', 0, 70_000 + k)));
const alarms = healthy.filter(a => a.anomaly.alarm).length;
check('anomaly detector quiet on healthy units', alarms <= 1, `${alarms}/6 false alarms`);
const sick = engine.assess(window('COOL', 0.8, 71_000));
check('anomaly detector fires on severe coolant fault', sick.anomaly.alarm, `score ${sick.anomaly.score.toFixed(1)}`);
check('severe fault gets an RUL estimate with a 90% band', !!sick.rul && sick.rul.lo <= sick.rul.mean && sick.rul.mean <= sick.rul.hi,
  sick.rul ? `${Math.round(sick.rul.mean)} h [${Math.round(sick.rul.lo)}–${Math.round(sick.rul.hi)}]` : 'none');
check('health index ordered: healthy > severe', healthy[0].hi > sick.hi, `${healthy[0].hi.toFixed(2)} vs ${sick.hi.toFixed(2)}`);

// ---------- 2. Bayesian diagnosis ----------
console.log('\n[2] Bayesian fault diagnosis (A5)');
let solved = 0, steps = 0;
const rng = makeRng(4242);
for (const truth of DX_FAULTS.filter(f => f !== 'NOM')) {
  for (let trial = 0; trial < 5; trial++) {
    const dx = new Diagnoser();
    let n = 0;
    while (dx.confidence().top.p < 0.9 && n < 10) {
      const next = dx.rankTests()[0];
      if (!next) break;
      dx.observe(next.test.id, oracle(next.test.id, truth, () => rng()));
      n++;
    }
    steps += n;
    if (dx.ranked()[0].id === truth) solved++;
  }
}
const runs = (DX_FAULTS.length - 1) * 5;
check('information-gain troubleshooting finds the true fault ≥ 80%', solved / runs >= 0.8, `${solved}/${runs}, avg ${(steps / runs).toFixed(1)} tests`);
const opt = optimalPath('AIRF');
check('optimal path for air-filter fault ends on AIRF', opt.final.id === 'AIRF', `${opt.path.length} tests, ${opt.minutes} min`);

// ---------- 3. complaint NLP ----------
console.log('\n[3] Crew-complaint symptom extraction');
const cases = [
  ['Losing power on hills, black smoke, no overheating', ['+power_loss', '+black_smoke', '-overheat']],
  ['engine knocking; white smoke at start-up', ['+knock', '+white_smoke']],
];
for (const [text, want] of cases) {
  const got = parseSymptoms(text).map(s => (s.present ? '+' : '-') + s.id);
  const ok = want.every(w => got.includes(w));
  check(`"${text}"`, ok, got.join(' '));
}

// ---------- 4. thumb and index finger ----------
console.log('\n[4] Finger pinch in AR (made-up hands, no camera)');
{
  const W = 320, H = 180, focal = 230, rnd = makeRng(7), noise = () => (typeof rnd === 'function' ? rnd() : rnd.next());
  /** Plays a list of gaps in metres (null: no hand), ten results a second; returns what happened when. */
  const play = (gaps, hand = {}, cam = {}, F = createFingers()) => {
    const log = []; let was = F.down; gaps.forEach((g, i) => { const t = i * 100; F.wait(t); F.see(t, g === null ? null : measure(handResult(handModel({ gap: g, ...hand }), { noise: 1, rnd: noise, ...cam }), W, H, focal)); if (F.down !== was) { log.push([F.down ? 'close' : F.lost ? 'lost' : 'open', i]); was = F.down; } }); return { log, F, text: log.map(l => l.join('@')).join(' ') || 'nothing' };
  };
  const open = Array(5).fill(0.07), shut = Array(12).fill(0.012), once = r => r.log.length === 2 && r.log[0][0] === 'close' && r.log[1][0] === 'open';
  const m = measure(handResult(handModel({ gap: 0.05 }), { away: 0.4 }), W, H, focal); check('distance of the hand from its size', Math.abs(m.away - 0.4) < 0.03, `${m.away.toFixed(2)} m for 0.40 m`);
  let r = play([...open, ...shut, ...open]); check('one pinch is seen as exactly one', once(r), r.text); check('it closes and opens within three results', once(r) && r.log[0][1] <= 7 && r.log[1][1] <= 19, r.text);
  const worst = [[0.25, 0.8], [0.4, 1], [0.6, 1.15]].filter(([away, size]) => !once(play([...open.map(g => g * size), ...shut.map(g => g * size), ...open.map(g => g * size)], { size }, { away }))); check('the same for near and far, small and large hands', !worst.length, worst.join(' / '));
  const turned = [-0.9, -0.5, 0.5, 0.9].filter(turn => !once(play([...open, ...shut, ...open], { turn }))); check('the same for a hand turned up to 50 degrees', !turned.length, turned.join(' / '));
  r = play([...open, ...Array.from({ length: 40 }, (_, i) => 0.014 + 0.012 * (i % 2)), ...open]); check('trembling fingers do not let go', once(r), r.text);
  r = play(Array(30).fill(0.02), { fist: true }); check('a fist is no pinch', !r.log.length, r.text); r = play(Array(20).fill(0.012)); check('a hand that comes into view closed takes nothing', !r.log.length, r.text);
  r = play(Array(30).fill(0.045)); check('a relaxed hand is no pinch', !r.log.length, r.text);
  r = play([...open, ...shut, null, null, ...shut]); check('two missed pictures do not let go', r.log.length === 1, r.text); r = play([...open, ...shut, ...Array(8).fill(null)]); check('a hand that leaves the picture is reported as lost', r.log.length === 2 && r.log[1][0] === 'lost', r.text);
  const calm = createCalm(), still = []; for (let i = 0; i < 60; i++) still.push(calm.next(i * 80, [0.1 + (noise() - 0.5) * 0.02])[0]); const spread = Math.max(...still.slice(20)) - Math.min(...still.slice(20)); check('smoothing calms a resting hand', spread < 0.012, `${(spread * 1000).toFixed(1)} of 20 left`);
  const quick = createCalm(); let v = 0; for (let i = 0; i < 12; i++) v = quick.next(i * 80, [Math.min(0.5, Math.max(0, i - 3) * 0.1)])[0]; check('smoothing keeps up with a quick hand', v > 0.45, `${v.toFixed(2)} of 0.50 after 0.3 s`);
}

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
