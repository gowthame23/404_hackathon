/**
 * Station 404 — procedural sound (Web Audio API, no audio files).
 *
 * Browsers block audio until the visitor interacts, and the hackathon rules
 * require silence until a click: sound starts OFF and only a Sound button
 * turns it on. unlock() re-wakes the audio context on later taps (phones
 * suspend it), and does nothing while sound is off.
 *
 * audio.setEnabled(bool) · audio.setVolume(0..1) · audio.play(name) · audio.unlock()
 * audio.intro()  — the intro's background bed (rumble + wind), stopped by audio.stopBed()
 * audio.menu()   — quieter ambience for the game-selection screen
 */
let ctx = null, master = null, bedBus = null, noiseBuf = null;
let enabled = false;
let volume = 0.8;
let bed = null;
const lastPlay = {};
let unlocked = false;

function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = enabled ? volume : 0;
  // a gentle limiter, so the louder moments (the rip, the hit) never distort
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10; limiter.knee.value = 8; limiter.ratio.value = 6; limiter.attack.value = 0.003; limiter.release.value = 0.25;
  master.connect(limiter); limiter.connect(ctx.destination);
  bedBus = ctx.createGain();
  bedBus.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  let b = 0;
  for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = 0.98 * b + 0.02 * w; d[i] = w * 0.6 + b * 2.5; }
  return ctx;
}
const now = () => ctx.currentTime;

function env(g, t, a, peak, dec) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
}
function noise(dur, { type = 'lowpass', freq = 800, q = 0.8, gain = 0.4, attack = 0.005, sweepTo = null, delay = 0, out = master } = {}) {
  const t = now() + delay;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  s.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
  const g = ctx.createGain(); env(g, t, attack, gain, dur);
  s.connect(f); f.connect(g); g.connect(out);
  s.start(t, Math.random() * 2); s.stop(t + attack + dur + 0.05);
}
function tone(freq, dur, { type = 'sine', gain = 0.3, to = null, attack = 0.005, delay = 0, out = master } = {}) {
  const t = now() + delay;
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ctx.createGain(); env(g, t, attack, gain, dur);
  o.connect(g); g.connect(out);
  o.start(t); o.stop(t + attack + dur + 0.05);
}
// a short, dark reverb tail (feedback delay) for impacts
function tail(freq, gain) {
  const t = now();
  const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
  const dl = ctx.createDelay(); dl.delayTime.value = 0.13;
  const fb = ctx.createGain(); fb.gain.value = 0.55;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600;
  const g = ctx.createGain(); env(g, t, 0.01, gain, 0.25);
  o.connect(g); g.connect(dl); dl.connect(lp); lp.connect(fb); fb.connect(dl); lp.connect(master); g.connect(master);
  o.start(t); o.stop(t + 0.35);
  setTimeout(() => { try { fb.disconnect(); } catch (e) { /* done */ } }, 2600);
}

