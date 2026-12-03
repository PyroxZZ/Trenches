// All sounds are synthesized with WebAudio, so there are no audio files to load.
// iOS only allows audio after a user gesture: unlock() is called on the first touch.
import { vrand as rand } from './util.js';

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('tw-muted') === '1';
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const s = this.ctx.createBufferSource();
    s.buffer = this.ctx.createBuffer(1, 1, 22050);
    s.connect(this.ctx.destination);
    s.start(0);
  }

  setMuted(m) {
    this.muted = m;
    localStorage.setItem('tw-muted', m ? '1' : '0');
    if (this.master) this.master.gain.value = m ? 0 : 0.8;
  }

  ok() { return this.ctx && !this.muted && this.ctx.state === 'running'; }

  out(pan) {
    if (this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = pan;
      p.connect(this.master);
      return p;
    }
    return this.master;
  }

  whistle(dur, vol, pan) {
    if (!this.ok()) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(rand(1500, 1900), t);
    o.frequency.exponentialRampToValueAtTime(rand(330, 480), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05 * vol + 0.001, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.out(pan));
    o.start(t); o.stop(t + dur + 0.05);
  }

  boom(vol, pan) {
    if (!this.ok()) return;
    const c = this.ctx, t = c.currentTime;
    const n = c.createBufferSource();
    n.buffer = this.noise;
    n.playbackRate.value = rand(0.6, 0.9);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1600 * (0.5 + vol * 0.5), t);
    lp.frequency.exponentialRampToValueAtTime(110, t + 1.3);
    const g = c.createGain();
    g.gain.setValueAtTime(0.9 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.7);
    n.connect(lp); lp.connect(g); g.connect(this.out(pan));
    n.start(t, rand(0, 1)); n.stop(t + 1.8);
    const o = c.createOscillator();
    o.frequency.setValueAtTime(85, t);
    o.frequency.exponentialRampToValueAtTime(28, t + 0.6);
    const g2 = c.createGain();
    g2.gain.setValueAtTime(0.9 * vol, t);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.75);
    o.connect(g2); g2.connect(this.out(pan));
    o.start(t); o.stop(t + 0.8);
  }

  // Sharp crack of a rifle (or one round of an MG burst).
  crack(vol, pan, mg) {
    if (!this.ok()) return;
    const c = this.ctx, t = c.currentTime;
    const n = c.createBufferSource();
    n.buffer = this.noise;
    const hp = c.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = mg ? rand(900, 1300) : rand(1300, 1900);
    hp.Q.value = 0.7;
    const g = c.createGain();
    g.gain.setValueAtTime(0.35 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (mg ? 0.09 : 0.18));
    n.connect(hp); hp.connect(g); g.connect(this.out(pan));
    n.start(t, rand(0, 1.5)); n.stop(t + 0.2);
  }

  // Hollow thunk of a mortar being fired.
  thunk(vol, pan) {
    if (!this.ok()) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(55, t + 0.25);
    const g = c.createGain();
    g.gain.setValueAtTime(0.5 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g); g.connect(this.out(pan));
    o.start(t); o.stop(t + 0.32);
  }

  // An officer's trench whistle: two shrill trilling blasts.
  blow(vol, pan) {
    if (!this.ok()) return;
    const c = this.ctx, t0 = c.currentTime;
    for (const [st, len] of [[0, 0.32], [0.42, 0.75]]) {
      const t = t0 + st;
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(2900, t);
      const lfo = c.createOscillator(), lg = c.createGain();
      lfo.frequency.value = 38; lg.gain.value = 140;
      lfo.connect(lg); lg.connect(o.frequency);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09 * vol + 0.001, t + 0.03);
      g.gain.setValueAtTime(0.09 * vol + 0.001, t + len - 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g); g.connect(this.out(pan));
      o.start(t); lfo.start(t); o.stop(t + len + 0.02); lfo.stop(t + len + 0.02);
    }
  }

  scrape(vol, pan) {
    if (!this.ok()) return;
    const c = this.ctx, t = c.currentTime;
    const n = c.createBufferSource();
    n.buffer = this.noise;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = rand(1400, 2400);
    bp.Q.value = 1.2;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.06 * vol + 0.001, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    n.connect(bp); bp.connect(g); g.connect(this.out(pan));
    n.start(t, rand(0, 1.5)); n.stop(t + 0.18);
  }
}
