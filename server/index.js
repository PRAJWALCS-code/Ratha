// RATHA server — HTTPS (LAN, for the phone) + HTTP (localhost), REST API, WebSocket hub.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import selfsigned from 'selfsigned';
import qrcodeTerminal from 'qrcode-terminal';
import { PdMEngine } from '../shared/pdm.js';
import { Fleet } from './fleet.js';
import { createStore } from './store.js';
import { ask, copilotAnswer, copilotEnabled } from './copilot.js';
import { compose, facts } from './ask.js';
import { Diagnoser, parseSymptoms } from '../shared/diagnosis.js';
import { SYMPTOM_BY_ID, TEST_BY_ID } from '../shared/knowledge.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(ROOT);   // resolve CSS/package imports from the project folder whatever the launch cwd
const PROD = process.argv.includes('--prod');
const HTTP_PORT = +process.env.PORT || 5173;
const HTTPS_PORT = +process.env.HTTPS_PORT || 5443;
const DATA = path.join(ROOT, 'data');
fs.mkdirSync(path.join(DATA, 'defects'), { recursive: true });

// ---------- network ----------
export function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (/vEthernet|WSL|VirtualBox|VMware|Hyper-V|Loopback|docker|vmnet|utun|tailscale/i.test(name)) continue;
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push({ name, address: a.address });
  }
  const rank = a => (a.address.startsWith('192.168.') ? 0 : a.address.startsWith('10.') ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b));
}
const LAN = lanAddresses();

async function certificate() {
  const file = path.join(DATA, 'cert.json');
  const ips = LAN.map(a => a.address);
  if (fs.existsSync(file)) {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (ips.every(ip => c.ips.includes(ip))) return c;
  }
  const attrs = [{ name: 'commonName', value: 'ratha.local' }, { name: 'organizationName', value: 'RATHA Training Lab' }];
  const altNames = [{ type: 2, value: 'localhost' }, { type: 7, ip: '127.0.0.1' }, ...ips.map(ip => ({ type: 7, ip }))];
  const pems = await selfsigned.generate(attrs, { days: 825, keySize: 2048, algorithm: 'sha256', extensions: [{ name: 'subjectAltName', altNames }] });
  const c = { key: pems.private, cert: pems.cert, ips };
  fs.writeFileSync(file, JSON.stringify(c));
  return c;
}

// ---------- model + fleet ----------
let engine = null;
const modelFile = path.join(ROOT, 'public/models/pdm.json');
try { engine = new PdMEngine(JSON.parse(fs.readFileSync(modelFile, 'utf8'))); }
catch (e) { console.warn('⚠  No trained model found — run `npm run train`. Fleet will run without AI assessment.'); }

const store = createStore(path.join(DATA, 'db.json'));
const clients = new Map();   // ws -> { id, role, name, device, page, ua }
let clientSeq = 1;

function send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function broadcast(msg, filter = () => true) {
  const s = JSON.stringify(msg);
  for (const [ws, c] of clients) if (ws.readyState === 1 && filter(c)) ws.send(s);
}

// Live view: what a headset shows, passed on to the screens that watch it. The headset only sends while somebody watches.
// A picture is one binary message; the lowest bit of its first byte says that it can be shown without the ones before it.
const TOO_SLOW = 400_000;   // bytes waiting for one screen: it skips to the next complete picture instead of falling behind
const views = () => [...clients.values()].filter(c => c.view).map(c => ({ ...c.view, id: c.id, name: c.name }));
const tellViews = () => broadcast({ type: 'views', list: views() }, c => c.subs.has('views'));
function tellWatched(id) { for (const [ws, c] of clients) if (c.id === id && c.view) { const by = [...clients.values()].filter(t => t.watch === id); send(ws, { type: 'watched', n: by.length, plain: by.some(t => t.plain) }); } }
function relay(from, data) {
  if (!from.view || data.length < 2 || data.length > 1 << 20) return; const whole = data[0] & 1;
  for (const [ws, c] of clients) {
    if (c.watch !== from.id || ws.readyState !== 1) continue;
    if (ws.bufferedAmount > TOO_SLOW) { c.skip = c.late = true; continue; }
    if (c.skip && !whole) { if (c.late) { c.late = false; tellWatched(from.id); } continue; }   // it can take pictures again: ask for a complete one
    c.skip = c.late = false; ws.send(data, { binary: true });
  }
}
function presence() {
  return [...clients.values()].map(c => ({ id: c.id, role: c.role, name: c.name, device: c.device, page: c.page, since: c.since }));
}

