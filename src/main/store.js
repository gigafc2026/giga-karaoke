'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_SETTINGS = {
  folders: [],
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

function defaultData() {
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS, folders: [] },
    songs: {},
    history: [],
  };
}

class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'giga-karaoke.json');
    this.data = defaultData();
    this._timer = null;
  }

  load() {
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      const parsed = JSON.parse(raw);
      const base = defaultData();
      this.data = {
        version: 1,
        settings: { ...base.settings, ...(parsed.settings || {}) },
        songs: parsed.songs && typeof parsed.songs === 'object' ? parsed.songs : {},
        history: Array.isArray(parsed.history) ? parsed.history : [],
      };
    } catch (err) {
      if (err.code !== 'ENOENT') {
        console.error('[store] gagal memuat database:', err.message);
      }
    }
    return this.data;
  }

  save() {
    if (this._timer) clearTimeout(this._timer);
    this._timer = setTimeout(() => {
      this._timer = null;
      try {
        this.saveNow();
      } catch (err) {
        console.error('[store] gagal menyimpan database:', err.message);
      }
    }, 300);
  }

  saveNow() {
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
  }

  settings() {
    return this.data.settings;
  }

  updateSettings(patch) {
    Object.assign(this.data.settings, patch || {});
    this.save();
    return this.data.settings;
  }

  songs() {
    return Object.values(this.data.songs);
  }

  song(id) {
    return this.data.songs[id] || null;
  }

  upsertSong(song) {
    const existing = this.data.songs[song.id] || {};
    this.data.songs[song.id] = { ...existing, ...song };
    return this.data.songs[song.id];
  }

  removeSong(id) {
    const song = this.data.songs[id];
    delete this.data.songs[id];
    return song || null;
  }

  setFavorite(id, favorite) {
    const song = this.data.songs[id];
    if (!song) return null;
    song.favorite = Boolean(favorite);
    this.save();
    return song;
  }

  recordPlay(id) {
    const song = this.data.songs[id];
    if (!song) return null;
    song.playCount = (song.playCount || 0) + 1;
    song.lastPlayed = Date.now();
    this.data.settings.lastPlayedId = id;
    this.data.history = [
      { id, at: song.lastPlayed },
      ...this.data.history.filter((entry) => entry.id !== id),
    ].slice(0, 200);
    this.save();
    return song;
  }

  clearHistory() {
    this.data.history = [];
    this.save();
  }
}

module.exports = { Store, DEFAULT_SETTINGS };
