import api, { isDesktop } from './api.js';
import {
  $, escapeHtml, formatTime, debounce, initials, shuffleArray, ICONS,
} from './utils.js';
import {
  parseLyrics, findActiveLine, formatLrcTime, serializeLyrics,
} from './lyrics-parser.mjs';
import { KaraokePlayer } from './player.js';
import { MicMonitor } from './mic.js';
import { songCardHtml, queueListHtml, historyListHtml, miniQueueHtml } from './ui.js';
import { settingsHtml } from './settings-view.js';
import { buildScore, starsText } from './score.mjs';
import { playSoundEffect } from './sfx.js';

const VALID_VIEWS = ['library', 'queue', 'favorites', 'history', 'settings'];

const state = {
  songs: [],
  byId: new Map(),
  settings: {},
  history: [],
  origin: '',
  version: '',
  ffmpeg: false,
  formats: [],
  nativeFormats: [],
  autoConvertFormats: [],
  dataPath: '',
  view: 'library',
  query: '',
  filter: 'all',
  sort: 'title',
  folderFilter: null,
  queue: [],
  playedSession: [],
  current: null,
  playing: false,
  lyrics: emptyLyrics(),
  karaoke: false,
  scanning: false,
  dragging: false,
  tempo: 1,
  channel: 'stereo',
  screenOpen: false,
  displays: [],
  scoreSamples: [],
  scoreSampleAt: 0,
  scoreTimer: null,
  lastScore: null,
  lastScreenSync: 0,
  lastScreenIndex: -1,
};

const els = {};
let player = null;
const mic = new MicMonitor();
let pendingSettings = {};

const flushSettings = debounce(() => {
  const patch = pendingSettings;
  pendingSettings = {};
  if (Object.keys(patch).length) api.updateSettings(patch).catch(() => {});
}, 350);

function persistSettings(patch) {
  Object.assign(state.settings, patch);
  Object.assign(pendingSettings, patch);
  flushSettings();
}

function cacheElements() {
  const ids = [
    'app', 'video', 'yt-host', 'stage', 'stage-idle', 'stage-lyrics', 'stage-exit', 'stage-full',
    'np-title', 'np-artist', 'np-badges', 'np-fav', 'np-lyrics', 'np-queue',
    'lyrics-bar', 'lyrics-file', 'btn-lyrics-refresh', 'btn-lyrics-edit',
    'song-grid', 'empty-state', 'favorites-grid', 'favorites-empty', 'favorites-sub',
    'view-title', 'view-sub', 'search-input', 'sort-select', 'chips',
    'folder-list', 'count-library', 'count-queue', 'count-favorites',
    'scan-dot', 'scan-text', 'app-version', 'btn-add-folder', 'btn-rescan', 'btn-youtube',
    'queue-list', 'queue-sub', 'queue-empty', 'btn-clear-queue', 'btn-shuffle-queue',
    'history-list', 'history-empty', 'history-sub', 'btn-clear-history',
    'settings-body',
    'mini-art', 'mini-title', 'mini-artist', 'btn-fav',
    'btn-shuffle', 'btn-prev', 'btn-play', 'btn-next', 'btn-repeat', 'btn-auto',
    'btn-lyrics', 'btn-mic', 'btn-mute', 'btn-stage', 'volume', 'key-value',
    'track', 'track-fill', 'track-knob', 'time-current', 'time-total',
    'repeat-badge', 'modal-backdrop', 'modal', 'modal-title', 'modal-body', 'modal-foot',
    'modal-close', 'context-menu', 'toasts',
    'btn-audio', 'audio-panel', 'audio-summary', 'audio-mode', 'audio-note', 'audio-reset',
    'channel-buttons', 'btn-sfx', 'sfx-panel', 'btn-screen', 'tempo-value',
    'stage-audio', 'stage-audio-title', 'stage-audio-artist', 'stage-marquee', 'stage-marquee-text',
    'score-overlay', 'score-value', 'score-stars', 'score-label', 'score-message', 'score-next', 'score-close',
  ];
  for (const id of ids) {
    els[id.replace(/-([a-z])/g, (_m, c) => c.toUpperCase())] = document.getElementById(id);
  }
  els.keyctl = $('.keyctl');
  els.nav = $('#nav');
}

function init() {
  cacheElements();
  bindStaticEvents();
  void boot();
}

async function boot() {
  try {
    const data = await api.bootstrap();
    window.__gigaBoot = data;
    state.songs = Array.isArray(data.songs) ? data.songs : [];
    state.settings = { ...(data.settings || {}) };
    state.history = Array.isArray(data.history) ? data.history : [];
    state.origin = data.origin || '';
    state.version = data.version || '';
    state.ffmpeg = Boolean(data.ffmpeg);
    state.formats = data.formats || [];
    state.nativeFormats = data.nativeFormats || [];
    state.autoConvertFormats = data.autoConvertFormats || [];
    state.dataPath = data.dataPath || '';
    state.sort = state.settings.sort || 'title';
    state.tempo = Number(state.settings.tempo) || 1;
    state.channel = state.settings.channelMode || 'stereo';
    state.screenOpen = Boolean(data.screen?.open);
    state.displays = data.screen?.displays || [];
    rebuildIndex();

    player = new KaraokePlayer({ video: els.video, ytHost: els.ytHost, origin: state.origin });
    bindPlayerEvents();

    restoreQueue();
    applySettings();
    bindLiveEvents();

    els.sortSelect.value = state.sort;
    els.appVersion.textContent = `v${state.version}`;
    syncFilterChips();

    renderAll();
    switchView(VALID_VIEWS.includes(state.settings.view) ? state.settings.view : 'library', { silent: true });
    if (isDualScreen()) void autoOpenScreen();

    if (!isDesktop) {
      toast('Pratinjau browser: memakai data contoh.', 'info');
    }
    if (state.scanning) setScanStatus('Memindai folder...', true);
  } catch (err) {
    console.error(err);
    showFatal(err);
  }
}

/* ============ DATA ============ */

function rebuildIndex() {
  state.byId = new Map(state.songs.map((song) => [song.id, song]));
}

