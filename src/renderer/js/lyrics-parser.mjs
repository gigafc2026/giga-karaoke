/**
 * Parser lirik: mendukung .lrc, .srt, dan .vtt.
 * Semua fungsi murni agar bisa diuji tanpa DOM.
 */

const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const SRT_TIME = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/;

function toSeconds(minutes, seconds, fraction) {
  const min = Number(minutes) || 0;
  const sec = Number(seconds) || 0;
  let ms = 0;
  if (fraction != null) {
    const raw = String(fraction);
    ms = Number(raw) / (raw.length === 3 ? 1000 : 100);
  }
  return min * 60 + sec + ms;
}

function cleanLine(text) {
  return String(text)
    .replace(/\r/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\{\\[^}]*\}/g, '')
    .trim();
}

export function parseLrc(text) {
  const lines = [];
  for (const raw of String(text).split('\n')) {
    TIME_TAG.lastIndex = 0;
    const stamps = [];
    let match;
    while ((match = TIME_TAG.exec(raw)) !== null) {
      stamps.push(toSeconds(match[1], match[2], match[3]));
    }
    if (!stamps.length) continue;
    const content = cleanLine(raw.replace(TIME_TAG, ''));
    if (!content) continue;
    for (const time of stamps) lines.push({ time, text: content });
  }
  return lines.sort((a, b) => a.time - b.time);
}

export function parseSrt(text) {
  const normalized = String(text).replace(/\r/g, '').replace(/^WEBVTT[^\n]*\n/, '');
  const blocks = normalized.split(/\n{2,}/);
  const lines = [];

  for (const block of blocks) {
    const rows = block.split('\n').filter((row) => row.trim() !== '');
    if (!rows.length) continue;
    const timeIndex = rows.findIndex((row) => SRT_TIME.test(row));
    if (timeIndex === -1) continue;
    const match = SRT_TIME.exec(rows[timeIndex]);
    const start = toSeconds(
      Number(match[1]) * 60 + Number(match[2]),
      match[3],
      match[4],
    );
    const content = cleanLine(rows.slice(timeIndex + 1).join(' '));
    if (!content) continue;
    lines.push({ time: start, text: content });
  }
  return lines.sort((a, b) => a.time - b.time);
}

export function parseLyrics(text, format = 'lrc') {
  if (!text) return [];
  const normalizedFormat = String(format).toLowerCase();
  if (normalizedFormat === 'srt' || normalizedFormat === 'vtt') {
    const parsed = parseSrt(text);
    if (parsed.length) return parsed;
  }
  return parseLrc(text);
}

/**
 * Cari indeks baris lirik yang sedang aktif untuk waktu tertentu.
 * Mengembalikan -1 jika lirik belum dimulai.
 */
export function findActiveLine(lines, seconds) {
  if (!Array.isArray(lines) || !lines.length) return -1;
  let low = 0;
  let high = lines.length - 1;
  let result = -1;
  const target = Number(seconds) || 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].time <= target + 0.05) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return result;
}
