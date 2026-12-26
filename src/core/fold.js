// Fewer things at once on a phone: every panel with a heading folds (tap the heading), and what was open or closed is remembered per page.
// On a laptop nothing folds and nothing changes. A page marks the panels that matter first with data-open; without a mark the first one is open (data-open="no" keeps that one closed too).
import { prefs } from './state.js';
import { isSmall } from './phone.js';

const canFold = p => p.querySelector(':scope > .plate-h h3') && !p.querySelector(':scope > .viewport');
const nameOf = p => location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] + ':' + (p.dataset.fold || p.querySelector(':scope > .plate-h h3').textContent.split('·')[0].replace(/[\d%.]+/g, '').trim());
const saved = prefs.get('folds', {});

function apply(root) {
  const small = isSmall(), plates = [...root.querySelectorAll('.page:not(.full) .plate')].filter(canFold), marked = plates.some(p => 'open' in p.dataset);
  plates.forEach((p, i) => {
    const h = p.querySelector(':scope > .plate-h');
    if (!small) { if (p.classList.contains('folds')) { p.classList.remove('folds', 'folded'); h.removeAttribute('role'); } return; }
    if (!p.classList.contains('folds')) { p.classList.add('folds'); p.classList.toggle('folded', !(saved[nameOf(p)] ?? (marked ? p.dataset.open === '' : i === 0))); }
    const open = String(!p.classList.contains('folded'));
    if (h.getAttribute('aria-expanded') !== open) { h.setAttribute('role', 'button'); h.tabIndex = 0; h.setAttribute('aria-expanded', open); }
  });
}
const set = (p, open) => { p.classList.toggle('folded', !open); saved[nameOf(p)] = open; prefs.set('folds', saved); p.querySelector(':scope > .plate-h').setAttribute('aria-expanded', open); };

/** Opens the panel that holds this element, e.g. when a tap on the 3D model fills it. */
export const unfold = x => { const p = x?.closest('.plate'); if (p && isSmall() && canFold(p)) set(p, true); };

export function startFolding(root) {
  let due = 0; const later = () => { due ||= requestAnimationFrame(() => { due = 0; apply(root); }); };
  new MutationObserver(later).observe(root, { childList: true, subtree: true });   // pages draw themselves again now and then
  addEventListener('layoutchange', later);
  const tap = e => {
    const h = e.target.closest?.('.plate.folds > .plate-h');
    if (!h || e.target.closest('button, a, input, select, .seg') || (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ')) return;
    if (e.type === 'keydown') e.preventDefault();
    set(h.parentElement, h.parentElement.classList.contains('folded'));
  };
  root.addEventListener('click', tap); root.addEventListener('keydown', tap);
}

/** Things that are not needed at first: behind a heading on a phone, in the open on a laptop. */
export const more = (title, html, style = '') => (isSmall() ? `<details class="more" style="${style}"><summary>${title}</summary><div class="more-b">${html}</div></details>` : html);
