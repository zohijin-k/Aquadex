// Draws the tank backgrounds, the two built-in researcher avatars and the pixel UI icons that replaced
// pictures of unknown origin (see docs/third-party-notices.md). Every pixel comes from this file: the
// drawings are written as code, with no source image, so the output is the repository's own work.
//
//   node tools/pixel-assets/draw.mjs            # writes every asset (WebP needs `cwebp` from libwebp)
//   node tools/pixel-assets/draw.mjs ui-book    # only the assets whose path contains the word
//
// test/pixel-assets.test.js checks that the committed files show exactly what this file draws.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

// --- a small pixel canvas ------------------------------------------------------------------------
class Pixels {
  constructor(width, height, fill = null) {
    this.width = width;
    this.height = height;
    this.cells = new Array(width * height).fill(fill);
  }
  inside(x, y) { return x >= 0 && y >= 0 && x < this.width && y < this.height; }
  get(x, y) { return this.inside(x, y) ? this.cells[y * this.width + x] : undefined; }
  set(x, y, colour) {
    x = Math.round(x);
    y = Math.round(y);
    if (this.inside(x, y)) this.cells[y * this.width + x] = colour;
  }
  rect(x, y, width, height, colour) {
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) this.set(x + i, y + j, colour);
  }
  // Pixel centres inside the ellipse.
  ellipse(cx, cy, rx, ry, colour, keep = () => true) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + .5 - cx) / rx;
        const dy = (y + .5 - cy) / ry;
        if (dx * dx + dy * dy <= 1 && keep(x, y)) this.set(x, y, colour);
      }
    }
  }
  line(x0, y0, x1, y1, colour, width = 1) {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let s = 0; s <= steps; s++) {
      const x = x0 + (x1 - x0) * s / steps;
      const y = y0 + (y1 - y0) * s / steps;
      this.rect(Math.round(x - (width - 1) / 2), Math.round(y - (width - 1) / 2), width, width, colour);
    }
  }
  // Rows of characters; '.' leaves the pixel as it is.
  art(rows, legend, ox = 0, oy = 0) {
    rows.forEach((row, y) => [...row].forEach((key, x) => {
      if (key === '.') return;
      if (!(key in legend)) throw new Error('No colour for ' + key);
      this.set(ox + x, oy + y, legend[key]);
    }));
  }
  // Colours the empty (or `background`) pixels that touch a drawn one.
  outline(colour, background = null) {
    const drawn = this.cells.map(cell => cell !== background && cell !== colour);
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (drawn[y * this.width + x]) continue;
        const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => this.inside(x + dx, y + dy) && drawn[(y + dy) * this.width + x + dx]);
        if (near) this.cells[y * this.width + x] = colour;
      }
    }
  }
  rgba(scale = 1) {
    const width = this.width * scale;
    const out = new Uint8Array(width * this.height * scale * 4);
    for (let y = 0; y < this.height * scale; y++) {
      for (let x = 0; x < width; x++) {
        const colour = this.cells[Math.floor(y / scale) * this.width + Math.floor(x / scale)];
        if (!colour) continue;
        const at = (y * width + x) * 4;
        out[at] = parseInt(colour.slice(1, 3), 16);
        out[at + 1] = parseInt(colour.slice(3, 5), 16);
        out[at + 2] = parseInt(colour.slice(5, 7), 16);
        out[at + 3] = 255;
      }
    }
    return out;
  }
  // An SVG of 1×1 squares, merged into runs per row, one path per colour.
  svg({ size, viewBox = `0 0 ${this.width} ${this.height}`, fill = true }) {
    const paths = new Map();
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width;) {
        const colour = this.get(x, y);
        let end = x + 1;
        while (colour && this.get(end, y) === colour) end++;
        if (colour) paths.set(colour, (paths.get(colour) ?? '') + `M${x} ${y}h${end - x}v1h${x - end}z`);
        x = end;
      }
    }
    const body = [...paths].map(([colour, d]) => `  <path${fill ? ` fill="${colour}"` : ''} d="${d}"/>`).join('\n');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${viewBox}" shape-rendering="crispEdges">\n${body}\n</svg>\n`;
  }
}

