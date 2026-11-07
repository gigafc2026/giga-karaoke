/**
 * Graf audio untuk video lokal:
 *  - nada (pitch) digeser lewat AudioWorklet tanpa mengubah tempo
 *  - tempo diatur lewat playbackRate dengan pitch correction bawaan Chromium
 *  - kanal audio bisa dipilih (stereo / kiri / kanan / vocal remover L-R)
 * Jika AudioWorklet tidak tersedia, kontrol nada jatuh ke mode playbackRate.
 */
export class AudioEngine {
  constructor(video) {
    this.video = video;
    this.ctx = null;
    this.mode = 'idle';
    this.volume = 0.85;
    this.muted = false;
    this.keyShift = 0;
    this.tempo = 1;
    this.channel = 'stereo';
    this.mono = null;
    this.identical = null;
    this.levels = null;
    this._probeTimer = null;
    this._attachPromise = null;
  }

  get supportsPitch() {
    return this.mode === 'worklet';
  }

  get active() {
    return this.mode === 'worklet' || this.mode === 'fallback';
  }

  async attach() {
    if (this._attachPromise) return this._attachPromise;
    this._attachPromise = this._attach();
    return this._attachPromise;
  }

  async _attach() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      this.source = ctx.createMediaElementSource(this.video);
      this.splitter = ctx.createChannelSplitter(2);
      this.gainL = ctx.createGain();
      this.gainR = ctx.createGain();
      this.merger = ctx.createChannelMerger(2);
      this.master = ctx.createGain();

      this.source.connect(this.splitter);
      this.splitter.connect(this.gainL, 0);
      this.splitter.connect(this.gainR, 1);
      this.merger.connect(this.master);
      this.master.connect(ctx.destination);

      // Deteksi file mono: kanal kanan kosong sehingga mode "kanan" perlu fallback.
      this.analyserL = ctx.createAnalyser();
      this.analyserR = ctx.createAnalyser();
      this.analyserL.fftSize = 512;
      this.analyserR.fftSize = 512;
      // Selisih L-R dipakai untuk mengenali file yang kanal kirinya sama persis dengan kanan.
      this.analyserDiff = ctx.createAnalyser();
      this.analyserDiff.fftSize = 512;
      const invertR = ctx.createGain();
      invertR.gain.value = -1;
      const probeSink = ctx.createGain();
      probeSink.gain.value = 0;
      this.splitter.connect(this.analyserL, 0);
      this.splitter.connect(this.analyserR, 1);
      this.splitter.connect(this.analyserDiff, 0);
      this.splitter.connect(invertR, 1);
      invertR.connect(this.analyserDiff);
      this.analyserL.connect(probeSink);
      this.analyserR.connect(probeSink);
      this.analyserDiff.connect(probeSink);
      probeSink.connect(ctx.destination);

