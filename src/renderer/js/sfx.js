/**
 * Efek suara karaoke yang disintesis langsung di browser (tanpa file aset).
 */
let context = null;

function ensureContext() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!context) context = new AudioCtx();
  if (context.state === 'suspended') context.resume().catch(() => {});
  return context;
}

function makeNoise(ctx, seconds) {
  const frames = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frames; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function envelope(gain, peak, attack, hold, release, start) {
  const param = gain.gain;
  param.setValueAtTime(0.0001, start);
  param.linearRampToValueAtTime(peak, start + attack);
  param.setValueAtTime(peak, start + attack + hold);
  param.exponentialRampToValueAtTime(0.0001, start + attack + hold + release);
}

function buildApplause(ctx, volume) {
  const duration = 2.8;
  const buffer = makeNoise(ctx, duration);
  const data = buffer.getChannelData(0);
  const claps = 90;
  for (let i = 0; i < claps; i += 1) {
    const start = Math.floor(Math.random() * (duration - 0.2) * ctx.sampleRate);
    const length = Math.floor(ctx.sampleRate * (0.012 + Math.random() * 0.05));
    const amp = 0.18 + Math.random() * 0.5;
    for (let j = 0; j < length; j += 1) {
      const decay = Math.exp(-(j / length) * 7);
      data[start + j] += (Math.random() * 2 - 1) * amp * decay;
    }
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 1900;
  filter.Q.value = 0.6;
  const gain = ctx.createGain();
  gain.gain.value = volume;
  source.connect(filter).connect(gain).connect(ctx.destination);
  source.start();
  source.stop(ctx.currentTime + duration);
  return duration;
}

function buildCheer(ctx, volume) {
  const duration = 2.6;
  const source = ctx.createBufferSource();
  source.buffer = makeNoise(ctx, duration);

  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.setValueAtTime(600, ctx.currentTime);
  band.frequency.linearRampToValueAtTime(1500, ctx.currentTime + 0.7);
  band.frequency.linearRampToValueAtTime(900, ctx.currentTime + duration);
  band.Q.value = 1.4;

  const gain = ctx.createGain();
  envelope(gain, volume * 0.5, 0.25, 1.1, 1.1, ctx.currentTime);

  const tremolo = ctx.createOscillator();
  const tremoloGain = ctx.createGain();
  tremolo.frequency.value = 7;
  tremoloGain.gain.value = volume * 0.18;
  tremolo.connect(tremoloGain).connect(gain.gain);
  tremolo.start();
  tremolo.stop(ctx.currentTime + duration);

  source.connect(band).connect(gain).connect(ctx.destination);
  source.start();
  source.stop(ctx.currentTime + duration);
  return duration;
}

function buildLaugh(ctx, volume) {
  const now = ctx.currentTime;
  for (let i = 0; i < 6; i += 1) {
    const start = now + i * 0.19;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(210 + Math.random() * 40, start);
    osc.frequency.exponentialRampToValueAtTime(150, start + 0.14);

    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 850;
    band.Q.value = 2.2;

    const gain = ctx.createGain();
    envelope(gain, volume * 0.22, 0.012, 0.05, 0.1, start);

    osc.connect(band).connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.2);
  }
  return 1.4;
}

export function playSoundEffect(name, volume = 0.8) {
  const ctx = ensureContext();
  const level = Math.max(0, Math.min(1, Number(volume) || 0)) * 0.9;
  if (level <= 0) return 0;
  if (name === 'cheer') return buildCheer(ctx, level);
  if (name === 'laugh') return buildLaugh(ctx, level);
  return buildApplause(ctx, level);
}

export const SFX_LABELS = {
  applause: 'Tepuk tangan',
  cheer: 'Sorakan',
  laugh: 'Tertawa',
};