function visibleSongs() {
  const query = state.query.trim().toLowerCase();
  let list = state.songs.filter((song) => !song.hidden);

  if (state.view === 'favorites') {
    list = list.filter((song) => song.favorite);
  } else if (state.filter === 'local') {
    list = list.filter((song) => song.kind === 'local');
  } else if (state.filter === 'youtube') {
    list = list.filter((song) => song.kind === 'youtube');
  } else if (state.filter === 'convert') {
    list = list.filter((song) => song.kind === 'local' && song.native === false);
  }

  if (state.folderFilter) {
    list = list.filter((song) => song.folderId === state.folderFilter);
  }

  if (query) {
    const tokens = query.split(/\s+/).filter(Boolean);
    list = list.filter((song) => {
      const haystack = `${song.title} ${song.artist || ''} ${song.genre || ''} ${song.path || ''}`.toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
  }

  const collator = new Intl.Collator('id', { sensitivity: 'base', numeric: true });
  const sorters = {
    title: (a, b) => collator.compare(a.title, b.title),
    artist: (a, b) => collator.compare(a.artist || '', b.artist || '') || collator.compare(a.title, b.title),
    recent: (a, b) => (b.addedAt || 0) - (a.addedAt || 0),
    popular: (a, b) => (b.playCount || 0) - (a.playCount || 0) || collator.compare(a.title, b.title),
  };

  return [...list].sort(sorters[state.sort] || sorters.title);
}

function folderSongCounts() {
  const counts = {};
  for (const song of state.songs) {
    if (song.kind !== 'local' || !song.folderId) continue;
    counts[song.folderId] = (counts[song.folderId] || 0) + 1;
  }
  return counts;
}

function folderName(id) {
  const folder = (state.settings.folders || []).find((item) => item.id === id);
  return folder ? folder.name || folder.path : 'Perpustakaan';
}

/* ============ RENDER ============ */

function renderAll() {
  renderSidebar();
  renderLibrary();
  renderQueueView();
  renderHistoryView();
  renderNowPlaying();
  renderQueuePreview();
  renderTransport();
  if (state.view === 'settings') renderSettingsView();
}

function renderSidebar() {
  const visible = state.songs.filter((song) => !song.hidden);
  els.countLibrary.textContent = String(visible.length);
  els.countQueue.textContent = String(state.queue.length);
  els.countFavorites.textContent = String(visible.filter((song) => song.favorite).length);

  const folders = state.settings.folders || [];
  if (!folders.length) {
    els.folderList.innerHTML = '<div class="folder-empty">Belum ada folder. Tambahkan folder lagu karaoke untuk mulai.</div>';
    return;
  }
  const counts = folderSongCounts();
  els.folderList.innerHTML = folders
    .map((folder) => `
      <button class="folder-item${state.folderFilter === folder.id ? ' is-active' : ''}" data-folder="${folder.id}" title="${escapeHtml(folder.path)}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        </svg>
        <span>${escapeHtml(folder.name || folder.path)}</span>
        <em>${counts[folder.id] || 0}</em>
      </button>`)
    .join('');
}

function emptyStateHtml() {
  const total = state.songs.filter((song) => !song.hidden).length;
  if (!total) {
    return `
      <div class="empty-icon">♪</div>
      <h3>Perpustakaan masih kosong</h3>
      <p>Tambahkan folder lagu karaoke dari komputer, atau impor lagu lewat YouTube.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center">
        <button class="btn primary" data-act="empty-add-folder">+ Tambah folder</button>
        <button class="btn" data-act="empty-youtube">Impor YouTube</button>
      </div>`;
  }
  if (state.query) {
    return `
      <div class="empty-icon">?</div>
      <h3>Tidak ada hasil</h3>
      <p>Tidak ada lagu yang cocok dengan "${escapeHtml(state.query)}".</p>
      <button class="btn" data-act="empty-reset">Bersihkan pencarian</button>`;
  }
  if (state.filter === 'youtube') {
    return '<div class="empty-icon">▶</div><h3>Belum ada lagu YouTube</h3><p>Tambahkan lagu lewat tombol YouTube di kanan atas.</p><button class="btn primary" data-act="empty-youtube">Tambah dari YouTube</button>';
  }
  if (state.filter === 'convert') {
    return '<div class="empty-icon">⇄</div><h3>Tidak ada yang perlu dikonversi</h3><p>Semua video lokal berformat yang didukung.</p>';
  }
  return `
    <div class="empty-icon">♪</div>
    <h3>Tidak ada lagu di filter ini</h3>
    <p>Coba pilih filter lain atau ubah kata kunci pencarian.</p>
    <button class="btn" data-act="empty-reset">Tampilkan semua</button>`;
}

function renderLibrary() {
  const songs = visibleSongs();
  const limited = songs.slice(0, 600);
  const isFavoritesView = state.view === 'favorites';
  const grid = isFavoritesView ? els.favoritesGrid : els.songGrid;
  const empty = isFavoritesView ? els.favoritesEmpty : els.emptyState;

  grid.innerHTML = limited
    .map((song) => songCardHtml(song, { currentId: state.current?.id, origin: state.origin }))
    .join('');
  hydrateImages(grid);

  const isEmpty = songs.length === 0;
  empty.hidden = !isEmpty;
  grid.hidden = isEmpty;
  if (isEmpty) {
    if (isFavoritesView) {
      empty.innerHTML = state.query
        ? `<div class="empty-icon">♥</div><h3>Tidak ada favorit yang cocok</h3><p>Coba kata kunci lain.</p>`
        : '<div class="empty-icon">♥</div><h3>Belum ada favorit</h3><p>Tekan ikon hati pada lagu untuk menyimpannya di sini.</p><button class="btn" data-act="open-library">Buka perpustakaan</button>';
    } else {
      empty.innerHTML = emptyStateHtml();
    }
  }

  const total = state.songs.filter((song) => !song.hidden).length;
  const shown = songs.length;
  let sub = shown === total ? `${total} lagu` : `${shown} dari ${total} lagu`;
  if (shown > 600) sub += ' • menampilkan 600 pertama';
  if (state.folderFilter) sub += ` • ${folderName(state.folderFilter)}`;
  els.viewSub.textContent = sub;
  els.viewTitle.textContent = 'Perpustakaan';
  if (isFavoritesView) updateFavoritesSub();
}

function updateFavoritesSub() {
  if (!els.favoritesSub) return;
  const query = state.query.trim().toLowerCase();
  let list = state.songs.filter((song) => song.favorite && !song.hidden);
  if (query) {
    list = list.filter((song) => `${song.title} ${song.artist || ''}`.toLowerCase().includes(query));
  }
  els.favoritesSub.textContent = `${list.length} lagu favorit`;
}

function renderQueueView() {
  const entries = state.queue
    .map((entry) => ({ ...entry, song: state.byId.get(entry.id) }))
    .filter((entry) => entry.song);
  const total = entries.reduce((sum, entry) => sum + (entry.song.duration || 0), 0);
  els.queueList.innerHTML = queueListHtml(entries, { origin: state.origin, currentId: state.current?.id });
  hydrateImages(els.queueList);
  els.queueEmpty.hidden = entries.length > 0;
  els.queueList.hidden = entries.length === 0;
  els.queueSub.textContent = entries.length
    ? `${entries.length} lagu menunggu • total ${formatTime(total)}`
    : 'Belum ada lagu di antrean';
  els.countQueue.textContent = String(entries.length);
  els.btnClearQueue.disabled = entries.length === 0;
  els.btnShuffleQueue.disabled = entries.length < 2;
}

function renderHistoryView() {
  const entries = state.history
    .map((entry) => ({ at: entry.at, song: state.byId.get(entry.id) }))
    .filter((entry) => entry.song);
  els.historyList.innerHTML = historyListHtml(entries, { origin: state.origin });
  hydrateImages(els.historyList);
  els.historyEmpty.hidden = entries.length > 0;
  els.historyList.hidden = entries.length === 0;
  els.historySub.textContent = entries.length ? `${entries.length} lagu terakhir diputar` : 'Belum ada riwayat';
  els.btnClearHistory.disabled = entries.length === 0;
}

function renderNowPlaying() {
  const song = state.current;
  els.stageIdle.hidden = Boolean(song);
  if (!song) {
    els.npTitle.textContent = 'Belum ada lagu';
    els.npArtist.textContent = 'Pilih lagu untuk mulai bernyanyi';
    els.npBadges.innerHTML = '';
    els.miniTitle.textContent = 'Belum ada lagu';
    els.miniArtist.textContent = '—';
    els.miniArt.innerHTML = '<span>♪</span>';
    els.btnFav.classList.remove('is-on');
    els.npFav.classList.remove('is-on');
    return;
  }

  els.npTitle.textContent = song.title;
  els.npArtist.textContent = song.artist || 'Tanpa artis';
  els.miniTitle.textContent = song.title;
  els.miniArtist.textContent = song.artist || (song.kind === 'youtube' ? 'YouTube' : 'Lagu lokal');

  const badges = [];
  if (song.kind === 'youtube') badges.push('<span class="badge yt">YouTube</span>');
  else badges.push(`<span class="badge">${escapeHtml((song.ext || '').replace('.', '').toUpperCase() || 'VIDEO')}</span>`);
  if (song.karaoke) badges.push('<span class="badge karaoke">Karaoke</span>');
  if (song.kind === 'local' && song.native === false) badges.push('<span class="badge convert">Konversi</span>');
  if (song.forceConverted) badges.push('<span class="badge karaoke">MP4 hasil konversi</span>');
  els.npBadges.innerHTML = badges.join('');

  els.btnFav.classList.toggle('is-on', Boolean(song.favorite));
  els.npFav.classList.toggle('is-on', Boolean(song.favorite));

  const thumb = song.kind === 'youtube' && song.videoId
    ? `https://i.ytimg.com/vi/${song.videoId}/mqdefault.jpg`
    : (state.origin ? `${state.origin}/thumb?id=${song.id}` : '');
  els.miniArt.innerHTML = `<span>${escapeHtml(initials(song.title))}</span>${thumb ? `<img src="${thumb}" alt="" />` : ''}`;
  const img = els.miniArt.querySelector('img');
  if (img) img.addEventListener('error', () => img.remove(), { once: true });
}

function renderQueuePreview() {
  renderMarquee();
  syncScreenNext();
  const entries = state.queue
    .map((entry) => ({ ...entry, song: state.byId.get(entry.id) }))
    .filter((entry) => entry.song);
  if (!entries.length) {
    els.npQueue.innerHTML = '<div class="lyrics-placeholder" style="padding:8px">Antrean kosong. Tambahkan lagu lewat tombol + pada kartu lagu.</div>';
    return;
  }
  els.npQueue.innerHTML = miniQueueHtml(entries, { limit: 3 });
}

function signed(value) {
  const number = Number(value) || 0;
  return number > 0 ? `+${number}` : String(number);
}

function renderTransport() {
  els.btnPlay.innerHTML = state.playing ? ICONS.pause : ICONS.play;
  els.btnShuffle.classList.toggle('is-on', Boolean(state.settings.shuffle));
  els.btnAuto.classList.toggle('is-on', state.settings.autoNext !== false);
  const repeat = state.settings.repeat || 'off';
  els.btnRepeat.classList.toggle('is-on', repeat !== 'off');
  els.repeatBadge.hidden = repeat !== 'one';
  els.keyValue.textContent = signed(state.settings.keyShift);
  if (els.tempoValue) els.tempoValue.textContent = `${Math.round((Number(state.tempo) || 1) * 100)}%`;
  els.btnScreen.classList.toggle('is-on', state.screenOpen);
  els.btnScreen.hidden = !isDualScreen();
  updateAudioSummary();
  updateChannelButtons();
  els.btnLyrics.classList.toggle('is-on', state.settings.lyricsEnabled !== false);
  els.btnMic.classList.toggle('is-on', Boolean(mic.enabled));
  els.volume.value = String(Math.round((Number(state.settings.volume) || 0) * 100));
  updateMuteUi();
  els.btnPrev.disabled = !state.current;
  els.btnFav.disabled = !state.current;
  els.npFav.disabled = !state.current;
}

function updateMuteUi() {
  const muted = Boolean(state.settings.muted);
  els.btnMute.innerHTML = muted ? ICONS.volumeOff : ICONS.volume;
  els.btnMute.classList.toggle('is-on', muted);
}

function hydrateImages(root) {
  root.querySelectorAll('img[data-thumb]').forEach((img) => {
    img.addEventListener('error', () => img.remove(), { once: true });
  });
}

function renderSettingsView() {
  els.settingsBody.innerHTML = settingsHtml({
    state,
    folderCounts: folderSongCounts(),
    scanning: state.scanning,
    ffmpeg: state.ffmpeg,
    version: state.version,
    dataPath: state.dataPath,
    nativeFormats: state.nativeFormats,
    formats: state.formats,
    displays: state.displays,
    screenOpen: state.screenOpen,
  });
  void refreshMicDevices();
}

async function refreshMicDevices() {
  const select = document.getElementById('mic-device');
  if (!select) return;
  const devices = await mic.devices();
  const current = state.settings.micDeviceId || '';
  select.innerHTML = '<option value="">Mikrofon default</option>' + devices
    .map((device, index) => `<option value="${escapeHtml(device.deviceId)}" ${device.deviceId === current ? 'selected' : ''}>${escapeHtml(device.label || `Mikrofon ${index + 1}`)}</option>`)
    .join('');
}

function syncFilterChips() {
  els.chips.querySelectorAll('.chip').forEach((chip) => {
    chip.classList.toggle('is-active', chip.dataset.filter === state.filter);
  });
}

/* ============ VIEWS ============ */

function switchView(view, { silent = false } = {}) {
  if (!VALID_VIEWS.includes(view)) view = 'library';
  state.view = view;
  document.querySelectorAll('.view').forEach((section) => {
    section.classList.toggle('is-active', section.id === `view-${view}`);
  });
  els.nav.querySelectorAll('.nav-item').forEach((item) => {
    item.classList.toggle('is-active', item.dataset.view === view);
  });

  if (view === 'settings') renderSettingsView();
  if (view === 'queue') renderQueueView();
  if (view === 'history') renderHistoryView();
  if (view === 'library' || view === 'favorites') renderLibrary();
  if (view === 'favorites') updateFavoritesSub();
  if (!silent) persistSettings({ view });
}

/* ============ PLAYBACK ============ */

function applySettings() {
  const settings = state.settings;
  if (!player) return;
  player.setVolume(Number(settings.volume) >= 0 ? Number(settings.volume) : 0.85);
  player.setMuted(Boolean(settings.muted));
  player.setKey(Number(settings.keyShift) || 0);
  state.tempo = player.setTempo(Number(settings.tempo) || 1);
  state.channel = player.setChannel(settings.channelMode || 'stereo');
  els.btnLyrics.classList.toggle('is-on', settings.lyricsEnabled !== false);
  els.btnShuffle.classList.toggle('is-on', Boolean(settings.shuffle));
  els.btnAuto.classList.toggle('is-on', settings.autoNext !== false);
  els.keyValue.textContent = signed(settings.keyShift);
  els.volume.value = String(Math.round((Number(settings.volume) || 0.85) * 100));
  updateMuteUi();
  if (els.tempoValue) els.tempoValue.textContent = `${Math.round(state.tempo * 100)}%`;
  updateAudioSummary();
  updateChannelButtons();
  els.btnScreen.classList.toggle('is-on', state.screenOpen);
  els.btnScreen.hidden = !isDualScreen();
}

function restoreQueue() {
  try {
    const raw = JSON.parse(localStorage.getItem('giga:queue') || '[]');
    if (!Array.isArray(raw)) return;
    // Dukungan format lama (array id) sekaligus format baru { id, singer }.
    state.queue = raw
      .map((item) => (typeof item === 'string'
        ? { id: item, singer: '' }
        : { id: item?.id, singer: String(item?.singer || '').slice(0, 40) }))
      .filter((entry) => entry.id && state.byId.has(entry.id));
  } catch (err) {
    state.queue = [];
  }
}

function saveQueue() {
  try {
    localStorage.setItem('giga:queue', JSON.stringify(state.queue));
  } catch (err) {
    // abaikan
  }
}

function rememberPlayed(id) {
  if (!id) return;
  state.playedSession = [...state.playedSession.filter((item) => item !== id), id].slice(-100);
}

async function playSong(input, { restart = false } = {}) {
  const song = typeof input === 'string' ? state.byId.get(input) : input;
  if (!song || !player) return;

  if (!restart && state.current && state.current.id === song.id && player.song) {
    player.seek(0);
    player.play();
    return;
  }

  state.current = song;
  state.playing = true;
  if (state.lyrics.dirty) void saveLyricsNow();
  state.lyrics = emptyLyrics(song.id);
  state.dragging = false;
  state.scoreSamples = [];
  state.lastScore = null;
  hideScore();

  const songChannel = song.vocalChannel || state.settings.channelMode || 'stereo';
  state.channel = player.setChannel(songChannel);
  updateChannelButtons();

  if (song.kind === 'local' && song.native === false && !song.forceConverted && !song.demoUrl) {
    const converted = await api.hasConverted(song.id).catch(() => false);
    if (state.current?.id !== song.id) return;
    song.forceConverted = Boolean(converted);
  }

  renderNowPlaying();
  renderTransport();
  renderQueueView();
  renderQueuePreview();
  renderLyrics();
  refreshCurrentHighlight();
  updateStageMedia(song);
  renderMarquee();
  syncScreenSong(song);

  // MPG/MPEG disiapkan (dikonversi) sekali sebelum diputar.
  const ready = await ensureAutoConverted(song);
  if (!ready || state.current?.id !== song.id) return;

  try {
    await player.load(song);
  } catch (err) {
    console.error('[play]', err);
  }

  void loadLyrics(song);
  rememberPlayed(song.id);

  api.recordPlay(song.id)
    .then((res) => {
      if (res?.history) {
        state.history = res.history;
        renderHistoryView();
      }
    })
    .catch(() => {});

  persistSettings({ lastPlayedId: song.id });
}

function refreshCurrentHighlight() {
  document.querySelectorAll('.song-card.is-current').forEach((el) => el.classList.remove('is-current'));
  if (!state.current) return;
  document.querySelectorAll(`.song-card[data-id="${state.current.id}"]`).forEach((el) => el.classList.add('is-current'));
}

function nextSong({ auto = false } = {}) {
  let id = null;
  if (state.queue.length) {
    if (state.settings.shuffle && state.queue.length > 1) {
      const index = Math.floor(Math.random() * state.queue.length);
      id = state.queue.splice(index, 1)[0].id;
    } else {
      id = state.queue.shift().id;
    }
  }

  if (!id && auto && state.settings.repeat === 'all') {
    const pool = state.playedSession.filter((item) => item !== state.current?.id && state.byId.has(item));
    if (pool.length) {
      state.queue = shuffleArray(pool).map((songId) => ({ id: songId, singer: '' }));
      id = state.queue.shift().id;
    }
  }

  saveQueue();
  renderQueueView();
  renderQueuePreview();
  renderSidebar();

  if (!id) {
    if (auto) {
      state.playing = false;
      renderTransport();
      toast('Antrean selesai', 'info');
    }
    return;
  }

  const song = state.byId.get(id);
  if (!song) {
    nextSong({ auto });
    return;
  }
  playSong(song, { restart: true });
}

function prevSong() {
  if (!player) return;
  if (player.currentTime() > 5) {
    player.seek(0);
    return;
  }
  const index = state.current ? state.playedSession.lastIndexOf(state.current.id) : -1;
  const previous = index > 0 ? state.playedSession[index - 1] : null;
  if (previous && state.byId.has(previous)) {
    playSong(previous, { restart: true });
    return;
  }
  player.seek(0);
}

function handleEnded() {
  if (state.settings.repeat === 'one' && state.current) {
    player.seek(0);
    player.play();
    return;
  }

  const scored = showScore();

  if (state.settings.autoNext === false) {
    state.playing = false;
    renderTransport();
    return;
  }

  if (scored) {
    state.scoreTimer = setTimeout(() => {
      hideScore();
      nextSong({ auto: true });
    }, 6000);
    return;
  }

  nextSong({ auto: true });
}

function playFromQueue(index) {
  const entry = state.queue[index];
  if (!entry) return;
  state.queue.splice(index, 1);
  saveQueue();
  renderQueueView();
  renderQueuePreview();
  renderSidebar();
  playSong(entry.id, { restart: true });
}

function enqueue(id, { next = false, singer = '' } = {}) {
  const song = state.byId.get(id);
  if (!song) return;
  const entry = { id, singer: String(singer || '').trim().slice(0, 40) };
  if (next) state.queue.unshift(entry);
  else state.queue.push(entry);
  saveQueue();
  renderQueueView();
  renderQueuePreview();
  renderSidebar();
  const who = entry.singer ? `${entry.singer} — ` : '';
  toast(next ? `Diputar berikutnya: ${who}${song.title}` : `Ditambahkan ke antrean: ${who}${song.title}`, 'success');
}

function openEnqueueModal(song) {
  openModal({
    title: 'Tambah ke antrean',
    bodyHtml: `
      <div class="form-grid">
        <div>
          <label class="lbl">Lagu</label>
          <div class="hint" style="margin-top:6px">${escapeHtml(song.title)}${song.artist ? ` — ${escapeHtml(song.artist)}` : ''}</div>
        </div>
        <div>
          <label class="lbl">Nama penyanyi</label>
          <input class="input" id="queue-singer" placeholder="Contoh: Budi" maxlength="40" />
          <div class="field-desc" style="margin-top:6px">Tampil di running text: "Selanjutnya: Budi - ${escapeHtml(song.title)}".</div>
        </div>
      </div>`,
    footerHtml: '<button class="btn ghost" data-close>Batal</button><button class="btn primary" id="queue-add">Tambah ke antrean</button>',
    onMount: (body, foot) => {
      const input = body.querySelector('#queue-singer');
      input.focus();
      const add = () => {
        const singer = input.value.trim();
        closeModal();
        enqueue(song.id, { singer });
      };
      foot.querySelector('#queue-add').addEventListener('click', add);
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') add();
      });
    },
  });
}

