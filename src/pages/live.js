// §12 Live View: the laptop shows what the person in the headset sees, in VR and in AR, so the others can look on.
import QRCode from 'qrcode';
import { icon, esc, $ } from '../core/dom.js';
import { state, on } from '../core/state.js';
import { api, subscribe } from '../core/net.js';
import { isSmall } from '../core/phone.js';
import { createScreen } from '../core/screen.js';

export const WHERE = { vr: 'in the VR base', ar: 'in AR' };

export async function mount(page) {
  page.innerHTML = `<div class="xr live" data-root>
    <canvas data-c width="16" height="16"></canvas>
    <div class="live-bar"><span class="live-dot" data-dot>Live</span><span class="live-who" data-who></span><div class="seg" data-pick></div><span class="sp"></span><button class="btn sm" data-full>${icon('maximize', 'sm')}Full screen</button></div>
    <div class="live-wait" data-wait></div></div>`;
  const root = $('[data-root]', page), wait = $('[data-wait]', page), screen_ = createScreen($('[data-c]', page)); let said = '', ended = false, lock = null;
  let codes = '';   // the two codes that open AR and VR on the phone in the headset
  (async () => {
    const url = (state.info || await api.get('/api/info').catch(() => null))?.phoneUrl; if (!url || isSmall()) return;
    codes = `<div class="live-codes">${(await Promise.all([['ar', 'AR in your room'], ['vr', 'VR base']].map(async ([p, name]) => `<figure><img src="${await QRCode.toDataURL(`${url}/${p}`, { margin: 1, width: 300, color: { dark: '#1E2117', light: '#ffffff' } })}" alt="Code for ${name}"><figcaption>${name}<small>${esc(`${url}/${p}`)}</small></figcaption></figure>`))).join('')}</div>`; said = '-'; show();
  })();
  const others = () => (state.views || []).filter(v => v.id !== state.myId);

  let known = new Set(), name = '', since = 0;
  /** A phone that lost its Wi-Fi comes back as a new one, while the server may still list the old one for a while. */
  const returned = list => (screen_.id && screen_.age > 1500 && performance.now() - since > 2500 ? list.filter(v => !known.has(v.id) && v.name === name).at(-1) : null);
  function pick(chosen) {
    const list = others(), was = screen_.id, now = list.find(v => v.id === chosen) || returned(list) || list.find(v => v.id === was) || list.at(-1) || null;   // the newest, unless one is being watched
    if (now?.id !== was || !since) { known = new Set(list.map(v => v.id)); since = performance.now(); } name = now?.name;
    if (was && !now) ended = true; if (now) ended = false; screen_.watch(now?.id || null);
    $('[data-who]', page).textContent = now ? `${now.name} · ${WHERE[now.kind] || ''}${now.title ? ' · ' + now.title : ''}` : '';
    $('[data-pick]', page).innerHTML = list.length > 1 ? list.map(v => `<button data-v="${esc(v.id)}" class="${v.id === now?.id ? 'on' : ''}">${esc(v.name)}</button>`).join('') : ''; show();
  }
  function show() {
    const on_ = !!screen_.id, fresh = screen_.age < 4000; root.classList.toggle('is-live', on_ && fresh); root.classList.toggle('has-picture', on_ && screen_.age < Infinity);
    const text = !state.connected ? 'off' : !on_ ? (ended ? 'ended' : 'none') : fresh ? '' : screen_.age < Infinity ? 'late' : 'first'; if (text === said) return; said = text;
    wait.innerHTML = { '': '', off: '<p>No connection to the server…</p>', first: '<p>The picture is coming…</p>', late: '<p>Waiting for the next picture…</p>' }[text] ?? `${icon('glasses')}<h2>${text === 'ended' ? 'The headset is off' : 'No headset is on'}</h2><p>${codes ? 'Scan a code with the phone, then put it in the headset.' : 'Start AR or VR on the phone.'} What the person sees shows up here by itself.</p>${codes}`;
  }
  page.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) pick(b.dataset.v); if (e.target.closest('[data-full]')) full(); });
  const full = () => (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen()).catch(() => {});
  const onKey = e => { if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && !/input|textarea|select/i.test(e.target?.tagName || '')) full(); }; addEventListener('keydown', onKey);
  const awake = async () => { try { if (document.visibilityState === 'visible') lock = await navigator.wakeLock.request('screen'); } catch { /* optional */ } }; awake(); document.addEventListener('visibilitychange', awake);

  subscribe('views'); const offs = [on('views', () => pick()), on('connection', ok => { if (ok) screen_.again(); show(); })], tick = setInterval(() => { if (returned(others())) pick(); else if (screen_.id && screen_.age > 5000) screen_.ask(); show(); }, 500); pick();
  if (new URLSearchParams(location.hash.split('?')[1]).get('debug')) window.rathaLive = { screen: screen_, state };
  return () => { clearInterval(tick); offs.forEach(f => f()); removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', awake); lock?.release?.().catch(() => {}); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); screen_.dispose(); };
}