const fleet = new Fleet(engine, { onAlert: al => broadcast({ type: 'alert', alert: al }) });
let ticks = 0, tickMs = 0;
setInterval(() => {
  const t0 = performance.now(); fleet.tick(); const ms = performance.now() - t0; ticks++; if (ms > 0.5) tickMs = ms;   // the last tick that simulated sensors and ran the AI
  broadcast({ type: 'fleet', fleet: fleet.snapshot() }, c => c.subs.has('fleet'));
}, 1000);

// ---------- REST ----------
const app = express();
app.use(express.json({ limit: '12mb' }));
const calls = new Map();   // for the status page
app.use((req, res, next) => { res.on('finish', () => { const p = req.route?.path; if (p?.startsWith?.('/api') && p !== '/api/status') { const k = `${req.method} ${p}`; calls.set(k, (calls.get(k) || 0) + 1); } }); next(); });

app.get('/api/info', (req, res) => res.json({
  name: 'RATHA', version: '1.1.0', backend: 'Node.js ' + process.versions.node, lan: LAN, httpPort: HTTP_PORT, httpsPort: HTTPS_PORT,
  phoneUrl: LAN[0] ? `https://${LAN[0].address}:${HTTPS_PORT}` : null,
  model: engine ? engine.bundle.metrics : null, trainedAt: engine?.bundle.trainedAt, copilotLLM: copilotEnabled(),
}));
app.get('/api/fleet', (req, res) => res.json(fleet.snapshot()));
app.get('/api/alerts', (req, res) => res.json(fleet.alerts));
app.get('/api/vehicles/:id', (req, res) => {
  const d = fleet.detail(req.params.id, +req.query.n || 240);
  if (!d) return res.status(404).json({ error: 'unknown vehicle' });
  if (!req.query.truth) delete d.truth;
  res.json(d);
});
app.post('/api/vehicles/:id/inject', (req, res) => res.json({ ok: fleet.inject(req.params.id, req.body.fault, req.body) }));
app.post('/api/vehicles/:id/repair', (req, res) => {
  const ok = fleet.repair(req.params.id, req.body.fault);
  store.update('workorders', list => list.forEach(w => { if (w.vehicle === req.params.id && (!req.body.fault || w.fault === req.body.fault) && w.status !== 'done') { w.status = 'done'; w.closed = Date.now(); } }));
  res.json({ ok });
});
app.post('/api/vehicles/:id/whatif', (req, res) => {
  const w = fleet.imagine(req.params.id, req.body?.sensor, Math.max(-20, Math.min(20, +req.body?.shift || 0)));
  if (w) res.json(w); else res.status(404).json({ error: 'unknown vehicle or sensor' });
});
app.post('/api/sim', (req, res) => {
  if (req.body.speed != null) fleet.speed = Math.max(0, Math.min(32, +req.body.speed));
  if (req.body.randomFaults != null) fleet.randomFaults = !!req.body.randomFaults;
  broadcast({ type: 'fleet', fleet: fleet.snapshot() });
  res.json({ speed: fleet.speed, randomFaults: fleet.randomFaults });
});

// Bayesian diagnosis for the Unity app (the web app does it in the browser): complaint, answered questions, test results and the AI
app.post('/api/diagnose', (req, res) => {
  const { vehicle, complaint, evidence } = req.body || {}, dx = new Diagnoser({ ml: fleet.byId(vehicle)?.assessment?.probs || null }), symptoms = parseSymptoms(String(complaint || ''));
  for (const s of symptoms) dx.observe(s.id, s.present);
  for (const [id, value] of Object.entries(evidence || {})) if (SYMPTOM_BY_ID[id] || TEST_BY_ID[id]) dx.observe(id, value);   // explicit answers win over parsed text
  res.json({ ranked: dx.ranked(), tests: dx.rankTests(), question: dx.bestQuestion()?.symptom || null, symptoms });
});

// work orders
app.get('/api/workorders', (req, res) => res.json(store.get('workorders')));
app.post('/api/workorders', (req, res) => {
  const list = store.get('workorders');
  const wo = { id: `WO-${1040 + list.length + 1}`, created: Date.now(), status: 'open', ...req.body };
  store.update('workorders', l => l.unshift(wo));
  broadcast({ type: 'workorder', wo });
  res.json(wo);
});
app.patch('/api/workorders/:id', (req, res) => {
  let out = null;
  store.update('workorders', l => { const w = l.find(x => x.id === req.params.id); if (w) { Object.assign(w, req.body); out = w; } });
  if (out && req.body.status === 'done') fleet.repair(out.vehicle, out.fault);
  res.json(out);
});