function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- tank backgrounds: 384×256 pixels, shown 4× as 1536×1024 -----------------------------------------
const tankWidth = 384;
const tankHeight = 256;
const sandTop = 219; // 14.5 % from the bottom, where the specimens' baseline sits (style.css --specimen-baseline)

function water(p, { colour, ripples, bubble }, rand) {
  p.rect(0, 0, tankWidth, tankHeight, colour);
  for (const [y, shade] of [[1, 0], [3, 1], [6, 0], [9, 1], [11, 1]]) {
    for (let x = Math.floor(rand() * 12); x < tankWidth;) {
      const length = 3 + Math.floor(rand() * 9);
      p.rect(x, y, length, 1, ripples[shade]);
      x += length + 4 + Math.floor(rand() * 13);
    }
  }
  for (const [from, to] of [[4, 34], [350, 380]]) {
    for (let i = 0; i < 9; i++) {
      const x = from + Math.floor(rand() * (to - from));
      const y = 24 + Math.floor(rand() * 140);
      p.set(x, y, bubble);
      if (rand() < .35) p.set(x + 1, y - 2, bubble);
    }
  }
}

function sand(p, { base, top, specks, pebbles, streaks }, rand) {
  p.rect(0, sandTop, tankWidth, tankHeight - sandTop, base);
  p.rect(0, sandTop, tankWidth, 1, top);
  for (let x = 0; x < tankWidth; x++) if (rand() < .12) p.set(x, sandTop - 1, top);
  if (streaks) {
    for (let i = 0; i < 26; i++) {
      const y = sandTop + 4 + Math.floor(rand() * 32);
      const x = Math.floor(rand() * tankWidth);
      p.rect(x, y, 8 + Math.floor(rand() * 26), 1, streaks[i % streaks.length]);
    }
  }
  for (let i = 0; i < 420; i++) {
    p.set(Math.floor(rand() * tankWidth), sandTop + 2 + Math.floor(rand() * (tankHeight - sandTop - 2)), specks[i % specks.length]);
  }
  for (let i = 0; i < 16; i++) {
    const x = 6 + Math.floor(rand() * (tankWidth - 12));
    const y = sandTop + 6 + Math.floor(rand() * 28);
    const [dark, light] = pebbles;
    p.rect(x, y, 3, 2, dark);
    p.set(x + 1, y, light);
  }
}

function rock(p, cx, cy, rx, ry, { base, light, shade, edge }) {
  const above = (x, y) => y < sandTop;
  p.ellipse(cx, cy, rx + 1, ry + 1, edge, above);
  p.ellipse(cx, cy, rx, ry, shade, above);
  p.ellipse(cx - 1, cy - 1, rx - 1.5, ry - 1.5, base, above);
  p.ellipse(cx - rx * .35, cy - ry * .45, rx * .35, ry * .25, light);
}

function moss(p, cx, cy, rx, { dark, light }) {
  p.ellipse(cx, cy, rx, 3, dark);
  p.ellipse(cx - .5, cy - .8, rx - 1.5, 2, light);
  for (let x = Math.ceil(cx - rx + 2); x < cx + rx - 2; x += 3) p.set(x, cy - 3, light);
}

// A round floating-style leaf on a stalk, tipped a little to one side.
function roundLeaf(p, cx, cy, size, { light, mid, dark, vein }) {
  p.ellipse(cx, cy + 1, size + 1, size * .42 + 1, dark);
  p.ellipse(cx, cy, size, size * .42, light);
  p.ellipse(cx - size * .3, cy - size * .15, size * .45, size * .15, mid);
  p.line(cx - size + 2, cy, cx + size - 2, cy, vein);
  for (let i = -2; i <= 2; i++) if (i) p.line(cx, cy, cx + i * size / 3, cy - size * .3, vein);
}

function stalk(p, x, top, { stem, stemDark }) {
  p.line(x, sandTop - 1, x, top, stem);
  p.line(x + 1, sandTop - 1, x + 1, top + 2, stemDark);
}

function stemPlant(p, x, height, rand, { stalk: colour, leaf, tip }) {
  for (let i = 0; i < height; i++) {
    const y = sandTop - 1 - i;
    const bx = x + Math.round(Math.sin(i / 7) * 1.2);
    p.set(bx, y, colour);
    if (i % 4 === 2) {
      p.line(bx - 1, y, bx - 3, y - 2, leaf);
      p.line(bx + 1, y - 1, bx + 3, y - 3, rand() < .5 ? tip : leaf);
    }
  }
  p.set(x + Math.round(Math.sin(height / 7) * 1.2), sandTop - 1 - height, tip);
}