      try {
        await ctx.audioWorklet.addModule('./js/pitch-worklet.js');
        this.shifter = new AudioWorkletNode(ctx, 'giga-pitch-shifter', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          channelCount: 2,
          channelCountMode: 'explicit',
          channelInterpretation: 'speakers',
        });
        this.merger.disconnect();
        this.merger.connect(this.shifter);
        this.shifter.connect(this.master);
        this.mode = 'worklet';
      } catch (err) {
        console.warn('[audio] pitch shifter tidak tersedia:', err && err.message);
        this.mode = 'fallback';
      }

      this.video.volume = 1;
      this.video.muted = false;

      this.applyVolume();
      this.applyChannel();
      this.applyPitch();
      this.applyTempo();
      this.startChannelProbe();

      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return this.mode;
    } catch (err) {
      console.warn('[audio] gagal membuat graf audio:', err && err.message);
      this.mode = 'fallback';
      this.applyVolume();
      this.applyTempo();
      return 'fallback';
    }
  }

  async resume() {
    if (!this.ctx || this.ctx.state !== 'suspended') return;
    try {
      await this.ctx.resume();
    } catch (err) {
      // abaikan
    }
  }

  setVolume(value) {
    this.volume = Math.max(0, Math.min(1, Number(value) || 0));
    this.applyVolume();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this.applyVolume();
  }

  setKey(semitones) {
    this.keyShift = Math.max(-6, Math.min(6, Math.round(Number(semitones) || 0)));
    this.applyPitch();
    this.applyTempo();
  }

  setTempo(value) {
    this.tempo = Math.max(0.5, Math.min(1.5, Number(value) || 1));
    this.applyTempo();
  }

  setChannel(mode) {
    this.channel = ['stereo', 'left', 'right', 'cancel'].includes(mode) ? mode : 'stereo';
    this.applyChannel();
  }

  applyVolume() {
    const level = this.muted ? 0 : this.volume;
    if (this.master) this.master.gain.value = level;
    if (this.active) {
      this.video.volume = 1;
      this.video.muted = false;
    } else {
      this.video.volume = this.volume;
      this.video.muted = this.muted;
    }
  }

  applyPitch() {
    if (this.mode === 'worklet' && this.shifter) {
      const ratio = Math.pow(2, this.keyShift / 12);
      this.shifter.parameters.get('pitch').setValueAtTime(ratio, this.ctx.currentTime);
    }
  }

  applyTempo() {
    // Chromium mengoreksi pitch saat playbackRate berubah, jadi tempo dan nada independen.
    if (this.mode === 'fallback') {
      if ('preservesPitch' in this.video) this.video.preservesPitch = false;
      if ('webkitPreservesPitch' in this.video) this.video.webkitPreservesPitch = false;
      this.video.playbackRate = Math.max(0.25, Math.min(4, this.tempo * Math.pow(2, this.keyShift / 12)));
      return;
    }
    if ('preservesPitch' in this.video) this.video.preservesPitch = true;
    if ('webkitPreservesPitch' in this.video) this.video.webkitPreservesPitch = true;
    this.video.playbackRate = Math.max(0.25, Math.min(4, this.tempo));
  }

  applyChannel() {
    if (!this.splitter) return;
    const mode = this.channel;
    try {
      this.gainL.disconnect();
    } catch (err) {
      // abaikan
    }
    try {
      this.gainR.disconnect();
    } catch (err) {
      // abaikan
    }

    this.gainL.gain.value = 1;
    this.gainR.gain.value = mode === 'cancel' ? -1 : 1;

    const to = (node, index) => node.connect(this.merger, 0, index);

    if (this.mono && mode !== 'cancel') {
      // File mono tidak punya kanal kanan; mainkan di kedua sisi agar tidak senyap.
      to(this.gainL, 0);
      to(this.gainL, 1);
    } else if (mode === 'left') {
      to(this.gainL, 0);
      to(this.gainL, 1);
    } else if (mode === 'right') {
      to(this.gainR, 0);
      to(this.gainR, 1);
    } else if (mode === 'cancel') {
      to(this.gainL, 0);
      to(this.gainR, 0);
      to(this.gainL, 1);
      to(this.gainR, 1);
    } else {
      to(this.gainL, 0);
      to(this.gainR, 1);
    }
  }

  /**
   * Cek berkala isi kanal sumber: mono (kanan senyap) atau dual-mono (kiri = kanan).
   * Informasi ini dipakai untuk fallback mono dan untuk memberi tahu pengguna.
   */
  startChannelProbe() {
    if (this._probeTimer || !this.analyserL || !this.analyserR || !this.analyserDiff) return;
    const bufferL = new Float32Array(this.analyserL.fftSize);
    const bufferR = new Float32Array(this.analyserR.fftSize);
    const bufferD = new Float32Array(this.analyserDiff.fftSize);
    const rms = (buffer) => {
      let sum = 0;
      for (let i = 0; i < buffer.length; i += 1) sum += buffer[i] * buffer[i];
      return Math.sqrt(sum / buffer.length);
    };

    this._probeTimer = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || this.video.paused) return;
      this.analyserL.getFloatTimeDomainData(bufferL);
      this.analyserR.getFloatTimeDomainData(bufferR);
      this.analyserDiff.getFloatTimeDomainData(bufferD);
      const left = rms(bufferL);
      const right = rms(bufferR);
      const diff = rms(bufferD);
      const peak = Math.max(left, right);
      // Saat hening (intro, jeda) belum bisa disimpulkan apa pun.
      if (peak < 0.01) return;

      const quietRight = left > 0.002 && right < Math.max(0.0005, left * 0.01);
      // Butuh dua pengukuran berturut-turut agar intro satu sisi tidak dianggap file mono.
      this._quietTicks = quietRight ? (this._quietTicks || 0) + 1 : 0;
      const mono = this._quietTicks >= 2;
      const identical = diff < Math.max(0.0008, peak * 0.01);
      this.levels = { left, right, diff };
      if (mono !== this.mono) {
        this.mono = mono;
        this.applyChannel();
      }
      this.identical = identical;
    }, 500);
  }

  /** Ringkasan isi kanal sumber untuk ditampilkan ke pengguna. */
  getSourceInfo() {
    const known = this.mono !== null || this.identical !== null;
    return {
      known,
      mono: this.mono === true,
      identical: this.identical === true,
      levels: this.levels,
    };
  }

  /** Reset hasil deteksi saat lagu berganti. */
  resetSourceInfo() {
    this.mono = null;
    this.identical = null;
    this.levels = null;
    this._quietTicks = 0;
  }

  dispose() {
    if (this._probeTimer) {
      clearInterval(this._probeTimer);
      this._probeTimer = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.mode = 'idle';
  }
}
