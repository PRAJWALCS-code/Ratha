// RATHA — application shell.
import './styles/app.css';
import './styles/pages.css';
import { isSmall, say } from './core/phone.js';   // first: it sets the page to the size of the phone
import QRCode from 'qrcode';
import { el, icon, esc, $, $$, fmt, isPhone } from './core/dom.js';
import { state, on, saveMe, prefs } from './core/state.js';
import { api, connect, hello, subscribe } from './core/net.js';
import { ROUTES, startRouter, go, currentRoute } from './core/router.js';
import { toast, modal } from './core/ui.js';
import { startFolding } from './core/fold.js';
import { openMore } from './core/more.js';
import { registerVoice, toggleVoice, voiceSupported, speak, voiceCommands, setTTS, ttsEnabled } from './core/voice.js';

// ---------- theme ----------
const setTheme = t => { document.documentElement.dataset.theme = t; prefs.set('theme', t); document.querySelector('meta[name=theme-color]').content = t === 'night' ? '#0E100A' : '#2B3319'; };
setTheme(prefs.get('theme', 'field'));

// ---------- /vr and /ar: straight into the headset ----------
// https://<laptop>:5443/vr on a phone opens the VR base in stereo and nothing else, /ar the real room with a vehicle standing in it;
// on a computer they show the QR code for it.
const quickVR = /^\/(vr|ar)\/?$/.exec(location.pathname)?.[1] || '';
if (quickVR) { const q = new URLSearchParams(location.search), more = ['vehicle', 'debug'].filter(k => q.get(k)).map(k => `&${k}=${encodeURIComponent(q.get(k))}`).join(''); document.documentElement.classList.add('quick-vr'); history.replaceState(null, '', `/${quickVR}#/${quickVR === 'ar' ? 'arvr' : 'vr'}?quick=1${more}`); }

// ---------- shell ----------
const navLink = r => `<a href="#/${r.path}" data-path="${r.path}" title="${r.title}">${icon(r.icon)}<span class="lbl">${r.rail || r.title}</span></a>`, listed = ROUTES.filter(r => r.rail), rest = ROUTES.filter(r => !r.rail && !r.hidden);
const app = $('#app');
app.innerHTML = `
<div class="shell">
  <aside class="rail">
    <a class="brand" href="#/"><div class="brand-mark">RATH<b>A</b></div><div class="brand-sub">AI-Assisted AR Framework<br>Predictive Maintenance · Fault Dx</div></a>
    <nav class="nav">${listed.map(navLink).join('')}<button data-cmd="rail" title="More tools">${icon('ellipsis')}<span class="lbl">More tools</span><span class="chev">${icon('chevron-down', 'sm')}</span></button><div class="nav-rest">${rest.map(navLink).join('')}</div></nav>
    <div class="rail-foot">
      <div class="row"><span class="led" data-led></span><span class="txt" data-conn>Connecting…</span></div>
      <div class="row"><span class="led" data-ai></span><span class="txt" data-aitxt>AI models…</span></div>
      <div class="row txt" data-devs>— devices</div>
    </div>
  </aside>
  <header class="topbar">
    <div class="top-brand">RATH<b>A</b></div>
    <div class="crumb"><span class="sec" data-sec>§01</span><h1 data-title>Command</h1><span class="tm" data-tm></span></div>
    <div class="top-right">
      <div class="clock"><b data-clock>--:--:--Z</b><br><span data-sim>SIM —</span></div>
      <button class="btn icon ghost" data-cmd="palette" title="Command palette (Ctrl+K)">${icon('search')}</button>
      <button class="btn icon ghost" data-cmd="voice" title="Voice commands (V)">${icon('mic')}</button>
      <button class="btn icon ghost" data-cmd="tts" title="Narration on/off">${icon('volume-2')}</button>
      <button class="btn icon ghost" data-cmd="copilot" title="Maintenance Copilot (/)">${icon('bot')}</button>
      <button class="btn icon ghost" data-cmd="phone" title="Open on phone">${icon('qr-code')}</button>
      <button class="btn icon ghost" data-cmd="theme" title="Field / Night-Ops theme">${icon('moon')}</button>
      <button class="btn sm ghost" data-cmd="me" title="Operator">${icon('user-round', 'sm')}<span data-me>—</span></button>
    </div>
  </header>
  <main class="main" id="main"></main>
  <nav class="mnav">
    ${['', 'fleet', 'ar', 'vr'].map(p => ROUTES.find(r => r.path === p)).map(r => `<a href="#/${r.path}" data-path="${r.path}">${icon(r.path ? r.icon : 'house')}${r.short}</a>`).join('')}
    <button data-cmd="more">${icon('ellipsis')}More</button>
  </nav>
</div>`;