function fallenLeaf(p, x, { leaf, vein }) {
  p.ellipse(x + 4, sandTop - 2, 4.5, 2.2, leaf);
  p.line(x, sandTop - 1, x + 8, sandTop - 3, vein);
  p.set(x + 3, sandTop - 3, vein);
  p.set(x + 5, sandTop - 1, vein);
}

function blade(p, x, height, bend, { main, light, dark }) {
  for (let i = 0; i < height; i++) {
    const t = i / height;
    const bx = Math.round(x + bend * t * t * height * .35);
    const y = sandTop - 1 - i;
    p.set(bx, y, main);
    if (t < .7) {
      p.set(bx + 1, y, dark);
      p.set(bx - 1, y, i % 5 === 0 ? light : main);
    }
  }
}

function bush(p, x, height, rand, { stalk: colour, leaf, light }) {
  const grow = (bx, by, angle, length, depth) => {
    const ex = bx + Math.cos(angle) * length;
    const ey = by - Math.sin(angle) * length;
    p.line(bx, by, ex, ey, colour);
    for (let i = 1; i < length; i += 2) {
      const lx = bx + Math.cos(angle) * i;
      const ly = by - Math.sin(angle) * i;
      p.set(lx - 1, ly, leaf);
      p.set(lx + 1, ly - 1, rand() < .3 ? light : leaf);
    }
    if (depth > 0) {
      grow(ex, ey, angle + .45 + rand() * .2, length * .72, depth - 1);
      grow(ex, ey, angle - .45 - rand() * .2, length * .72, depth - 1);
    }
  };
  grow(x, sandTop - 1, Math.PI / 2, height, 3);
}

function kelp(p, x, height, phase, { main, dark, light }) {
  for (let i = 0; i < height; i++) {
    const bx = Math.round(x + 3 * Math.sin(i / 6 + phase));
    const y = sandTop - 1 - i;
    p.set(bx - 1, y, i % 6 === 0 ? light : main);
    p.set(bx, y, main);
    if (i < height - 3) p.set(bx + 1, y, dark);
  }
}

function branchCoral(p, x, y, angle, length, depth, { main, dark }) {
  const ex = x + Math.cos(angle) * length;
  const ey = y - Math.sin(angle) * length;
  p.line(x, y, ex, ey, depth > 2 ? dark : main, depth > 2 ? 2 : 1);
  if (depth > 0) {
    branchCoral(p, ex, ey, angle + .5, length * .7, depth - 1, { main, dark });
    branchCoral(p, ex, ey, angle - .45, length * .7, depth - 1, { main, dark });
  }
}

function anemone(p, x, base, size, { body, shade, tentacle, tip }) {
  p.rect(x - size, base - size * 1.4, size * 2 + 1, size * 1.4, body);
  p.rect(x + size - 1, base - size * 1.4, 2, size * 1.4, shade);
  const top = base - size * 1.4;
  for (let k = -4; k <= 4; k++) {
    const angle = Math.PI / 2 + k * .3;
    const ex = x + Math.cos(angle) * size * 2.2;
    const ey = top - Math.sin(angle) * size * 1.8;
    p.line(x + k * size / 4, top, ex, ey, tentacle);
    p.rect(Math.round(ex), Math.round(ey) - 1, 2, 2, tip);
  }
}

function starfish(p, cx, cy, radius, { main, dark }) {
  for (let y = cy - radius; y <= cy + radius; y++) {
    for (let x = cx - radius; x <= cx + radius; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const theta = Math.atan2(dy, dx) + Math.PI / 2;
      const reach = radius * (.38 + .62 * Math.pow(Math.abs(Math.cos(theta * 2.5)), 3));
      if (Math.hypot(dx, dy) <= reach) p.set(x, y, Math.hypot(dx, dy) < radius * .3 ? dark : main);
    }
  }
}

