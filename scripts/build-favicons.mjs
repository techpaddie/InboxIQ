import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'public');
mkdirSync(outDir, { recursive: true });

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4);
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function png(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function canvas(w, h, fill) {
  const data = Buffer.alloc(w * h * 4);
  if (fill) {
    for (let i = 0; i < w * h; i++) data.set(fill, i * 4);
  }
  return { w, h, data };
}
function blend(c, x, y, rgba) {
  x = x | 0; y = y | 0;
  if (x < 0 || y < 0 || x >= c.w || y >= c.h) return;
  const i = (y * c.w + x) * 4;
  const a = rgba[3] / 255;
  const ia = 1 - a;
  c.data[i] = Math.round(rgba[0] * a + c.data[i] * ia);
  c.data[i + 1] = Math.round(rgba[1] * a + c.data[i + 1] * ia);
  c.data[i + 2] = Math.round(rgba[2] * a + c.data[i + 2] * ia);
  c.data[i + 3] = Math.min(255, Math.round(rgba[3] + c.data[i + 3] * ia));
}
function cover(dist, aa = 0.85) {
  if (dist <= -aa) return 1;
  if (dist >= aa) return 0;
  return 0.5 - dist / (2 * aa);
}
function fillRoundedRect(c, x, y, w, h, r, color) {
  const x0 = Math.floor(x - 1), y0 = Math.floor(y - 1), x1 = Math.ceil(x + w + 1), y1 = Math.ceil(y + h + 1);
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const cx = Math.min(Math.max(px + 0.5, x + r), x + w - r);
      const cy = Math.min(Math.max(py + 0.5, y + r), y + h - r);
      const dx = px + 0.5 - cx, dy = py + 0.5 - cy;
      const inside = px + 0.5 >= x && px + 0.5 <= x + w && py + 0.5 >= y && py + 0.5 <= y + h;
      const dist = inside ? Math.hypot(dx, dy) - r : Math.hypot(Math.max(x - (px + 0.5), 0, px + 0.5 - (x + w)), Math.max(y - (py + 0.5), 0, py + 0.5 - (y + h)));
      const a = cover(inside && Math.hypot(dx, dy) <= r ? -1 : dist);
      if (a) blend(c, px, py, [color[0], color[1], color[2], Math.round(color[3] * a)]);
    }
  }
}
function fillCircle(c, cx, cy, r, color) {
  const x0 = Math.floor(cx - r - 1), y0 = Math.floor(cy - r - 1), x1 = Math.ceil(cx + r + 1), y1 = Math.ceil(cy + r + 1);
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const a = cover(Math.hypot(px + 0.5 - cx, py + 0.5 - cy) - r);
      if (a) blend(c, px, py, [color[0], color[1], color[2], Math.round(color[3] * a)]);
    }
  }
}
function strokeLine(c, x1, y1, x2, y2, width, color) {
  const minX = Math.floor(Math.min(x1, x2) - width), maxX = Math.ceil(Math.max(x1, x2) + width);
  const minY = Math.floor(Math.min(y1, y2) - width), maxY = Math.ceil(Math.max(y1, y2) + width);
  const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy || 1;
  for (let py = minY; py <= maxY; py++) {
    for (let px = minX; px <= maxX; px++) {
      const t = Math.max(0, Math.min(1, ((px + 0.5 - x1) * dx + (py + 0.5 - y1) * dy) / len2));
      const dist = Math.hypot(px + 0.5 - (x1 + t * dx), py + 0.5 - (y1 + t * dy)) - width / 2;
      const a = cover(dist);
      if (a) blend(c, px, py, [color[0], color[1], color[2], Math.round(color[3] * a)]);
    }
  }
}

const GREEN = [5, 150, 105, 255];
const GREEN_DARK = [4, 120, 87, 255];
const GREEN_DEEP = [6, 95, 70, 255];
const WHITE = [255, 255, 255, 255];

