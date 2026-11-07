'use strict';

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

let availability = null;

function available() {
  if (availability !== null) return availability;
  try {
    const result = spawnSync('ffmpeg', ['-version'], { windowsHide: true, timeout: 4000 });
    availability = Boolean(result && result.status === 0);
  } catch (err) {
    availability = false;
  }
  return availability;
}

function probeDuration(input) {
  try {
    const result = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', input], { windowsHide: true, timeout: 8000 });
    if (result && result.status === 0) {
      const value = parseFloat(String(result.stdout).trim());
      if (Number.isFinite(value)) return value;
    }
  } catch (err) {
    // abaikan, akan memakai progress tak tentu
  }
  return 0;
}

function timestampToSeconds(value) {
  const parts = String(value).split(':').map((part) => Number(part));
  if (parts.some((part) => Number.isNaN(part))) return 0;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

/**
 * Konversi media apa pun ke MP4 (H.264 + AAC) agar bisa diputar mesin video Chromium.
 * Untuk CDG, audio pendamping diberikan lewat `audioInput` karena file .cdg tidak bersuara.
 * Membutuhkan FFmpeg di PATH.
 */
function transcode(input, output, { onProgress, audioInput = '' } = {}) {
  return new Promise((resolve, reject) => {
    if (!available()) {
      reject(new Error('FFmpeg tidak ditemukan. Pasang FFmpeg lalu tambahkan ke PATH.'));
      return;
    }
    if (!fs.existsSync(input)) {
      reject(new Error('File sumber tidak ditemukan'));
      return;
    }

    fs.mkdirSync(path.dirname(output), { recursive: true });
    const duration = probeDuration(input) || (audioInput ? probeDuration(audioInput) : 0);

    const args = ['-y', '-nostdin', '-hide_banner', '-i', input];
    if (audioInput) args.push('-i', audioInput);
    args.push(
      '-map', '0:v:0',
      '-map', audioInput ? '1:a:0' : '0:a:0?',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
      '-c:a', 'aac', '-b:a', '192k', '-ac', '2',
      '-movflags', '+faststart',
      '-shortest',
      output,
    );

    const child = spawn('ffmpeg', args, { windowsHide: true });
    let stderr = '';

    child.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      stderr = (stderr + text).slice(-8000);
      const match = /time=(\d{2}:\d{2}:\d{2}(?:\.\d+)?)/.exec(text);
      if (match && duration > 0 && typeof onProgress === 'function') {
        const seconds = timestampToSeconds(match[1]);
        const percent = Math.max(0, Math.min(99, Math.round((seconds / duration) * 100)));
        onProgress(percent);
      }
    });

    child.on('error', (err) => reject(new Error(`Gagal menjalankan FFmpeg: ${err.message}`)));
    child.on('close', (code) => {
      if (code === 0 && fs.existsSync(output)) {
        if (typeof onProgress === 'function') onProgress(100);
        resolve(output);
        return;
      }
      const tail = stderr.split('\n').filter(Boolean).slice(-4).join(' ');
      reject(new Error(`Konversi gagal (kode ${code}). ${tail}`));
    });
  });
}

module.exports = { available, transcode };
