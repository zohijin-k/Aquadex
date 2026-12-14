// Minimal animated GIF89a encoder: shared 256-colour palette from the most frequent 5-bit colours.
export function encodeGIF(frames, width, height, delayCs) {
  const key = (r, g, b) => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
  const counts = new Map();
  for (const f of frames) for (let i = 0; i < f.length; i += 4) { const k = key(f[i], f[i + 1], f[i + 2]); counts.set(k, (counts.get(k) ?? 0) + 1); }
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 256).map(([k]) => k);
  const palette = top.map(k => [((k >> 10) & 31) * 8 + 4, ((k >> 5) & 31) * 8 + 4, (k & 31) * 8 + 4]);
  while (palette.length < 256) palette.push([0, 0, 0]);
  const cache = new Map();
  const index = k => {
    if (cache.has(k)) return cache.get(k);
    const r = ((k >> 10) & 31) * 8 + 4, g = ((k >> 5) & 31) * 8 + 4, b = (k & 31) * 8 + 4;
    let best = 0, bestD = Infinity;
    for (let i = 0; i < palette.length; i++) { const [pr, pg, pb] = palette[i]; const d = (pr - r) ** 2 * 2 + (pg - g) ** 2 * 4 + (pb - b) ** 2 * 3; if (d < bestD) { bestD = d; best = i; } }
    cache.set(k, best); return best;
  };
  const out = [];
  const bytes = (...b) => out.push(...b);
  const word = v => bytes(v & 255, v >> 8);
  for (const c of 'GIF89a') bytes(c.charCodeAt(0));
  word(width); word(height); bytes(0xf7, 0, 0);
  for (const [r, g, b] of palette) bytes(r, g, b);
  bytes(0x21, 0xff, 11, ...[...'NETSCAPE2.0'].map(c => c.charCodeAt(0)), 3, 1, 0, 0, 0);
  for (const f of frames) {
    bytes(0x21, 0xf9, 4, 0, ...[delayCs & 255, delayCs >> 8], 0, 0);
    bytes(0x2c); word(0); word(0); word(width); word(height); bytes(0);
    const pixels = new Uint8Array(width * height);
    for (let i = 0, p = 0; i < f.length; i += 4, p++) pixels[p] = index(key(f[i], f[i + 1], f[i + 2]));
    lzw(pixels, out);
  }
  bytes(0x3b);
  return Buffer.from(out);
}
function lzw(pixels, out) {
  const min = 8; out.push(min);
  const clear = 256, end = 257;
  let size = 9, next = 258, dict = new Map();
  const data = []; let acc = 0, bits = 0;
  const emit = code => { acc |= code << bits; bits += size; while (bits >= 8) { data.push(acc & 255); acc >>= 8; bits -= 8; } };
  emit(clear);
  let prefix = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const c = pixels[i]; const k = prefix * 4096 + c;
    if (dict.has(k)) { prefix = dict.get(k); continue; }
    emit(prefix);
    if (next < 4096) { dict.set(k, next++); if (next > (1 << size) && size < 12) size++; }
    else { emit(clear); dict = new Map(); size = 9; next = 258; }
    prefix = c;
  }
  emit(prefix); emit(end);
  if (bits > 0) data.push(acc & 255);
  for (let i = 0; i < data.length; i += 255) { const chunk = data.slice(i, i + 255); out.push(chunk.length, ...chunk); }
  out.push(0);
}
