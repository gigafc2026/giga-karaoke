'use strict';

const crypto = require('node:crypto');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function parseVideoId(input) {
  if (!input) return null;
  const raw = String(input).trim();

  // ID mentah 11 karakter
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;

  let url;
  try {
    url = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
  } catch (err) {
    return null;
  }

  const host = url.hostname.replace(/^www\./, '').replace(/^m\./, '').replace(/^music\./, '');
  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0];
    return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
  }
  if (!/(^|\.)youtube(-nocookie)?\.com$/.test(host)) return null;

  const v = url.searchParams.get('v');
  if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;

  const segments = url.pathname.split('/').filter(Boolean);
  const markers = ['embed', 'shorts', 'live', 'v'];
  for (let i = 0; i < segments.length; i += 1) {
    if (markers.includes(segments[i]) && segments[i + 1]) {
      const id = segments[i + 1];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
  }
  return null;
}

function hashId(...parts) {
  return crypto.createHash('sha1').update(parts.join('|').toLowerCase()).digest('hex').slice(0, 16);
}

async function oembed(videoId) {
  const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`;
  const res = await fetch(endpoint, { headers: { 'User-Agent': UA, 'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8' } });
  if (!res.ok) throw new Error(`oEmbed gagal (${res.status})`);
  const data = await res.json();
  return {
    videoId,
    title: String(data.title || 'Tanpa judul'),
    artist: String(data.author_name || ''),
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
}

function parseDurationText(text) {
  if (!text) return 0;
  // YouTube memakai "5:23" (en) atau "5.23" (id) untuk menit.detik.
  const parts = String(text).trim().split(/[:.]/).map((part) => Number(part.trim()));
  if (!parts.length || parts.some((part) => Number.isNaN(part))) return 0;
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

function collectVideoRenderers(node, out, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 14 || out.length >= 24) return;
  if (node.videoRenderer) {
    const v = node.videoRenderer;
    const title = v.title && Array.isArray(v.title.runs) ? v.title.runs.map((r) => r.text).join('') : (v.title && v.title.simpleText) || '';
    const owner = v.ownerText && Array.isArray(v.ownerText.runs) && v.ownerText.runs[0] ? v.ownerText.runs[0].text : '';
    if (v.videoId && title) {
      out.push({
        videoId: v.videoId,
        title: title.trim(),
        artist: String(owner || '').trim(),
        duration: parseDurationText(v.lengthText && v.lengthText.simpleText),
        durationText: (v.lengthText && v.lengthText.simpleText) || '',
        thumbnail: `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`,
        views: (v.shortViewCountText && (v.shortViewCountText.simpleText || (v.shortViewCountText.runs || []).map((r) => r.text).join(''))) || '',
      });
    }
    return;
  }
  for (const key of Object.keys(node)) {
    collectVideoRenderers(node[key], out, depth + 1);
    if (out.length >= 24) return;
  }
}

async function search(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&hl=id&gl=ID&sp=EgIQAQ%253D%253D`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
      Accept: 'text/html,application/xhtml+xml',
    },
  });
  if (!res.ok) throw new Error(`Pencarian YouTube gagal (${res.status})`);
  const html = await res.text();

  const patterns = [
    /var\s+ytInitialData\s*=\s*(\{.+?\});\s*<\/script>/s,
    /window\["ytInitialData"\]\s*=\s*(\{.+?\});?\s*<\/script>/s,
    /ytInitialData"?\]?\s*=\s*(\{.+?\});?\s*(?:<\/script>|window)/s,
  ];

  let data = null;
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (!match) continue;
    try {
      data = JSON.parse(match[1]);
      break;
    } catch (err) {
      // coba pola berikutnya
    }
  }

  if (!data) {
    // Fallback: ambil videoId dari markup jika struktur berubah
    const ids = [...html.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"/g)].map((m) => m[1]);
    const unique = [...new Set(ids)].slice(0, 12);
    return unique.map((videoId) => ({
      videoId,
      title: 'Video YouTube',
      artist: '',
      duration: 0,
      durationText: '',
      thumbnail: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
      views: '',
    }));
  }

  const out = [];
  collectVideoRenderers(data, out);
  return out;
}

async function resolve(input) {
  const videoId = parseVideoId(input);
  if (!videoId) throw new Error('Link YouTube tidak valid');
  try {
    const info = await oembed(videoId);
    return { ...info, thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` };
  } catch (err) {
    return {
      videoId,
      title: 'Video YouTube',
      artist: '',
      thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    };
  }
}

function makeSong(info) {
  const id = hashId('youtube', info.videoId);
  return {
    id,
    kind: 'youtube',
    videoId: info.videoId,
    title: info.title || 'Video YouTube',
    artist: info.artist || '',
    duration: info.duration || 0,
    favorite: false,
    playCount: 0,
    lastPlayed: 0,
    addedAt: Date.now(),
    hidden: false,
    native: true,
    ext: '.yt',
  };
}

module.exports = { parseVideoId, parseDurationText, search, resolve, makeSong, hashId };
