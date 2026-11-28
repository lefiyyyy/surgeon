// Fully procedural audio: every SFX and every music track is synthesized at
// runtime with WebAudio (zero downloads, zero licensing issues).
import { clamp, rand, choice } from './util.js';

let ctx = null;
let master, sfxBus, musicBus, reverb, reverbSend, comp;
let noiseBuf, pinkBuf;
const vol = { master: 0.8, music: 0.55, sfx: 0.9 };
let muteFlags = { sdk: false, ad: false, user: false };
const lastPlay = {};

function makeNoise(seconds, pink = false) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (!pink) { d[i] = w; continue; }
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
  }
  return buf;
}
function makeIR(seconds, decay) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

function applyVolumes() {
  if (!ctx) return;
  const muted = muteFlags.sdk || muteFlags.ad || muteFlags.user;
  const t = ctx.currentTime;
  master.gain.cancelScheduledValues(t);
  master.gain.setTargetAtTime(muted ? 0 : vol.master, t, 0.03);
  musicBus.gain.setTargetAtTime(vol.music * 0.55, t, 0.05);
  sfxBus.gain.setTargetAtTime(vol.sfx, t, 0.05);
}

// ---------- low level helpers ----------
function out(pan = 0, send = 0.12, bus = sfxBus) {
  const g = ctx.createGain();
  let node = g;
  if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); node = p; }
  node.connect(bus);
  if (send > 0) { const s = ctx.createGain(); s.gain.value = send; node.connect(s); s.connect(reverbSend); }
  return g;
}
function envGain(dst, t, a, d, peak = 1, sustain = 0, r = 0.05, hold = 0) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + a);
  if (hold > 0) g.gain.setValueAtTime(peak, t + a + hold);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0001, sustain || 0.0001), t + a + hold + d);
  if (sustain) g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + d + r);
  g.connect(dst);
  return g;
}
function osc(type, f, t, dur, dst, f2 = null, glideTime = null) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (f2 !== null) o.frequency.exponentialRampToValueAtTime(Math.max(1, f2), t + (glideTime ?? dur));
  o.connect(dst);
  o.start(t); o.stop(t + dur + 0.05);
  return o;
}
function noise(t, dur, dst, { type = 'bandpass', f = 1000, f2 = null, q = 1, pink = false, rate = 1 } = {}) {
  const s = ctx.createBufferSource();
  s.buffer = pink ? pinkBuf : noiseBuf;
  s.playbackRate.value = rate;
  const flt = ctx.createBiquadFilter();
  flt.type = type; flt.frequency.setValueAtTime(f, t); flt.Q.value = q;
  if (f2 !== null) flt.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
  s.connect(flt); flt.connect(dst);
  const off = Math.random() * 1.5;
  s.start(t, off, dur + 0.05);
  return { src: s, flt };
}
let distCurve = null;
function shaper(amount = 30) {
  const ws = ctx.createWaveShaper();
  if (!distCurve) {
    const n = 1024; distCurve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / n) * 2 - 1; distCurve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x)); }
  }
  ws.curve = distCurve; return ws;
}

// Formant "gibberish" voice (patients mumble, the Chief talks)
const VOWELS = { a: [800, 1200], e: [400, 2200], i: [300, 2600], o: [450, 850], u: [325, 700], ae: [650, 1700] };
function voiceSyllable(t, pitch, dur, vowel, dst, level = 0.5) {
  const src = ctx.createOscillator();
  src.type = 'sawtooth';
  src.frequency.setValueAtTime(pitch, t);
  src.frequency.linearRampToValueAtTime(pitch * rand(0.85, 1.15), t + dur);
  const vib = ctx.createOscillator(); vib.frequency.value = 7; const vg = ctx.createGain(); vg.gain.value = pitch * 0.02;
  vib.connect(vg); vg.connect(src.frequency); vib.start(t); vib.stop(t + dur + 0.05);
  const [f1, f2] = VOWELS[vowel] || VOWELS.a;
  const g = envGain(dst, t, 0.012, dur, level);
  for (const [f, q, l] of [[f1, 6, 1], [f2, 8, 0.6]]) {
    const b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q;
    const bg = ctx.createGain(); bg.gain.value = l * 3;
    src.connect(b); b.connect(bg); bg.connect(g);
  }
  src.start(t); src.stop(t + dur + 0.05);
}

