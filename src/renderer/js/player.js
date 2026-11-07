/**
 * Mesin pemutaran terpadu: video/audio lokal (elemen <video>) dan YouTube (IFrame API).
 * Nada, tempo, dan kanal audio dikelola AudioEngine untuk media lokal.
 */
import { AudioEngine } from './audio-engine.js';

const YT_API_SRC = 'https://www.youtube.com/iframe_api';
let ytApiPromise = null;

function loadYouTubeApi() {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('YouTube tidak merespons. Periksa koneksi internet.')), 15000);
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timer);
      resolve(window.YT);
    };
    const script = document.createElement('script');
    script.src = YT_API_SRC;
    script.async = true;
    script.onerror = () => {
      clearTimeout(timer);
      reject(new Error('Gagal memuat pemutar YouTube. Periksa koneksi internet.'));
    };
    document.head.appendChild(script);
  });

  return ytApiPromise;
}

export class KaraokePlayer {
  constructor({ video, ytHost, origin }) {
    this.video = video;
    this.ytHost = ytHost;
    this.origin = origin || '';
    this.song = null;
    this.mode = null;
    this.yt = null;
    this.volume = 0.85;
    this.muted = false;
    this.keyShift = 0;
    this.tempo = 1;
    this.channel = 'stereo';
    this.audio = new AudioEngine(video);
    this._listeners = new Map();
    this._thumbCaptured = false;
    this._ticker = null;

    this._bindLocal();
    this._ticker = setInterval(() => this._tick(), 250);
  }

  on(event, handler) {
    if (!this._listeners.has(event)) this._listeners.set(event, []);
    this._listeners.get(event).push(handler);
    return this;
  }

  emit(event, payload) {
    for (const handler of this._listeners.get(event) || []) {
      try {
        handler(payload);
      } catch (err) {
        console.error('[player]', err);
      }
    }
  }

  _bindLocal() {
    const v = this.video;
    v.addEventListener('ended', () => this.emit('ended'));
    v.addEventListener('play', () => this.emit('state', { playing: true }));
    v.addEventListener('pause', () => this.emit('state', { playing: false }));
    v.addEventListener('loadedmetadata', () => {
      this.applyTempo();
      this.emit('duration', Number.isFinite(v.duration) ? v.duration : 0);
    });
    v.addEventListener('error', () => {
      if (!this.song || this.song.kind !== 'local') return;
      const code = v.error ? v.error.code : 0;
      const messages = {
        1: 'Pemutaran dibatalkan.',
        2: 'Terjadi kesalahan jaringan saat memuat video.',
        3: 'Video tidak bisa didekode. Format atau codec mungkin tidak didukung.',
        4: 'Format video tidak didukung pemutar internal.',
      };
      this.emit('error', { code, message: messages[code] || 'Gagal memutar video ini.' });
    });
    v.addEventListener('dblclick', () => this.emit('request-fullscreen'));
  }

  get isLocal() {
    return this.mode === 'local';
  }

  get supportsPitch() {
    return this.mode === 'local' && this.audio.supportsPitch;
  }

  async load(song) {
    this.unload();
    this.song = song;
    this._thumbCaptured = false;
    this.emit('load', song);

    if (song.kind === 'youtube') {
      this.mode = 'youtube';
      this.video.hidden = true;
      this.video.pause();
      this.video.removeAttribute('src');
      this.ytHost.hidden = false;
      await this._loadYouTube(song);
      return;
    }

    this.mode = 'local';
    this.ytHost.hidden = true;
    this.video.hidden = false;

    const variant = song.forceConverted ? '&v=converted' : '';
    this.video.src = song.demoUrl || `${this.origin}/media?id=${song.id}${variant}`;
    this.video.load();

    this.audio.resetSourceInfo();
    this.audio.setVolume(this.volume);
    this.audio.setMuted(this.muted);
    this.audio.setChannel(this.channel);
    this.audio.setKey(this.keyShift);
    this.audio.setTempo(this.tempo);

    await this.audio.attach();
    await this.audio.resume();
    this.applyTempo();

    try {
      await this.video.play();
    } catch (err) {
      this.emit('state', { playing: false });
    }
  }

