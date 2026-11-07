'use strict';

// Menghasilkan build/icon.ico dan build/icon.png untuk aplikasi Giga Karaoke.
// Digambar langsung secara matematis (tanpa dependensi gambar eksternal).

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const SIZE = 256;
const SS = 4;
const W = SIZE * SS;
const unit = 512 / W;

function inRoundedRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

function inCapsule(x, y, ax, ay, bx, by, r) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((x - ax) * dx + (y - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const px = ax + t * dx;
  const py = ay + t * dy;
  return (x - px) ** 2 + (y - py) ** 2 <= r * r;
}

function draw() {
  const accum = new Float64Array(SIZE * SIZE * 4);

  for (let sy = 0; sy < W; sy += 1) {
    for (let sx = 0; sx < W; sx += 1) {
      const x = sx * unit;
      const y = sy * unit;
      let red = 0;
      let green = 0;
      let blue = 0;
      let alpha = 0;

      if (inRoundedRect(x, y, 28, 28, 484, 484, 110)) {
        const t = Math.min(1, Math.max(0, (x + y) / 1024));
        red = 168 + (236 - 168) * t;
        green = 85 + (72 - 85) * t;
        blue = 247 + (153 - 247) * t;
        alpha = 255;

        const dx = x - 256;
        const dy = y - 268;
        const dist = Math.hypot(dx, dy);
        const angle = (Math.atan2(dy, dx) * 180) / Math.PI;

        const glyph =
          inCapsule(x, y, 256, 160, 256, 216, 52)
          || (y >= 268 && dist >= 98 && dist <= 128 && angle > 12 && angle < 168)
          || inRoundedRect(x, y, 246, 396, 266, 424, 10)
          || inRoundedRect(x, y, 170, 420, 342, 446, 12);

        if (glyph) {
          red = 255;
          green = 255;
          blue = 255;
        }
      }

      const target = (Math.floor(sy / SS) * SIZE + Math.floor(sx / SS)) * 4;
      accum[target] += red;
      accum[target + 1] += green;
      accum[target + 2] += blue;
      accum[target + 3] += alpha;
    }
  }

  const samples = SS * SS;
  const rgba = Buffer.alloc(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE * 4; i += 1) {
    rgba[i] = Math.round(accum[i] / samples);
  }
  return rgba;
}

function crcTable() {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
}

const CRC_TABLE = crcTable();

function crc32(buffer) {
  let crc = -1;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePng(rgba) {
  const stride = SIZE * 4;
  const raw = Buffer.alloc((stride + 1) * SIZE);
  for (let y = 0; y < SIZE; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeIco(rgba) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);

  const dib = Buffer.alloc(40);
  dib.writeUInt32LE(40, 0);
  dib.writeInt32LE(SIZE, 4);
  dib.writeInt32LE(SIZE * 2, 8);
  dib.writeUInt16LE(1, 12);
  dib.writeUInt16LE(32, 14);
  dib.writeUInt32LE(0, 16);
  dib.writeUInt32LE(SIZE * SIZE * 4, 20);

  const pixels = Buffer.alloc(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const src = ((SIZE - 1 - y) * SIZE + x) * 4;
      const dst = (y * SIZE + x) * 4;
      pixels[dst] = rgba[src + 2];
      pixels[dst + 1] = rgba[src + 1];
      pixels[dst + 2] = rgba[src];
      pixels[dst + 3] = rgba[src + 3];
    }
  }

  const mask = Buffer.alloc((SIZE * SIZE) / 8, 0);

  const entry = Buffer.alloc(16);
  entry[0] = SIZE === 256 ? 0 : SIZE;
  entry[1] = SIZE === 256 ? 0 : SIZE;
  entry[2] = 0;
  entry[3] = 0;
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(40 + pixels.length + mask.length, 8);
  entry.writeUInt32LE(22, 12);

  return Buffer.concat([header, entry, dib, pixels, mask]);
}

const rgba = draw();
const buildDir = path.join(__dirname, '..', 'build');
fs.mkdirSync(buildDir, { recursive: true });

fs.writeFileSync(path.join(buildDir, 'icon.png'), encodePng(rgba));
fs.writeFileSync(path.join(buildDir, 'icon.ico'), encodeIco(rgba));

console.log(`Ikon dibuat: build/icon.png (${fs.statSync(path.join(buildDir, 'icon.png')).size} byte), build/icon.ico (${fs.statSync(path.join(buildDir, 'icon.ico')).size} byte)`);