const UNDER = { procedure: 'academy', sensor: 'vibration', arvr: 'ar' };   // pages without a button of their own -> the one that lights up
function setRail(open = prefs.get('rail', false) || rest.some(r => r.path === (UNDER[currentRoute()?.path] || currentRoute()?.path))) { $('.nav').classList.toggle('open', open); }
function showRoute(r) {
  const at = UNDER[r.path] || r.path;
  $('.topbar').classList.toggle('home', !r.path);
  $('[data-sec]').textContent = '§' + r.num;
  $('[data-title]').textContent = isSmall() ? r.short : r.title;
  $('[data-tm]').textContent = r.tm || '';
  document.title = `${r.title} · RATHA`;
  $$('[data-path]').forEach(a => a.classList.toggle('on', a.dataset.path === at));
  $('[data-cmd=more]').classList.toggle('on', !$('.mnav a.on'));
  setRail();
}
const openRouter = () => { startFolding($('#main')); startRouter($('#main'), showRoute); };
addEventListener('layoutchange', () => { if (currentRoute()) showRoute(currentRoute()); });
if (quickVR && !isPhone()) vrPoster(); else openRouter();

/** The laptop side of /vr and /ar: a full-page code to scan. */
async function vrPoster() {
  const info = await api.get('/api/info').catch(() => null), ar = quickVR === 'ar', url = info?.phoneUrl && `${info.phoneUrl}/${quickVR}`;
  const box = el(`<div class="vr-poster"><div class="vr-poster-mark">RATHA ${ar ? 'AR' : 'VR'}</div>
    ${url ? '<img data-q alt="QR code">' : ''}<div class="mono">${esc(url || 'No Wi-Fi address found. Connect the laptop to Wi-Fi and reload.')}</div>
    <p>Scan with the phone (same Wi-Fi). Accept the certificate warning once, ${ar ? 'take the front cover off the headset, ' : ''}tap the screen, put the phone in the headset.</p>
    <div class="row" style="gap:8px"><button class="btn sm" data-here>Open here instead</button><a class="btn sm" href="${ar ? '/vr' : '/ar'}">${ar ? 'Code for the VR base' : 'Code for AR in your room'}</a></div></div>`);
  document.body.appendChild(box);
  box.querySelector('[data-here]').onclick = () => { box.remove(); location.href = ar ? '/#/arvr' : '/#/vr'; };
  if (url) box.querySelector('[data-q]').src = await QRCode.toDataURL(url, { margin: 1, width: 640, color: { dark: '#1E2117', light: '#ffffff' } });
}

// ---------- clock / connection ----------
setInterval(() => { $('[data-clock]').textContent = fmt.zulu(new Date()); }, 1000);
on('fleet', f => { $('[data-sim]').textContent = `SIM +${f.simHours.toFixed(1)} h · ${f.speed}×`; });
on('connection', ok => { $('[data-led]').className = 'led ' + (ok ? 'on' : 'off'); $('[data-conn]').textContent = ok ? 'Server linked' : 'Reconnecting…'; });
on('presence', list => { $('[data-devs]').textContent = `${list.length} device${list.length === 1 ? '' : 's'} · ${list.filter(d => d.device === 'phone').length} phone`; });

api.get('/api/info').then(info => {
  state.info = info;
  $('[data-ai]').className = 'led ' + (info.model ? 'on' : 'warn');
  $('[data-aitxt]').textContent = info.model ? `AI online · acc ${fmt.pct(info.model.accuracy, 1)}` : 'Model not trained';
}).catch(() => {});