function coralBlob(p, cx, cy, { main, light, dark }) {
  for (const [dx, dy] of [[-6, 1], [-3, -2], [0, 0], [3, -3], [6, 1], [-1, -5], [4, 2], [-5, -3]]) {
    p.ellipse(cx + dx, cy + dy + 1, 2.6, 2.6, dark);
    p.ellipse(cx + dx, cy + dy, 2.4, 2.4, main);
    p.set(cx + dx - 1, cy + dy - 1, light);
  }
}

function freshwater() {
  const rand = random(11);
  const p = new Pixels(tankWidth, tankHeight);
  water(p, { colour: '#73caf2', ripples: ['#d7f7fe', '#a5e2fb'], bubble: '#d8f6fe' }, rand);
  sand(p, { base: '#ccb7a7', top: '#ebdccb', specks: ['#b9a393', '#e3d5c6', '#c0aa9a', '#9a9a9a'], pebbles: ['#85979b', '#a8a8a8'] }, rand);
  const leaf = { light: '#a8d860', mid: '#b4e46c', dark: '#60a848', vein: '#6ca848' };
  const stems = { stem: '#48903c', stemDark: '#3c8430' };
  const sprigs = { stalk: '#3c8430', leaf: '#6cb448', tip: '#a8d854' };
  const stone = { base: '#848490', light: '#a8a8a8', shade: '#606c78', edge: '#54606c' };
  const green = { dark: '#6ca848', light: '#a8d860' };
  for (const [x, h] of [[5, 52], [12, 40], [58, 36], [74, 30], [80, 22]]) stemPlant(p, x, h, rand, sprigs);
  for (const [x, h] of [[300, 40], [310, 30], [372, 48], [379, 34]]) stemPlant(p, x, h, rand, sprigs);
  for (const [x, top, size] of [[20, 146, 14], [38, 162, 12], [28, 180, 9], [48, 192, 7]]) { stalk(p, x, top, stems); roundLeaf(p, x, top, size, leaf); }
  for (const [x, top, size] of [[356, 148, 14], [338, 166, 12], [366, 180, 9], [326, 188, 8], [348, 196, 6]]) { stalk(p, x, top, stems); roundLeaf(p, x, top, size, leaf); }
  rock(p, 40, 212, 12, 8, stone);
  moss(p, 39, 205, 9, green);
  rock(p, 62, 216, 6, 4, stone);
  moss(p, 64, 217, 7, green);
  rock(p, 292, 213, 11, 7, stone);
  moss(p, 291, 207, 8, green);
  rock(p, 310, 216, 5, 3, stone);
  moss(p, 278, 217, 6, green);
  for (const x of [8, 84, 316, 360]) fallenLeaf(p, x, { leaf: '#f0b454', vein: '#c88434' });
  return p;
}

function brackish() {
  const rand = random(23);
  const p = new Pixels(tankWidth, tankHeight);
  water(p, { colour: '#58b9c8', ripples: ['#aaf0e1', '#80d7da'], bubble: '#bbf9e9' }, rand);
  sand(p, { base: '#ada796', top: '#c9c0aa', specks: ['#9c9585', '#bdb59f', '#c4bca8', '#788484'], pebbles: ['#788484', '#a8b4a8'], streaks: ['#bdb59f', '#9c9585', '#c4b9a0'] }, rand);
  const grass = { main: '#54a83c', light: '#a8e46c', dark: '#3c8430' };
  const grass2 = { main: '#78c048', light: '#a8e478', dark: '#489c3c' };
  const fine = { stalk: '#489c3c', leaf: '#78c048', light: '#a8e46c' };
  for (const [x, h] of [[50, 22], [70, 18], [86, 13]]) bush(p, x, h / 2, rand, fine);
  for (const [x, h] of [[300, 16], [318, 20], [334, 13]]) bush(p, x, h / 2, rand, fine);
  for (const [x, h, bend, colours] of [[6, 46, -.5, grass2], [10, 76, .7, grass], [15, 94, 1.1, grass2], [19, 70, 1.5, grass], [24, 84, 1.3, grass], [29, 58, 2, grass2], [34, 44, 2.4, grass], [13, 54, .2, grass]]) blade(p, x, h, bend, colours);
  for (const [x, h, bend, colours] of [[352, 46, -1.6, grass], [357, 62, -1.1, grass2], [362, 74, -.7, grass], [367, 56, -.2, grass2], [372, 42, .5, grass], [376, 30, 1, grass2]]) blade(p, x, h, bend, colours);
  const stone = { base: '#788484', light: '#a8b4a8', shade: '#5c6c6c', edge: '#4c5a5a' };
  rock(p, 40, 214, 9, 6, stone);
  rock(p, 292, 215, 7, 4, stone);
  moss(p, 62, 217, 7, { dark: '#489c3c', light: '#78c048' });
  moss(p, 280, 217, 6, { dark: '#489c3c', light: '#78c048' });
  for (const x of [12, 70, 320, 344]) fallenLeaf(p, x, { leaf: '#e8ac4c', vein: '#c08434' });
  for (const [x, y] of [[90, 222], [70, 236], [170, 240], [262, 228], [338, 222], [104, 216], [356, 216]]) {
    p.rect(x, y, 4, 2, '#efe6d2');
    p.set(x + 1, y + 1, '#c9bfa7');
    p.set(x + 3, y - 1, '#efe6d2');
  }
  return p;
}

