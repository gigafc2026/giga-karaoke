/**
 * Geser nada (pitch shift) real-time berbasis grain, tanpa mengubah tempo.
 * Dipakai lewat Web Audio AudioWorklet oleh AudioEngine.
 */
class GigaPitchShifter extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'pitch', defaultValue: 1, minValue: 0.25, maxValue: 4, automationRate: 'k-rate' }];
  }

  constructor(options) {
    super();
    this.size = 16384;
    this.grain = (options && options.processorOptions && options.processorOptions.grainSize) || 2048;
    this.lines = [new Float32Array(this.size), new Float32Array(this.size)];
    this.writeIndex = 0;
    this.phase = 0;
  }

  sampleAt(line, position) {
    const size = this.size;
    let pos = position;
    while (pos < 0) pos += size;
    while (pos >= size) pos -= size;
    const i0 = Math.floor(pos);
    const i1 = i0 + 1 >= size ? 0 : i0 + 1;
    const frac = pos - i0;
    return line[i0] * (1 - frac) + line[i1] * frac;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !input.length || !input[0]) return true;

    const frames = output[0].length;
    const channels = Math.min(input.length, this.lines.length);
    const ratio = parameters.pitch[0] || 1;
    const bypass = Math.abs(ratio - 1) < 0.0005;
    const grain = this.grain;
    const step = (1 - ratio) / grain;

    for (let i = 0; i < frames; i += 1) {
      const write = this.writeIndex;

      for (let c = 0; c < channels; c += 1) {
        this.lines[c][write] = input[c][i];
      }

      if (bypass) {
        for (let c = 0; c < output.length; c += 1) {
          output[c][i] = input[Math.min(c, channels - 1)][i];
        }
      } else {
        let phaseA = this.phase;
        let phaseB = phaseA + 0.5;
        if (phaseB >= 1) phaseB -= 1;

        const readA = write - phaseA * grain;
        const readB = write - phaseB * grain;
        const gainA = Math.sin(Math.PI * phaseA);
        const gainB = Math.sin(Math.PI * phaseB);

        for (let c = 0; c < channels; c += 1) {
          const line = this.lines[c];
          const a = this.sampleAt(line, readA);
          const b = this.sampleAt(line, readB);
          output[c][i] = (a * gainA + b * gainB) * 0.92;
        }
        for (let c = channels; c < output.length; c += 1) {
          output[c][i] = output[0][i];
        }

        this.phase += step;
        if (this.phase >= 1) this.phase -= 1;
        else if (this.phase < 0) this.phase += 1;
      }

      this.writeIndex = write + 1 >= this.size ? 0 : write + 1;
    }

    return true;
  }
}

registerProcessor('giga-pitch-shifter', GigaPitchShifter);
