/** Keeps the screen on until the returned function is called. The browser lets go whenever the page is hidden (a call, another app), so it is asked again on return. */
export function keepAwake() {
  let lock = null, on = true;
  const ask = async () => {
    if (!on || document.visibilityState !== 'visible') return;
    try { const l = await navigator.wakeLock.request('screen'); if (on) lock = l; else l.release(); } catch { /* optional: the phone's own screen timeout applies */ }
  };
  ask(); document.addEventListener('visibilitychange', ask);
  return () => { on = false; document.removeEventListener('visibilitychange', ask); lock?.release().catch(() => {}); lock = null; };
}