function marine() {
  const rand = random(37);
  const p = new Pixels(tankWidth, tankHeight);
  water(p, { colour: '#5c9dc7', ripples: ['#8ed0f1', '#a7e4fb'], bubble: '#a7e4fb' }, rand);
  sand(p, { base: '#fccf87', top: '#fde4b4', specks: ['#edb97c', '#fddfaa', '#f4c27e'], pebbles: ['#d8a46a', '#fde4b4'] }, rand);
  const stone = { base: '#8484c0', light: '#b4a8e4', shade: '#6c609c', edge: '#545484' };
  const weed = { main: '#9cd86c', dark: '#489c84', light: '#c4ec9c' };
  const grass = { main: '#84d8a8', dark: '#489c84', light: '#b4ecc8' };
  kelp(p, 12, 74, 0, weed);
  kelp(p, 22, 60, 1.7, weed);
  kelp(p, 30, 44, 3.1, grass);
  rock(p, 36, 206, 16, 13, stone);
  rock(p, 12, 213, 10, 7, stone);
  rock(p, 62, 212, 11, 8, stone);
  rock(p, 80, 216, 7, 4, stone);
  coralBlob(p, 22, 213, { main: '#f084b4', light: '#fcb4d4', dark: '#c8508c' });
  anemone(p, 54, 204, 4, { body: '#7c6cb8', shade: '#605490', tentacle: '#9084cc', tip: '#f0dc6c' });
  for (const [x, h, phase] of [[296, 46, .5], [302, 58, 2.4], [308, 50, 4], [314, 36, 1.2]]) kelp(p, x, h, phase, grass);
  rock(p, 352, 204, 20, 15, stone);
  rock(p, 318, 213, 11, 7, stone);
  rock(p, 375, 213, 10, 7, stone);
  branchCoral(p, 344, 192, Math.PI / 2, 16, 5, { main: '#f0786c', dark: '#c8504c' });
  anemone(p, 326, 218, 4, { body: '#f0a060', shade: '#d8784c', tentacle: '#f8b878', tip: '#fcd8a8' });
  starfish(p, 364, 204, 7, { main: '#f0b454', dark: '#d08838' });
  return p;
}

// --- researcher avatars: 32×32 pixels, shown 8× as 256×256 ------------------------------------------
const sky = '#9cd2ee';
const ink = '#283236';

function diverHelmet() {
  const p = new Pixels(32, 32, sky);
  const brass = '#e2ac4c';
  const shade = '#b47a2e';
  const deep = '#965c26';
  const shine = '#f8d68a';
  p.ellipse(16, 32, 14, 7, brass);
  p.ellipse(16, 32, 14, 7, shade, x => x > 22);
  for (const x of [6, 11, 21, 26]) p.set(x, 28, deep);
  p.ellipse(16, 15, 10.5, 10.5, brass);
  p.ellipse(16, 15, 10.5, 10.5, shade, (x, y) => (x + .5 - 13) ** 2 + (y + .5 - 14) ** 2 > 10.5 ** 2);
  p.ellipse(11, 9, 3, 1.6, shine);
  p.rect(13, 3, 6, 2, shade);
  p.rect(14, 2, 4, 1, deep);
  p.ellipse(16, 16, 6.5, 6.5, deep);
  p.ellipse(16, 16, 5, 5, '#1e3e50');
  p.ellipse(16, 16, 5, 5, '#346880', (x, y) => y >= 17);
  p.line(13, 15, 15, 13, '#c8ecf8');
  p.set(13, 17, '#c8ecf8');
  for (const [x, y] of [[16, 9], [9, 16], [23, 16], [16, 23]]) { p.set(x, y, shine); }
  for (const x of [6, 26]) {
    p.ellipse(x, 16, 2, 2, deep);
    p.set(x, 16, '#588fb4');
  }
  p.outline(ink, sky);
  p.set(25, 5, '#ecf8fd'); p.set(26, 4, '#ecf8fd'); p.set(27, 5, '#ecf8fd'); p.set(26, 6, '#ecf8fd');
  p.set(28, 1, '#ffffff');
  return p;
}

