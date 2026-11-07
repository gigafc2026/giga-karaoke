'use strict';

// Menjalankan UI Giga Karaoke di browser biasa (tanpa Electron).
// Renderer otomatis memakai data contoh ketika jembatan desktop tidak tersedia,
// dan lagu contoh memakai audio demo yang dihasilkan server ini agar bisa diputar.

const path = require('node:path');
const fs = require('node:fs');
const { startServer } = require('../src/main/media-server');

const root = path.join(__dirname, '..', 'src', 'renderer');
const thumbs = path.join(__dirname, '..', '.preview-thumbs');
fs.mkdirSync(thumbs, { recursive: true });

const SAMPLE_RATE = 22050;
const DEMO_SECONDS = 60;

const NOTES = { C: 261.63, D: 293.66, E: 329.63, F: 349.23, G: 392.0, A: 440.0, B: 493.88 };

/** Lagu contoh sederhana: pad akor + arpeggio + melodi + kick, 60 detik. */
function buildDemoAudio() {
  const frames = SAMPLE_RATE * DEMO_SECONDS;
  const data = Buffer.alloc(frames * 4);
  const chords = [
    [NOTES.C, NOTES.E, NOTES.G],
    [NOTES.G, NOTES.B, NOTES.D * 2],
    [NOTES.A, NOTES.C * 2, NOTES.E],
    [NOTES.F, NOTES.A, NOTES.C * 2],
  ];
  const melody = [
    NOTES.E * 2, NOTES.G * 2, NOTES.A * 2, NOTES.G * 2,
    NOTES.E * 2, NOTES.D * 2, NOTES.C * 2, NOTES.D * 2,
  ];
  const barSeconds = 4;
  const twoPi = Math.PI * 2;

  for (let i = 0; i < frames; i += 1) {
    const t = i / SAMPLE_RATE;
    const bar = Math.floor(t / barSeconds) % chords.length;
    const chord = chords[bar];
    const inBar = t % barSeconds;
    let music = 0;

    for (let n = 0; n < chord.length; n += 1) {
      const freq = chord[n];
      const env = Math.min(1, inBar / 0.6) * Math.min(1, (barSeconds - inBar) / 0.8);
      music += Math.sin(twoPi * freq * t + n) * 0.1 * env;
      music += Math.sin(twoPi * freq * 2 * t) * 0.025 * env;
    }

    const step = Math.floor((inBar / barSeconds) * 8) % chord.length;
    const stepT = t % (barSeconds / 8);
    music += Math.sin(twoPi * chord[step] * 2 * t) * 0.11 * Math.exp(-stepT * 5);

    const beatT = t % 0.8;
    music += Math.sin(twoPi * (55 + 60 * Math.exp(-beatT * 30)) * beatT) * 0.16 * Math.exp(-beatT * 12);

    // Melodi hanya di kanal kanan: "Kiri" jadi minus one, "Vocal remover" (L-R) menyisakan melodi.
    const melIndex = Math.floor(t) % melody.length;
    const melT = t % 1;
    const vocal = Math.sin(twoPi * melody[melIndex] * t) * 0.12 * Math.exp(-melT * 2.2);

    const clamp = (value) => Math.max(-1, Math.min(1, value));
    data.writeInt16LE(Math.round(clamp(music * 0.85) * 32000), i * 4);
    data.writeInt16LE(Math.round(clamp((music + vocal) * 0.85) * 32000), i * 4 + 2);
  }

  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

let demoAudio = null;

function serveDemoAudio(req, res) {
  if (!demoAudio) demoAudio = buildDemoAudio();
  const total = demoAudio.length;
  const headers = {
    'Content-Type': 'audio/wav',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=3600',
  };

  const match = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim());
  if (match && (match[1] || match[2])) {
    let start = match[1] ? Number(match[1]) : 0;
    let end = match[2] ? Number(match[2]) : total - 1;
    if (!match[1] && match[2]) {
      start = Math.max(total - Number(match[2]), 0);
      end = total - 1;
    }
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      res.end();
      return;
    }
    end = Math.min(end, total - 1);
    res.writeHead(206, {
      ...headers,
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': end - start + 1,
    });
    res.end(req.method === 'HEAD' ? undefined : demoAudio.subarray(start, end + 1));
    return;
  }

  res.writeHead(200, { ...headers, 'Content-Length': total });
  res.end(req.method === 'HEAD' ? undefined : demoAudio);
}

startServer({
  rootDir: root,
  thumbsDir: thumbs,
  resolveMedia: () => null,
  host: '127.0.0.1',
  extraRoutes: { '/demo-audio.wav': serveDemoAudio },
})
  .then((instance) => {
    console.log(`Giga Karaoke preview: ${instance.origin}`);
  })
  .catch((err) => {
    console.error('Gagal menjalankan preview:', err);
    process.exit(1);
  });
