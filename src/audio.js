// Procedural Web Audio sound effects. No external files.

export class AudioManager {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
    this._lastPlay = {};
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.master) this.master.gain.value = on ? 0.5 : 0;
  }

  // Must be called from a user gesture at least once.
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? 0.5 : 0;
      this.master.connect(this.ctx.destination);
    } catch (e) {
      this.ctx = null;
    }
  }

  _throttle(key, ms) {
    const now = performance.now();
    if (this._lastPlay[key] && now - this._lastPlay[key] < ms) return true;
    this._lastPlay[key] = now;
    return false;
  }

  _tone(freq, dur, { type = 'sine', vol = 0.25, slide = 0, delay = 0 } = {}) {
    if (!this.ctx || !this.enabled) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  _noise(dur, { vol = 0.2, freq = 800, q = 1, delay = 0, slide = 0 } = {}) {
    if (!this.ctx || !this.enabled) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, t0);
    if (slide) filter.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t0 + dur);
    filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  click()    { this._tone(660, 0.06, { type: 'square', vol: 0.08 }); }
  beep()     { this._tone(880, 0.1, { type: 'sine', vol: 0.15 }); }
  alert()    { if (this._throttle('alert', 600)) return; this._tone(740, 0.12, { type: 'triangle', vol: 0.2 }); this._tone(620, 0.12, { type: 'triangle', vol: 0.2, delay: 0.14 }); }
  complete() { if (this._throttle('complete', 200)) return; this._tone(523, 0.09, { vol: 0.16 }); this._tone(659, 0.09, { vol: 0.16, delay: 0.09 }); this._tone(784, 0.14, { vol: 0.16, delay: 0.18 }); }
  cash()     { if (this._throttle('cash', 200)) return; this._tone(987, 0.08, { type: 'triangle', vol: 0.18 }); this._tone(1318, 0.16, { type: 'triangle', vol: 0.18, delay: 0.08 }); }
  engine()   { if (this._throttle('engine', 1500)) return; this._noise(1.6, { vol: 0.22, freq: 300, q: 0.7, slide: 900 }); }
  vehicle()  { if (this._throttle('vehicle', 800)) return; this._noise(0.4, { vol: 0.08, freq: 200, q: 1.5, slide: 120 }); }
  emergency() { if (this._throttle('emergency', 1200)) return; for (let i = 0; i < 3; i++) { this._tone(950, 0.16, { type: 'sawtooth', vol: 0.14, delay: i * 0.34 }); this._tone(700, 0.16, { type: 'sawtooth', vol: 0.14, delay: i * 0.34 + 0.17 }); } }
  victory()  { [523, 659, 784, 1046, 784, 1046].forEach((f, i) => this._tone(f, 0.22, { vol: 0.2, delay: i * 0.16 })); }
  defeat()   { [392, 370, 349, 330].forEach((f, i) => this._tone(f, 0.4, { type: 'triangle', vol: 0.2, delay: i * 0.3 })); }
}
