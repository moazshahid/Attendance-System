// Makes the app icons (public/icon-192.png, public/icon-512.png) without extra packages.
// Run: node scripts/make-icons.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

function png(size) {
  const px = Buffer.alloc(size * size * 4);
  const s = size / 64;  // drawn on a 64-unit grid, like favicon.svg
  const inRect = (x, y, x0, y0, x1, y1) => x >= x0 && x < x1 && y >= y0 && y < y1;
  const bracket = (x, y) => {
    const w = 2.5;  // half stroke width
    // four corner brackets (straight lines; corners left square) and the middle line
    const lines = [
      [16, 16, 16, 25], [16, 16, 25, 16], [48, 16, 39, 16], [48, 16, 48, 25],
      [48, 48, 48, 39], [48, 48, 39, 48], [16, 48, 25, 48], [16, 48, 16, 39], [22, 32, 42, 32],
    ];
    return lines.some(([ax, ay, bx, by]) => inRect(x, y, Math.min(ax, bx) - w, Math.min(ay, by) - w, Math.max(ax, bx) + w, Math.max(ay, by) + w));
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / s, v = (y + 0.5) / s;
      const t = (u + v) / 128;  // diagonal gradient #4f46e5 -> #7c6cf6
      let r = 0x4f + (0x7c - 0x4f) * t, g = 0x46 + (0x6c - 0x46) * t, b = 0xe5 + (0xf6 - 0xe5) * t;
      if (bracket(u, v)) { r = 255; g = 255; b = 255; }
      const i = (y * size + x) * 4;
      px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255;
    }
  }
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

for (const n of [192, 512]) writeFileSync(new URL(`../public/icon-${n}.png`, import.meta.url), png(n));
console.log('icons written');