function editQueueSinger(index) {
  const entry = state.queue[index];
  if (!entry) return;
  const song = state.byId.get(entry.id);
  if (!song) return;
  openModal({
    title: 'Nama penyanyi',
    bodyHtml: `
      <div class="form-grid">
        <div>
          <label class="lbl">Lagu</label>
          <div class="hint" style="margin-top:6px">${escapeHtml(song.title)}${song.artist ? ` — ${escapeHtml(song.artist)}` : ''}</div>
        </div>
        <div>
          <label class="lbl">Nama penyanyi</label>
          <input class="input" id="queue-singer" value="${escapeHtml(entry.singer || '')}" placeholder="Contoh: Budi" maxlength="40" />
          <div class="field-desc" style="margin-top:6px">Kosongkan untuk memakai nama artis di running text.</div>
        </div>
      </div>`,
    footerHtml: '<button class="btn ghost" data-close>Batal</button><button class="btn primary" id="queue-singer-save">Simpan</button>',
    onMount: (body, foot) => {
      const input = body.querySelector('#queue-singer');
      input.focus();
      input.select();
      const save = () => {
        entry.singer = input.value.trim().slice(0, 40);
        saveQueue();
        closeModal();
        renderQueueView();
        renderQueuePreview();
        renderSidebar();
        toast(entry.singer ? `Penyanyi: ${entry.singer}` : 'Nama penyanyi dihapus', 'success');
      };
      foot.querySelector('#queue-singer-save').addEventListener('click', save);
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') save();
      });
    },
  });
}

function moveQueue(index, direction) {
  const target = index + direction;
  if (target < 0 || target >= state.queue.length) return;
  const [item] = state.queue.splice(index, 1);
  state.queue.splice(target, 0, item);
  saveQueue();
  renderQueueView();
  renderQueuePreview();
}

function toggleFavorite(id) {
  const song = state.byId.get(id);
  if (!song) return;
  const favorite = !song.favorite;
  song.favorite = favorite;
  renderNowPlaying();
  renderSidebar();
  renderLibrary();
  api.setFavorite(id, favorite).catch((err) => {
    song.favorite = !favorite;
    renderNowPlaying();
    toast(err.message, 'error');
  });
  toast(favorite ? 'Ditambahkan ke favorit' : 'Dihapus dari favorit', 'success');
}

function toggleHidden(song) {
  const hidden = !song.hidden;
  song.hidden = hidden;
  api.hideSong(song.id, hidden).catch(() => {});
  renderAll();
  toast(hidden ? `"${song.title}" disembunyikan` : `"${song.title}" ditampilkan lagi`, 'success');
}

/* ============ LYRICS ============ */

let lyricsSaveTimer = null;

const TS_CHEVRON_UP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6" /></svg>';
const TS_CHEVRON_DOWN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6" /></svg>';

function emptyLyrics(songId = null) {
  return {
    lines: [], active: -1, songId, npEls: [], stageEls: [],
    lyricName: '', format: 'lrc', raw: '', editing: false, dirty: false,
  };
}

async function loadLyrics(song) {
  state.lyrics = emptyLyrics(song?.id || null);
  if (!song || song.kind !== 'local' || state.settings.lyricsEnabled === false) {
    renderLyrics();
    return;
  }
  await fetchLyrics(song, { silent: true });
}

/** Muat ulang file lirik dari disk (untuk perubahan timestamp di file). */
async function reloadLyrics() {
  const song = state.current;
  if (!song || song.kind !== 'local') {
    toast('Lirik hanya tersedia untuk lagu lokal.', 'info');
    return;
  }
  if (state.lyrics.dirty) await saveLyricsNow();
  await fetchLyrics(song, { silent: false });
}

async function fetchLyrics(song, { silent = false } = {}) {
  const wasEditing = state.lyrics.editing;
  try {
    const data = await api.getLyrics(song.id);
    if (state.current?.id !== song.id) return;
    if (!data || !data.text) {
      state.lyrics = emptyLyrics(song.id);
      renderLyrics();
      if (!silent) toast('File lirik belum ditemukan di samping video.', 'info');
      return;
    }
    state.lyrics.lines = parseLyrics(data.text, data.format);
    state.lyrics.raw = data.text;
    state.lyrics.format = data.format || 'lrc';
    state.lyrics.lyricName = data.name || '';
    state.lyrics.active = -1;
    state.lyrics.dirty = false;
    state.lyrics.editing = wasEditing && state.lyrics.lines.length > 0;
    renderLyrics();
    syncScreenLyrics();
    if (!silent) toast(`Lirik dimuat ulang: ${data.name || 'file lirik'}`, 'success');
  } catch (err) {
    renderLyrics();
    if (!silent) toast(`Gagal memuat lirik: ${err.message}`, 'error');
  }
}

function renderLyricsBar() {
  if (!els.lyricsFile) return;
  const localSong = state.current?.kind === 'local';
  const hasLines = state.lyrics.lines.length > 0;
  els.lyricsFile.textContent = state.lyrics.lyricName
    ? `${state.lyrics.lyricName}${state.lyrics.dirty ? ' •' : ''}`
    : 'tanpa file';
  els.lyricsFile.title = state.lyrics.lyricName || 'Tidak ada file lirik';
  els.btnLyricsRefresh.disabled = !localSong;
  els.btnLyricsEdit.disabled = !hasLines;
  els.btnLyricsEdit.classList.toggle('is-on', Boolean(state.lyrics.editing));
  els.btnLyricsEdit.setAttribute('aria-pressed', String(Boolean(state.lyrics.editing)));
}

function lyricLineHtml(line, index) {
  if (!state.lyrics.editing) {
    return `<div class="lyric-line" data-i="${index}">${escapeHtml(line.text)}</div>`;
  }
  const [clock, fraction] = formatLrcTime(line.time).split('.');
  return `<div class="lyric-line is-editing" data-i="${index}">
      <span class="ts-ctl">
        <button type="button" class="ts-step" data-ts-unit="sec" data-ts-dir="-1" title="Detik turun">${TS_CHEVRON_DOWN}</button>
        <span class="ts-val" title="Detik">${clock}</span>
        <button type="button" class="ts-step" data-ts-unit="sec" data-ts-dir="1" title="Detik naik">${TS_CHEVRON_UP}</button>
      </span>
      <span class="lyric-text">${escapeHtml(line.text)}</span>
      <span class="ts-ctl">
        <button type="button" class="ts-step" data-ts-unit="ms" data-ts-dir="-1" title="Milidetik turun (10 ms)">${TS_CHEVRON_DOWN}</button>
        <span class="ts-val ts-val-ms" title="Milidetik">.${fraction}</span>
        <button type="button" class="ts-step" data-ts-unit="ms" data-ts-dir="1" title="Milidetik naik (10 ms)">${TS_CHEVRON_UP}</button>
      </span>
    </div>`;
}