// ---------- alerts → toasts ----------
on('alert', a => {
  if (quickVR) return;   // nothing over the picture, no voice in the ear
  if (isSmall() && (a.level === 'info' || a.level === 'caution')) return;   // on a phone these wait in the alert list
  if (a.level === 'info') return toast({ title: `${a.name}`, body: esc(a.text), level: 'info', timeout: 4500 });
  toast({ title: `${a.level === 'critical' ? 'CRITICAL' : a.level === 'warning' ? 'WARNING' : 'CAUTION'} · ${a.name}`, body: esc(a.text), level: a.level, timeout: 8000, action: { label: say('Open twin', 'Open vehicle'), run: () => go('twin/' + a.vehicle) } });
  if (a.level !== 'caution') speak(`${a.level}. ${a.name}. ${a.text}`);
});
on('message', m => { toast({ title: `Instructor · ${m.from}`, body: esc(m.text), level: 'signal', timeout: 12000 }); speak(`Message from instructor. ${m.text}`); });
on('cast', m => {
  const p = m.payload || {};
  const label = p.proc ? 'Open procedure' : p.view === 'vr' ? 'Open in VR' : 'Open in AR';
  const target = p.view === 'vr' ? `vr?vehicle=${p.vehicle || ''}` : p.proc ? `procedure/${p.proc}${p.step != null ? '?step=' + p.step : ''}` : `ar?vehicle=${p.vehicle || ''}&comp=${p.comp || ''}`;
  if (currentRoute()?.path === 'arvr' || (p.auto && currentRoute()?.path === 'ar')) return;   // the AR pages follow casts themselves
  toast({ title: `Cast from ${m.fromName}`, body: esc(p.label || 'Content shared to this device'), level: 'signal', timeout: 15000, action: { label, run: () => go(target) } });
});

// ---------- a headset is on: the laptop says so ----------
if (!isPhone()) {
  subscribe('views'); let known = new Set(), note = null; addEventListener('hashchange', () => { if (currentRoute()?.path === 'live' || location.hash.startsWith('#/live')) { note?.(); note = null; } });
  on('views', list => {
    const mine = list.filter(v => v.id !== state.myId), fresh = mine.find(v => !known.has(v.id)); known = new Set(mine.map(v => v.id)); $('.nav [data-path=live]').classList.toggle('now', !!mine.length);
    if (fresh && !quickVR && currentRoute()?.path !== 'live') note = toast({ title: 'A headset is on', body: `${esc(fresh.name)} is ${fresh.kind === 'ar' ? 'in AR' : 'in the VR base'}.`, level: 'signal', timeout: 12000, action: { label: 'Watch live', run: () => go('live') } });
  });
}

// ---------- identity ----------
function identify(force = false) {
  if (state.me && !force) { $('[data-me]').textContent = state.me.name; return; }
  if (!force && isSmall()) { saveMe({ name: 'Trainee-' + Math.floor(10 + Math.random() * 89), role: 'trainee' }); return identify(); }   // no question at the door of a phone: "Your name" under More changes it
  const m = modal({
    title: isSmall() ? 'Your name' : 'Identify operator',
    body: `<p class="muted" style="margin-top:0">Your name tags training records, defect reports and device presence on the instructor console.</p>
      <div class="grid g2"><label class="field"><span>Name / callsign</span><input class="input" data-n value="${esc(state.me?.name || 'Trainee-' + Math.floor(10 + Math.random() * 89))}"></label>
      <label class="field"><span>Role</span><select class="input" data-r><option value="trainee">Trainee</option><option value="technician">Technician</option><option value="instructor">Instructor</option><option value="commander">Fleet commander</option></select></label></div>`,
    actions: [{ label: 'Continue', cls: 'primary', icon: 'check', run: s => { saveMe({ name: s.querySelector('[data-n]').value.trim() || 'Trainee', role: s.querySelector('[data-r]').value }); $('[data-me]').textContent = state.me.name; hello(); } }],
  });
  if (state.me?.role) m.root.querySelector('[data-r]').value = state.me.role;
}

