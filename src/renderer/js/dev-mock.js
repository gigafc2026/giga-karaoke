/**
 * Jembatan tiruan untuk pratinjau UI di browser biasa (npm run preview).
 * Di aplikasi Electron, window.giga selalu tersedia sehingga modul ini tidak dipakai.
 *
 * Pratinjau juga bisa menambahkan folder lagu dari komputer: file dibaca lewat
 * input folder browser dan diputar dari object URL (tidak diunggah ke mana pun).
 */

const SAMPLE_LRC = `[00:00.00]Giga Karaoke — lagu contoh
[00:04.00]Audio demo diputar langsung di browser
[00:09.00]Lirik mengikuti waktu lagu
[00:15.00]Di aplikasi desktop, lirik dibaca dari file .lrc
[00:23.00]atau .srt di samping file lagu
[00:31.00]Coba juga ubah nada dan tempo lewat tombol Audio
[00:40.00]Tambahkan lagu ke antrean dengan nama penyanyi
[00:49.00]Running text menampilkan penyanyi berikutnya
[00:56.00]Selamat bernyanyi bersama Giga
`;

const SAMPLES = [
  { title: 'Kangen', artist: 'Dewa 19', ext: '.mp4', native: true, karaoke: true, duration: 297 },
  { title: 'Cinta Luar Biasa', artist: 'Andmesh', ext: '.mp4', native: true, karaoke: false, duration: 258 },
  { title: 'Bertaut', artist: 'Nadin Amizah', ext: '.mkv', native: false, karaoke: false, duration: 243 },
  { title: 'Hati-Hati di Jalan', artist: 'Tulus', ext: '.mp4', native: true, karaoke: true, duration: 261 },
  { title: 'Melukis Senja', artist: 'Budi Doremi', ext: '.mp4', native: true, karaoke: false, duration: 232 },
  { title: 'Runtuh', artist: 'Feby Putri & Fiersa', ext: '.avi', native: false, karaoke: false, duration: 244 },
  { title: 'Monokrom', artist: 'Tulus', ext: '.mp4', native: true, karaoke: false, duration: 245 },
  { title: 'Pesan Terakhir', artist: 'Lyodra', ext: '.webm', native: true, karaoke: false, duration: 239 },
  { title: 'Kupu-Kupu', artist: 'Tiara Andini', ext: '.mp4', native: true, karaoke: true, duration: 215 },
  { title: 'Sial', artist: 'Mahalini', ext: '.mp3', native: true, karaoke: false, duration: 213 },
  { title: 'Rumah Singgah', artist: 'Fabio Asher', ext: '.mp4', native: true, karaoke: false, duration: 236 },
  { title: 'Tak Ingin Usai', artist: 'Keisya Levronka', ext: '.mp4', native: true, karaoke: true, duration: 271 },
];

const MEDIA_EXTENSIONS = [
  '.mp4', '.m4v', '.mov', '.webm', '.ogv', '.mkv', '.avi', '.wmv', '.mpg', '.mpeg',
  '.ts', '.m2ts', '.flv', '.vob', '.3gp',
  '.mp3', '.m4a', '.aac', '.wav', '.flac', '.ogg', '.opus', '.wma',
];

const AUDIO_EXTENSIONS = ['.mp3', '.m4a', '.aac', '.wav', '.flac', '.ogg', '.opus', '.wma'];
const LYRICS_EXTENSIONS = ['.lrc', '.srt', '.vtt'];
const NATIVE_EXTENSIONS = ['.mp4', '.m4v', '.mov', '.webm', '.ogv', ...AUDIO_EXTENSIONS];

function hash(text) {
  let value = 0;
  for (let i = 0; i < text.length; i += 1) value = (value * 31 + text.charCodeAt(i)) >>> 0;
  return value.toString(16).padStart(16, '0').slice(0, 16);
}

function extname(name) {
  const index = String(name || '').lastIndexOf('.');
  return index >= 0 ? String(name).slice(index).toLowerCase() : '';
}

function squash(value) {
  return String(value || '')
    .replace(/[_[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.\-_]+|[\s.\-_]+$/g, '')
    .trim();
}

function parseFileName(fileName) {
  const base = squash(String(fileName || '').replace(/\.[^.]+$/, ''));
  const withoutIndex = base.replace(/^\d{1,3}\s*[-.)]\s*/, '').trim();
  const separator = withoutIndex.match(/^(.{1,80}?)\s+(?:-|–|—|\|)\s+(.+)$/);
  if (separator) return { artist: squash(separator[1]), title: squash(separator[2]) };
  return { artist: '', title: squash(withoutIndex) };
}

function readDuration(url, isAudio) {
  return new Promise((resolve) => {
    const element = document.createElement(isAudio ? 'audio' : 'video');
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      element.removeAttribute('src');
      resolve(value);
    };
    element.preload = 'metadata';
    element.onloadedmetadata = () => finish(Number.isFinite(element.duration) ? Math.round(element.duration) : 0);
    element.onerror = () => finish(0);
    setTimeout(() => finish(0), 3000);
    element.src = url;
  });
}

