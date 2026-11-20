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

function pad(value, size = 2) {
  return String(value).padStart(size, '0');
}

/** Format waktu LRC: [mm:ss.xx] */
export function formatLrcTime(seconds) {
  const centis = Math.max(0, Math.round((Number(seconds) || 0) * 100));
  const minutes = Math.floor(centis / 6000);
  const secs = Math.floor(centis / 100) % 60;
  return `${pad(minutes)}:${pad(secs)}.${pad(centis % 100)}`;
}

/** Format waktu subtitle: HH:MM:SS.mmm (atau koma untuk SRT). */
export function formatSubtitleTime(seconds, { comma = false } = {}) {
  const total = Math.max(0, Math.round((Number(seconds) || 0) * 1000));
  const hours = Math.floor(total / 3600000);
  const minutes = Math.floor(total / 60000) % 60;
  const secs = Math.floor(total / 1000) % 60;
  const millis = total % 1000;
  return `${pad(hours)}:${pad(minutes)}:${pad(secs)}${comma ? ',' : '.'}${pad(millis, 3)}`;
}

/**
 * Ubah daftar baris lirik menjadi teks file sesuai format aslinya.
 * Tag metadata LRC ([ti:], [ar:], [offset:], ...) dipertahankan.
 */
export function serializeLyrics(lines, format = 'lrc', { raw = '' } = {}) {
  const sorted = (Array.isArray(lines) ? lines : [])
    .map((line) => ({ time: Math.max(0, Number(line.time) || 0), text: String(line.text ?? '') }))
    .filter((line) => line.text.trim() !== '')
    .sort((a, b) => a.time - b.time);

  if (!sorted.length) return '';

  const normalized = String(format).toLowerCase();
  if (normalized === 'srt' || normalized === 'vtt') {
    const isVtt = normalized === 'vtt';
    const blocks = sorted.map((line, index) => {
      const next = sorted[index + 1];
      const end = next && next.time > line.time ? next.time : line.time + 4;
      const range = `${formatSubtitleTime(line.time, { comma: !isVtt })} --> ${formatSubtitleTime(end, { comma: !isVtt })}`;
      return `${isVtt ? '' : `${index + 1}\n`}${range}\n${line.text}`;
    });
    return `${isVtt ? 'WEBVTT\n\n' : ''}${blocks.join('\n\n')}\n`;
  }

  const meta = String(raw)
    .split('\n')
    .map((row) => row.trim())
    .filter((row) => /^\[[a-zA-Z#][^:\]]*:[^\]]*\]$/.test(row));
  const body = sorted.map((line) => `[${formatLrcTime(line.time)}]${line.text}`).join('\n');
  return `${meta.length ? `${meta.join('\n')}\n` : ''}${body}\n`;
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
