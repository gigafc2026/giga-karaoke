'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const fsp = require('node:fs/promises');

const VIDEO_EXTENSIONS = [
  '.mp4', '.m4v', '.mov', '.webm', '.ogv',
  '.mkv', '.avi', '.wmv', '.mpg', '.mpeg',
  '.ts', '.m2ts', '.flv', '.vob', '.3gp',
];

const AUDIO_EXTENSIONS = ['.mp3', '.m4a', '.aac', '.wav', '.flac', '.ogg', '.opus', '.wma'];
const CDG_EXTENSION = '.cdg';
const MEDIA_EXTENSIONS = [...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS, CDG_EXTENSION];

// Container yang bisa diputar langsung oleh mesin video Chromium (tanpa konversi).
const NATIVE_CONTAINERS = ['.mp4', '.m4v', '.mov', '.webm', '.ogv'];

// Kontainer MPEG-PS (MPG/MPEG, umum pada VCD/SVCD karaoke) tidak didukung mesin
// video Chromium. Berkas ini dikonversi otomatis ke MP4 saat akan diputar.
const AUTO_CONVERT_EXTENSIONS = ['.mpg', '.mpeg'];

const LYRICS_EXTENSIONS = ['.lrc', '.srt', '.vtt'];

const SKIP_DIRS = new Set([
  'node_modules', '$recycle.bin', 'system volume information',
  '.git', '__macosx', 'windows', 'program files', 'program files (x86)',
]);

const MAX_DEPTH = 12;
const MAX_FILES = 50000;

function makeId(filePath) {
  return crypto.createHash('sha1').update(filePath.toLowerCase()).digest('hex').slice(0, 16);
}

function stripExtension(name) {
  return name.replace(/\.[^.\\/]+$/, '');
}

/** Nama berkas tanpa folder; menerima pemisah Windows (\\) maupun POSIX (/). */
function baseName(filePath) {
  return String(filePath || '').split(/[\\/]/).pop() || '';
}

/**
 * Ubah nama file menjadi judul + artis.
 * Contoh: "Dewa 19 - Kangen (Karaoke).mp4" -> { artist: 'Dewa 19', title: 'Kangen', karaoke: true }
 */
function parseSongName(filePath) {
  const base = stripExtension(baseName(filePath));
  let name = base.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();

  // Buang nomor urut di awal: "01 - ", "01. ", "[01] ", "1)"
  name = name.replace(/^\s*[\[(]?\d{1,3}[\])]?\s*[-.)]\s*/, '').trim();

  let artist = '';
  let title = name;

  const separator = name.match(/^(.{1,80}?)\s+(?:-|–|—|\|)\s+(.+)$/);
  if (separator) {
    artist = separator[1].trim();
    title = separator[2].trim();
  }

  const tags = [];
  const tagPattern = /[[(]([^\])]{0,48})[\])]/g;
  title = title.replace(tagPattern, (_full, inner) => {
    tags.push(String(inner).trim());
    return ' ';
  });
  artist = artist.replace(tagPattern, ' ');

  const squash = (value) => value.replace(/\s+/g, ' ').replace(/^[\s.\-_]+|[\s.\-_]+$/g, '').trim();
  title = squash(title);
  artist = squash(artist);

  if (!title) title = squash(name);

  const haystack = `${base} ${tags.join(' ')}`;
  const karaoke = /karaoke|instrumental|minus[\s-]?one|tanpa vokal|no vocal|backing track/i.test(haystack);

  return { title, artist, karaoke, tags };
}

function isVideoFile(filePath) {
  return VIDEO_EXTENSIONS.includes(path.extname(filePath).toLowerCase());
}

function isAudioFile(filePath) {
  return AUDIO_EXTENSIONS.includes(path.extname(filePath).toLowerCase());
}

function mediaTypeOf(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === CDG_EXTENSION) return 'cdg';
  if (AUDIO_EXTENSIONS.includes(ext)) return 'audio';
  return 'video';
}

function isNativeMedia(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (AUDIO_EXTENSIONS.includes(ext)) return true;
  return NATIVE_CONTAINERS.includes(ext);
}

function pairingKey(filePath) {
  return `${path.dirname(filePath).toLowerCase()}|${stripExtension(path.basename(filePath)).toLowerCase()}`;
}

async function collectFiles(rootDir, onFile, extensions = MEDIA_EXTENSIONS) {
  const results = [];
  const stack = [{ dir: rootDir, depth: 0 }];

  while (stack.length && results.length < MAX_FILES) {
    const { dir, depth } = stack.pop();
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch (err) {
      continue;
    }

    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth >= MAX_DEPTH) continue;
        if (SKIP_DIRS.has(entry.name.toLowerCase())) continue;
        if (entry.name.startsWith('.')) continue;
        stack.push({ dir: full, depth: depth + 1 });
        continue;
      }
      if (!entry.isFile() && !entry.isSymbolicLink()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!extensions.includes(ext)) continue;

      let stat;
      try {
        stat = await fsp.stat(full);
      } catch (err) {
        continue;
      }
      if (!stat.isFile()) continue;

      results.push({ path: full, size: stat.size, mtime: Math.round(stat.mtimeMs), ext });
      if (typeof onFile === 'function') onFile(results.length);
      if (results.length >= MAX_FILES) break;
    }
  }

  return results;
}