function labGoggles() {
  const p = new Pixels(32, 32, sky);
  const skin = '#f7d0b0';
  const skinShade = '#e4aa86';
  const coat = '#fbfbf7';
  const coatShade = '#d4dce0';
  p.ellipse(16, 34, 14, 11, coat);
  p.ellipse(16, 34, 14, 11, coatShade, x => x > 23);
  p.rect(13, 21, 6, 3, skinShade);
  p.art([
    '.TTTTT.',
    '..TTT..',
    '..TDT..',
    '..TDT..',
    '...D...',
  ].map(row => row), { T: '#3e968c', D: '#2c746c' }, 13, 24);
  p.line(12, 24, 15, 29, coatShade);
  p.line(20, 24, 17, 29, coatShade);
  p.rect(8, 27, 4, 1, coatShade);
  p.rect(9, 25, 1, 2, '#e25848');
  p.ellipse(8, 14, 1.5, 2, skinShade);
  p.ellipse(24, 14, 1.5, 2, skinShade);
  p.ellipse(16, 13.5, 7.5, 8.5, skin);
  p.ellipse(16, 13.5, 7.5, 8.5, skinShade, (x, y) => (x + .5 - 14.5) ** 2 / 7.5 ** 2 + (y + .5 - 13) ** 2 / 8.5 ** 2 > 1);
  const hair = '#8a5a2b';
  p.ellipse(16, 13.5, 7.5, 8.5, hair, (x, y) => y < 8 || (y < 10 && (x < 12 || x > 18 || x === 15)));
  for (const [x, y] of [[12, 6], [15, 5], [19, 6], [11, 9], [20, 8]]) p.set(x, y, '#6b4423');
  p.rect(8, 12, 17, 1, ink);
  for (const left of [10, 17]) {
    p.rect(left, 11, 6, 4, ink);
    p.rect(left + 1, 12, 4, 2, '#c4ecf8');
    p.rect(left + 1, 13, 4, 1, '#96cee4');
    p.set(left + 1, 12, '#ffffff');
  }
  p.set(11, 17, '#f4a096'); p.set(21, 17, '#f4a096');
  p.rect(15, 19, 3, 1, '#c46a5a');
  p.outline(ink, sky);
  return p;
}

// --- 16×16 pixel icons ----------------------------------------------------------------------------
const iconInk = '#1e292d';

function book() {
  const p = new Pixels(16, 16);
  p.art([
    '................',
    '..AAAAAAAAAAAA..',
    '.AEBABBBBBBBBGA.',
    '.AEBABBBBBBBBGA.',
    '.AEBABCCCCCCBGA.',
    '.AEBABCGGGGCBGA.',
    '.AEBABCCCCCCBGA.',
    '.AEBABBBBBBBBGA.',
    '.AEBABBBBBBBBGA.',
    '.AEBABBBBBBBBGA.',
    '.AEBABBBBBBBBGA.',
    '.AEBABBBBBBBBFA.',
    '.AAAAAAAAAAAAAA.',
    '..AFFFFFFDDFFFA.',
    '...AAAAAADDAAA..',
    '.........D.D....',
  ], { A: iconInk, B: '#356d79', C: '#78b7c4', D: '#ee684a', E: '#69aaba', F: '#bbcdd0', G: '#f3f7ef' });
  return p;
}