const SOUNDS = {
  // ---- intro
  digit: () => { tone(52, 0.9, { gain: 0.55, to: 34 }); noise(0.35, { freq: 260, gain: 0.35 }); tail(70, 0.25); },
  cloth: () => noise(1.6, { type: 'bandpass', freq: 700, q: 0.5, gain: 0.08, attack: 0.6 }),
  touch: () => { noise(0.25, { type: 'bandpass', freq: 1400, q: 1.2, gain: 0.12, attack: 0.03 }); noise(0.5, { freq: 220, gain: 0.12, attack: 0.05 }); },
  rub: () => { for (let i = 0; i < 4; i++) noise(0.55, { type: 'bandpass', freq: 900 + Math.random() * 500, q: 2.5, gain: 0.07, attack: 0.18, delay: i * 0.38 }); },
  breath: () => { noise(1.4, { type: 'bandpass', freq: 460, q: 0.9, gain: 0.22, attack: 0.7 }); noise(1.1, { type: 'bandpass', freq: 360, q: 0.9, gain: 0.18, attack: 0.5, delay: 1.5 }); tone(70, 1.6, { gain: 0.08, to: 55, attack: 0.6 }); },
  creak: () => { tone(110, 0.9, { type: 'sawtooth', gain: 0.05, to: 80, attack: 0.3 }); noise(0.9, { type: 'bandpass', freq: 1800, q: 6, gain: 0.05, attack: 0.3, sweepTo: 900 }); },
  rip: () => { for (let i = 0; i < 9; i++) noise(0.1 + Math.random() * 0.12, { type: 'bandpass', freq: 1500 + Math.random() * 2500, q: 1.1, gain: 0.36, delay: i * 0.035 + Math.random() * 0.02 }); noise(0.5, { freq: 500, gain: 0.26, delay: 0.05 }); tone(60, 0.5, { gain: 0.25, to: 38, delay: 0.04 }); },
  thud: () => { tone(44, 0.8, { gain: 0.55, to: 30 }); noise(0.3, { freq: 180, gain: 0.3 }); },
  rumble: () => { noise(2.6, { freq: 80, gain: 0.5, attack: 0.8 }); tone(36, 2.4, { gain: 0.22, to: 30, attack: 0.9 }); },
  attack: () => { noise(0.35, { type: 'highpass', freq: 600, gain: 0.5, sweepTo: 5000 }); tone(180, 0.3, { type: 'sawtooth', gain: 0.18, to: 60 }); tone(233, 0.3, { type: 'square', gain: 0.06, to: 70 }); },
  impact: () => { tone(40, 1.1, { gain: 0.9, to: 24 }); tone(80, 0.4, { type: 'sawtooth', gain: 0.12, to: 40 }); noise(0.3, { freq: 1600, gain: 0.5 }); cut(0.45); },
  whoosh: () => noise(1.1, { type: 'bandpass', freq: 250, q: 0.6, gain: 0.35, attack: 0.35, sweepTo: 2600 }),
  // ---- UI + games
  ui: () => tone(660, 0.07, { type: 'triangle', gain: 0.1 }),
  shot: () => { noise(0.14, { type: 'bandpass', freq: 2400, q: 0.6, gain: 0.45, sweepTo: 600 }); tone(180, 0.12, { type: 'square', gain: 0.1, to: 60 }); },
  empty: () => tone(1200, 0.04, { type: 'square', gain: 0.07 }),
  reload: () => { tone(420, 0.06, { type: 'square', gain: 0.09 }); tone(620, 0.08, { type: 'square', gain: 0.09, delay: 0.38 }); },
  hit: () => noise(0.08, { type: 'highpass', freq: 2500, gain: 0.22 }),
  groan: () => { tone(90 + Math.random() * 40, 0.7, { type: 'sawtooth', gain: 0.05, to: 60, attack: 0.15 }); noise(0.6, { type: 'bandpass', freq: 400, q: 2, gain: 0.07, attack: 0.15 }); },
  hurt: () => { tone(140, 0.25, { type: 'sawtooth', gain: 0.16, to: 70 }); noise(0.2, { freq: 600, gain: 0.22 }); },
  boss: () => { tone(45, 1.4, { type: 'sawtooth', gain: 0.28, to: 35, attack: 0.2 }); noise(1.2, { freq: 200, gain: 0.28, attack: 0.3 }); },
  wave: () => { tone(220, 0.5, { type: 'triangle', gain: 0.14 }); tone(165, 0.8, { type: 'triangle', gain: 0.14, delay: 0.22 }); },
  jump: () => noise(0.15, { type: 'bandpass', freq: 900, gain: 0.13 }),
  trip: () => { tone(110, 0.2, { gain: 0.18, to: 70 }); noise(0.18, { freq: 500, gain: 0.18 }); },
  fall: () => noise(1.2, { freq: 1200, gain: 0.28, sweepTo: 80 }),
  caught: () => { noise(0.9, { type: 'highpass', freq: 800, gain: 0.4, sweepTo: 4000 }); tone(60, 1, { type: 'sawtooth', gain: 0.28, to: 30 }); },
  // radio interference: a burst of hiss with crackles and a dropping carrier tone
  static: () => {
    noise(0.7, { type: 'highpass', freq: 2200, gain: 0.16, attack: 0.02 });
    noise(0.5, { type: 'bandpass', freq: 1100, q: 3, gain: 0.1, attack: 0.01, sweepTo: 3400 });
    for (let i = 0; i < 10; i++) noise(0.012, { type: 'highpass', freq: 3000, gain: 0.25 + Math.random() * 0.2, delay: Math.random() * 0.7 });
    tone(1240 + Math.random() * 300, 0.5, { type: 'sine', gain: 0.025, to: 700, delay: 0.1 });
  },
  // distant voices: muffled, wordless murmurs through a failing transmission
  voices: () => {
    for (let i = 0; i < 6; i++) {
      const d = i * 0.42 + Math.random() * 0.2;
      const f = 300 + Math.random() * 500;
      noise(0.35 + Math.random() * 0.3, { type: 'bandpass', freq: f, q: 9, gain: 0.07, attack: 0.12, sweepTo: f * (0.75 + Math.random() * 0.5), delay: d });
      tone(110 + Math.random() * 70, 0.4, { type: 'triangle', gain: 0.018, to: 90, attack: 0.1, delay: d });
    }
    noise(2.6, { type: 'highpass', freq: 2500, gain: 0.035, attack: 0.4 });
  },
  // slow footsteps behind the cloth
  steps: () => {
    for (let i = 0; i < 4; i++) {
      const d = i * 0.62 + Math.random() * 0.06;
      tone(52, 0.28, { gain: 0.34 * (0.6 + i * 0.13), to: 34, delay: d });
      noise(0.14, { freq: 340, gain: 0.18 * (0.6 + i * 0.13), delay: d });
    }
  },
  // the signal sweeps away as the dashboard comes up
  transmission: () => {
    noise(1.4, { type: 'bandpass', freq: 3000, q: 1.5, gain: 0.1, attack: 0.05, sweepTo: 300 });
    tone(880, 0.9, { type: 'sine', gain: 0.03, to: 220, delay: 0.1 });
    for (let i = 0; i < 6; i++) noise(0.01, { type: 'highpass', freq: 3000, gain: 0.18, delay: Math.random() * 1.0 });
  },
  win: () => { tone(330, 0.4, { type: 'triangle', gain: 0.14 }); tone(440, 0.6, { type: 'triangle', gain: 0.14, delay: 0.18 }); }
};