// ---------- SFX recipes ----------
const R = {
  squish(t, o, p) {
    const g = envGain(o, t, 0.005, 0.16 * p.len, 0.9 * p.v);
    noise(t, 0.18, g, { type: 'bandpass', f: 1400 * p.pitch, f2: 260 * p.pitch, q: 2.5 });
    const g2 = envGain(o, t, 0.004, 0.12, 0.7 * p.v);
    osc('sine', 150 * p.pitch, t, 0.14, g2, 55);
  },
  splat(t, o, p) {
    const g = envGain(o, t, 0.002, 0.07, 0.5 * p.v);
    noise(t, 0.08, g, { type: 'lowpass', f: 900 * p.pitch, f2: 300, q: 1 });
  },
  snip(t, o, p) {
    const g = envGain(o, t, 0.001, 0.05, 0.7 * p.v);
    noise(t, 0.06, g, { type: 'highpass', f: 4500, q: 0.7 });
    const g2 = envGain(o, t + 0.01, 0.001, 0.12, 0.25 * p.v);
    osc('triangle', 2600 * p.pitch, t + 0.01, 0.14, g2);
  },
  slice(t, o, p) {
    const g = envGain(o, t, 0.004, 0.09, 0.45 * p.v);
    noise(t, 0.1, g, { type: 'bandpass', f: 3200 * p.pitch, f2: 5200, q: 1.4 });
  },
  clank(t, o, p) {
    const base = 520 * p.pitch;
    for (const [m, l, d] of [[1, 0.5, 0.5], [2.76, 0.35, 0.35], [5.4, 0.25, 0.25], [8.93, 0.15, 0.15]]) {
      const g = envGain(o, t, 0.001, d, l * p.v);
      osc('sine', base * m, t, d + 0.05, g);
    }
    const g = envGain(o, t, 0.001, 0.03, 0.6 * p.v);
    noise(t, 0.04, g, { type: 'highpass', f: 2000 });
  },
  tap(t, o, p) {
    const g = envGain(o, t, 0.001, 0.05, 0.25 * p.v);
    osc('triangle', 1700 * p.pitch, t, 0.06, g);
  },
  crack(t, o, p) {
    for (let i = 0; i < 6; i++) {
      const tt = t + i * rand(0.012, 0.03);
      const g = envGain(o, tt, 0.001, 0.03, rand(0.4, 0.9) * p.v);
      noise(tt, 0.035, g, { type: 'bandpass', f: rand(1800, 4200), q: 3 });
    }
    const g = envGain(o, t, 0.002, 0.18, 0.9 * p.v);
    osc('sine', 110, t, 0.2, g, 40);
  },
  rip(t, o, p) {
    const g = envGain(o, t, 0.02, 0.45, 0.85 * p.v);
    const am = ctx.createGain(); am.connect(g);
    const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 38;
    const lg = ctx.createGain(); lg.gain.value = 0.5; lfo.connect(lg); lg.connect(am.gain); lfo.start(t); lfo.stop(t + 0.6);
    noise(t, 0.5, am, { type: 'bandpass', f: 500, f2: 2600, q: 1.2 });
  },
  inject(t, o, p) {
    const g = envGain(o, t, 0.02, 0.45, 0.5 * p.v);
    noise(t, 0.5, g, { type: 'bandpass', f: 5200, f2: 1600, q: 2 });
    const g2 = envGain(o, t + 0.25, 0.01, 0.25, 0.4 * p.v);
    osc('sine', 260, t + 0.25, 0.3, g2, 720);
  },
  beep(t, o, p) {
    const g = envGain(o, t, 0.004, 0.09, 0.22 * p.v);
    osc('sine', 960 * p.pitch, t, 0.12, g);
  },
  zap(t, o, p) {
    const ws = shaper(60); const g = envGain(o, t, 0.005, 0.45, 0.6 * p.v); ws.connect(g);
    const pre = ctx.createGain(); pre.gain.value = 2; pre.connect(ws);
    osc('sawtooth', 70, t, 0.45, pre, 40);
    osc('square', 151, t, 0.3, pre);
    noise(t, 0.4, pre, { type: 'bandpass', f: 3000, q: 0.5 });
    const g2 = envGain(o, t, 0.004, 0.5, 0.9 * p.v);
    osc('sine', 80, t, 0.55, g2, 30);
  },
  charge(t, o, p) {
    const g = envGain(o, t, 0.05, 0.8, 0.22 * p.v, 0, 0.05, 0.2);
    osc('sine', 300, t, 1.0, g, 2600, 0.9);
    osc('triangle', 600, t, 1.0, g, 5200, 0.9);
  },
  thud(t, o, p) {
    const g = envGain(o, t, 0.002, 0.14, 0.8 * p.v);
    osc('sine', 120 * p.pitch, t, 0.16, g, 45);
    const g2 = envGain(o, t, 0.001, 0.06, 0.4 * p.v);
    noise(t, 0.07, g2, { type: 'lowpass', f: 700 });
  },
  bin(t, o, p) {
    const g = envGain(o, t, 0.002, 0.25, 0.8 * p.v);
    osc('sine', 150, t, 0.28, g, 85);
    const g2 = envGain(o, t, 0.002, 0.2, 0.5 * p.v);
    noise(t, 0.22, g2, { type: 'bandpass', f: 420, q: 4 });
    for (let i = 0; i < 3; i++) R.tap(t + 0.05 + i * 0.05, o, { ...p, pitch: rand(0.6, 0.9), v: 0.5 * p.v });
  },
  swish(t, o, p) {
    const g = envGain(o, t, 0.06, 0.22, 0.5 * p.v);
    noise(t, 0.3, g, { type: 'bandpass', f: 900, f2: 4200, q: 1.5 });
  },
  whoosh(t, o, p) {
    const g = envGain(o, t, 0.04, 0.18, 0.35 * p.v);
    noise(t, 0.24, g, { type: 'bandpass', f: 400, f2: 1600, q: 1.2, pink: true });
  },
  ding(t, o, p) {
    for (const [f, l] of [[1568, 0.3], [2349, 0.2], [3136, 0.1]]) {
      const g = envGain(o, t, 0.002, 0.7, l * p.v);
      osc('sine', f * p.pitch, t, 0.75, g);
    }
  },
  coin(t, o, p) {
    const g = envGain(o, t, 0.002, 0.08, 0.18 * p.v);
    osc('square', 988 * p.pitch, t, 0.08, g);
    const g2 = envGain(o, t + 0.07, 0.002, 0.22, 0.18 * p.v);
    osc('square', 1319 * p.pitch, t + 0.07, 0.25, g2);
  },
  combo(t, o, p) {
    const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
    const n = clamp(p.n || 1, 1, 9);
    for (let i = 0; i < 3; i++) {
      const f = 523.25 * Math.pow(2, scale[clamp(n + i - 1, 0, 9)] / 12);
      const g = envGain(o, t + i * 0.055, 0.003, 0.18, 0.22 * p.v);
      osc('triangle', f, t + i * 0.055, 0.2, g);
    }
  },
  pop(t, o, p) {
    const g = envGain(o, t, 0.002, 0.07, 0.35 * p.v);
    osc('sine', 520 * p.pitch, t, 0.08, g, 980 * p.pitch);
  },
  hover(t, o, p) {
    const g = envGain(o, t, 0.001, 0.02, 0.08 * p.v);
    osc('triangle', 2200 * p.pitch, t, 0.03, g);
  },
  click(t, o, p) {
    const g = envGain(o, t, 0.001, 0.06, 0.5 * p.v);
    osc('sine', 300 * p.pitch, t, 0.07, g, 140);
    const g2 = envGain(o, t, 0.001, 0.02, 0.3 * p.v);
    noise(t, 0.03, g2, { type: 'highpass', f: 3000 });
  },
  stamp(t, o, p) {
    const g = envGain(o, t, 0.001, 0.25, 1.0 * p.v);
    osc('sine', 90, t, 0.28, g, 38);
    const g2 = envGain(o, t, 0.001, 0.12, 0.7 * p.v);
    noise(t, 0.14, g2, { type: 'lowpass', f: 1800, pink: true });
  },
  fanfare(t, o, p) {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      const tt = t + i * 0.11;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(600, tt); lp.frequency.linearRampToValueAtTime(3500, tt + 0.08);
      const g = envGain(o, tt, 0.02, i === 3 ? 0.9 : 0.25, 0.18 * p.v);
      lp.connect(g);
      osc('sawtooth', f, tt, i === 3 ? 1.0 : 0.3, lp);
      osc('sawtooth', f * 1.005, tt, i === 3 ? 1.0 : 0.3, lp);
    });
    // final chord shimmer
    for (const f of [523.25, 659.25, 783.99]) {
      const g = envGain(o, t + 0.33, 0.05, 1.1, 0.07 * p.v);
      osc('triangle', f * 2, t + 0.33, 1.2, g);
    }
  },
  fail(t, o, p) {
    const notes = [[392, 0.32], [370, 0.32], [349.2, 0.32], [329.6, 1.1]];
    let tt = t;
    for (let i = 0; i < notes.length; i++) {
      const [f, d] = notes[i];
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100; lp.Q.value = 3;
      const g = envGain(o, tt, 0.03, d, 0.25 * p.v); lp.connect(g);
      const so = osc('sawtooth', f, tt, d + 0.05, lp);
      if (i === 3) { const v = ctx.createOscillator(); v.frequency.value = 6; const vg = ctx.createGain(); vg.gain.value = 9; v.connect(vg); vg.connect(so.frequency); v.start(tt); v.stop(tt + d); so.frequency.linearRampToValueAtTime(f * 0.94, tt + d); }
      tt += d * 0.95;
    }
  },
  voice(t, o, p) {
    voiceSyllable(t, p.pitchHz || 180, p.len ? 0.07 * p.len : 0.075, p.vowel || choice(['a', 'e', 'i', 'o', 'u', 'ae']), o, 0.35 * p.v);
  },
  mumble(t, o, p) {
    const n = p.n || 3;
    for (let i = 0; i < n; i++) voiceSyllable(t + i * 0.11, (p.pitchHz || 130) * rand(0.85, 1.2), 0.1, choice(['o', 'u', 'a', 'ae']), o, 0.45 * p.v);
  },
  squeak(t, o, p) {
    const g = envGain(o, t, 0.01, 0.25, 0.3 * p.v);
    const so = osc('sine', 1100 * p.pitch, t, 0.28, g);
    so.frequency.linearRampToValueAtTime(1900 * p.pitch, t + 0.08); so.frequency.linearRampToValueAtTime(1150 * p.pitch, t + 0.26);
    const v = ctx.createOscillator(); v.frequency.value = 32; const vg = ctx.createGain(); vg.gain.value = 60; v.connect(vg); vg.connect(so.frequency); v.start(t); v.stop(t + 0.3);
  },
  chitter(t, o, p) {
    for (let i = 0; i < 5; i++) {
      const g = envGain(o, t + i * 0.035, 0.001, 0.03, 0.18 * p.v);
      osc('square', rand(1800, 3200) * p.pitch, t + i * 0.035, 0.035, g, rand(900, 1500));
    }
  },
  staple(t, o, p) {
    const g = envGain(o, t, 0.001, 0.03, 0.6 * p.v);
    noise(t, 0.03, g, { type: 'highpass', f: 2500 });
    const g2 = envGain(o, t + 0.015, 0.001, 0.08, 0.3 * p.v);
    osc('square', 3100, t + 0.015, 0.08, g2, 2400);
    R.clank(t + 0.02, o, { ...p, pitch: 2.2, v: 0.25 * p.v });
  },
  alarm(t, o, p) {
    for (let i = 0; i < 4; i++) {
      const g = envGain(o, t + i * 0.22, 0.01, 0.2, 0.12 * p.v, 0, 0.02, 0.1);
      osc('square', i % 2 ? 660 : 880, t + i * 0.22, 0.22, g);
    }
  },
  heartbeat(t, o, p) {
    for (const [dt, l] of [[0, 1], [0.16, 0.7]]) {
      const g = envGain(o, t + dt, 0.005, 0.14, 0.7 * l * p.v);
      osc('sine', 62, t + dt, 0.16, g, 38);
    }
  },
  sparkle(t, o, p) {
    const sc = [0, 4, 7, 11, 14, 16, 19];
    for (let i = 0; i < 6; i++) {
      const f = 1046.5 * Math.pow(2, choice(sc) / 12);
      const g = envGain(o, t + i * 0.05, 0.002, 0.3, 0.07 * p.v);
      osc('sine', f, t + i * 0.05, 0.32, g);
    }
  },
  grab(t, o, p) {
    const g = envGain(o, t, 0.002, 0.05, 0.25 * p.v);
    noise(t, 0.06, g, { type: 'bandpass', f: 2400 * p.pitch, q: 5 });
    const g2 = envGain(o, t, 0.002, 0.06, 0.2 * p.v);
    osc('sine', 380 * p.pitch, t, 0.07, g2, 520 * p.pitch);
  },
  release(t, o, p) {
    const g = envGain(o, t, 0.002, 0.05, 0.15 * p.v);
    osc('sine', 500 * p.pitch, t, 0.06, g, 320 * p.pitch);
  },
  gurney(t, o, p) {
    const g = envGain(o, t, 0.15, 1.0, 0.35 * p.v, 0, 0.05, 0.6);
    noise(t, 1.8, g, { type: 'lowpass', f: 260, pink: true });
    for (let i = 0; i < 3; i++) R.squeak(t + 0.3 + i * 0.45, o, { ...p, pitch: 1.6, v: 0.12 * p.v });
  },
  gasp(t, o, p) {
    for (let i = 0; i < 5; i++) {
      const pt = rand(160, 320);
      const g = ctx.createGain(); g.gain.value = 1; g.connect(o);
      voiceSyllable(t + rand(0, 0.08), pt, 0.35, 'o', g, 0.12 * p.v);
    }
  },
  cheer(t, o, p) {
    for (let i = 0; i < 7; i++) voiceSyllable(t + rand(0, 0.15), rand(180, 360), rand(0.25, 0.45), choice(['ae', 'e', 'a']), o, 0.09 * p.v);
    const g = envGain(o, t, 0.05, 0.6, 0.15 * p.v);
    noise(t, 0.7, g, { type: 'bandpass', f: 1800, q: 0.6, pink: true });
  },
  sparks(t, o, p) {
    for (let i = 0; i < 8; i++) {
      const tt = t + rand(0, 0.25);
      const g = envGain(o, tt, 0.001, 0.02, rand(0.2, 0.5) * p.v);
      noise(tt, 0.025, g, { type: 'highpass', f: rand(3000, 7000) });
    }
  },
  burn(t, o, p) {
    const g = envGain(o, t, 0.01, 0.2, 0.3 * p.v);
    noise(t, 0.22, g, { type: 'bandpass', f: 2500, q: 0.8 });
    R.sparks(t, o, { ...p, v: 0.4 * p.v });
  },
  bubble(t, o, p) {
    const g = envGain(o, t, 0.002, 0.08, 0.25 * p.v);
    osc('sine', 300 * p.pitch, t, 0.09, g, 900 * p.pitch);
  },
  unlock(t, o, p) {
    R.clank(t, o, { ...p, pitch: 1.6, v: 0.4 * p.v });
    R.sparkle(t + 0.08, o, p);
  },
  screw(t, o, p) {
    const g = envGain(o, t, 0.002, 0.12, 0.35 * p.v);
    osc('square', 900, t, 0.12, g, 1500);
    R.tap(t + 0.12, o, { ...p, pitch: 1.4 });
  },
};