function toggleLyricsEdit() {
  if (!state.lyrics.lines.length) {
    toast('Belum ada lirik untuk diedit.', 'info');
    return;
  }
  state.lyrics.editing = !state.lyrics.editing;
  if (state.lyrics.editing) {
    toast('Mode edit timestamp aktif: atur detik di kiri dan milidetik di kanan teks.', 'info');
  } else {
    state.lyrics.lines.sort((a, b) => a.time - b.time);
    void saveLyricsNow();
  }
  renderLyrics();
}

function scheduleLyricsSave() {
  const song = state.current;
  if (!song || song.kind !== 'local' || !state.lyrics.lyricName) return;
  state.lyrics.dirty = true;
  renderLyricsBar();
  if (lyricsSaveTimer) clearTimeout(lyricsSaveTimer);
  lyricsSaveTimer = setTimeout(() => {
    lyricsSaveTimer = null;
    void saveLyricsNow();
  }, 450);
}

async function saveLyricsNow() {
  if (lyricsSaveTimer) {
    clearTimeout(lyricsSaveTimer);
    lyricsSaveTimer = null;
  }
  const lyrics = state.lyrics;
  const song = lyrics.songId ? state.byId.get(lyrics.songId) : null;
  if (!song || song.kind !== 'local' || !lyrics.dirty || !lyrics.lines.length) return;
  const text = serializeLyrics(lyrics.lines, lyrics.format || 'lrc', { raw: lyrics.raw });
  if (!text) return;
  lyrics.dirty = false;
  renderLyricsBar();
  try {
    const res = await api.saveLyrics(song.id, text);
    if (state.lyrics !== lyrics) return;
    if (res?.name) lyrics.lyricName = res.name;
    lyrics.raw = text;
    renderLyricsBar();
  } catch (err) {
    if (state.lyrics === lyrics) {
      lyrics.dirty = true;
      renderLyricsBar();
    }
    toast(`Gagal menyimpan timestamp lirik: ${err.message}`, 'error');
  }
}

/** Geser timestamp satu baris: detik (1 s) atau milidetik (10 ms). */
function adjustLyricTime(index, unit, direction) {
  const line = state.lyrics.lines[index];
  if (!line) return;
  const step = unit === 'ms' ? 0.01 : 1;
  line.time = Math.max(0, Math.round((line.time + step * direction) * 100) / 100);
  const el = els.npLyrics.querySelector(`.lyric-line[data-i="${index}"]`);
  if (el) {
    const [clock, fraction] = formatLrcTime(line.time).split('.');
    const secondsEl = el.querySelector('.ts-val:not(.ts-val-ms)');
    const millisEl = el.querySelector('.ts-val-ms');
    if (secondsEl) secondsEl.textContent = clock;
    if (millisEl) millisEl.textContent = `.${fraction}`;
  }
  scheduleLyricsSave();
  syncScreenLyrics();
}

function renderLyrics() {
  const enabled = state.settings.lyricsEnabled !== false;
  els.npLyrics.classList.toggle('hidden', !enabled);
  els.lyricsBar.hidden = !enabled;
  els.stageLyrics.classList.toggle('hidden', !enabled || !state.lyrics.lines.length);
  renderLyricsBar();

  if (!enabled) return;

  if (!state.lyrics.lines.length) {
    els.npLyrics.innerHTML = state.current
      ? `<div class="lyrics-placeholder">${state.current.kind === 'youtube'
        ? 'Lirik tidak tersedia untuk lagu YouTube. Gunakan file video lokal dengan file <code>.lrc</code> di sampingnya.'
        : 'Belum ada file lirik. Letakkan file <code>.lrc</code> atau <code>.srt</code> dengan nama sama di samping video.'}</div>`
      : '<div class="lyrics-placeholder">Putar lagu untuk menampilkan lirik.</div>';
    els.stageLyrics.innerHTML = '';
    state.lyrics.npEls = [];
    state.lyrics.stageEls = [];
    state.lyrics.active = -1;
    syncScreen({ lines: [], activeIndex: -1 });
    return;
  }

  const visible = state.lyrics.lines.slice(0, 900);
  els.npLyrics.innerHTML = visible
    .map((line, index) => lyricLineHtml(line, index))
    .join('');
  els.stageLyrics.innerHTML = visible
    .map((line, index) => `<div class="lyric-line" data-i="${index}">${escapeHtml(line.text)}</div>`)
    .join('');
  state.lyrics.npEls = Array.from(els.npLyrics.querySelectorAll('.lyric-line'));
  state.lyrics.stageEls = Array.from(els.stageLyrics.querySelectorAll('.lyric-line'));
  state.lyrics.active = -1;
  applyLyricClasses(-1);
  syncScreenLyrics();
}

function applyLyricClasses(index) {
  const apply = (list) => {
    list.forEach((el, i) => el.classList.toggle('is-active', i === index));
  };
  apply(state.lyrics.npEls);
  apply(state.lyrics.stageEls);
  const activeEl = state.lyrics.npEls[index];
  if (activeEl) activeEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function updateLyricsTime(current) {
  if (!state.lyrics.lines.length) return;
  const target = current + (Number(state.settings.lyricsOffset) || 0);
  let index = -1;
  if (state.lyrics.editing) {
    // Selama mengedit, urutan baris bisa belum tersinkron — pakai pencarian linear.
    state.lyrics.lines.forEach((line, i) => {
      if (line.time <= target + 0.05 && (index === -1 || line.time >= state.lyrics.lines[index].time)) index = i;
    });
  } else {
    index = findActiveLine(state.lyrics.lines, target);
  }
  index = Math.min(index, state.lyrics.npEls.length - 1);
  if (index === state.lyrics.active) return;
  state.lyrics.active = index;
  applyLyricClasses(index);
}

/* ============ KARAOKE / MIC ============ */

function setKaraoke(active) {
  state.karaoke = Boolean(active);
  document.body.classList.toggle('karaoke', state.karaoke);
  els.stageExit.hidden = !state.karaoke;
  els.stageFull.hidden = state.karaoke;
  els.btnStage.classList.toggle('is-on', state.karaoke);
}

async function toggleMic(force) {
  const target = typeof force === 'boolean' ? force : !mic.enabled;
  if (target) {
    try {
      await mic.enable(Number(state.settings.micVolume) || 0.6, state.settings.micDeviceId || '');
      toast('Mikrofon aktif. Gunakan headphone agar tidak feedback.', 'success');
    } catch (err) {
      toast(`Mikrofon gagal aktif: ${err.message}`, 'error');
    }
  } else {
    mic.disable();
  }
  state.settings.micEnabled = mic.enabled;
  persistSettings({ micEnabled: mic.enabled });
  renderTransport();
  if (state.view === 'settings') {
    renderSettingsView();
    void refreshMicDevices();
  }
}

function changeKey(delta) {
  if (state.current && state.current.kind === 'youtube') {
    toast('Ubah nada hanya tersedia untuk video lokal.', 'info');
    return;
  }
  const next = Math.max(-6, Math.min(6, (Number(state.settings.keyShift) || 0) + delta));
  player.setKey(next);
  state.settings.keyShift = next;
  els.keyValue.textContent = signed(next);
  persistSettings({ keyShift: next });
  updateAudioSummary();
}

/* ============ AUDIO / TEMPO / KANAL ============ */

function updateAudioSummary() {
  if (!els.audioSummary) return;
  const key = signed(Number(state.settings.keyShift) || 0);
  const tempo = Math.round((Number(state.tempo) || 1) * 100);
  els.audioSummary.textContent = `Nada ${key} · ${tempo}%`;
  if (els.audioMode) {
    els.audioMode.textContent = state.current?.kind === 'youtube'
      ? 'YouTube'
      : (player && player.supportsPitch ? 'pitch shift' : 'playbackRate');
  }
  if (els.audioNote) {
    if (state.current?.kind === 'youtube') {
      els.audioNote.textContent = 'Lagu YouTube hanya mendukung tempo; nada dan kanal tidak tersedia.';
    } else if (player && player.supportsPitch) {
      const info = player.getAudioSourceInfo ? player.getAudioSourceInfo() : { known: false };
      let extra = '';
      if (info.known) {
        if (info.mono) extra = ' Sumber: mono (diputar di kedua sisi).';
        else if (info.identical) extra = ' Sumber: kiri = kanan, jadi Kiri/Kanan terdengar sama.';
        else extra = ' Sumber: stereo.';
      }
      els.audioNote.textContent = `Nada digeser tanpa mengubah tempo. Kiri/Kanan untuk file karaoke stereo.${extra}`;
    } else {
      els.audioNote.textContent = 'Pitch shifter tidak tersedia; nada memakai playbackRate (tempo ikut berubah).';
    }
  }
}

function updateChannelButtons() {
  if (!els.channelButtons) return;
  els.channelButtons.querySelectorAll('[data-channel]').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.channel === state.channel);
  });
}

function setTempo(value) {
  if (!player) return;
  const tempo = player.setTempo(value);
  state.tempo = tempo;
  if (els.tempoValue) els.tempoValue.textContent = `${Math.round(tempo * 100)}%`;
  persistSettings({ tempo });
  updateAudioSummary();
}

function changeTempo(delta) {
  setTempo((Number(state.tempo) || 1) + delta);
}

async function setChannel(mode) {
  if (!player) return;
  if (state.current?.kind === 'youtube') {
    toast('Pilihan kanal hanya untuk lagu lokal.', 'info');
    return;
  }
  state.channel = player.setChannel(mode);
  updateChannelButtons();
  if (state.current?.kind === 'local') {
    state.current.vocalChannel = state.channel;
    api.updateSong(state.current.id, { vocalChannel: state.channel }).catch(() => {});
  }
  persistSettings({ channelMode: state.channel });
  const labels = { stereo: 'Stereo', left: 'Kanal kiri', right: 'Kanal kanan', cancel: 'Vocal remover (L-R)' };
  const info = player.getAudioSourceInfo ? player.getAudioSourceInfo() : { known: false };
  let detail = '';
  if (info.known) {
    if (info.mono) detail = ' · sumber mono, diputar di kedua sisi';
    else if (info.identical) detail = ' · kiri dan kanan file ini identik';
    else detail = ' · sumber stereo';
  }
  toast(`Kanal audio: ${labels[state.channel] || state.channel}${detail}`, 'info');
  if (info.known && info.identical && state.channel === 'cancel') {
    toast('Vocal remover akan senyap karena kiri dan kanan file ini sama.', 'error');
  }
  if (info.known && info.identical && (state.channel === 'left' || state.channel === 'right')) {
    toast('Kiri dan kanan file ini sama, jadi hasilnya terdengar identik.', 'info');
  }
  updateAudioSummary();
}

function togglePopover(panel, button) {
  const willOpen = panel.hidden;
  closePopovers();
  if (!willOpen) return;
  panel.hidden = false;
  button?.classList.add('is-on');
}

function closePopovers() {
  for (const [panel, button] of [[els.audioPanel, els.btnAudio], [els.sfxPanel, els.btnSfx]]) {
    if (panel) panel.hidden = true;
    if (button) button.classList.remove('is-on');
  }
}

function playSfx(name) {
  const volume = Number(state.settings.sfxVolume ?? 0.8);
  if (volume <= 0) {
    toast('Volume efek suara sedang 0%.', 'info');
    return;
  }
  try {
    playSoundEffect(name, volume);
  } catch (err) {
    toast('Efek suara gagal diputar.', 'error');
  }
}

/* ============ LAYAR KEDUA (SMART SCREEN) ============ */

function nextQueueSong() {
  const entry = state.queue[0];
  return entry ? state.byId.get(entry.id) || null : null;
}

