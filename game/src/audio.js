// LUMEN DEEP — original WebAudio cues. Three voices only: a pearl pickup,
// a glow-block build, and the end sting (won or lost). No samples, no network.

export class Sound {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
  }

  ensure() {
    if (this.ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    this.ctx = new AC();
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 18;
    comp.ratio.value = 3;
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(comp);
    comp.connect(this.ctx.destination);
    return true;
  }

  resume() {
    if (!this.ensure()) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  // Every cue is scheduled against a live context: a closed or interrupted
  // AudioContext used to throw out of a click handler.
  ready() {
    if (!this.enabled || !this.ensure()) return false;
    if (this.ctx.state === 'closed') return false;
    this.resume();
    return true;
  }

  tone(freq, start, dur, type = 'sine', gain = 0.18, glide = 0, filterFreq = 0) {
    const c = this.ctx;
    const t0 = c.currentTime + start;
    const osc = c.createOscillator();
    const env = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (glide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq * glide), t0 + dur);
    let node = osc;
    if (filterFreq) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filterFreq;
      osc.connect(f);
      node = f;
    }
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    node.connect(env);
    env.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  noise(start, dur, gain = 0.08, cutoff = 900) {
    const c = this.ctx;
    const t0 = c.currentTime + start;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    // Taper both ends of the noise so it breathes instead of clicking.
    for (let i = 0; i < len; i++) {
      const t = i / len;
      d[i] = (Math.random() * 2 - 1) * Math.min(1, t * 8) * (1 - t) * (1 - t);
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + Math.min(0.012, dur * 0.4));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  pickup() {
    if (!this.ready()) return;
    this.tone(660, 0, 0.24, 'sine', 0.2, 1.5);
    this.tone(990, 0.06, 0.32, 'sine', 0.14, 1.34);
    this.tone(1320, 0.12, 0.42, 'triangle', 0.08, 1.18);
    this.tone(330, 0, 0.3, 'sine', 0.08, 1.1);
  }

  build() {
    if (!this.ready()) return;
    const jitter = 0.96 + Math.random() * 0.08;
    this.tone(196 * jitter, 0, 0.14, 'triangle', 0.16, 1.25);
    this.tone(392 * jitter, 0.015, 0.2, 'sine', 0.12, 1.12);
    this.noise(0, 0.09, 0.035, 620);
  }

  end(won) {
    if (!this.ready()) return;
    if (won) {
      const notes = [392, 494, 587, 784, 988];
      notes.forEach((n, i) => this.tone(n, i * 0.11, 0.55, 'sine', 0.12, 1.01));
      this.tone(196, 0, 0.9, 'triangle', 0.07, 1);
      this.tone(1568, 0.44, 0.9, 'sine', 0.05, 1);
    } else {
      this.tone(220, 0, 0.7, 'sine', 0.16, 0.62);
      this.tone(164, 0.14, 0.9, 'sine', 0.14, 0.58);
      this.tone(110, 0.3, 1.25, 'triangle', 0.12, 0.66);
      this.noise(0.05, 0.6, 0.03, 300);
    }
  }
}