/**
 * Sinkronkan isi folder lagu pada pengaturan dengan database.
 * Video, audio (MP3+LRC), dan CDG (dipasangkan dengan audio pendamping) diindeks.
 */
async function syncLibrary(store, { onProgress } = {}) {
  const settings = store.settings();
  const folders = (settings.folders || []).filter((folder) => folder && folder.path && folder.enabled !== false);

  const found = [];
  const seenPaths = new Set();

  for (const folder of folders) {
    let files = [];
    try {
      files = await collectFiles(folder.path, (count) => {
        if (typeof onProgress === 'function' && count % 25 === 0) onProgress({ folder: folder.path, count });
      });
    } catch (err) {
      console.warn('[library] gagal memindai', folder.path, err.message);
      continue;
    }
    for (const file of files) {
      const key = file.path.toLowerCase();
      if (seenPaths.has(key)) continue;
      seenPaths.add(key);
      found.push({ ...file, folderId: folder.id });
    }
  }

  // Pemetaan audio pendamping untuk file CDG.
  const audioByBase = new Map();
  const cdgBases = new Set();
  for (const file of found) {
    if (file.ext === CDG_EXTENSION) cdgBases.add(pairingKey(file.path));
    else if (AUDIO_EXTENSIONS.includes(file.ext)) audioByBase.set(pairingKey(file.path), file.path);
  }

  const pairedAudio = new Set();
  for (const key of cdgBases) {
    const audio = audioByBase.get(key);
    if (audio) pairedAudio.add(audio.toLowerCase());
  }

  let added = 0;
  let updated = 0;
  let removed = 0;
  const now = Date.now();
  const songs = store.data.songs;

  for (const file of found) {
    if (pairedAudio.has(file.path.toLowerCase())) continue;

    const id = makeId(file.path);
    const parsed = parseSongName(file.path);
    const existing = songs[id];
    const mediaType = mediaTypeOf(file.path);
    const audioPath = mediaType === 'cdg' ? (audioByBase.get(pairingKey(file.path)) || '') : '';
    const native = mediaType === 'audio' ? true : (mediaType === 'video' ? NATIVE_CONTAINERS.includes(file.ext) : false);

    if (existing) {
      const changed = existing.size !== file.size || existing.mtime !== file.mtime;
      existing.path = file.path;
      existing.folderId = file.folderId;
      existing.ext = file.ext;
      existing.size = file.size;
      existing.mtime = file.mtime;
      existing.native = native;
      existing.mediaType = mediaType;
      existing.audioPath = audioPath;
      existing.karaoke = parsed.karaoke;
      if (!existing.genre) existing.genre = '';
      if (!existing.vocalChannel) existing.vocalChannel = 'stereo';
      if (!existing.titleEdited) {
        existing.title = parsed.title;
        existing.artist = parsed.artist;
      }
      if (changed) updated += 1;
    } else {
      songs[id] = {
        id,
        kind: 'local',
        path: file.path,
        folderId: file.folderId,
        ext: file.ext,
        size: file.size,
        mtime: file.mtime,
        mediaType,
        audioPath,
        genre: '',
        vocalChannel: 'stereo',
        title: parsed.title,
        artist: parsed.artist,
        karaoke: parsed.karaoke,
        native,
        duration: 0,
        favorite: false,
        playCount: 0,
        lastPlayed: 0,
        addedAt: now,
        hidden: false,
      };
      added += 1;
    }
  }

  for (const song of Object.values(songs)) {
    if (song.kind !== 'local') continue;
    const lower = String(song.path || '').toLowerCase();
    if (!seenPaths.has(lower) || pairedAudio.has(lower)) {
      delete songs[song.id];
      removed += 1;
    }
  }

  store.saveNow();

  return {
    added,
    updated,
    removed,
    folders: folders.length,
    total: Object.keys(songs).length,
  };
}

module.exports = {
  VIDEO_EXTENSIONS,
  AUDIO_EXTENSIONS,
  MEDIA_EXTENSIONS,
  CDG_EXTENSION,
  NATIVE_CONTAINERS,
  AUTO_CONVERT_EXTENSIONS,
  LYRICS_EXTENSIONS,
  parseSongName,
  isVideoFile,
  isAudioFile,
  mediaTypeOf,
  isNativeMedia,
  collectFiles,
  syncLibrary,
  makeId,
};