function specimenAdd() {
  const p = new Pixels(16, 16);
  const legend = { A: iconInk, B: '#9bced3', C: '#407c85', D: '#ddf2ea', E: '#d97549', F: '#effaf5' };
  p.art([
    '................',
    '.AAAAAAAAAAA....',
    '.ACCCCCCCCCA....',
    '.ACBBBBBBBCA....',
    '.ACBBBEEBBCA....',
    '.ACBBEEEEBCA....',
    '.ACBEEBBEBCA....',
    '.ACBEBBBBBCA....',
    '.ACBBBBBBBCA....',
    '.ACFFFFFFFCA....',
    '.ACCCCCCCCCA....',
    '.AAAAAAAAAAA....',
  ], legend);
  p.art([
    '..AAA..',
    '.ACDCA.',
    'ACCDCCA',
    'ADDDDDA',
    'ACCDCCA',
    '.ACDCA.',
    '..AAA..',
  ], legend, 8, 8);
  return p;
}

function trash() {
  const p = new Pixels(16, 16);
  p.art([
    '................',
    '......AAAA......',
    '.....AFFFFA.....',
    '..AAAAAAAAAAAA..',
    '.ACCCCCCCCCCCCA.',
    '.AAAAAAAAAAAAAA.',
    '..ABBBBBBBBBBA..',
    '..ABEBDBBDBDBA..',
    '..ABEBDBBDBDBA..',
    '..ABEBDBBDBDBA..',
    '..ABEBDBBDBDBA..',
    '...ABBDBBDBDA...',
    '...ABBBBBBBBA...',
    '...AAAAAAAAAA...',
    '................',
    '................',
  ], { A: iconInk, B: '#dc554a', C: '#9badaf', D: '#a93532', E: '#fa9083', F: '#df6557' });
  return p;
}

// --- SVG icons ------------------------------------------------------------------------------------
function pencil() {
  // A pencil from bottom left to top right: along = position on the pencil, across = off its middle.
  const p = new Pixels(16, 16);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const along = x - y;
      const across = x + y - 15;
      let colour;
      if (along >= 9 && along <= 12 && Math.abs(across) <= 2) colour = '#ff8fab';
      else if (along >= 7 && along <= 8 && Math.abs(across) <= 2) colour = along === 7 ? '#b8bcc4' : '#d8dce4';
      else if (along >= -6 && along <= 6 && Math.abs(across) <= 2) colour = ['#f2a516', '#ffd23f', '#ffd23f', '#ffe98a', '#f2a516'][across + 2];
      else if (along >= -10 && along <= -7 && Math.abs(across) <= (along + 11) / 2) colour = '#e8c39e';
      else if (along >= -12 && along <= -11 && across === 0) colour = '#3b3b3b';
      if (colour) p.set(x, y, colour);
    }
  }
  const framed = new Pixels(18, 18);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) framed.set(x + 1, y + 1, p.get(x, y));
  framed.outline('#111111');
  return framed.svg({ size: 64 });
}

function logout() {
  const p = new Pixels(12, 12);
  p.art([
    '............',
    '.AAAAA......',
    '.ABBBA......',
    '.AB..A..C...',
    '.AB..A..CC..',
    '.AB.DDDDCDC.',
    '.AB.CCCCCCCC',
    '.AB..A..CC..',
    '.AB..A..C...',
    '.ABBBA......',
    '.AAAAA......',
    '............',
  ], { A: '#31494e', B: '#7cafb7', C: '#267481', D: '#85c4cb' });
  return p.svg({ size: 24 });
}

function settings() {
  // An eight-toothed gear; only its shape matters, the stylesheet uses it as a mask.
  const p = new Pixels(16, 16);
  p.art([
    '................',
    '......XXXX......',
    '..XX.XXXXXX.XX..',
    '..XXXXXXXXXXXX..',
    '...XXXXXXXXXX...',
    '..XXXXX..XXXXX..',
    '.XXXXX....XXXXX.',
    '.XXXX......XXXX.',
    '.XXXX......XXXX.',
    '.XXXXX....XXXXX.',
    '..XXXXX..XXXXX..',
    '...XXXXXXXXXX...',
    '..XXXXXXXXXXXX..',
    '..XX.XXXXXX.XX..',
    '......XXXX......',
    '................',
  ], { X: '#000000' });
  return p.svg({ size: 16, fill: false });
}

const lineIcon = body => `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">\n${body}\n</svg>\n`;
const round = value => Number(value.toFixed(2));

