function base64(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

export function pcm(samples, rate) {
  const count = Math.floor(samples.length * 16000 / rate);
  const bytes = new Uint8Array(count * 2);
  const view = new DataView(bytes.buffer);
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const start = Math.floor(i * rate / 16000);
    const end = Math.max(start + 1, Math.floor((i + 1) * rate / 16000));
    let sample = 0;
    for (let j = start; j < end && j < samples.length; j++) sample += samples[j];
    sample /= end - start;
    sum += sample * sample;
    view.setInt16(i * 2, Math.max(-32768, Math.min(32767, sample * 32768)), true);
  }
  return { data: base64(bytes), level: Math.min(1, Math.sqrt(sum / Math.max(1, count)) * 8) };
}

export class Playback {
  constructor(context, onChange) {
    this.context = context;
    this.onChange = onChange;
    this.sources = new Set();
    this.next = 0;
    this.meter = context.createAnalyser();
    this.meter.fftSize = 256;
    this.samples = new Uint8Array(this.meter.fftSize);
    this.meter.connect(context.destination);
  }

  get level() {
    if (!this.sources.size) return 0;
    this.meter.getByteTimeDomainData(this.samples);
    let sum = 0;
    for (const value of this.samples) sum += ((value - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(sum / this.samples.length) * 5);
  }

  play(data, mime) {
    const raw = atob(data);
    const count = Math.floor(raw.length / 2);
    const rate = Number(/rate=(\d+)/.exec(mime)?.[1] || 24000);
    if (!count || rate < 8000 || rate > 48000) return;
    const buffer = this.context.createBuffer(1, count, rate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < count; i++) {
      const value = raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8);
      samples[i] = (value >= 32768 ? value - 65536 : value) / 32768;
    }
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.meter);
    this.sources.add(source);
    source.onended = () => {
      source.disconnect();
      this.sources.delete(source);
      this.onChange();
    };
    this.next = Math.max(this.context.currentTime + 0.025, this.next);
    source.start(this.next);
    this.next += buffer.duration;
    this.onChange();
  }

  clear() {
    for (const source of this.sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    this.sources.clear();
    this.next = 0;
    this.onChange();
  }
}

// Keep a short lead-in and tail around speech; let Gemini's automatic VAD segment turns.
export class SilenceGate {
  constructor(send, { threshold = 0.025, leadMs = 160, tailMs = 1000 } = {}) {
    Object.assign(this, { send, threshold, leadMs, tailMs });
    this.reset();
  }

  reset() {
    this.pending = [];
    this.pendingMs = 0;
    this.quietMs = 0;
    this.active = false;
  }

  push(frame, durationMs) {
    const speaking = frame.level >= this.threshold;
    if (speaking) {
      this.quietMs = 0;
      if (!this.active) {
        for (const previous of this.pending) this.send(previous.data);
        this.pending = [];
        this.pendingMs = 0;
        this.active = true;
      }
      this.send(frame.data);
    } else if (this.active) {
      this.quietMs += durationMs;
      this.send(frame.data);
      if (this.quietMs >= this.tailMs) {
        this.send(null);
        this.active = false;
      }
    } else {
      this.pending.push({ data: frame.data, durationMs });
      this.pendingMs += durationMs;
      while (this.pendingMs > this.leadMs && this.pending.length > 1) {
        this.pendingMs -= this.pending.shift().durationMs;
      }
    }
  }
}
