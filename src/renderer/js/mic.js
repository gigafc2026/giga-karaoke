/**
 * Monitor mikrofon: input mic dicampur ke output speaker untuk latihan karaoke.
 * Menyediakan level RMS untuk sistem skor.
 */
export class MicMonitor {
  constructor() {
    this.stream = null;
    this.context = null;
    this.gainNode = null;
    this.analyser = null;
    this.samples = null;
    this.enabled = false;
  }

  supported() {
    return Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }

  async enable(volume = 0.6, deviceId = '') {
    if (!this.supported()) throw new Error('Mikrofon tidak tersedia di perangkat ini');
    if (this.enabled) {
      this.setVolume(volume);
      return;
    }

    const audio = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    };
    if (deviceId) audio.deviceId = { exact: deviceId };

    this.stream = await navigator.mediaDevices.getUserMedia({ audio, video: false });
    this.context = new AudioContext();
    if (this.context.state === 'suspended') await this.context.resume();

    const source = this.context.createMediaStreamSource(this.stream);
    this.gainNode = this.context.createGain();
    this.gainNode.gain.value = Math.max(0, Math.min(1, volume));

    this.analyser = this.context.createAnalyser();
    this.analyser.fftSize = 1024;
    this.samples = new Uint8Array(this.analyser.fftSize);

    source.connect(this.gainNode).connect(this.context.destination);
    source.connect(this.analyser);
    this.enabled = true;
  }

  setVolume(value) {
    if (this.gainNode) {
      this.gainNode.gain.value = Math.max(0, Math.min(1, Number(value) || 0));
    }
  }

  /** Level RMS 0..1 dari mikrofon. */
  getLevel() {
    if (!this.analyser || !this.samples) return 0;
    this.analyser.getByteTimeDomainData(this.samples);
    let sum = 0;
    for (let i = 0; i < this.samples.length; i += 1) {
      const value = (this.samples[i] - 128) / 128;
      sum += value * value;
    }
    return Math.sqrt(sum / this.samples.length);
  }

  async devices() {
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      return list.filter((device) => device.kind === 'audioinput');
    } catch (err) {
      return [];
    }
  }

  disable() {
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    if (this.context) {
      this.context.close().catch(() => {});
      this.context = null;
    }
    this.gainNode = null;
    this.analyser = null;
    this.samples = null;
    this.enabled = false;
  }
}
