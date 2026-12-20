// Procedural WebAudio: engine hum, wind rush, stall warning and delivery chimes.
// No audio files; everything is oscillators and filtered noise, started on the
// first user gesture so browsers never block it.
export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.windGain = null;
    this.lastBeep = 0;
  }

  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    // Engine: two detuned saws through a lowpass, pitch follows RPM.
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    const sub = ctx.createOscillator();
    sub.type = 'square';
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(filter);
    sub.connect(filter);
    filter.connect(this.engineGain);
    this.engineGain.connect(ctx.destination);
    this.engineOsc.start();
    sub.start();
    this.subOsc = sub;
    // Wind: looping noise buffer through a bandpass, gain follows airspeed.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.72 + white * 0.28; // pinkish
      data[i] = last * 1.6;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 640;
    band.Q.value = 0.55;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    noise.connect(band);
    band.connect(this.windGain);
    this.windGain.connect(ctx.destination);
    noise.start();
  }

  update(state) {
    if (!this.ctx) return;
    const p = state.plane;
    const t = this.ctx.currentTime;
    const master = this.muted ? 0 : 1;
    const rpmHz = 42 + p.rpm * 118;
    this.engineOsc.frequency.setTargetAtTime(rpmHz, t, 0.08);
    this.subOsc.frequency.setTargetAtTime(rpmHz * 0.5 + 2, t, 0.08);
    this.engineGain.gain.setTargetAtTime(master * (0.015 + p.rpm * 0.075), t, 0.1);
    const windLevel = Math.min(0.11, Math.max(0, (p.speed - 18) / 620));
    this.windGain.gain.setTargetAtTime(master * windLevel, t, 0.15);
    if (state.stall && !this.muted && t - this.lastBeep > 0.42) {
      this.lastBeep = t;
      this.tone(880, 0.11, 0.05, 'square');
    }
  }

  tone(freq, dur, vol, type = 'sine', when = 0) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = ctx.currentTime + when;
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, start);
    gain.gain.exponentialRampToValueAtTime(0.0008, start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  chime() { // mail delivered
    this.tone(784, 0.22, 0.07);
    this.tone(988, 0.26, 0.07, 'sine', 0.13);
    this.tone(1175, 0.4, 0.06, 'sine', 0.26);
  }

  thump() { // touchdown
    this.tone(74, 0.28, 0.16, 'sine');
    this.tone(52, 0.34, 0.12, 'triangle', 0.03);
  }

  click() {
    this.tone(1320, 0.05, 0.03, 'triangle');
  }
}
