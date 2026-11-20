'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, shell, session, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const { Store } = require('./store');
const library = require('./library');
const { startServer } = require('./media-server');
const youtube = require('./youtube');
const transcoder = require('./transcoder');

const IS_DEV = process.argv.includes('--dev');
const IS_SMOKE = process.argv.includes('--smoke');

app.setName('Giga Karaoke');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const RENDERER_DIR = path.join(__dirname, '..', 'renderer');
const PRELOAD = path.join(__dirname, '..', 'preload', 'preload.js');
const ICON = path.join(__dirname, '..', '..', 'build', 'icon.ico');
const USER_DATA = app.getPath('userData');
const THUMBS_DIR = path.join(USER_DATA, 'thumbnails');
const CONVERTED_DIR = path.join(USER_DATA, 'converted');

let mainWindow = null;
let presentationWindow = null;
let presentationDisplayId = null;
let store = null;
let server = null;
let watchers = [];
let rescanTimer = null;
let scanning = null;
// Menyimpan konversi yang sedang berjalan agar klik berulang tidak menjalankan FFmpeg ganda.
const conversions = new Map();

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.whenReady().then(boot).catch((err) => {
    console.error('[boot] gagal:', err);
    dialog.showErrorBox('Giga Karaoke', `Aplikasi gagal dijalankan.\n\n${err.message}`);
    app.quit();
  });
}

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function displayList() {
  const primaryId = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((display) => ({
    id: String(display.id),
    label: display.label || '',
    width: display.size.width,
    height: display.size.height,
    primary: display.id === primaryId,
  }));
}

function screenStatus() {
  return {
    open: Boolean(presentationWindow && !presentationWindow.isDestroyed()),
    displayId: presentationDisplayId,
    displays: displayList(),
  };
}

function pickDisplay(displayId) {
  const displays = screen.getAllDisplays();
  const wanted = displayId || store.settings().screenDisplayId;
  if (wanted) {
    const match = displays.find((display) => String(display.id) === String(wanted));
    if (match) return match;
  }
  const primary = screen.getPrimaryDisplay();
  return displays.find((display) => display.id !== primary.id) || primary;
}

function openPresentation(displayId) {
  if (presentationWindow && !presentationWindow.isDestroyed()) {
    presentationWindow.focus();
    send('screen:status', screenStatus());
    return screenStatus();
  }

  const display = pickDisplay(displayId);
  const bounds = display.bounds;
  presentationDisplayId = String(display.id);

  presentationWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: '#050209',
    show: false,
    skipTaskbar: false,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  presentationWindow.setMenuBarVisibility(false);
  presentationWindow.loadURL(`${server.origin}/screen.html`);

  presentationWindow.once('ready-to-show', () => {
    if (!presentationWindow || presentationWindow.isDestroyed()) return;
    presentationWindow.show();
    presentationWindow.setFullScreen(true);
    presentationWindow.focus();
  });

  presentationWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'Escape' || input.key === 'F11') {
      event.preventDefault();
      closePresentation();
    }
  });

  presentationWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  presentationWindow.on('closed', () => {
    presentationWindow = null;
    send('screen:status', screenStatus());
  });

  send('screen:status', screenStatus());
  return screenStatus();
}

function closePresentation() {
  if (presentationWindow && !presentationWindow.isDestroyed()) {
    presentationWindow.close();
  }
  presentationWindow = null;
  send('screen:status', screenStatus());
  return screenStatus();
}

function resolveMedia(id, variant) {
  const song = store.song(id);
  if (!song || song.kind !== 'local') return null;

  if (variant === 'converted') {
    const converted = path.join(CONVERTED_DIR, `${song.id}.mp4`);
    return fs.existsSync(converted) ? { path: converted } : null;
  }

  if (!song.path || !fs.existsSync(song.path)) return null;
  return { path: song.path };
}