function drawIconCanvas(size) {
  const c = canvas(size, size, [0, 0, 0, 0]);
  const s = size / 64;
  fillRoundedRect(c, 0, 0, size, size, 16 * s, GREEN);
  fillRoundedRect(c, 11 * s, 18 * s, 42 * s, 30 * s, 5 * s, WHITE);
  strokeLine(c, 14.5 * s, 22.5 * s, 32 * s, 35.5 * s, 3.2 * s, GREEN_DARK);
  strokeLine(c, 49.5 * s, 22.5 * s, 32 * s, 35.5 * s, 3.2 * s, GREEN_DARK);
  fillCircle(c, 46.5 * s, 45.5 * s, 11.5 * s, GREEN_DEEP);
  strokeLine(c, 41.2 * s, 45.6 * s, 45 * s, 49.3 * s, 2.8 * s, WHITE);
  strokeLine(c, 45 * s, 49.3 * s, 52.2 * s, 41.4 * s, 2.8 * s, WHITE);
  return c;
}
function downsample(src, size) {
  const c = canvas(size, size, [0, 0, 0, 0]);
  const scale = src.w / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      const x0 = Math.floor(x * scale), y0 = Math.floor(y * scale);
      const x1 = Math.ceil((x + 1) * scale), y1 = Math.ceil((y + 1) * scale);
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * src.w + sx) * 4;
          r += src.data[i]; g += src.data[i + 1]; b += src.data[i + 2]; a += src.data[i + 3]; n++;
        }
      }
      const i = (y * size + x) * 4;
      c.data[i] = Math.round(r / n); c.data[i + 1] = Math.round(g / n); c.data[i + 2] = Math.round(b / n); c.data[i + 3] = Math.round(a / n);
    }
  }
  return c;
}
function drawIcon(size) {
  const src = drawIconCanvas(Math.max(size, 256));
  const c = src.w === size ? src : downsample(src, size);
  return png(size, size, c.data);
}

function drawOg() {
  const w = 1200, h = 630;
  const c = canvas(w, h, [244, 247, 246, 255]);
  fillRoundedRect(c, 0, 0, w, h, 0, [244, 247, 246, 255]);
  fillCircle(c, 980, 120, 220, [16, 185, 129, 40]);
  fillCircle(c, 180, 540, 180, [14, 165, 233, 28]);
  const icon = 220;
  const ox = 120, oy = (h - icon) / 2;
  const s = icon / 64;
  fillRoundedRect(c, ox, oy, icon, icon, 16 * s, GREEN);
  fillRoundedRect(c, ox + 11 * s, oy + 18 * s, 42 * s, 30 * s, 5 * s, WHITE);
  strokeLine(c, ox + 14.5 * s, oy + 22.5 * s, ox + 32 * s, oy + 35.5 * s, 3.2 * s, GREEN_DARK);
  strokeLine(c, ox + 49.5 * s, oy + 22.5 * s, ox + 32 * s, oy + 35.5 * s, 3.2 * s, GREEN_DARK);
  fillCircle(c, ox + 46.5 * s, oy + 45.5 * s, 11.5 * s, GREEN_DEEP);
  strokeLine(c, ox + 41.2 * s, oy + 45.6 * s, ox + 45 * s, oy + 49.3 * s, 2.8 * s, WHITE);
  strokeLine(c, ox + 45 * s, oy + 49.3 * s, ox + 52.2 * s, oy + 41.4 * s, 2.8 * s, WHITE);
  return png(w, h, c.data);
}

function ico(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + images.length * 16;
  const entries = [];
  for (const img of images) {
    const e = Buffer.alloc(16);
    e[0] = img.size >= 256 ? 0 : img.size;
    e[1] = img.size >= 256 ? 0 : img.size;
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(img.png.length, 8);
    e.writeUInt32LE(offset, 12);
    entries.push(e);
    offset += img.png.length;
  }
  return Buffer.concat([header, ...entries, ...images.map((i) => i.png)]);
}

const sizes = {
  'favicon-16x16.png': 16,
  'favicon-32x32.png': 32,
  'favicon-48x48.png': 48,
  'apple-touch-icon.png': 180,
  'icon-192.png': 192,
  'icon-512.png': 512,
};
const pngs = {};
for (const [name, size] of Object.entries(sizes)) {
  pngs[size] = drawIcon(size);
  writeFileSync(join(outDir, name), pngs[size]);
}
writeFileSync(join(outDir, 'favicon.ico'), ico([16, 32, 48].map((size) => ({ size, png: pngs[size] }))));
writeFileSync(join(outDir, 'og-image.png'), drawOg());
console.log('Wrote InboxIQ favicon and icon assets');