  async _loadYouTube(song) {
    try {
      const YT = await loadYouTubeApi();
      this.ytHost.innerHTML = '';
      const mount = document.createElement('div');
      this.ytHost.appendChild(mount);

      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Pemutar YouTube lambat merespons.')), 15000);
        this.yt = new YT.Player(mount, {
          videoId: song.videoId,
          playerVars: {
            autoplay: 1,
            controls: 0,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            iv_load_policy: 3,
            fs: 0,
            hl: 'id',
            origin: window.location.origin,
          },
          events: {
            onReady: (event) => {
              clearTimeout(timer);
              event.target.setVolume(Math.round(this.volume * 100));
              if (this.muted) event.target.mute();
              else event.target.unMute();
              if (event.target.setPlaybackRate) event.target.setPlaybackRate(this.tempo);
              event.target.playVideo();
              resolve();
            },
            onStateChange: (event) => {
              const status = event.data;
              if (status === 1) this.emit('state', { playing: true });
              if (status === 2) this.emit('state', { playing: false });
              if (status === 0) this.emit('ended');
            },
            onError: () => {
              clearTimeout(timer);
              this.emit('error', {
                code: 0,
                message: 'Video YouTube tidak bisa diputar (mungkin dibatasi atau dihapus).',
              });
              resolve();
            },
          },
        });
      });
    } catch (err) {
      this.emit('error', { code: 0, message: err.message });
    }
  }

  _tick() {
    if (!this.song) return;
    const current = this.currentTime();
    const duration = this.duration();
    this.emit('time', { current, duration, song: this.song });

    if (this.mode === 'local' && !this._thumbCaptured && current > 3 && !this.video.paused) {
      if (!this.video.videoWidth) {
        this._thumbCaptured = true;
        return;
      }
      const dataUrl = this.captureThumb();
      if (dataUrl) {
        this._thumbCaptured = true;
        this.emit('thumb', { id: this.song.id, dataUrl });
      }
    }
  }

  captureThumb() {
    const v = this.video;
    if (!v.videoWidth || !v.videoHeight) return null;
    try {
      const width = 384;
      const height = Math.round((width * v.videoHeight) / v.videoWidth);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(v, 0, 0, width, height);
      return canvas.toDataURL('image/jpeg', 0.72);
    } catch (err) {
      return null;
    }
  }

  play() {
    if (this.mode === 'local') {
      this.audio.resume();
      this.video.play().catch(() => {});
    } else if (this.yt && this.yt.playVideo) {
      this.yt.playVideo();
    }
  }

  pause() {
    if (this.mode === 'local') {
      this.video.pause();
    } else if (this.yt && this.yt.pauseVideo) {
      this.yt.pauseVideo();
    }
  }

  toggle() {
    if (this.isPlaying()) this.pause();
    else this.play();
  }

  isPlaying() {
    if (this.mode === 'local') return !this.video.paused && !this.video.ended;
    if (this.yt && this.yt.getPlayerState) return this.yt.getPlayerState() === 1;
    return false;
  }

  currentTime() {
    if (this.mode === 'local') return this.video.currentTime || 0;
    if (this.yt && this.yt.getCurrentTime) return this.yt.getCurrentTime() || 0;
    return 0;
  }

  duration() {
    if (this.mode === 'local') {
      if (Number.isFinite(this.video.duration) && this.video.duration > 0) return this.video.duration;
      return this.song?.duration || 0;
    }
    if (this.yt && this.yt.getDuration) {
      const value = this.yt.getDuration();
      if (Number.isFinite(value) && value > 0) return value;
    }
    return this.song?.duration || 0;
  }

  seek(seconds) {
    const target = Math.max(0, Number(seconds) || 0);
    if (this.mode === 'local') {
      if (Number.isFinite(this.video.duration)) this.video.currentTime = Math.min(target, this.video.duration - 0.2);
    } else if (this.yt && this.yt.seekTo) {
      this.yt.seekTo(target, true);
    }
  }

  seekBy(delta) {
    this.seek(this.currentTime() + delta);
  }

  setVolume(value) {
    this.volume = Math.max(0, Math.min(1, Number(value) || 0));
    this.applyVolume();
  }

  applyVolume() {
    if (this.mode === 'youtube') {
      if (this.yt && this.yt.setVolume) this.yt.setVolume(Math.round(this.volume * 100));
      return;
    }
    this.audio.setVolume(this.volume);
    this.audio.setMuted(this.muted);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.mode === 'youtube') {
      if (!this.yt) return;
      if (this.muted) this.yt.mute?.();
      else this.yt.unMute?.();
      return;
    }
    this.audio.setMuted(this.muted);
  }

  /** Geser nada tanpa mengubah tempo (AudioWorklet); YouTube tidak mendukung. */
  setKey(semitones) {
    this.keyShift = Math.max(-6, Math.min(6, Math.round(Number(semitones) || 0)));
    if (this.mode !== 'youtube') this.audio.setKey(this.keyShift);
    this.emit('key', this.keyShift);
    return this.keyShift;
  }

  /** Ubah tempo dengan pitch tetap terjaga. */
  setTempo(value) {
    const tempo = Math.max(0.5, Math.min(1.5, Number(value) || 1));
    this.tempo = Math.round(tempo * 100) / 100;
    if (this.mode === 'youtube') {
      if (this.yt && this.yt.setPlaybackRate) this.yt.setPlaybackRate(this.tempo);
    } else {
      this.audio.setTempo(this.tempo);
    }
    this.emit('tempo', this.tempo);
    return this.tempo;
  }

  /** Ringkasan kanal sumber lagu lokal (mono / dual-mono / stereo). */
  getAudioSourceInfo() {
    return this.audio.getSourceInfo();
  }

  /** Pilih kanal audio: stereo, kiri, kanan, atau vocal remover (L-R). */
  setChannel(mode) {
    this.channel = ['stereo', 'left', 'right', 'cancel'].includes(mode) ? mode : 'stereo';
    if (this.mode !== 'youtube') this.audio.setChannel(this.channel);
    this.emit('channel', this.channel);
    return this.channel;
  }

  applyTempo() {
    if (this.mode === 'local') {
      this.audio.setTempo(this.tempo);
      this.audio.setKey(this.keyShift);
    }
  }

  listAudioTracks() {
    if (this.mode !== 'local') return [];
    const tracks = this.video.audioTracks;
    if (!tracks || !tracks.length) return [];
    return Array.from(tracks).map((track, index) => ({
      index,
      label: track.label || track.language || `Audio ${index + 1}`,
      enabled: track.enabled,
    }));
  }

  setAudioTrack(index) {
    const tracks = this.video.audioTracks;
    if (!tracks) return;
    Array.from(tracks).forEach((track, i) => {
      track.enabled = i === Number(index);
    });
  }

  unload() {
    this._destroyYouTube();
    try {
      this.video.pause();
    } catch (err) {
      // abaikan
    }
    this.video.removeAttribute('src');
    try {
      this.video.load();
    } catch (err) {
      // abaikan
    }
    this.song = null;
    this.mode = null;
  }

  _destroyYouTube() {
    if (this.yt) {
      try {
        this.yt.destroy();
      } catch (err) {
        // abaikan
      }
      this.yt = null;
    }
    this.ytHost.innerHTML = '';
  }

  destroy() {
    if (this._ticker) clearInterval(this._ticker);
    this.unload();
    this.audio.dispose();
    this._listeners.clear();
  }
}