/** Pilih folder dari komputer lewat input folder browser. */
async function pickLocalFolder(songs, settings, lyrics) {
  if (typeof document === 'undefined') return { canceled: true, songs };

  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.setAttribute('webkitdirectory', '');
  input.style.display = 'none';
  document.body.appendChild(input);

  const files = await new Promise((resolve) => {
    let settled = false;
    const finish = (list) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(list);
    };
    input.addEventListener('change', () => finish(Array.from(input.files || [])));
    input.addEventListener('cancel', () => finish([]));
    input.click();
  });

  if (!files.length) return { canceled: true, songs };

  const folderName = (files[0].webkitRelativePath || '').split('/')[0] || 'Folder lokal';
  const folderId = hash(`preview:${folderName}`);
  const mediaFiles = files.filter((file) => MEDIA_EXTENSIONS.includes(extname(file.name))).slice(0, 400);
  if (!mediaFiles.length) throw new Error('Folder tidak berisi file lagu yang didukung.');

  const lyricFiles = files.filter((file) => LYRICS_EXTENSIONS.includes(extname(file.name)));
  const lyricTexts = new Map();
  await Promise.all(lyricFiles.map(async (file) => {
    try {
      const key = (file.webkitRelativePath || file.name).replace(/\.[^.]+$/, '').toLowerCase();
      lyricTexts.set(key, {
        format: extname(file.name).slice(1),
        name: file.name,
        text: await file.text(),
      });
    } catch (err) {
      // abaikan lirik yang gagal dibaca
    }
  }));

  const prepared = mediaFiles.map((file) => {
    const ext = extname(file.name);
    return {
      file,
      ext,
      url: URL.createObjectURL(file),
      isAudio: AUDIO_EXTENSIONS.includes(ext),
    };
  });
  const durations = await Promise.all(prepared.map((entry) => readDuration(entry.url, entry.isAudio)));

  const added = prepared.map((entry, index) => {
    const file = entry.file;
    const relative = file.webkitRelativePath || `${folderName}/${file.name}`;
    const parsed = parseFileName(file.name);
    const song = {
      id: hash(relative),
      kind: 'local',
      path: `preview://${relative}`,
      folderId,
      ext: entry.ext,
      mediaType: entry.isAudio ? 'audio' : 'video',
      demoUrl: entry.url,
      genre: '',
      vocalChannel: 'stereo',
      title: parsed.title || file.name,
      artist: parsed.artist,
      karaoke: /karaoke|instrumental|minus[\s-]?one|tanpa vokal/i.test(file.name),
      native: NATIVE_EXTENSIONS.includes(entry.ext),
      duration: durations[index] || 0,
      favorite: false,
      playCount: 0,
      lastPlayed: 0,
      addedAt: Date.now(),
      hidden: false,
    };
    const lyricKey = relative.replace(/\.[^.]+$/, '').toLowerCase();
    if (lyricTexts.has(lyricKey)) lyrics.set(song.id, lyricTexts.get(lyricKey));
    return song;
  });

  if (!settings.folders.some((folder) => folder.id === folderId)) {
    settings.folders = [
      ...settings.folders,
      { id: folderId, name: folderName, path: `preview://${folderName}`, enabled: true },
    ];
  }

  for (const song of added) {
    const index = songs.findIndex((item) => item.id === song.id);
    if (index >= 0) songs[index] = song;
    else songs.push(song);
  }

  return {
    canceled: false,
    songs,
    stats: { added: added.length, total: songs.length },
    settings,
  };
}