// ---------- looping sounds ----------
function makeLoop(kind, pan = 0) {
  const o = out(pan, 0.08);
  const g = ctx.createGain(); g.gain.value = 0; g.connect(o);
  const nodes = [];
  const params = {};
  const t = ctx.currentTime;
  if (kind === 'saw') {
    const s1 = ctx.createOscillator(); s1.type = 'sawtooth'; s1.frequency.value = 170;
    const s2 = ctx.createOscillator(); s2.type = 'square'; s2.frequency.value = 85;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.8;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 13; const lg = ctx.createGain(); lg.gain.value = 18; lfo.connect(lg); lg.connect(s1.frequency);
    s1.connect(bp); s2.connect(bp); bp.connect(g);
    const nsrc = ctx.createBufferSource(); nsrc.buffer = noiseBuf; nsrc.loop = true;
    const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 2400; nf.Q.value = 1.2;
    const ng = ctx.createGain(); ng.gain.value = 0; nsrc.connect(nf); nf.connect(ng); ng.connect(g);
    for (const n of [s1, s2, lfo, nsrc]) { n.start(t); nodes.push(n); }
    params.grind = ng.gain; params.pitch = s1.frequency;
  } else if (kind === 'drill') {
    const s1 = ctx.createOscillator(); s1.type = 'sawtooth'; s1.frequency.value = 420;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 300;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 22; const lg = ctx.createGain(); lg.gain.value = 25; lfo.connect(lg); lg.connect(s1.frequency);
    s1.connect(hp); hp.connect(g);
    const nsrc = ctx.createBufferSource(); nsrc.buffer = noiseBuf; nsrc.loop = true;
    const ng = ctx.createGain(); ng.gain.value = 0; const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 3500;
    nsrc.connect(nf); nf.connect(ng); ng.connect(g);
    for (const n of [s1, lfo, nsrc]) { n.start(t); nodes.push(n); }
    params.grind = ng.gain; params.pitch = s1.frequency;
  } else if (kind === 'flatline') {
    const s1 = ctx.createOscillator(); s1.type = 'sine'; s1.frequency.value = 960; s1.connect(g); s1.start(t); nodes.push(s1);
  } else if (kind === 'laser') {
    const s1 = ctx.createOscillator(); s1.type = 'sine'; s1.frequency.value = 1300;
    const m = ctx.createOscillator(); m.frequency.value = 55; const mg = ctx.createGain(); mg.gain.value = 400; m.connect(mg); mg.connect(s1.frequency);
    s1.connect(g); s1.start(t); m.start(t); nodes.push(s1, m);
    const nsrc = ctx.createBufferSource(); nsrc.buffer = noiseBuf; nsrc.loop = true;
    const ng = ctx.createGain(); ng.gain.value = 0; const nf = ctx.createBiquadFilter(); nf.type = 'highpass'; nf.frequency.value = 2500;
    nsrc.connect(nf); nf.connect(ng); ng.connect(g); nsrc.start(t); nodes.push(nsrc);
    params.grind = ng.gain;
  } else if (kind === 'ring') {
    const s1 = ctx.createOscillator(); s1.type = 'square'; s1.frequency.value = 1320;
    const s2 = ctx.createOscillator(); s2.type = 'square'; s2.frequency.value = 1100;
    const am = ctx.createGain(); am.gain.value = 0;
    const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 12; const lg = ctx.createGain(); lg.gain.value = 0.5; lfo.connect(lg); lg.connect(am.gain);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2500;
    s1.connect(am); s2.connect(am); am.connect(lp); lp.connect(g);
    for (const n of [s1, s2, lfo]) { n.start(t); nodes.push(n); }
  } else if (kind === 'wake') {
    const s1 = ctx.createOscillator(); s1.type = 'triangle'; s1.frequency.value = 220;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 3; const lg = ctx.createGain(); lg.gain.value = 60; lfo.connect(lg); lg.connect(s1.frequency);
    s1.connect(g); s1.start(t); lfo.start(t); nodes.push(s1, lfo);
  }
  return {
    gain: g.gain,
    set(level, time = 0.05) { g.gain.setTargetAtTime(level, ctx.currentTime, time); },
    param(name, v, time = 0.05) { const pr = params[name]; if (pr) pr.setTargetAtTime(v, ctx.currentTime, time); },
    stop() {
      g.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
      const tt = ctx.currentTime + 0.3;
      for (const n of nodes) { try { n.stop(tt); } catch { /* */ } }
    },
  };
}