function nextInfo() {
  const entry = state.queue[0];
  const song = entry ? state.byId.get(entry.id) : null;
  if (!song) return null;
  return { title: song.title, artist: song.artist || '', singer: entry.singer || '' };
}

function renderMarquee() {
  if (!els.stageMarquee || !els.stageMarqueeText) return;
  const next = nextInfo();
  const who = next ? (next.singer || next.artist) : '';
  const text = next ? `Selanjutnya: ${who ? `${who} - ` : ''}${next.title}` : '';
  els.stageMarqueeText.textContent = text;
  els.stageMarquee.hidden = !text;
  if (text) {
    els.stageMarqueeText.style.animationDuration = `${Math.max(10, Math.min(40, text.length * 0.42))}s`;
  }
}

function syncScreen(patch) {
  if (!isDesktop || typeof api.sendScreenState !== 'function') return;
  try {
    api.sendScreenState(patch);
  } catch (err) {
    // abaikan
  }
}

function syncScreenSong(song) {
  state.lastScreenIndex = -1;
  syncScreen({
    reset: true,
    title: song?.title || '',
    artist: song?.artist || '',
    playing: state.playing,
    lines: [],
    activeIndex: -1,
    score: null,
    next: nextInfo(),
  });
}

function syncScreenLyrics() {
  syncScreen({
    lines: state.lyrics.lines.map((line) => ({ time: line.time, text: line.text })),
    activeIndex: state.lyrics.active,
  });
}

function syncScreenNext() {
  syncScreen({ next: nextInfo() });
}

function syncScreenTick() {
  if (!state.screenOpen) return;
  const now = performance.now();
  if (now - state.lastScreenSync < 250 && state.lyrics.active === state.lastScreenIndex) return;
  state.lastScreenSync = now;
  state.lastScreenIndex = state.lyrics.active;
  syncScreen({ activeIndex: state.lyrics.active, playing: state.playing });
}

function syncScreenSnapshot() {
  if (!state.current) {
    syncScreen({ reset: true, title: '', artist: '', lines: [], activeIndex: -1, next: nextInfo(), score: null });
    return;
  }
  syncScreen({
    reset: true,
    title: state.current.title,
    artist: state.current.artist || '',
    playing: state.playing,
    lines: state.lyrics.lines.map((line) => ({ time: line.time, text: line.text })),
    activeIndex: state.lyrics.active,
    next: nextInfo(),
    score: state.lastScore || null,
  });
}

function isDualScreen() {
  return state.settings.displayMode === 'dual';
}

async function autoOpenScreen() {
  if (!isDualScreen() || state.screenOpen || state.displays.length < 2) return;
  if (!isDesktop || typeof api.openScreen !== 'function') return;
  try {
    const status = await api.openScreen(state.settings.screenDisplayId || '');
    state.screenOpen = Boolean(status?.open);
    state.displays = status?.displays || state.displays;
    renderTransport();
    if (state.screenOpen) setTimeout(syncScreenSnapshot, 900);
  } catch (err) {
    // Biarkan pengguna membuka layar secara manual dari Pengaturan.
  }
}

async function applyDisplayMode(mode) {
  if (mode === 'dual') {
    if (!state.screenOpen && state.displays.length < 2) {
      toast('Mode dual layar aktif. Hubungkan TV/monitor kedua, lalu buka layar lirik dari Pengaturan.', 'info');
    } else if (!state.screenOpen) {
      await toggleScreen();
      return;
    }
  } else if (state.screenOpen) {
    try {
      await api.closeScreen();
    } catch (err) {
      // abaikan
    }
    state.screenOpen = false;
    toast('Mode 1 layar: lirik tampil di layar operator.', 'info');
  }
  renderTransport();
  if (state.view === 'settings') renderSettingsView();
}