export function createMockBridge() {
  const now = Date.now();
  const songs = SAMPLES.map((sample, index) => ({
    id: hash(`${sample.artist}-${sample.title}`),
    kind: index === 6 ? 'youtube' : 'local',
    videoId: index === 6 ? 'dQw4w9WgXcQ' : undefined,
    path: `D:\\Karaoke\\${sample.artist} - ${sample.title}${sample.ext}`,
    folderId: index === 6 ? undefined : hash('D:\\Karaoke'),
    title: sample.title,
    artist: sample.artist,
    ext: '.mp3',
    mediaType: 'audio',
    demoUrl: '/demo-audio.wav',
    genre: ['Pop', 'Dangdut', 'Rock', ''][index % 4],
    vocalChannel: 'stereo',
    native: true,
    karaoke: sample.karaoke,
    duration: 60,
    favorite: index % 4 === 0,
    playCount: index % 5,
    addedAt: now - index * 86400000,
    hidden: false,
  }));

  const settings = {
    folders: [{ id: hash('D:\\Karaoke'), name: 'Karaoke', path: 'D:\\Karaoke', enabled: true }],
    volume: 0.85,
    muted: false,
    lyricsEnabled: true,
    lyricsOffset: 0,
    autoNext: true,
    shuffle: false,
    repeat: 'off',
    keyShift: 0,
    micEnabled: false,
    micVolume: 0.6,
    micDeviceId: '',
    scanOnStart: true,
    sort: 'title',
    view: 'library',
    lastPlayedId: null,
    tempo: 1,
    channelMode: 'stereo',
    scoreEnabled: true,
    scoreMode: 'random',
    sfxVolume: 0.8,
    screenDisplayId: '',
    displayMode: 'single',
  };

  const lyrics = new Map();
  const find = (id) => songs.find((song) => song.id === id) || null;

  return {
    bootstrap: async () => ({
      songs,
      settings,
      history: [
        { id: songs[0].id, at: Date.now() - 3600000 },
        { id: songs[3].id, at: Date.now() - 86400000 },
      ],
      origin: '',
      version: '1.0.0',
      platform: 'win32',
      ffmpeg: false,
      formats: MEDIA_EXTENSIONS,
      nativeFormats: ['.mp4', '.m4v', '.mov', '.webm', '.ogv'],
      autoConvertFormats: ['.mpg', '.mpeg'],
      dataPath: 'D:\\Giga Karaoke (pratinjau browser)',
      screen: { open: false, displayId: null, displays: [] },
    }),
    pickFolders: async () => pickLocalFolder(songs, settings, lyrics),
    addFolderPath: async () => ({ songs, settings }),
    removeFolder: async (id) => {
      settings.folders = (settings.folders || []).filter((folder) => folder.id !== id);
      for (let index = songs.length - 1; index >= 0; index -= 1) {
        if (songs[index].folderId !== id) continue;
        const [removed] = songs.splice(index, 1);
        if (String(removed?.demoUrl || '').startsWith('blob:')) URL.revokeObjectURL(removed.demoUrl);
        lyrics.delete(removed.id);
      }
      return { songs, settings };
    },
    rescan: async () => ({ songs, stats: { added: 0, removed: 0, total: songs.length } }),
    updateSettings: async (patch) => Object.assign(settings, patch),
    setFavorite: async (id, favorite) => {
      const song = find(id);
      if (song) song.favorite = favorite;
      return { song };
    },
    recordPlay: async (id) => {
      const song = find(id);
      if (song) song.playCount += 1;
      return { song, history: [] };
    },
    updateSong: async (id, patch) => {
      const song = find(id);
      if (song) Object.assign(song, patch);
      return { song };
    },
    hideSong: async (id, hidden) => {
      const song = find(id);
      if (song) song.hidden = hidden;
      return { song };
    },
    deleteSong: async (id) => {
      const index = songs.findIndex((song) => song.id === id);
      const [removed] = index >= 0 ? songs.splice(index, 1) : [];
      if (String(removed?.demoUrl || '').startsWith('blob:')) URL.revokeObjectURL(removed.demoUrl);
      if (removed) lyrics.delete(removed.id);
      return { songs, deleted: index >= 0 };
    },
    getLyrics: async (id) => {
      if (!id) return null;
      const stored = lyrics.get(id);
      if (stored) return stored;
      const song = find(id);
      if (song && song.demoUrl === '/demo-audio.wav') {
        return { format: 'lrc', name: 'contoh.lrc', text: SAMPLE_LRC };
      }
      return null;
    },
    saveLyrics: async (id, text) => {
      const song = find(id);
      const stored = lyrics.get(id);
      const format = stored?.format || 'lrc';
      const demo = song?.demoUrl === '/demo-audio.wav';
      const name = stored?.name || (demo ? 'contoh.lrc' : `${song?.title || 'lirik'}.lrc`);
      lyrics.set(id, { format, name, text });
      return { ok: true, name, format };
    },
    saveThumb: async () => ({ ok: true }),
    openExternal: async () => ({ ok: true }),
    showInFolder: async () => ({ ok: true }),
    convert: async () => {
      throw new Error('Konversi butuh aplikasi desktop dan FFmpeg.');
    },
    hasConverted: async () => false,
    searchYouTube: async () => [],
    youtubeInfo: async () => {
      throw new Error('Pencarian YouTube hanya tersedia di aplikasi desktop.');
    },
    addYouTube: async () => {
      throw new Error('Tambahkan YouTube lewat aplikasi desktop.');
    },
    openScreen: async () => {
      throw new Error('Layar eksternal hanya tersedia di aplikasi desktop.');
    },
    closeScreen: async () => ({ open: false, displays: [] }),
    screenStatus: async () => ({ open: false, displays: [] }),
    sendScreenState: () => {},
    onLibraryUpdated: () => () => {},
    onScan: () => () => {},
    onConvertProgress: () => () => {},
    onScreenStatus: () => () => {},
    onScreenState: () => () => {},
  };
}