// defect log (photos from the phone's inspection camera)
app.get('/api/defects', (req, res) => res.json(store.get('defects')));
app.use('/defects', express.static(path.join(DATA, 'defects')));
app.use('/vendor/mediapipe', express.static(path.join(ROOT, 'node_modules/@mediapipe/tasks-vision/wasm')));   // local WASM for finding hands
app.use('/models', express.static(path.join(ROOT, 'public/models')));
app.post('/api/defects', (req, res) => {
  const { image, ...meta } = req.body;
  const id = `DF-${Date.now().toString(36).toUpperCase()}`;
  let file = null;
  if (typeof image === 'string' && image.startsWith('data:image/')) {
    const b64 = image.split(',')[1];
    file = `${id}.jpg`;
    fs.writeFileSync(path.join(DATA, 'defects', file), Buffer.from(b64, 'base64'));
  }
  const rec = { id, ts: Date.now(), file: file ? `/defects/${file}` : null, ...meta };
  store.update('defects', l => l.unshift(rec));
  broadcast({ type: 'defect', defect: rec });
  res.json(rec);
});

// training results
app.get('/api/results', (req, res) => res.json(store.get('results')));
app.post('/api/results', (req, res) => {
  const rec = { id: Date.now(), ts: Date.now(), ...req.body };
  store.update('results', l => { l.unshift(rec); l.length = Math.min(l.length, 500); });
  broadcast({ type: 'result', result: rec });
  res.json(rec);
});

app.post('/api/copilot', async (req, res) => {
  try { res.json(await copilotAnswer(req.body)); }
  catch (e) { res.status(503).json({ error: String(e.message || e) }); }
});

// Unity app: always answers, from the live state of the vehicle
app.post('/api/ask', async (req, res) => {
  const q = req.body?.q, now = fleet.snapshot(), v = fleet.detail(req.body?.vehicle ?? now.vehicles[0].id, 1);
  if (typeof q !== 'string' || !q.trim()) return res.status(400).json({ error: 'missing question' });
  if (!v?.assessment) return res.status(404).json({ error: 'unknown vehicle' });
  if (copilotEnabled()) try { const r = await ask(facts(now, v), q); if (r.answer && !r.refused) return res.json({ ...r, source: 'claude' }); } catch (e) { console.log(`Copilot: Claude not available (${e.name}), answering offline.`); }
  res.json(compose(q, now, v));
});

app.get('/api/presence', (req, res) => res.json(presence()));

// the status page, the same one as in the C# backend
app.get('/backend', (req, res) => res.sendFile(path.join(ROOT, 'backend/status.html')));
app.get('/api/status', (req, res) => {
  const f = fleet.snapshot();
  res.json({
    language: 'Node.js / Express', source: [['server/', 'this server'], ['shared/', 'simulator, AI'], ['backend/', 'the same in C#']],
    runtime: 'Node.js ' + process.versions.node, os: `${os.type()} ${os.release()}`, server: 'Express', pid: process.pid, uptimeSeconds: Math.floor(process.uptime()),
    memoryMb: Math.round(process.memoryUsage().rss / 104857.6) / 10, threads: null, gcCollections: null, ticks, tickMs: Math.round(tickMs * 100) / 100,
    fleet: { simHours: f.simHours, speed: f.speed, readiness: f.readiness, vehicles: f.vehicles.length }, clients: presence(),
    requests: [...calls].sort((a, b) => b[1] - a[1]).map(([route, count]) => ({ route, count })),
    model: { trainedAt: engine?.bundle.trainedAt, metrics: engine?.bundle.metrics }, ports: { http: HTTP_PORT, https: HTTPS_PORT, phoneUrl: LAN[0] ? `https://${LAN[0].address}:${HTTPS_PORT}` : null },
  });
});

// messages from a phone that has no visible console (VR remote signals, what the AR view does)
const clientLog = [];
app.post('/api/client-log', (req, res) => {
  const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];
  clientLog.push(...lines.slice(0, 60).map(l => String(l).slice(0, 300))); clientLog.splice(0, clientLog.length - 400);
  res.json({ ok: true });
});
app.get('/api/client-log', (req, res) => res.json(clientLog));
app.use('/api', (req, res) => res.status(404).json({ error: 'unknown endpoint' }));