async function toggleScreen() {
  if (!isDesktop || typeof api.openScreen !== 'function') {
    toast('Layar eksternal hanya tersedia di aplikasi desktop.', 'info');
    return;
  }
  if (!isDualScreen()) {
    toast('Aktifkan mode Dual layar di Pengaturan untuk memakai layar lirik eksternal.', 'info');
    return;
  }
  try {
    if (state.screenOpen) {
      await api.closeScreen();
      state.screenOpen = false;
      toast('Layar lirik ditutup', 'info');
    } else {
      const status = await api.openScreen(state.settings.screenDisplayId || '');
      state.screenOpen = Boolean(status?.open);
      state.displays = status?.displays || state.displays;
      if (state.screenOpen) {
        toast('Layar lirik dibuka. Tekan Esc di layar itu untuk menutup.', 'success');
        setTimeout(syncScreenSnapshot, 900);
      } else {
        toast('Layar lirik gagal dibuka', 'error');
      }
    }
    renderTransport();
    if (state.view === 'settings') renderSettingsView();
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ============ SKOR ============ */

function isScoreEnabled() {
  return state.settings.scoreEnabled !== false;
}

function sampleScore() {
  if (!isScoreEnabled() || !mic.enabled || !state.current) return;
  const now = performance.now();
  if (now - state.scoreSampleAt < 280) return;
  state.scoreSampleAt = now;
  if (state.scoreSamples.length >= 4000) return;
  state.scoreSamples.push(mic.getLevel());
}

function showScore() {
  if (!isScoreEnabled() || !state.current) return false;
  const score = buildScore({
    mode: state.settings.scoreMode === 'mic' ? 'mic' : 'random',
    samples: state.scoreSamples,
    micActive: mic.enabled,
  });
  state.lastScore = score;
  els.scoreValue.textContent = String(score.value);
  els.scoreStars.textContent = starsText(score.stars);
  els.scoreLabel.textContent = score.label;
  els.scoreMessage.textContent = `${score.message} — ${state.current.title}`;
  els.scoreNext.textContent = state.queue.length ? 'Lagu berikutnya' : 'Selesai';
  els.scoreOverlay.hidden = false;
  syncScreen({ score });
  return true;
}

function hideScore() {
  els.scoreOverlay.hidden = true;
  if (state.scoreTimer) {
    clearTimeout(state.scoreTimer);
    state.scoreTimer = null;
  }
}

function updateStageMedia(song) {
  const isAudio = Boolean(song && song.kind === 'local' && song.mediaType === 'audio');
  els.stageAudio.hidden = !isAudio;
  els.stage.classList.toggle('is-audio', isAudio);
  if (isAudio) {
    els.stageAudioTitle.textContent = song.title || '';
    els.stageAudioArtist.textContent = song.artist || 'Audio karaoke';
  }
}

/* ============ PLAYER EVENTS ============ */

function bindPlayerEvents() {
  player.on('time', ({ current, duration }) => {
    if (state.dragging) return;
    const total = duration || state.current?.duration || 0;
    const percent = total > 0 ? Math.min(100, (current / total) * 100) : 0;
    els.timeCurrent.textContent = formatTime(current);
    els.timeTotal.textContent = formatTime(total);
    els.trackFill.style.width = `${percent}%`;
    els.trackKnob.style.left = `${percent}%`;
    if (state.current && total > 0) state.current.duration = Math.round(total);
    updateLyricsTime(current);
    sampleScore();
    syncScreenTick();
  });

  player.on('state', ({ playing }) => {
    state.playing = Boolean(playing);
    renderTransport();
  });

  player.on('ended', handleEnded);

  player.on('error', (payload) => handlePlayerError(payload));

  player.on('thumb', ({ id, dataUrl }) => {
    api.saveThumb(id, dataUrl).catch(() => {});
    const img = els.songGrid.querySelector(`.song-card[data-id="${id}"] img[data-thumb]`);
    if (img) img.src = `${state.origin}/thumb?id=${id}&t=${Date.now()}`;
  });

  player.on('key', (value) => {
    els.keyValue.textContent = signed(value);
    state.settings.keyShift = value;
  });

  player.on('request-fullscreen', () => setKaraoke(!state.karaoke));
}

function bindLiveEvents() {
  api.onLibraryUpdated(({ songs, stats }) => {
    if (Array.isArray(songs)) {
      state.songs = songs;
      rebuildIndex();
    }
    state.queue = state.queue.filter((entry) => state.byId.has(entry.id));
    saveQueue();
    renderAll();
    if (stats && (stats.added || stats.removed)) {
      const parts = [];
      if (stats.added) parts.push(`${stats.added} lagu baru`);
      if (stats.removed) parts.push(`${stats.removed} dihapus`);
      if (parts.length) toast(`Perpustakaan diperbarui: ${parts.join(', ')}`, 'success');
    }
  });

  api.onScan((payload) => {
    state.scanning = Boolean(payload?.scanning);
    if (payload?.error) {
      setScanStatus('Gagal memindai', false);
      toast(`Pemindaian gagal: ${payload.error}`, 'error');
      return;
    }
    if (state.scanning) {
      setScanStatus(payload?.count ? `Memindai ${payload.count} file...` : 'Memindai folder...', true);
    } else if (payload?.stats) {
      const total = payload.stats.total || state.songs.length;
      setScanStatus(`${total} lagu siap`, false);
    } else {
      setScanStatus('Siap', false);
    }
    const statusLine = document.getElementById('scan-status-line');
    if (statusLine) statusLine.textContent = els.scanText.textContent;
    const rescanButton = document.querySelector('[data-act="rescan"]');
    if (rescanButton) rescanButton.disabled = state.scanning;
  });

  api.onConvertProgress(({ percent }) => {
    const fill = document.getElementById('conv-fill');
    const label = document.getElementById('conv-percent');
    if (fill) fill.style.width = `${percent}%`;
    if (label) label.textContent = `${percent}%`;
  });

  api.onScreenStatus((payload) => {
    state.screenOpen = Boolean(payload?.open);
    state.displays = payload?.displays || state.displays;
    renderTransport();
    if (state.view === 'settings') renderSettingsView();
    if (state.screenOpen) setTimeout(syncScreenSnapshot, 400);
  });
}

function setScanStatus(text, scanning) {
  els.scanText.textContent = text;
  els.scanDot.classList.toggle('is-scanning', Boolean(scanning));
}

/* ============ STATIC EVENTS ============ */

function bindStaticEvents() {
  els.nav.addEventListener('click', (event) => {
    const button = event.target.closest('[data-view]');
    if (button) switchView(button.dataset.view);
  });

  document.addEventListener('click', (event) => {
    const nav = event.target.closest('[data-view]');
    if (nav && !nav.closest('#nav')) switchView(nav.dataset.view);

    const emptyAction = event.target.closest('[data-act]')?.dataset.act;
    if (emptyAction === 'empty-add-folder') void addFolder();
    if (emptyAction === 'empty-youtube') openYouTubeModal();
    if (emptyAction === 'empty-reset') {
      state.filter = 'all';
      state.query = '';
      els.searchInput.value = '';
      syncFilterChips();
      renderLibrary();
    }
    if (emptyAction === 'open-library') switchView('library');
  });

  els.folderList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-folder]');
    if (!button) return;
    const id = button.dataset.folder;
    state.folderFilter = state.folderFilter === id ? null : id;
    if (state.folderFilter) switchView('library');
    renderSidebar();
    renderLibrary();
  });

  els.searchInput.addEventListener('input', debounce(() => {
    state.query = els.searchInput.value;
    renderLibrary();
    updateFavoritesSub();
  }, 140));

  els.chips.addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (!chip) return;
    state.filter = chip.dataset.filter;
    syncFilterChips();
    renderLibrary();
  });

  els.sortSelect.addEventListener('change', () => {
    state.sort = els.sortSelect.value;
    persistSettings({ sort: state.sort });
    renderLibrary();
  });

  els.btnAddFolder.addEventListener('click', () => void addFolder());
  els.btnRescan.addEventListener('click', () => void rescan());
  els.btnYoutube.addEventListener('click', openYouTubeModal);

  els.songGrid.addEventListener('click', (event) => onGridClick(event, els.songGrid));
  els.favoritesGrid.addEventListener('click', (event) => onGridClick(event, els.favoritesGrid));

  els.queueList.addEventListener('click', (event) => {
    const row = event.target.closest('.row');
    if (!row) return;
    const action = event.target.closest('[data-act]')?.dataset.act;
    const index = Number(row.dataset.index);
    if (action === 'singer') {
      editQueueSinger(index);
      return;
    }
    if (action === 'top') {
      const [item] = state.queue.splice(index, 1);
      state.queue.unshift(item);
      saveQueue();
      renderQueueView();
      renderQueuePreview();
      renderSidebar();
      return;
    }
    if (action === 'up') return moveQueue(index, -1);
    if (action === 'down') return moveQueue(index, 1);
    if (action === 'remove') {
      state.queue.splice(index, 1);
      saveQueue();
      renderQueueView();
      renderQueuePreview();
      renderSidebar();
      return;
    }
    if (action === 'queue') return enqueue(row.dataset.id);
    playFromQueue(index);
  });

  els.historyList.addEventListener('click', (event) => {
    const row = event.target.closest('.row');
    if (!row) return;
    const action = event.target.closest('[data-act]')?.dataset.act;
    if (action === 'queue') return enqueue(row.dataset.id);
    playSong(row.dataset.id);
  });

  els.btnClearQueue.addEventListener('click', () => {
    state.queue = [];
    saveQueue();
    renderQueueView();
    renderQueuePreview();
    renderSidebar();
    toast('Antrean dikosongkan', 'info');
  });

  els.btnShuffleQueue.addEventListener('click', () => {
    state.queue = shuffleArray(state.queue);
    saveQueue();
    renderQueueView();
    renderQueuePreview();
    toast('Antrean diacak', 'success');
  });

  els.btnClearHistory.addEventListener('click', () => {
    state.history = [];
    renderHistoryView();
    toast('Riwayat dibersihkan', 'info');
  });

  els.npQueue.addEventListener('click', (event) => {
    const button = event.target.closest('[data-queue-play]');
    if (!button) return;
    playSong(button.dataset.queuePlay, { restart: true });
  });

  els.btnPlay.addEventListener('click', () => {
    if (!state.current) {
      toast('Pilih lagu terlebih dahulu', 'info');
      return;
    }
    player.toggle();
  });
  els.btnPrev.addEventListener('click', prevSong);
  els.btnNext.addEventListener('click', () => nextSong());
  els.btnFav.addEventListener('click', () => state.current && toggleFavorite(state.current.id));
  els.npFav.addEventListener('click', () => state.current && toggleFavorite(state.current.id));

  els.btnShuffle.addEventListener('click', () => {
    persistSettings({ shuffle: !state.settings.shuffle });
    renderTransport();
    if (state.view === 'settings') renderSettingsView();
    toast(state.settings.shuffle ? 'Mode acak aktif' : 'Mode acak nonaktif', 'info');
  });

  els.btnAuto.addEventListener('click', () => {
    persistSettings({ autoNext: state.settings.autoNext === false });
    renderTransport();
    if (state.view === 'settings') renderSettingsView();
    toast(state.settings.autoNext === false ? 'Putar otomatis nonaktif' : 'Putar otomatis aktif', 'info');
  });

  els.btnRepeat.addEventListener('click', () => {
    const order = ['off', 'all', 'one'];
    const next = order[(order.indexOf(state.settings.repeat || 'off') + 1) % order.length];
    persistSettings({ repeat: next });
    renderTransport();
    if (state.view === 'settings') renderSettingsView();
    toast(
      next === 'off' ? 'Ulangi: nonaktif' : next === 'all' ? 'Ulangi: seluruh antrean' : 'Ulangi: lagu ini',
      'info',
    );
  });

  els.btnLyrics.addEventListener('click', () => {
    const enabled = state.settings.lyricsEnabled === false;
    persistSettings({ lyricsEnabled: enabled });
    renderTransport();
    renderLyrics();
    if (state.view === 'settings') renderSettingsView();
  });

  els.btnLyricsRefresh.addEventListener('click', () => void reloadLyrics());
  els.btnLyricsEdit.addEventListener('click', toggleLyricsEdit);
  els.npLyrics.addEventListener('click', (event) => {
    const button = event.target.closest('[data-ts-dir]');
    if (!button) return;
    const line = button.closest('.lyric-line');
    if (!line) return;
    adjustLyricTime(Number(line.dataset.i), button.dataset.tsUnit, Number(button.dataset.tsDir));
  });

  els.btnMic.addEventListener('click', () => void toggleMic());
  els.btnMute.addEventListener('click', () => {
    const muted = !state.settings.muted;
    player.setMuted(muted);
    persistSettings({ muted });
    updateMuteUi();
  });

  els.btnStage.addEventListener('click', () => setKaraoke(!state.karaoke));
  els.stageFull.addEventListener('click', () => setKaraoke(true));
  els.stageExit.addEventListener('click', () => setKaraoke(false));
  els.stage.addEventListener('dblclick', (event) => {
    if (event.target.closest('button')) return;
    setKaraoke(!state.karaoke);
  });

  els.keyctl.addEventListener('click', (event) => {
    const button = event.target.closest('[data-key]');
    if (button) changeKey(Number(button.dataset.key));
  });

  els.volume.addEventListener('input', () => {
    const value = Number(els.volume.value) / 100;
    player.setVolume(value);
    if (value > 0 && state.settings.muted) {
      state.settings.muted = false;
      player.setMuted(false);
    }
    updateMuteUi();
    persistSettings({ volume: value });
  });

  bindProgressBar();

  els.settingsBody.addEventListener('click', onSettingsClick);
  els.settingsBody.addEventListener('change', onSettingsChange);

  els.modalBackdrop.addEventListener('click', (event) => {
    if (event.target === els.modalBackdrop) closeModal();
  });
  els.modalClose.addEventListener('click', closeModal);
  els.modalFoot.addEventListener('click', (event) => {
    if (event.target.closest('[data-close]')) closeModal();
  });

  sortSelectInit();

  document.addEventListener('click', (event) => {
    if (!els.contextMenu.hidden && !event.target.closest('#context-menu') && !event.target.closest('[data-act="menu"]')) {
      hideContextMenu();
    }
  });

  els.btnAudio.addEventListener('click', (event) => {
    event.stopPropagation();
    togglePopover(els.audioPanel, els.btnAudio);
    // Perbarui info sumber setelah deteksi kanal berjalan sebentar.
    if (!els.audioPanel.hidden) setTimeout(updateAudioSummary, 700);
  });
  els.btnSfx.addEventListener('click', (event) => {
    event.stopPropagation();
    togglePopover(els.sfxPanel, els.btnSfx);
  });
  els.audioPanel.addEventListener('click', (event) => {
    event.stopPropagation();
    const tempoButton = event.target.closest('[data-tempo]');
    if (tempoButton) {
      changeTempo(Number(tempoButton.dataset.tempo) * 0.05);
      return;
    }
    const channelButton = event.target.closest('[data-channel]');
    if (channelButton) {
      void setChannel(channelButton.dataset.channel);
      return;
    }
    if (event.target.closest('#audio-reset')) {
      setTempo(1);
      player.setKey(0);
      state.settings.keyShift = 0;
      els.keyValue.textContent = signed(0);
      persistSettings({ keyShift: 0 });
      updateAudioSummary();
      toast('Nada dan tempo direset', 'success');
    }
  });
  els.sfxPanel.addEventListener('click', (event) => {
    event.stopPropagation();
    const button = event.target.closest('[data-sfx]');
    if (button) playSfx(button.dataset.sfx);
  });
  els.btnScreen.addEventListener('click', () => void toggleScreen());
  els.scoreNext.addEventListener('click', () => {
    hideScore();
    nextSong();
  });
  els.scoreClose.addEventListener('click', () => {
    hideScore();
    state.playing = false;
    renderTransport();
  });

  document.addEventListener('click', (event) => {
    if (!event.target.closest('#audio-panel') && !event.target.closest('#sfx-panel')
      && !event.target.closest('#btn-audio') && !event.target.closest('#btn-sfx')) {
      closePopovers();
    }
  });

  window.addEventListener('resize', hideContextMenu);
  document.addEventListener('keydown', onKeyDown);
  window.addEventListener('error', (event) => console.error('[window]', event.message));
}

function sortSelectInit() {
  if (!els.sortSelect.value) els.sortSelect.value = 'title';
}

function onSettingsClick(event) {
  const action = event.target.closest('[data-act]')?.dataset.act;
  if (action === 'add-folder') {
    void addFolder();
    return;
  }
  if (action === 'rescan') {
    void rescan();
    return;
  }
  if (action === 'remove-folder') {
    const button = event.target.closest('[data-id]');
    if (button) void removeFolder(button.dataset.id);
    return;
  }
  if (action === 'open-screen' || action === 'close-screen') {
    void toggleScreen();
    return;
  }
  if (action === 'test-sfx') {
    playSfx('applause');
    return;
  }

  const toggle = event.target.closest('.switch[data-setting]');
  if (!toggle) return;
  const key = toggle.dataset.setting;
  const value = !state.settings[key];
  state.settings[key] = value;
  toggle.classList.toggle('is-on', value);
  toggle.setAttribute('aria-checked', String(value));
  persistSettings({ [key]: value });

  if (key === 'lyricsEnabled') {
    els.btnLyrics.classList.toggle('is-on', value);
    renderLyrics();
  }
  if (key === 'micEnabled') void toggleMic(value);
  if (key === 'shuffle' || key === 'autoNext') renderTransport();
}

async function onSettingsChange(event) {
  const control = event.target.closest('[data-setting]');
  if (!control || control.classList.contains('switch')) return;
  const key = control.dataset.setting;
  const type = control.dataset.type;
  let value = control.value;
  if (type === 'number') value = Number(value);

  state.settings[key] = value;
  persistSettings({ [key]: value });

  if (key === 'volume') {
    player.setVolume(value);
    els.volume.value = String(Math.round(value * 100));
    if (state.settings.muted) {
      state.settings.muted = false;
      player.setMuted(false);
      updateMuteUi();
    }
  }
  if (key === 'micVolume') mic.setVolume(value);
  if (key === 'channelMode') {
    state.channel = player.setChannel(value);
    updateChannelButtons();
    updateAudioSummary();
  }
  if (key === 'scoreEnabled' && !value) hideScore();
  if (key === 'lyricsOffset') updateLyricsTime(player.currentTime());
  if (key === 'lyricsEnabled') {
    els.btnLyrics.classList.toggle('is-on', Boolean(value));
    renderLyrics();
  }
  if (key === 'repeat' || key === 'autoNext' || key === 'shuffle') renderTransport();
  if (key === 'displayMode') void applyDisplayMode(value);
  if (key === 'micDeviceId' && mic.enabled) {
    await toggleMic(false);
    await toggleMic(true);
  }

  const field = control.closest('.field');
  const label = field?.querySelector('.field-value');
  if (label && type === 'number') {
    label.textContent = key === 'lyricsOffset'
      ? `${Number(value).toFixed(1)}s`
      : `${Math.round(Number(value) * 100)}%`;
  }
}

function onGridClick(event, grid) {
  const card = event.target.closest('.song-card');
  if (!card) return;
  const action = event.target.closest('[data-act]')?.dataset.act;
  if (action === 'menu') {
    event.stopPropagation();
    openSongMenu(card.dataset.id, event);
    return;
  }
  if (action === 'queue') {
    event.stopPropagation();
    enqueue(card.dataset.id);
    return;
  }
  playSong(card.dataset.id);
}