// ---------- phone QR ----------
async function phoneModal() {
  const info = state.info || await api.get('/api/info');
  const url = info.phoneUrl;
  const body = el(`<div class="grid g2" style="align-items:center">
    <div style="background:#fff;padding:12px;border:1px solid var(--rule)"><img data-q style="width:100%;display:block" alt="QR code"></div>
    <div class="col" style="gap:8px">
      <div class="fig-cap">Scan on the same Wi-Fi</div>
      <div class="mono" style="font-size:15px;word-break:break-all"><b>${esc(url || 'No LAN address found')}</b></div>
      ${(info.lan || []).slice(1).map(a => `<div class="mono dim" style="font-size:11px">alt: https://${esc(a.address)}:${info.httpsPort} (${esc(a.name)})</div>`).join('')}
      <div class="callout note"><div class="ct">${icon('info', 'sm')}Note</div><p>The phone shows a certificate warning once (self-signed HTTPS is required for camera, motion sensors and WebXR). Tap <b>Advanced → Proceed</b>.</p></div>
      <div class="callout caution"><div class="ct">${icon('triangle-alert', 'sm')}Caution</div><p>If the phone can't connect: set this Wi-Fi to <b>Private</b> in the laptop's network settings, and allow <b>${info.backend?.startsWith('C#') ? '.NET Host (dotnet.exe)' : 'Node.js'}</b> through Windows Firewall. College Wi-Fi often blocks devices from each other; the phone's hotspot works.</p></div>
    </div></div>`);
  if (url) body.querySelector('[data-q]').src = await QRCode.toDataURL(url, { margin: 1, width: 360, color: { dark: '#1E2117', light: '#ffffff' } });
  modal({ title: 'Open RATHA on your phone', body, wide: true });
}

// ---------- command palette ----------
function palette() {
  const items = [
    ...ROUTES.filter(r => !r.hidden).map(r => ({ label: say(r.title, r.short), hint: say('§' + r.num, ''), icon: r.icon, run: () => go(r.path) })),
    ...(state.fleet?.vehicles || []).map(v => ({ label: `Twin · ${v.name}`, hint: v.status, icon: 'box', run: () => go('twin/' + v.id) })),
    { label: 'Phone sensor node', hint: 'xr', icon: 'smartphone', run: () => go('sensor') },
    { label: 'Printable AR markers', hint: 'xr', icon: 'qr-code', run: () => go('markers') },
    { label: 'Toggle Night-Ops theme', hint: 'ui', icon: 'moon', run: () => setTheme(document.documentElement.dataset.theme === 'night' ? 'field' : 'night') },
    { label: 'Ask the maintenance copilot', hint: '/', icon: 'bot', run: openCopilot },
    { label: 'Open on phone (QR)', hint: 'xr', icon: 'qr-code', run: phoneModal },
    { label: 'Change operator', hint: 'me', icon: 'user-round', run: () => identify(true) },
  ];
  const body = el(`<div><input placeholder="${say('Jump to module, vehicle or action…', 'Page, vehicle or action')}" data-q><ul data-l></ul></div>`);
  const m = modal({ title: say('Command palette', 'Search'), body });
  m.root.querySelector('.modal').classList.add('palette');
  const q = body.querySelector('[data-q]'), l = body.querySelector('[data-l]');
  let sel = 0, shown = [];
  const render = () => {
    const s = q.value.toLowerCase();
    shown = items.filter(i => i.label.toLowerCase().includes(s)).slice(0, 14);
    sel = Math.min(sel, shown.length - 1);
    l.innerHTML = shown.map((i, k) => `<li class="${k === sel ? 'on' : ''}" data-k="${k}">${icon(i.icon)}<span>${esc(i.label)}</span><span class="k">${esc(i.hint)}</span></li>`).join('');
  };
  q.oninput = () => { sel = 0; render(); };
  q.onkeydown = e => {
    if (e.key === 'ArrowDown') { sel = Math.min(shown.length - 1, sel + 1); render(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); render(); e.preventDefault(); }
    if (e.key === 'Enter' && shown[sel]) { m.close(); shown[sel].run(); }
  };
  l.onclick = e => { const li = e.target.closest('li'); if (li) { m.close(); shown[+li.dataset.k].run(); } };
  render(); setTimeout(() => q.focus(), 30);
}

// ---------- copilot ----------
let copilot = null;
async function openCopilot(question) {
  if (!copilot) copilot = await import('./features/copilot.js');
  copilot.open(typeof question === 'string' ? question : undefined);
}

// ---------- top-bar commands ----------
document.addEventListener('click', e => {
  const b = e.target.closest('[data-cmd]');
  if (!b) return;
  const c = b.dataset.cmd;
  if (c === 'theme') setTheme(document.documentElement.dataset.theme === 'night' ? 'field' : 'night');
  if (c === 'phone') phoneModal();
  if (c === 'more') openMore();
  if (c === 'rail') { const open = !$('.nav').classList.contains('open'); prefs.set('rail', open); setRail(open); }
  if (c === 'palette') palette();
  if (c === 'copilot') openCopilot();
  if (c === 'me') identify(true);
  if (c === 'tts') { setTTS(!ttsEnabled()); toast({ title: `Narration ${ttsEnabled() ? 'on' : 'off'}`, timeout: 1800 }); }
  if (c === 'voice') {
    if (!voiceSupported) return toast({ title: 'Voice unavailable', body: 'This browser has no speech recognition. Use Chrome on desktop or Android.', level: 'caution' });
    toggleVoice();
  }
});
on('voice', v => { const b = $('[data-cmd=voice]'); b.classList.toggle('on', v); b.innerHTML = icon(v ? 'mic' : 'mic'); });

document.addEventListener('keydown', e => {
  const typing = /input|textarea|select/i.test(document.activeElement?.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette(); }
  else if (!typing && e.key === '/') { e.preventDefault(); openCopilot(); }
  else if (!typing && e.key.toLowerCase() === 'v' && !e.ctrlKey && !e.metaKey) { if (voiceSupported) toggleVoice(); }
});

// ---------- global voice commands ----------
const NAV = { command: '', home: '', fleet: 'fleet', readiness: 'fleet', twin: 'twin', 'digital twin': 'twin', diagnos: 'diagnose', troubleshoot: 'diagnose', academy: 'academy', training: 'academy', challenge: 'challenge', drill: 'challenge', 'augmented': 'ar', ' ar': 'ar', 'a r': 'ar', 'virtual': 'vr', ' vr': 'vr', 'v r': 'vr', vibration: 'vibration', sensor: 'sensor', instructor: 'instructor', 'model lab': 'lab', models: 'lab', lab: 'lab', live: 'live', '3d': 'twin', vehicles: 'fleet', fault: 'diagnose', marker: 'markers' };
registerVoice([
  { re: /^(?:go to|open|show|navigate to)\s+(.+)$/, label: 'navigate', run: m => {
    const t = ' ' + m[1];
    const vehicle = (state.fleet?.vehicles || []).find(v => t.replace(/\s|-/g, '').includes(v.name.toLowerCase().replace(/-/g, '')) || t.includes(v.id.toLowerCase()));
    if (vehicle) return go('twin/' + vehicle.id);
    const k = Object.keys(NAV).find(k => t.includes(k));
    if (k != null) go(NAV[k]);
  } },
  { phrases: ['night mode', 'night ops', 'dark mode'], label: 'night ops', run: () => setTheme('night') },
  { phrases: ['field mode', 'day mode', 'light mode'], label: 'field theme', run: () => setTheme('field') },
  { re: /^(?:ask|question|copilot)\s+(.+)$/, label: 'ask copilot', run: m => openCopilot(m[1]) },
  { phrases: ['help', 'what can i say', 'commands'], label: 'help', run: () => modal({ title: 'Voice commands', body: `<ul style="margin:0;padding-left:18px">${voiceCommands().map(c => `<li class="mono" style="font-size:12.5px">${esc(c.label || (c.phrases || []).join(' / '))}</li>`).join('')}</ul><p class="dim">Examples: “open fleet”, “go to ATLAS 05”, “next step”, “explode”, “x-ray”, “ask how do I bleed the cooling system”.</p>` }) },
  { phrases: ['stop listening', 'stop voice'], label: 'stop listening', run: () => toggleVoice() },
]);

// ---------- boot ----------
if (!quickVR) identify();
connect();
if (isPhone() && !location.hash) go('');
setTimeout(() => $('#boot').classList.add('out'), 350);
setTimeout(() => $('#boot')?.remove(), 1000);
