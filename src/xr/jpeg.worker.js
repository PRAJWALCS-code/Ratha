// Packs one picture as JPEG, away from the page: on a phone the page itself may let that wait for seconds.
let c = null;
onmessage = async ({ data: { px, w, h } }) => {
  try {
    if (c?.width !== w || c?.height !== h) c = new OffscreenCanvas(w, h);
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px), w, h), 0, 0);
    const b = await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.62 })).arrayBuffer(); postMessage({ jpeg: b, w, h }, [b]);
  } catch (e) { postMessage({ error: e.message }); }
};