// ---------- Music: procedural sequencer ----------
const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);
const TRACKS = {
  menu: { bpm: 96, swing: 0.58, chords: [[65, 69, 72, 76], [64, 67, 71, 74], [62, 65, 69, 72], [67, 71, 74, 77]], bass: [41, 40, 38, 43], style: 'bossa', key: [0, 2, 4, 5, 7, 9, 11], root: 65 },
  op: { bpm: 116, swing: 0.55, chords: [[57, 60, 64, 67], [62, 66, 69, 72], [53, 57, 60, 64], [52, 56, 59, 62]], bass: [45, 50, 41, 40], style: 'funk', key: [0, 2, 3, 5, 7, 8, 10], root: 57 },
  night: { bpm: 92, swing: 0.5, chords: [[60, 63, 67, 70], [56, 60, 63, 67], [53, 56, 60, 63], [55, 59, 62, 65]], bass: [36, 44, 41, 43], style: 'dark', key: [0, 2, 3, 5, 7, 8, 11], root: 60 },
  rush: { bpm: 132, swing: 0.5, chords: [[57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65], [52, 56, 59, 64]], bass: [45, 41, 43, 40], style: 'funk', key: [0, 2, 3, 5, 7, 8, 10], root: 57 },
};
const music = {
  track: null, timer: null, step: 0, next: 0, intensity: 0, melody: null, bar: 0, gainNode: null,
  play(name) {
    if (!ctx) { this.pending = name; return; }
    if (this.track === TRACKS[name]) return;
    this.stop(true);
    this.track = TRACKS[name];
    if (!this.track) return;
    this.name = name;
    this.gainNode = ctx.createGain(); this.gainNode.gain.value = 0; this.gainNode.connect(musicBus);
    this.gainNode.gain.setTargetAtTime(1, ctx.currentTime, 0.6);
    const rs = ctx.createGain(); rs.gain.value = 0.22; this.gainNode.connect(rs); rs.connect(reverbSend);
    this.step = 0; this.next = ctx.currentTime + 0.1;
    this.melody = this.makeMelody();
    this.timer = setInterval(() => this.tick(), 25);
  },
  stop(fast = false) {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.gainNode && ctx) {
      const g = this.gainNode; g.gain.setTargetAtTime(0, ctx.currentTime, fast ? 0.08 : 0.4);
      setTimeout(() => g.disconnect(), 2500);
    }
    this.gainNode = null; this.track = null; this.name = null;
  },
  makeMelody() {
    // 2 bars x 16 steps of scale degrees (or -1 rest), regenerated every 8 bars for variety
    const m = [];
    for (let i = 0; i < 32; i++) {
      const strong = i % 4 === 0;
      m.push(Math.random() < (strong ? 0.55 : 0.28) ? Math.floor(rand(0, 7)) + (Math.random() < 0.25 ? 7 : 0) : -1);
    }
    return m;
  },
  tick() {
    const tr = this.track; if (!tr || !ctx) return;
    const spb = 60 / tr.bpm / 4;
    while (this.next < ctx.currentTime + 0.15) {
      const s = this.step % 16;
      const swing = s % 2 === 1 ? (tr.swing - 0.5) * spb * 2 : 0;
      this.schedule(this.step, this.next + swing);
      this.next += spb;
      this.step++;
      if (this.step % 128 === 0) this.melody = this.makeMelody();
    }
  },
  schedule(step, t) {
    const tr = this.track; const o = this.gainNode; if (!o) return;
    const s = step % 16; const bar = Math.floor(step / 16) % 4;
    const chord = tr.chords[bar]; const bass = tr.bass[bar];
    const I = this.intensity;
    // drums
    if (tr.style === 'bossa') {
      if (s === 0 || s === 6 || s === 8 || s === 14) kick(t, o, 0.5);
      if ([3, 6, 10, 12].includes(s)) rim(t, o, 0.25);
      if (s % 2 === 0) hat(t, o, 0.06);
    } else if (tr.style === 'funk') {
      if (s === 0 || s === 7 || s === 10) kick(t, o, 0.7);
      if (s === 4 || s === 12) snare(t, o, 0.35);
      if (s % 2 === 0 || I > 0.5) hat(t, o, s % 4 === 2 ? 0.09 : 0.05);
      if (I > 0.6 && s === 15) snare(t, o, 0.15);
    } else {
      if (s === 0 || s === 10) kick(t, o, 0.6);
      if (s === 8) snare(t, o, 0.2);
      if (s % 4 === 2) hat(t, o, 0.05);
    }
    // bass
    const bpat = tr.style === 'bossa' ? { 0: 0, 6: 7, 8: 7, 14: 0 } : tr.style === 'funk' ? { 0: 0, 3: 12, 6: 0, 7: 7, 10: 0, 12: 10, 14: 12 } : { 0: 0, 8: 7, 12: 0 };
    if (bpat[s] !== undefined) bassNote(t, o, NOTE(bass + bpat[s]), 60 / tr.bpm / 4 * 1.6);
    // keys comping
    const comp = tr.style === 'bossa' ? [2, 5, 10, 13] : tr.style === 'funk' ? [2, 6, 11, 14] : [0];
    if (comp.includes(s)) for (const n of chord) keys(t, o, NOTE(n), tr.style === 'dark' ? 1.8 : 0.32, tr.style === 'dark' ? 0.05 : 0.07);
    // melody (pluck)
    const mi = this.melody[(step % 32)];
    if (mi >= 0 && (tr.style !== 'dark' || s % 2 === 0)) {
      const deg = tr.key[mi % 7] + (mi >= 7 ? 12 : 0);
      pluck(t, o, NOTE(tr.root + 12 + deg), 0.11);
    }
    // tension layer
    if (I > 0.35 && s % 2 === 0) pulse(t, o, NOTE(chord[0] + 12), 0.04 * I);
    if (I > 0.7 && s === 0) pad(t, o, chord.map((n) => NOTE(n)), 60 / tr.bpm * 4, 0.05 * I);
  },
};
function kick(t, o, v) { const g = envGain(o, t, 0.002, 0.25, v); osc('sine', 150, t, 0.3, g, 42, 0.12); }
function snare(t, o, v) { const g = envGain(o, t, 0.001, 0.16, v); noise(t, 0.18, g, { type: 'bandpass', f: 1900, q: 0.7 }); const g2 = envGain(o, t, 0.001, 0.08, v * 0.5); osc('triangle', 210, t, 0.1, g2, 160); }
function hat(t, o, v) { const g = envGain(o, t, 0.001, 0.04, v); noise(t, 0.05, g, { type: 'highpass', f: 7500 }); }
function rim(t, o, v) { const g = envGain(o, t, 0.001, 0.03, v); osc('square', 1700, t, 0.035, g); }
function bassNote(t, o, f, d) { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700; const g = envGain(o, t, 0.005, d, 0.38); lp.connect(g); osc('triangle', f, t, d + 0.05, lp); osc('sine', f / 2, t, d + 0.05, lp); }
function keys(t, o, f, d, v) {
  const car = ctx.createOscillator(); car.type = 'sine'; car.frequency.value = f;
  const mod = ctx.createOscillator(); mod.type = 'sine'; mod.frequency.value = f * 1.0;
  const mg = ctx.createGain(); mg.gain.setValueAtTime(f * 1.4, t); mg.gain.exponentialRampToValueAtTime(f * 0.1, t + d);
  mod.connect(mg); mg.connect(car.frequency);
  const g = envGain(o, t, 0.004, d, v); car.connect(g);
  car.start(t); mod.start(t); car.stop(t + d + 0.1); mod.stop(t + d + 0.1);
}
function pluck(t, o, f, v) { const g = envGain(o, t, 0.002, 0.22, v); osc('sine', f, t, 0.25, g); const g2 = envGain(o, t, 0.001, 0.06, v * 0.4); osc('sine', f * 4, t, 0.07, g2); }
function pulse(t, o, f, v) { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; const g = envGain(o, t, 0.003, 0.09, v); lp.connect(g); osc('square', f, t, 0.1, lp); }
function pad(t, o, fs, d, v) {
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
  const g = envGain(o, t, d * 0.4, d * 0.6, v); lp.connect(g);
  for (const f of fs) { osc('sawtooth', f, t, d, lp); osc('sawtooth', f * 1.007, t, d, lp); }
}