// a brief silence after the attack (the whole mix drops, then returns)
function cut(ms) {
  if (!ctx) return;
  const t = now();
  master.gain.cancelScheduledValues(t);
  master.gain.setValueAtTime(master.gain.value, t);
  master.gain.linearRampToValueAtTime(0.0001, t + 0.05);
  master.gain.setValueAtTime(0.0001, t + ms);
  master.gain.linearRampToValueAtTime(enabled ? volume : 0, t + ms + 0.4);
}

function startBed(kind) {
  if (!enabled) return;
  const c = ensure(); if (!c) return;
  stopBed(0.8);
  const t = now();
  const src = c.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = kind === 'intro' ? 140 : 110;
  const wind = c.createBufferSource(); wind.buffer = noiseBuf; wind.loop = true; wind.playbackRate.value = 0.6;
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 420; bp.Q.value = 0.6;
  const lfo = c.createOscillator(); lfo.frequency.value = 0.09;
  const lfoG = c.createGain(); lfoG.gain.value = 220;
  lfo.connect(lfoG); lfoG.connect(bp.frequency);
  const drone = c.createOscillator(); drone.type = 'sine'; drone.frequency.value = kind === 'intro' ? 38 : 46;
  const dG = c.createGain(); dG.gain.value = kind === 'intro' ? 0.2 : 0.05;
  const wG = c.createGain(); wG.gain.value = kind === 'intro' ? 0.075 : 0.035;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(kind === 'intro' ? 0.9 : 0.45, t + 2.5);
  src.connect(lp); lp.connect(g);
  wind.connect(bp); bp.connect(wG); wG.connect(g);
  drone.connect(dG); dG.connect(g);
  g.connect(bedBus);
  const nodes = [src, wind, lfo, drone];
  if (kind === 'intro') {
    // a faint, wavering radio hiss under everything
    const hiss = c.createBufferSource(); hiss.buffer = noiseBuf; hiss.loop = true; hiss.playbackRate.value = 1.3;
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3200;
    const hG = c.createGain(); hG.gain.value = 0.012;
    const wob = c.createOscillator(); wob.frequency.value = 0.31;
    const wobG = c.createGain(); wobG.gain.value = 0.009;
    wob.connect(wobG); wobG.connect(hG.gain);
    hiss.connect(hp); hp.connect(hG); hG.connect(g);
    hiss.start(); wob.start();
    nodes.push(hiss, wob);
  }
  src.start(); wind.start(); lfo.start(); drone.start();
  bed = { nodes, g };
}
function stopBed(fade = 1) {
  if (!bed || !ctx) return;
  const b = bed; bed = null;
  const t = now();
  b.g.gain.cancelScheduledValues(t);
  b.g.gain.setValueAtTime(b.g.gain.value, t);
  b.g.gain.exponentialRampToValueAtTime(0.0001, t + fade);
  setTimeout(() => b.nodes.forEach((n) => { try { n.stop(); } catch (e) { /* stopped */ } }), fade * 1000 + 100);
}

export const audio = {
  get enabled() { return enabled; },
  get volume() { return volume; },
  setEnabled(v) {
    enabled = !!v;
    const c = ensure();
    if (!c) return;
    if (enabled) audio.unlock();
    master.gain.cancelScheduledValues(now());
    master.gain.setTargetAtTime(enabled ? volume : 0, now(), 0.05);
  },
  /**
   * Phones only let audio start inside a real activation (a tap that has
   * ended, a click or a key press). Called from those events: resumes a
   * suspended context and plays one silent sample, which iOS needs.
   */
  unlock() {
    if (!enabled) return;
    const c = ensure();
    if (!c) return;
    if (c.state !== 'running') { const r = c.resume(); if (r && r.catch) r.catch(() => {}); }
    if (!unlocked) {
      try {
        const s = c.createBufferSource();
        s.buffer = c.createBuffer(1, 1, c.sampleRate);
        s.connect(c.destination);
        s.start(0);
        unlocked = true;
      } catch (e) { /* try again on the next tap */ }
    }
  },
  get running() { return !!ctx && ctx.state === 'running'; },
  setVolume(v) {
    volume = Math.max(0, Math.min(1, v));
    if (ctx && enabled) master.gain.setTargetAtTime(volume, now(), 0.05);
  },
  play(name) {
    if (!enabled) return;
    const c = ensure(); if (!c) return;
    // never stack the same sound within 60 ms
    const t = performance.now();
    if (lastPlay[name] && t - lastPlay[name] < 60) return;
    lastPlay[name] = t;
    const fn = SOUNDS[name];
    if (fn) fn();
  },
  intro() { startBed('intro'); },
  menu() { startBed('menu'); },
  stopBed
};