function decodeText(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(buffer.subarray(2));
  }
  if (buffer[0] === 0xfe && buffer[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(buffer.subarray(2));
  }
  const utf8 = new TextDecoder('utf-8').decode(buffer).replace(/^\uFEFF/, '');
  if (utf8.includes('\uFFFD')) {
    try {
      return new TextDecoder('windows-1252').decode(buffer);
    } catch (err) {
      return utf8;
    }
  }
  return utf8;
}

function resolveLyricsFile(song) {
  if (!song || song.kind !== 'local' || !song.path) return null;
  const base = song.path.replace(/\.[^.\\/]+$/, '');
  for (const ext of library.LYRICS_EXTENSIONS) {
    const candidate = base + ext;
    try {
      if (!fs.existsSync(candidate)) continue;
      const stat = fs.statSync(candidate);
      if (!stat.isFile()) continue;
      return { path: candidate, format: ext.slice(1), name: path.basename(candidate) };
    } catch (err) {
      continue;
    }
  }
  return null;
}

function findLyrics(song) {
  const file = resolveLyricsFile(song);
  if (!file) return null;
  try {
    return { ...file, text: decodeText(fs.readFileSync(file.path)) };
  } catch (err) {
    return null;
  }
}

async function runScan({ silent = false } = {}) {
  if (scanning) return scanning;
  scanning = (async () => {
    send('library:scan', { scanning: true, count: 0 });
    try {
      const stats = await library.syncLibrary(store, {
        onProgress: ({ count }) => send('library:scan', { scanning: true, count }),
      });
      send('library:scan', { scanning: false, stats });
      send('library:updated', { songs: store.songs(), stats });
      if (!silent) console.log('[scan]', stats);
      return stats;
    } catch (err) {
      console.error('[scan] gagal', err);
      send('library:scan', { scanning: false, error: err.message });
      throw err;
    } finally {
      scanning = null;
    }
  })();
  return scanning;
}

function scheduleRescan() {
  if (rescanTimer) clearTimeout(rescanTimer);
  rescanTimer = setTimeout(() => {
    rescanTimer = null;
    runScan({ silent: true }).catch(() => {});
  }, 2500);
}

function setupWatchers() {
  for (const watcher of watchers) {
    try {
      watcher.close();
    } catch (err) {
      // abaikan
    }
  }
  watchers = [];

  for (const folder of store.settings().folders || []) {
    if (!folder.path || !fs.existsSync(folder.path)) continue;
    try {
      const watcher = fs.watch(folder.path, { recursive: true }, () => scheduleRescan());
      watcher.on('error', () => {});
      watchers.push(watcher);
    } catch (err) {
      console.warn('[watch] tidak bisa memantau', folder.path, err.message);
    }
  }
}