// ---------- public API ----------
export const Audio = {
  get ready() { return !!ctx; },
  unlock() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
    master.connect(comp); comp.connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.connect(master);
    musicBus = ctx.createGain(); musicBus.connect(master);
    reverb = ctx.createConvolver();
    noiseBuf = makeNoise(2.5); pinkBuf = makeNoise(2.5, true);
    reverb.buffer = makeIR(1.6, 3.2);
    reverbSend = ctx.createGain(); reverbSend.gain.value = 1; reverbSend.connect(reverb);
    const rg = ctx.createGain(); rg.gain.value = 0.5; reverb.connect(rg); rg.connect(master);
    applyVolumes();
    if (music.pending) { const p = music.pending; music.pending = null; music.play(p); }
  },
  suspend() { if (ctx && ctx.state === 'running') ctx.suspend(); },
  resume() { if (ctx && ctx.state !== 'running') ctx.resume(); },
  setVolumes(m, mu, s) { vol.master = m; vol.music = mu; vol.sfx = s; applyVolumes(); },
  setMute(flag, on) { muteFlags[flag] = !!on; applyVolumes(); },
  get muted() { return muteFlags.sdk || muteFlags.ad || muteFlags.user; },
  play(name, opts = {}) {
    if (!ctx || ctx.state !== 'running') return;
    const r = R[name]; if (!r) return;
    const now = ctx.currentTime;
    const throttle = opts.throttle ?? 0.03;
    if (lastPlay[name] && now - lastPlay[name] < throttle) return;
    lastPlay[name] = now;
    const pan = opts.x !== undefined ? clamp(opts.x / 14, -1, 1) * 0.75 : 0;
    const o = out(pan, opts.reverb ?? 0.12);
    o.gain.value = 1;
    const p = { v: opts.vol ?? 1, pitch: (opts.pitch ?? 1) * (opts.vary === false ? 1 : rand(0.93, 1.07)), len: opts.len ?? 1, n: opts.n, vowel: opts.vowel, pitchHz: opts.pitchHz };
    try { r(now + (opts.delay || 0), o, p); } catch (e) { /* ignore */ }
    setTimeout(() => { try { o.disconnect(); } catch { /* */ } }, 4000);
  },
  loop(kind, x = 0) {
    if (!ctx) return { set() {}, param() {}, stop() {} };
    return makeLoop(kind, clamp(x / 14, -1, 1) * 0.6);
  },
  // speak a line with gibberish voice: one syllable every ~2 letters
  speak(text, pitchHz = 200) {
    if (!ctx) return;
    const words = text.replace(/[^a-zA-Z ]/g, '').split(' ').filter(Boolean).slice(0, 14);
    let t = 0;
    for (const w of words) {
      const syl = Math.max(1, Math.round(w.length / 2.5));
      for (let i = 0; i < syl; i++) {
        const v = w[Math.min(w.length - 1, i * 2)].toLowerCase();
        const vowel = 'aeiou'.includes(v) ? v : choice(['a', 'e', 'o', 'ae', 'i']);
        this.play('voice', { delay: t, pitchHz: pitchHz * rand(0.9, 1.15), vowel, throttle: 0, vol: 0.8 });
        t += 0.085;
      }
      t += 0.05;
    }
  },
  music: {
    play: (n) => music.play(n),
    stop: () => music.stop(),
    setIntensity: (v) => { music.intensity = clamp(v, 0, 1); },
    get name() { return music.name; },
  },
};