function bindProgressBar() {
  const preview = (clientX) => {
    const rect = els.track.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    els.trackFill.style.width = `${ratio * 100}%`;
    els.trackKnob.style.left = `${ratio * 100}%`;
    const total = player.duration();
    els.timeCurrent.textContent = formatTime(ratio * total);
    return ratio;
  };

  els.track.addEventListener('pointerdown', (event) => {
    if (!state.current) return;
    state.dragging = true;
    els.track.classList.add('is-dragging');
    els.track.setPointerCapture(event.pointerId);
    preview(event.clientX);
  });

  els.track.addEventListener('pointermove', (event) => {
    if (state.dragging) preview(event.clientX);
  });

  els.track.addEventListener('pointerup', (event) => {
    if (!state.dragging) return;
    state.dragging = false;
    els.track.classList.remove('is-dragging');
    const ratio = preview(event.clientX);
    player.seek(ratio * player.duration());
  });

  els.track.addEventListener('pointercancel', () => {
    state.dragging = false;
    els.track.classList.remove('is-dragging');
  });
}

function onKeyDown(event) {
  const target = event.target;
  if (target && target.matches('input, textarea, select')) {
    if (event.key === 'Escape') target.blur();
    return;
  }

  if (!els.modalBackdrop.hidden) {
    if (event.key === 'Escape') closeModal();
    return;
  }

  if (event.key === 'Escape') {
    if (!els.contextMenu.hidden) return hideContextMenu();
    if (state.karaoke) return setKaraoke(false);
    return;
  }

  if (event.ctrlKey || event.metaKey || event.altKey) return;

  switch (event.key) {
    case ' ':
      event.preventDefault();
      if (state.current) player.toggle();
      break;
    case 'ArrowRight':
      event.preventDefault();
      player.seekBy(event.shiftKey ? 30 : 5);
      break;
    case 'ArrowLeft':
      event.preventDefault();
      player.seekBy(event.shiftKey ? -30 : -5);
      break;
    case 'ArrowUp':
      event.preventDefault();
      els.volume.value = String(Math.min(100, Number(els.volume.value) + 5));
      els.volume.dispatchEvent(new Event('input'));
      break;
    case 'ArrowDown':
      event.preventDefault();
      els.volume.value = String(Math.max(0, Number(els.volume.value) - 5));
      els.volume.dispatchEvent(new Event('input'));
      break;
    case '/':
      event.preventDefault();
      els.searchInput.focus();
      els.searchInput.select();
      break;
    default:
      break;
  }

  const key = event.key.toLowerCase();
  if (key === 'n') nextSong();
  if (key === 'p') prevSong();
  if (key === 'm') {
    const muted = !state.settings.muted;
    player.setMuted(muted);
    persistSettings({ muted });
    updateMuteUi();
  }
  if (key === 'f') setKaraoke(!state.karaoke);
  if (key === 'l') {
    const enabled = state.settings.lyricsEnabled === false;
    persistSettings({ lyricsEnabled: enabled });
    renderTransport();
    renderLyrics();
  }
}

/* ============ FOLDERS / LIBRARY ACTIONS ============ */

async function addFolder() {
  try {
    const result = await api.pickFolders();
    if (!result || result.canceled) return;
    if (Array.isArray(result.songs)) {
      state.songs = result.songs;
      rebuildIndex();
    }
    if (result.settings) state.settings = { ...state.settings, ...result.settings };
    renderAll();
    const added = result.stats?.added || 0;
    if (added) {
      toast(`${added} lagu ditemukan dan ditambahkan`, 'success');
    } else {
      toast('Folder ditambahkan, tetapi tidak ada file lagu yang dikenali. Format didukung: MP4, MKV, MP3, WAV, CDG, dan sejenisnya.', 'error');
    }
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function rescan() {
  try {
    setScanStatus('Memindai folder...', true);
    const result = await api.rescan();
    if (Array.isArray(result?.songs)) {
      state.songs = result.songs;
      rebuildIndex();
    }
    state.ffmpeg = Boolean(result?.ffmpeg);
    renderAll();
    toast('Pemindaian selesai', 'success');
  } catch (err) {
    setScanStatus('Gagal memindai', false);
    toast(err.message, 'error');
  }
}

async function removeFolder(id) {
  try {
    const result = await api.removeFolder(id);
    if (Array.isArray(result?.songs)) {
      state.songs = result.songs;
      rebuildIndex();
    }
    if (result?.settings) state.settings = { ...state.settings, ...result.settings };
    state.queue = state.queue.filter((entry) => state.byId.has(entry.id));
    saveQueue();
    if (state.folderFilter === id) state.folderFilter = null;
    renderAll();
    toast('Folder dihapus dari perpustakaan', 'success');
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ============ MODALS ============ */

function openModal({ title, bodyHtml, footerHtml = '', wide = false, onMount }) {
  els.modalTitle.textContent = title;
  els.modalBody.innerHTML = bodyHtml;
  els.modalFoot.innerHTML = footerHtml;
  els.modal.classList.toggle('is-wide', Boolean(wide));
  els.modalBody.scrollTop = 0;
  els.modalBackdrop.hidden = false;
  if (typeof onMount === 'function') onMount(els.modalBody, els.modalFoot);
}

function closeModal() {
  els.modalBackdrop.hidden = true;
  els.modalBody.innerHTML = '';
  els.modalFoot.innerHTML = '';
}

function openYouTubeModal() {
  openModal({
    title: 'Tambah lagu dari YouTube',
    wide: true,
    bodyHtml: `
      <div class="form-grid">
        <div>
          <label class="lbl">Tempel tautan YouTube</label>
          <div class="search-row">
            <input class="input" id="yt-url" placeholder="https://www.youtube.com/watch?v=..." />
            <button class="btn" id="yt-add-url">Tambahkan</button>
          </div>
          <div class="field-desc" style="margin-top:6px">Mendukung tautan watch, youtu.be, Shorts, dan ID video.</div>
        </div>
        <div>
          <label class="lbl">Atau cari di YouTube</label>
          <div class="search-row">
            <input class="input" id="yt-query" placeholder="Contoh: Dewa 19 Kangen karaoke" />
            <button class="btn" id="yt-search">Cari</button>
          </div>
          <div class="yt-results" id="yt-results"></div>
        </div>
      </div>`,
    onMount: (body) => {
      const urlInput = body.querySelector('#yt-url');
      const addButton = body.querySelector('#yt-add-url');
      const queryInput = body.querySelector('#yt-query');
      const searchButton = body.querySelector('#yt-search');
      const results = body.querySelector('#yt-results');

      const addFromUrl = async () => {
        const url = urlInput.value.trim();
        if (!url) {
          urlInput.focus();
          return;
        }
        addButton.disabled = true;
        const original = addButton.textContent;
        addButton.innerHTML = '<span class="spinner"></span>';
        try {
          const response = await api.addYouTube({ url });
          if (Array.isArray(response?.songs)) {
            state.songs = response.songs;
            rebuildIndex();
          } else if (response?.song) {
            upsertSong(response.song);
          }
          renderAll();
          urlInput.value = '';
          toast(`Ditambahkan: ${response?.song?.title || 'lagu YouTube'}`, 'success');
        } catch (err) {
          toast(err.message, 'error');
        } finally {
          addButton.disabled = false;
          addButton.textContent = original;
        }
      };

      const addResult = async (row) => {
        if (row.dataset.added === '1') return;
        row.dataset.added = '1';
        try {
          const response = await api.addYouTube({
            url: `https://www.youtube.com/watch?v=${row.dataset.id}`,
            title: row.dataset.title,
            artist: row.dataset.artist,
            duration: Number(row.dataset.duration) || 0,
          });
          if (Array.isArray(response?.songs)) {
            state.songs = response.songs;
            rebuildIndex();
          } else if (response?.song) {
            upsertSong(response.song);
          }
          renderAll();
          toast(`Ditambahkan: ${row.dataset.title}`, 'success');
        } catch (err) {
          row.dataset.added = '';
          toast(err.message, 'error');
        }
      };

      const runSearch = async () => {
        const query = queryInput.value.trim();
        if (!query) {
          queryInput.focus();
          return;
        }
        results.innerHTML = '<div class="lyrics-placeholder"><span class="spinner"></span> Mencari di YouTube...</div>';
        try {
          const items = await api.searchYouTube(query);
          if (!items.length) {
            results.innerHTML = '<div class="lyrics-placeholder">Tidak ada hasil. Coba kata kunci lain.</div>';
            return;
          }
          results.innerHTML = items
            .map((item) => `
              <div class="yt-result" data-id="${item.videoId}" data-title="${escapeHtml(item.title)}" data-artist="${escapeHtml(item.artist || '')}" data-duration="${item.duration || 0}">
                <img src="${item.thumbnail}" alt="" loading="lazy" />
                <div class="yt-result-info">
                  <div class="yt-result-title">${escapeHtml(item.title)}</div>
                  <div class="yt-result-sub">${escapeHtml(item.artist || 'YouTube')}${item.durationText ? ` • ${escapeHtml(item.durationText)}` : ''}</div>
                </div>
                <button class="yt-result-add" title="Tambahkan ke perpustakaan">+</button>
              </div>`)
            .join('');
          results.querySelectorAll('.yt-result').forEach((row) => {
            row.addEventListener('click', () => void addResult(row));
          });
        } catch (err) {
          results.innerHTML = `<div class="lyrics-placeholder">${escapeHtml(err.message)}</div>`;
        }
      };

      addButton.addEventListener('click', () => void addFromUrl());
      urlInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') void addFromUrl();
      });
      searchButton.addEventListener('click', () => void runSearch());
      queryInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') void runSearch();
      });
      urlInput.focus();
    },
  });
}

function upsertSong(song) {
  const index = state.songs.findIndex((item) => item.id === song.id);
  if (index >= 0) state.songs[index] = { ...state.songs[index], ...song };
  else state.songs.push(song);
  rebuildIndex();
}

function openEditModal(song) {
  openModal({
    title: 'Edit info lagu',
    bodyHtml: `
      <div class="form-grid">
        <div>
          <label class="lbl">Judul</label>
          <input class="input" id="edit-title" value="${escapeHtml(song.title)}" />
        </div>
        <div>
          <label class="lbl">Artis</label>
          <input class="input" id="edit-artist" value="${escapeHtml(song.artist || '')}" />
        </div>
        <div>
          <label class="lbl">Genre</label>
          <input class="input" id="edit-genre" value="${escapeHtml(song.genre || '')}" placeholder="Pop, Dangdut, Rock..." />
        </div>
        <div>
          <label class="lbl">Kanal audio</label>
          <select class="select wide" id="edit-channel">
            <option value="stereo" ${(song.vocalChannel || 'stereo') === 'stereo' ? 'selected' : ''}>Stereo (musik + vokal)</option>
            <option value="left" ${song.vocalChannel === 'left' ? 'selected' : ''}>Kiri saja</option>
            <option value="right" ${song.vocalChannel === 'right' ? 'selected' : ''}>Kanan saja</option>
            <option value="cancel" ${song.vocalChannel === 'cancel' ? 'selected' : ''}>Vocal remover (L-R)</option>
          </select>
        </div>
      </div>`,
    footerHtml: '<button class="btn ghost" data-close>Batal</button><button class="btn primary" id="edit-save">Simpan</button>',
    onMount: (body, foot) => {
      const titleInput = body.querySelector('#edit-title');
      const artistInput = body.querySelector('#edit-artist');
      const genreInput = body.querySelector('#edit-genre');
      const channelInput = body.querySelector('#edit-channel');
      titleInput.focus();
      titleInput.select();
      const save = async () => {
        const title = titleInput.value.trim();
        if (!title) {
          toast('Judul tidak boleh kosong', 'error');
          return;
        }
        const payload = {
          title,
          artist: artistInput.value.trim(),
          genre: genreInput.value.trim(),
          vocalChannel: channelInput.value,
        };
        try {
          const response = await api.updateSong(song.id, payload);
          Object.assign(song, response?.song || payload);
          if (state.current?.id === song.id && song.kind === 'local') {
            state.channel = player.setChannel(payload.vocalChannel);
            updateChannelButtons();
          }
          closeModal();
          renderAll();
          toast('Info lagu diperbarui', 'success');
        } catch (err) {
          toast(err.message, 'error');
        }
      };
      foot.querySelector('#edit-save').addEventListener('click', () => void save());
      [titleInput, artistInput, genreInput].forEach((input) => {
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') void save();
        });
      });
    },
  });
}