function expand() {
  return lineIcon('  <path d="M13.5 3.5h7v7M20.5 3.5 14 10M10.5 20.5h-7v-7M3.5 20.5 10 14"/>');
}

function person() {
  return lineIcon([
    '  <circle cx="12" cy="12" r="9.25"/>',
    '  <circle cx="12" cy="9.5" r="3.25"/>',
    '  <path d="M6.6 18.3c1.3-2 3.2-3.1 5.4-3.1s4.1 1.1 5.4 3.1"/>',
  ].join('\n'));
}

function rotate() {
  // Three quarters of a turn anticlockwise from the top, an arrowhead at its end, and dots for the rest.
  const at = degrees => [round(12 + 8 * Math.cos(degrees * Math.PI / 180)), round(12 + 8 * Math.sin(degrees * Math.PI / 180))];
  const [ex, ey] = at(150);
  const back = [-Math.sin(150 * Math.PI / 180), Math.cos(150 * Math.PI / 180)]; // against the turn
  const arm = turn => {
    const angle = Math.atan2(back[1], back[0]) + turn;
    return [round(ex + 4 * Math.cos(angle)), round(ey + 4 * Math.sin(angle))];
  };
  const [ax, ay] = arm(.7);
  const [bx, by] = arm(-.7);
  const dots = [-54, -18, 18, 54, 90].map(degrees => at(degrees)).map(([x, y]) => `M${x} ${y}h.01`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">\n  <path d="M12 4A8 8 0 0 0 ${ex} ${ey}M${ax} ${ay}L${ex} ${ey}L${bx} ${by}"/>\n  <path d="${dots}"/>\n</svg>\n`;
}

// --- what gets written where ------------------------------------------------------------------------
const raster = (pixels, scale, format, opaque = false) => ({ format, width: pixels.width * scale, height: pixels.height * scale, rgba: pixels.rgba(scale), opaque });

export const assets = {
  'public/assets/freshwater.webp': () => raster(freshwater(), 4, 'webp', true),
  'public/assets/brackish-estuary.webp': () => raster(brackish(), 4, 'webp', true),
  'public/assets/marine.webp': () => raster(marine(), 4, 'webp', true),
  'public/assets/researcher-diver-helmet.png': () => raster(diverHelmet(), 8, 'png', true),
  'public/assets/researcher-lab-goggles.png': () => raster(labGoggles(), 8, 'png', true),
  'public/assets/ui-book.png': () => raster(book(), 1, 'png'),
  'public/assets/ui-specimen-add.png': () => raster(specimenAdd(), 1, 'png'),
  'public/assets/ui-trash.png': () => raster(trash(), 1, 'png'),
  'public/assets/ui-pencil.svg': () => ({ format: 'svg', text: pencil() }),
  'public/assets/ui-logout.svg': () => ({ format: 'svg', text: logout() }),
  'public/assets/ui-settings.svg': () => ({ format: 'svg', text: settings() }),
  'public/assets/ui-expand.svg': () => ({ format: 'svg', text: expand() }),
  'public/assets/ui-person.svg': () => ({ format: 'svg', text: person() }),
  'public/assets/ui-rotate.svg': () => ({ format: 'svg', text: rotate() }),
};

export function encodePNG({ width, height, rgba, opaque }) {
  const channels = opaque ? 3 : 4;
  const rows = Buffer.alloc((width * channels + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < channels; c++) rows[y * (width * channels + 1) + 1 + x * channels + c] = rgba[(y * width + x) * 4 + c];
    }
  }
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, check]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = opaque ? 2 : 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const only = process.argv[2];
  for (const [path, draw] of Object.entries(assets)) {
    if (only && !path.includes(only)) continue;
    const asset = draw();
    const target = join(root, path);
    if (asset.format === 'svg') writeFileSync(target, asset.text);
    else if (asset.format === 'png') writeFileSync(target, encodePNG(asset));
    else {
      const scratch = mkdtempSync(join(tmpdir(), 'aquadex-pixels-'));
      try {
        writeFileSync(join(scratch, 'in.png'), encodePNG(asset));
        execFileSync('cwebp', ['-quiet', '-lossless', '-exact', '-z', '9', '-metadata', 'none', join(scratch, 'in.png'), '-o', target]);
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    }
    console.log('wrote', path);
  }
}
