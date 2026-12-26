// The phone layout, also when Chrome's "Desktop site" is on: the page then counts as 980 px wide on a screen of about 412, so everything would be
// drawn at less than half its size and laid out as on a laptop. This brings it back to real phone size.
import { isPhone } from './dom.js';

const root = document.documentElement;
let k = 1, small = null; const medias = new Map();   // every width or height rule of the style sheets -> its own text
/** How much larger the page is drawn to undo "Desktop site"; 1 when there is nothing to undo. Screen positions (clientX, getBoundingClientRect) are in the undrawn pixels, sizes (clientWidth) in the drawn ones. */
export const pageZoom = () => k;
/** Size of the window in the pixels the layout works with. (innerWidth itself grows when something sticks out sideways, so only its shape is used.) */
export const pageSize = () => { const w = root.clientWidth / k; return { w, h: (w * innerHeight) / innerWidth }; };
/** The phone layout is on: a phone, however it is held, or a narrow window. */
export const isSmall = () => !!small;
/** The army's short forms on a laptop, plain words on a phone. */
export const say = (laptop, phone) => (small ? phone : laptop);
export const statusName = s => say(s, { FMC: 'Ready', PMC: 'Limited', NMC: 'Out of service' }[s] || s);
/** Turning and moving a 3D view follow the finger again (they compare a finger in screen pixels with a height in drawn ones). */
export const fitControls = c => { const speed = { get: () => 1 / k }; Object.defineProperties(c, { rotateSpeed: speed, panSpeed: speed }); };

function rules() {
  for (const s of document.styleSheets) { let list; try { list = s.cssRules; } catch { continue; } for (const r of list) if (r instanceof CSSMediaRule && !medias.has(r) && /(min|max)-(width|height)/.test(r.media.mediaText)) medias.set(r, r.media.mediaText); }
  const { w, h } = pageSize();
  medias.forEach((text, r) => {
    const now = k === 1 ? text : text.replace(/\((min|max)-(width|height):\s*([\d.]+)px\)/g, (_, m, side, px) => { const v = side === 'width' ? w : h; return (m === 'max' ? v <= +px : v >= +px) ? '(min-width: 0px)' : '(max-width: 0px)'; });
    if (r.media.mediaText !== now) r.media.mediaText = now;
  });
}
const draw = v => { k = v; root.style.zoom = k === 1 ? '' : k; root.style.setProperty('--k', k); };

export function fitPage() {
  const phone = isPhone(), lies = screen.orientation?.type, wide = lies ? lies.startsWith('landscape') : innerWidth > innerHeight, side = wide ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height), full = root.clientWidth;
  draw(phone && side && full > side * 1.15 ? full / side : 1); rules();
  const was = small; small = phone || full <= 760; root.classList.toggle('phone', small);
  if (was != null && was !== small) dispatchEvent(new Event('layoutchange'));
}
fitPage(); screen.orientation?.addEventListener?.('change', fitPage); ['resize', 'orientationchange', 'load', 'afterprint'].forEach(e => addEventListener(e, fitPage));
addEventListener('beforeprint', () => { draw(1); rules(); });   // printed markers must come out at their real size