function openFfmpegInfo() {
  openModal({
    title: 'Konversi butuh FFmpeg',
    bodyHtml: `
      <p class="hint">Format seperti MPG/MPEG, MKV, AVI, dan WMV tidak bisa diputar langsung oleh mesin video aplikasi. Giga Karaoke mengonversi MPG/MPEG secara otomatis saat diputar, dan menyediakan menu <strong>Konversi ke MP4</strong> untuk format lain. Keduanya membutuhkan FFmpeg.</p>
      <p class="hint"><strong>Cara memasang FFmpeg:</strong></p>
      <ol class="hint" style="margin:0 0 10px 18px;line-height:1.9">
        <li>Unduh dari ffmpeg.org (build Windows).</li>
        <li>Ekstrak, lalu tambahkan folder <code>bin</code> ke PATH Windows.</li>
        <li>Jalankan ulang Giga Karaoke.</li>
      </ol>
      <p class="hint">Sementara itu, lagu tetap bisa dibuka lewat player eksternal seperti VLC.</p>`,
    footerHtml: '<button class="btn primary" data-close>Mengerti</button>',
  });
}

function isAutoConvertSong(song) {
  if (!song || song.kind !== 'local' || song.native !== false || song.demoUrl) return false;
  const ext = String(song.ext || '').toLowerCase();
  return (state.autoConvertFormats || []).includes(ext);
}

function openConvertModal(song, { auto = false } = {}) {
  openModal({
    title: auto ? `Menyiapkan "${song.title}"` : `Konversi "${song.title}"`,
    bodyHtml: `
      <p class="hint">${auto
        ? 'File MPG/MPEG dikonversi otomatis ke MP4 (H.264/AAC) satu kali agar bisa diputar di pemutar karaoke. Hasilnya disimpan di folder data aplikasi.'
        : 'Video sedang dikonversi ke MP4 (H.264/AAC). Proses berjalan di latar belakang dan hasilnya disimpan di folder data aplikasi.'}</p>
      <div class="track" style="margin:16px 0 8px;cursor:default">
        <div class="track-fill" id="conv-fill" style="width:0%"></div>
      </div>
      <p class="mono" id="conv-percent">0%</p>`,
    footerHtml: '<button class="btn ghost" data-close>Tutup</button>',
  });
}

/**
 * MPG/MPEG memakai kontainer MPEG-PS yang tidak bisa didekode mesin video Chromium.
 * Versi MP4 disiapkan sekali di awal (di-cache), lalu diputar seperti video biasa.
 */
async function ensureAutoConverted(song) {
  if (!isAutoConvertSong(song) || song.forceConverted) return true;

  const cached = await api.hasConverted(song.id).catch(() => false);
  if (cached) {
    song.forceConverted = true;
    return true;
  }

  if (!isDesktop) {
    toast('Pemutaran MPG memerlukan aplikasi desktop dengan FFmpeg.', 'info');
    return false;
  }
  if (!state.ffmpeg) {
    openFfmpegInfo();
    return false;
  }

  openConvertModal(song, { auto: true });
  try {
    await api.convert(song.id);
    song.forceConverted = true;
    closeModal();
    toast('MPG siap diputar sebagai MP4.', 'success');
    return true;
  } catch (err) {
    closeModal();
    toast(err.message, 'error');
    return false;
  }
}

async function convertSong(song) {
  if (!state.ffmpeg) {
    openFfmpegInfo();
    return;
  }
  openConvertModal(song);

  try {
    await api.convert(song.id);
    song.forceConverted = true;
    closeModal();
    toast('Konversi selesai. Memutar versi MP4...', 'success');
    playSong(song, { restart: true });
  } catch (err) {
    closeModal();
    toast(err.message, 'error');
  }
}

function removeSong(song) {
  openModal({
    title: 'Hapus lagu?',
    bodyHtml: `<p class="hint">"${escapeHtml(song.title)}" akan dihapus dari daftar Giga Karaoke.${song.kind === 'local' ? ' File video di komputer tidak ikut terhapus.' : ''}</p>`,
    footerHtml: '<button class="btn ghost" data-close>Batal</button><button class="btn danger" id="confirm-delete">Hapus</button>',
    onMount: (_body, foot) => {
      foot.querySelector('#confirm-delete').addEventListener('click', async () => {
        try {
          const response = await api.deleteSong(song.id);
          if (Array.isArray(response?.songs)) {
            state.songs = response.songs;
            rebuildIndex();
          } else {
            state.songs = state.songs.filter((item) => item.id !== song.id);
            rebuildIndex();
          }
          if (state.current?.id === song.id) {
            player.unload();
            state.current = null;
            state.playing = false;
            renderNowPlaying();
            renderTransport();
          }
          closeModal();
          renderAll();
          toast('Lagu dihapus', 'success');
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    },
  });
}

function handlePlayerError({ message }) {
  const song = state.current;
  const nonNative = song?.kind === 'local' && song.native === false;
  const buttons = ['<button class="btn ghost" data-close>Tutup</button>'];
  if (nonNative && state.ffmpeg) buttons.push('<button class="btn primary" id="err-convert">Konversi ke MP4</button>');
  if (song?.kind === 'local') buttons.push('<button class="btn" id="err-external">Buka player eksternal</button>');

  openModal({
    title: 'Video tidak bisa diputar',
    bodyHtml: `
      <p class="hint">${escapeHtml(message)}</p>
      ${nonNative ? `<p class="hint">Format <strong>${escapeHtml((song.ext || '').replace('.', '').toUpperCase())}</strong> tidak didukung pemutar internal. ${state.ffmpeg ? 'Gunakan tombol konversi di bawah untuk mengubahnya ke MP4.' : 'Pasang FFmpeg untuk mengaktifkan konversi otomatis.'}</p>` : ''}
      ${song?.kind === 'youtube' ? '<p class="hint">Coba lagu lain atau buka langsung di YouTube.</p>' : ''}`,
    footerHtml: buttons.join(''),
    onMount: (_body, foot) => {
      const convert = foot.querySelector('#err-convert');
      if (convert) convert.addEventListener('click', () => { closeModal(); void convertSong(song); });
      const external = foot.querySelector('#err-external');
      if (external) {
        external.addEventListener('click', () => {
          api.openExternal(song.id).catch((err) => toast(err.message, 'error'));
          closeModal();
        });
      }
    },
  });
}

/* ============ CONTEXT MENU ============ */

function openSongMenu(id, event) {
  const song = state.byId.get(id);
  if (!song) return;

  const items = [
    { label: 'Putar sekarang', icon: ICONS.play, action: () => playSong(song) },
    { label: 'Putar berikutnya', icon: ICONS.up, action: () => enqueue(song.id, { next: true }) },
    { label: 'Tambah ke antrean', icon: ICONS.plus, action: () => enqueue(song.id) },
    { label: 'Tambah ke antrean + nama penyanyi', icon: ICONS.mic, action: () => openEnqueueModal(song) },
    { separator: true },
    {
      label: song.favorite ? 'Hapus dari favorit' : 'Tambah ke favorit',
      icon: song.favorite ? ICONS.heartFilled : ICONS.heart,
      action: () => toggleFavorite(song.id),
    },
    { label: 'Edit judul/artis', icon: ICONS.edit, action: () => openEditModal(song) },
  ];

  if (song.kind === 'local') {
    if (song.native === false) {
      items.push({ label: state.ffmpeg ? 'Konversi ke MP4' : 'Info konversi (FFmpeg)', icon: ICONS.convert, action: () => convertSong(song) });
    }
    items.push({ label: 'Buka di player eksternal', icon: ICONS.external, action: () => api.openExternal(song.id).catch((err) => toast(err.message, 'error')) });
    items.push({ label: 'Tampilkan di folder', icon: ICONS.folder, action: () => api.showInFolder(song.id).catch(() => {}) });
  }

  items.push({ separator: true });
  if (song.kind === 'local') {
    items.push({ label: song.hidden ? 'Tampilkan lagi' : 'Sembunyikan dari daftar', icon: song.hidden ? ICONS.show : ICONS.hide, action: () => toggleHidden(song) });
  }
  items.push({
    label: song.kind === 'youtube' ? 'Hapus dari perpustakaan' : 'Hapus dari daftar',
    icon: ICONS.trash,
    danger: true,
    action: () => removeSong(song),
  });

  openContextMenu(event.clientX, event.clientY, items);
}

function openContextMenu(x, y, items) {
  els.contextMenu.innerHTML = items
    .map((item) => {
      if (item.separator) return '<div class="ctx-sep"></div>';
      return `<button class="ctx-item${item.danger ? ' is-danger' : ''}" data-key="${escapeHtml(item.label)}">${item.icon || ''}<span>${escapeHtml(item.label)}</span></button>`;
    })
    .join('');

  els.contextMenu.hidden = false;
  const rect = els.contextMenu.getBoundingClientRect();
  const left = Math.min(x, window.innerWidth - rect.width - 12);
  const top = Math.min(y, window.innerHeight - rect.height - 12);
  els.contextMenu.style.left = `${Math.max(10, left)}px`;
  els.contextMenu.style.top = `${Math.max(10, top)}px`;

  els.contextMenu.querySelectorAll('.ctx-item').forEach((button) => {
    button.addEventListener('click', () => {
      const item = items.find((entry) => !entry.separator && entry.label === button.dataset.key);
      hideContextMenu();
      if (item) item.action();
    });
  });
}

function hideContextMenu() {
  els.contextMenu.hidden = true;
  els.contextMenu.innerHTML = '';
}

/* ============ TOAST / ERROR ============ */

function toast(message, type = 'info') {
  const node = document.createElement('div');
  node.className = `toast${type === 'error' ? ' is-error' : type === 'success' ? ' is-success' : ''}`;
  node.textContent = message;
  els.toasts.appendChild(node);
  setTimeout(() => {
    node.style.opacity = '0';
    node.style.transform = 'translateY(6px)';
    node.style.transition = 'opacity .25s, transform .25s';
    setTimeout(() => node.remove(), 260);
  }, 3400);
}

function showFatal(err) {
  const wrapper = document.createElement('div');
  wrapper.style.cssText = 'display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;gap:10px;padding:40px;text-align:center';
  wrapper.innerHTML = `
    <div style="font-size:22px;font-weight:700">Giga Karaoke gagal dimuat</div>
    <p style="max-width:520px;color:#9a92b8;line-height:1.7;font-size:13px">${escapeHtml(err?.message || String(err))}</p>`;
  const retry = document.createElement('button');
  retry.className = 'btn primary';
  retry.textContent = 'Muat ulang';
  retry.addEventListener('click', () => window.location.reload());
  wrapper.appendChild(retry);
  document.body.innerHTML = '';
  document.body.appendChild(wrapper);
}

init();