async function boot() {
  store = new Store(USER_DATA);
  store.load();

  fs.mkdirSync(THUMBS_DIR, { recursive: true });
  fs.mkdirSync(CONVERTED_DIR, { recursive: true });

  server = await startServer({
    rootDir: RENDERER_DIR,
    thumbsDir: THUMBS_DIR,
    resolveMedia,
  });

  registerIpc();

  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const url = details?.requestingUrl || webContents.getURL();
    const trusted = typeof url === 'string' && url.startsWith(server.origin);
    callback(trusted && (permission === 'media' || permission === 'audioCapture' || permission === 'fullscreen'));
  });

  createWindow();
  buildMenu();
  setupWatchers();

  if (store.settings().scanOnStart) {
    runScan({ silent: true }).catch(() => {});
  }

  if (IS_SMOKE) runSmokeTest();
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 1080,
    minHeight: 660,
    backgroundColor: '#08060f',
    title: 'Giga Karaoke',
    icon: fs.existsSync(ICON) ? ICON : undefined,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!IS_SMOKE) mainWindow.show();
  });

  mainWindow.loadURL(`${server.origin}/`);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(server.origin)) event.preventDefault();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function buildMenu() {
  if (!IS_DEV) {
    Menu.setApplicationMenu(null);
    return;
  }
  const template = [
    {
      label: 'Aplikasi',
      submenu: [
        { role: 'reload', label: 'Muat ulang' },
        { role: 'toggleDevTools', label: 'Alat pengembang' },
        { type: 'separator' },
        { role: 'quit', label: 'Keluar' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function uniqueFolderId(folderPath) {
  return library.makeId(folderPath);
}

function addFolderToStore(folderPath) {
  const settings = store.settings();
  const exists = (settings.folders || []).some((folder) => folder.path.toLowerCase() === folderPath.toLowerCase());
  if (exists) return null;
  const folder = {
    id: uniqueFolderId(folderPath),
    name: path.basename(folderPath) || folderPath,
    path: folderPath,
    addedAt: Date.now(),
    enabled: true,
  };
  settings.folders = [...(settings.folders || []), folder];
  store.save();
  return folder;
}

function registerIpc() {
  ipcMain.handle('bootstrap', () => ({
    songs: store.songs(),
    settings: store.settings(),
    history: store.data.history,
    origin: server.origin,
    version: app.getVersion(),
    platform: process.platform,
    ffmpeg: transcoder.available(),
    formats: library.MEDIA_EXTENSIONS,
    videoFormats: library.VIDEO_EXTENSIONS,
    audioFormats: library.AUDIO_EXTENSIONS,
    nativeFormats: library.NATIVE_CONTAINERS,
    autoConvertFormats: library.AUTO_CONVERT_EXTENSIONS,
    dataPath: USER_DATA,
    screen: screenStatus(),
  }));

  ipcMain.handle('screen:open', (_event, displayId) => openPresentation(displayId));
  ipcMain.handle('screen:close', () => closePresentation());
  ipcMain.handle('screen:status', () => screenStatus());

  ipcMain.on('screen:state', (_event, patch) => {
    if (!presentationWindow || presentationWindow.isDestroyed()) return;
    if (!patch || typeof patch !== 'object') return;
    presentationWindow.webContents.send('screen:state', patch);
  });

  ipcMain.handle('folder:pick', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Pilih folder lagu karaoke',
      buttonLabel: 'Tambahkan folder',
      properties: ['openDirectory', 'multiSelections'],
    });
    if (result.canceled || !result.filePaths.length) {
      return { canceled: true, songs: store.songs() };
    }
    for (const folderPath of result.filePaths) addFolderToStore(folderPath);
    setupWatchers();
    const stats = await runScan({ silent: true });
    return { canceled: false, songs: store.songs(), stats, settings: store.settings() };
  });

  ipcMain.handle('folder:add', async (_event, folderPath) => {
    if (typeof folderPath !== 'string' || !folderPath) throw new Error('Path folder tidak valid');
    const stat = fs.existsSync(folderPath) ? fs.statSync(folderPath) : null;
    if (!stat || !stat.isDirectory()) throw new Error('Folder tidak ditemukan');
    addFolderToStore(folderPath);
    setupWatchers();
    const stats = await runScan({ silent: true });
    return { songs: store.songs(), stats, settings: store.settings() };
  });

  ipcMain.handle('folder:remove', (_event, id) => {
    const settings = store.settings();
    settings.folders = (settings.folders || []).filter((folder) => folder.id !== id);
    for (const song of store.songs()) {
      if (song.kind === 'local' && song.folderId === id) store.removeSong(song.id);
    }
    store.saveNow();
    setupWatchers();
    send('library:updated', { songs: store.songs(), stats: { removed: 0 } });
    return { songs: store.songs(), settings: store.settings() };
  });

  ipcMain.handle('library:rescan', async () => {
    const stats = await runScan({ silent: true });
    return { songs: store.songs(), stats, ffmpeg: transcoder.available() };
  });

  ipcMain.handle('settings:update', (_event, patch) => store.updateSettings(patch || {}));

  ipcMain.handle('song:favorite', (_event, { id, favorite }) => {
    const song = store.setFavorite(id, favorite);
    return { song };
  });

  ipcMain.handle('song:play', (_event, id) => {
    const song = store.recordPlay(id);
    return { song, history: store.data.history };
  });

  ipcMain.handle('song:update', (_event, { id, patch }) => {
    const song = store.song(id);
    if (!song) throw new Error('Lagu tidak ditemukan');
    const title = typeof patch?.title === 'string' ? patch.title.trim() : song.title;
    const artist = typeof patch?.artist === 'string' ? patch.artist.trim() : song.artist;
    if (!title) throw new Error('Judul tidak boleh kosong');
    song.title = title;
    song.artist = artist;

    if (typeof patch?.genre === 'string') song.genre = patch.genre.trim().slice(0, 48);
    if (typeof patch?.vocalChannel === 'string') {
      song.vocalChannel = ['stereo', 'left', 'right', 'cancel'].includes(patch.vocalChannel)
        ? patch.vocalChannel
        : 'stereo';
    }

    if (song.kind === 'local') song.titleEdited = true;
    store.save();
    return { song };
  });

  ipcMain.handle('song:hide', (_event, { id, hidden }) => {
    const song = store.song(id);
    if (!song) throw new Error('Lagu tidak ditemukan');
    song.hidden = Boolean(hidden);
    store.save();
    return { song };
  });

  ipcMain.handle('song:delete', (_event, id) => {
    const song = store.removeSong(id);
    if (song) {
      try {
        fs.rmSync(path.join(THUMBS_DIR, `${id}.jpg`), { force: true });
      } catch (err) {
        // abaikan
      }
    }
    store.saveNow();
    return { songs: store.songs(), deleted: Boolean(song) };
  });

  ipcMain.handle('lyrics:get', (_event, id) => {
    const song = store.song(id);
    return findLyrics(song);
  });

  ipcMain.handle('lyrics:save', (_event, { id, text } = {}) => {
    const song = store.song(id);
    const file = resolveLyricsFile(song);
    if (!file) throw new Error('File lirik tidak ditemukan');
    if (typeof text !== 'string' || !text.trim()) throw new Error('Isi lirik kosong');
    if (Buffer.byteLength(text, 'utf8') > 4 * 1024 * 1024) throw new Error('File lirik terlalu besar');
    fs.writeFileSync(file.path, text, 'utf8');
    return { ok: true, name: file.name, format: file.format };
  });

  ipcMain.handle('thumb:save', (_event, { id, dataUrl }) => {
    if (!/^[a-f0-9]{16}$/.test(String(id || ''))) throw new Error('id tidak valid');
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/jpeg;base64,')) {
      throw new Error('thumbnail tidak valid');
    }
    const base64 = dataUrl.slice('data:image/jpeg;base64,'.length);
    const buffer = Buffer.from(base64, 'base64');
    if (buffer.length > 400 * 1024) throw new Error('thumbnail terlalu besar');
    fs.mkdirSync(THUMBS_DIR, { recursive: true });
    fs.writeFileSync(path.join(THUMBS_DIR, `${id}.jpg`), buffer);
    return { ok: true };
  });

  ipcMain.handle('media:external', async (_event, id) => {
    const song = store.song(id);
    if (!song) throw new Error('Lagu tidak ditemukan');
    if (song.kind !== 'local') throw new Error('Hanya untuk lagu lokal');
    const error = await shell.openPath(song.path);
    if (error) throw new Error(error);
    return { ok: true };
  });

  ipcMain.handle('media:reveal', (_event, id) => {
    const song = store.song(id);
    if (!song || song.kind !== 'local') throw new Error('Lagu tidak ditemukan');
    shell.showItemInFolder(song.path);
    return { ok: true };
  });

  ipcMain.handle('media:has-converted', (_event, id) => fs.existsSync(path.join(CONVERTED_DIR, `${id}.mp4`)));

  ipcMain.handle('media:convert', async (_event, id) => {
    const song = store.song(id);
    if (!song || song.kind !== 'local') throw new Error('Hanya lagu lokal yang bisa dikonversi');
    if (!transcoder.available()) {
      throw new Error('FFmpeg tidak ditemukan di PATH. Pasang FFmpeg untuk memakai fitur konversi.');
    }
    const output = path.join(CONVERTED_DIR, `${song.id}.mp4`);
    if (fs.existsSync(output)) return { path: output, cached: true };
    if (conversions.has(song.id)) return conversions.get(song.id);

    const job = transcoder.transcode(song.path, output, {
      audioInput: song.audioPath || '',
      onProgress: (percent) => send('transcode:progress', { id: song.id, percent }),
    })
      .then(() => ({ path: output, cached: false }))
      .finally(() => conversions.delete(song.id));
    conversions.set(song.id, job);
    return job;
  });

  ipcMain.handle('youtube:search', async (_event, query) => youtube.search(query));
  ipcMain.handle('youtube:info', async (_event, url) => youtube.resolve(url));

  ipcMain.handle('youtube:add', async (_event, payload) => {
    const url = payload?.url;
    const info = await youtube.resolve(url);
    const song = youtube.makeSong({
      ...info,
      title: payload?.title && payload.title.trim() ? payload.title.trim() : info.title,
      artist: payload?.artist && payload.artist.trim() ? payload.artist.trim() : info.artist,
      duration: Number(payload?.duration) || info.duration || 0,
    });
    store.upsertSong(song);
    store.saveNow();
    send('library:updated', { songs: store.songs(), stats: {} });
    return { song, songs: store.songs() };
  });
}

function runSmokeTest() {
  const errors = [];
  const finish = (code, message) => {
    console.log(`[smoke] ${message}`);
    setTimeout(() => {
      try {
        store.saveNow();
      } catch (err) {
        // abaikan
      }
      app.exit(code);
    }, 150);
  };

  const timeout = setTimeout(() => finish(1, 'TIMEOUT: jendela tidak selesai memuat'), 25000);

  mainWindow.webContents.on('console-message', (...args) => {
    const details = args[1] && typeof args[1] === 'object' ? args[1] : { level: args[1], message: args[2] };
    const level = String(details.level);
    if (level === '3' || level === 'error') errors.push(String(details.message || ''));
  });

  mainWindow.webContents.on('did-fail-load', (_event, code, description) => {
    clearTimeout(timeout);
    finish(1, `gagal memuat: ${code} ${description}`);
  });

  mainWindow.webContents.once('did-finish-load', () => {
    setTimeout(async () => {
      try {
        const result = await mainWindow.webContents.executeJavaScript(`(() => ({
          bridge: typeof window.giga === 'object' && typeof window.giga.bootstrap === 'function',
          navItems: document.querySelectorAll('.nav-item').length,
          views: document.querySelectorAll('.view').length,
          hasLibraryHead: Boolean(document.querySelector('#view-library .view-head')),
          activeView: document.querySelector('.view.is-active')?.id || null,
          title: document.title,
          origin: window.__gigaBoot ? window.__gigaBoot.origin : null,
          version: window.__gigaBoot ? window.__gigaBoot.version : null,
          bodyLength: document.body.innerText.length
        }))()`);
        clearTimeout(timeout);
        const ok = result.bridge
          && result.navItems === 5
          && result.views === 5
          && result.hasLibraryHead
          && result.activeView === 'view-library'
          && result.title === 'Giga Karaoke'
          && errors.length === 0;
        finish(ok ? 0 : 1, `${ok ? 'OK' : 'GAGAL'} ${JSON.stringify(result)}${errors.length ? ` errors=${JSON.stringify(errors)}` : ''}`);
      } catch (err) {
        clearTimeout(timeout);
        finish(1, `eksekusi gagal: ${err.message}`);
      }
    }, 2200);
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (store) {
    try {
      store.saveNow();
    } catch (err) {
      // abaikan
    }
  }
  for (const watcher of watchers) {
    try {
      watcher.close();
    } catch (err) {
      // abaikan
    }
  }
  if (presentationWindow && !presentationWindow.isDestroyed()) presentationWindow.destroy();
  if (server) server.close();
});