// ---------- front-end ----------
let vite = null;
if (!PROD) {
  const { createServer } = await import('vite');
  vite = await createServer({ root: ROOT, server: { middlewareMode: true, hmr: false }, appType: 'spa', logLevel: 'warn' });
  app.use(vite.middlewares);
} else {
  const dist = path.join(ROOT, 'dist');
  app.use(express.static(dist));
  app.use((req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// ---------- servers + websocket ----------
const cert = await certificate();
const httpServer = http.createServer(app);
const httpsServer = https.createServer({ key: cert.key, cert: cert.cert }, app);
const wss = new WebSocketServer({ noServer: true });

/** Browsers say which page opens a connection. Only our own pages may: another website could otherwise watch the live view of a headset. */
const sameHost = (origin, host) => { try { return new URL(origin).host === host; } catch { return false; } };
for (const srv of [httpServer, httpsServer]) {
  srv.on('upgrade', (req, socket, head) => {
    if (!req.url.startsWith('/ws')) return;
    if (req.headers.origin && !sameHost(req.headers.origin, req.headers.host)) return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
  });
}

wss.on('connection', (ws, req) => {
  const c = { id: `D${clientSeq++}`, role: 'console', name: 'Unknown', device: 'desktop', page: '', since: Date.now(), subs: new Set(['fleet']), ua: req.headers['user-agent'] || '' };
  clients.set(ws, c);
  send(ws, { type: 'welcome', id: c.id, fleet: fleet.snapshot(), alerts: fleet.alerts.slice(0, 20) });
  broadcast({ type: 'presence', list: presence() });

  ws.on('message', (raw, binary) => {
    if (binary) return relay(c, raw);
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    switch (m.type) {
      case 'hello':
        Object.assign(c, { role: m.role || c.role, name: (m.name || c.name).slice(0, 40), device: m.device || c.device });
        broadcast({ type: 'presence', list: presence() }); if (c.view) tellViews();
        break;
      case 'page':
        c.page = m.page; broadcast({ type: 'presence', list: presence() }); break;
      case 'sub': m.on ? c.subs.add(m.topic) : c.subs.delete(m.topic); if (m.on && m.topic === 'views') send(ws, { type: 'views', list: views() }); break;
      case 'view':        // headset: I can be watched (`view` describes the picture), or not any more
        c.view = m.view && typeof m.view === 'object' ? { kind: String(m.view.kind || ''), title: String(m.view.title || '').slice(0, 60) } : null; tellViews(); tellWatched(c.id); break;
      case 'watch': {     // screen: show me this headset, or none; the headset answers with a complete picture. plain: I cannot show video, only single pictures
        const old = c.watch; c.watch = m.id ? String(m.id) : null; c.plain = !!m.plain; c.skip = true; if (old && old !== c.watch) tellWatched(old); if (c.watch) tellWatched(c.watch); break;
      }
      case 'cast':        // laptop → phone(s): open vehicle / procedure / step in AR
        broadcast({ type: 'cast', from: c.id, fromName: c.name, payload: m.payload }, t => (m.to ? t.id === m.to : t.device === 'phone' || t.role === 'ar'));
        break;
      case 'message':     // instructor broadcast
        broadcast({ type: 'message', from: c.name, text: String(m.text || '').slice(0, 280), level: m.level || 'info' });
        break;
      case 'motion':      // phone accelerometer batch → vibration lab subscribers
        broadcast({ type: 'motion', from: c.id, name: c.name, rate: m.rate, samples: m.samples, t: m.t }, t => t.subs.has('motion'));
        break;
      case 'progress':    // live trainee progress → instructor
        broadcast({ type: 'progress', from: c.id, name: c.name, ...m.data }, t => t.subs.has('progress'));
        break;
    }
  });
  ws.on('close', () => { clients.delete(ws); broadcast({ type: 'presence', list: presence() }); if (c.view) tellViews(); if (c.watch) tellWatched(c.watch); });
});

// no address given: IPv4 and IPv6, because Windows can look up `localhost` as ::1
httpServer.listen(HTTP_PORT);
httpsServer.listen(HTTPS_PORT, () => {
  const phone = LAN[0] ? `https://${LAN[0].address}:${HTTPS_PORT}` : null;
  console.log('\n  ██████   █████  ████████ ██   ██  █████ ');
  console.log('  RATHA · AI-Assisted AR Maintenance Framework ' + (PROD ? '(production)' : '(dev)'));
  console.log(`\n  Laptop  →  http://localhost:${HTTP_PORT}`);
  if (phone) {
    console.log(`  Phone   →  ${phone}   (same Wi-Fi; accept the certificate warning once)`);
    LAN.slice(1).forEach(a => console.log(`             https://${a.address}:${HTTPS_PORT}   (${a.name})`));
    console.log('\n  Scan with your phone:');
    qrcodeTerminal.generate(phone, { small: true });
  }
  console.log(`  Model: ${engine ? 'loaded (' + engine.bundle.trainedAt + ')' : 'NOT TRAINED — run npm run train'}`);
});
