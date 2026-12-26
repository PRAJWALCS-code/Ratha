// "More" in the phone's bottom bar: every page that has no button of its own there, and the tools the laptop has in its top bar.
import { el, icon, esc } from './dom.js';
import { state } from './state.js';
import { ROUTES, currentRoute } from './router.js';
import { ttsEnabled } from './voice.js';

const GROUPS = [['Vehicles', ['twin', 'diagnose']], ['Training', ['academy', 'challenge']], ['Sensors and markers', ['vibration', 'sensor', 'markers']], ['For the instructor', ['live', 'instructor', 'lab']]];
let open = null;
export const closeMore = () => { open?.remove(); open = null; };

export function openMore() {
  if (open) return closeMore();
  const night = () => document.documentElement.dataset.theme === 'night', here = currentRoute()?.path;
  const tools = () => [['palette', 'search', 'Search'], ['copilot', 'bot', 'Ask the assistant'], ['voice', 'mic', 'Voice commands'], ['tts', ttsEnabled() ? 'volume-2' : 'volume-x', 'Read aloud', ttsEnabled() ? 'on' : 'off'], ['theme', night() ? 'sun' : 'moon', 'Night theme', night() ? 'on' : 'off'], ['me', 'user-round', 'Your name', state.me?.name], ['phone', 'qr-code', 'Open on another phone']]
    .map(([cmd, ic, name, value]) => `<button data-cmd="${cmd}">${icon(ic)}<span>${name}</span>${value ? `<small>${esc(value)}</small>` : ''}</button>`).join('');
  const acc = state.info?.model?.accuracy;
  open = document.body.appendChild(el(`<div class="scrim low"><div class="sheet" role="dialog" aria-label="More">
    ${GROUPS.map(([name, paths], i) => `<div class="sheet-top"><h4>${name}</h4>${i ? '' : `<button class="btn icon sm ghost" data-x aria-label="Close">${icon('x', 'sm')}</button>`}</div><div class="sheet-list">${paths.map(p => { const r = ROUTES.find(x => x.path === p); return `<a href="#/${p}" class="${p === here ? 'on' : ''}">${icon(r.icon)}<span>${r.short}</span></a>`; }).join('')}</div>`).join('')}
    <h4>Tools</h4><div class="sheet-list" data-tools>${tools()}</div>
    <div class="sheet-foot"><span class="led ${state.connected ? 'on' : 'off'}"></span>${state.connected ? 'Connected to the laptop' : 'No connection to the laptop'}${acc ? ` · fault prediction ${(acc * 100).toFixed(0)}% right in tests` : ''}</div></div></div>`));
  open.addEventListener('click', e => {
    const cmd = e.target.closest('[data-cmd]')?.dataset.cmd;
    if (cmd === 'tts' || cmd === 'theme') setTimeout(() => { if (open) open.querySelector('[data-tools]').innerHTML = tools(); });   // switches: stay here and show the new state
    else if (cmd || e.target === open || e.target.closest('a, [data-x]')) setTimeout(closeMore);   // after main.js has seen the tap
  });
}
addEventListener('hashchange', closeMore);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMore(); });
