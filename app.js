/**
 * STATION 404 — the flow controller.
 *
 *   open the site → THE GATE (a plain 404, a jump-scare warning, and a choice)
 *     → "Go to the new world": the intro (Three.js), then the dashboard
 *     → "Skip the jump scare": the same intro without the attack, then the dashboard
 *     → Home: the dashboard (/#games opens it directly)
 *   dashboard → briefing → game
 *
 * Sound is off until the visitor presses a Sound button (on the gate, in the
 * intro's corner line, or in the top bar). Tapping anywhere else never turns
 * it on. Reduced motion or no WebGL skips the gate and the intro.
 *
 * Heavy modules load with import() only when needed, so the 404 response and
 * first paint stay light. The top bar (plain explanation, Sound/volume, Back,
 * Home) is always on screen.
 */
import { audio } from '/game/audio.js';

const $ = (id) => document.getElementById(id);
const body = document.body;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const live = $('sr-live');
const announce = (t) => { live.textContent = ''; setTimeout(() => { live.textContent = t; }, 40); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const webgl = () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } };

// ---- the missing path, in plain words
const rawPath = location.pathname.replace(/\/+$/, '') || '/';
let shownPath = rawPath;
try { shownPath = decodeURIComponent(rawPath); } catch (e) { /* keep raw */ }
$('missing-path').textContent = shownPath.length > 40 ? shownPath.slice(0, 37) + '…' : shownPath;
if ($('gate-path')) $('gate-path').textContent = shownPath.length > 60 ? shownPath.slice(0, 57) + '…' : shownPath;

// ---- sound: toggle + volume
const soundBtn = $('sound-toggle');
const volume = $('volume');
const gateSound = $('gate-sound');
function syncSound() {
  soundBtn.setAttribute('aria-pressed', String(audio.enabled));
  soundBtn.textContent = audio.enabled ? 'Sound on' : 'Sound off';
  gateSound.setAttribute('aria-pressed', String(audio.enabled));
  gateSound.classList.toggle('on', audio.enabled);
  gateSound.querySelector('.gate-sound-label').textContent = audio.enabled ? 'Sound on' : 'Sound off';
}
gateSound.addEventListener('click', () => {
  audio.setEnabled(!audio.enabled);
  syncSound();
  if (audio.enabled) audio.play('ui');
});
soundBtn.addEventListener('click', () => {
  audio.setEnabled(!audio.enabled);
  if (audio.enabled) startBedForScene();
  syncSound();
  hidePrompt();
  audio.play('ui');
});
// the ambience that belongs to the current scene
function startBedForScene() {
  if (body.classList.contains('state-intro') && intro) audio.intro();
  else if (body.classList.contains('state-menu')) audio.menu();
}
volume.addEventListener('input', () => {
  audio.setVolume(volume.value / 100);
  if (!audio.enabled && volume.value > 0) { audio.setEnabled(true); startBedForScene(); syncSound(); hidePrompt(); }
});
syncSound();

// ---- back: inside a game or briefing → game select; otherwise browser back (or home)
$('back-btn').addEventListener('click', () => {
  if (body.classList.contains('state-lost')) { goHome(); return; }
  if (current) { exitGame(); return; }
  if (!$('brief').hidden) { closeBrief(); return; }
  if (document.referrer && history.length > 1) {
    const here = location.href;
    history.back();
    setTimeout(() => { if (location.href === here) location.href = '/'; }, 400);
  } else {
    location.href = '/';
  }
});

// ---- Exit: from anywhere after the intro → a plain "404 · Page not found" screen
$('exit-btn').addEventListener('click', async () => {
  audio.play('ui');
  audio.stopBed(0.6);
  await withCurtain(() => {
    if (current) { const g = current; current = null; g.destroy(); gameRoot.innerHTML = ''; }
    briefing = null;
    gameSec.hidden = true;
    $('brief').hidden = true;
    menu.hidden = true;
    menu.classList.remove('in');
    $('lost').hidden = false;
    body.classList.remove('state-menu', 'state-game', 'state-intro');
    body.classList.add('state-lost');
  });
  $('lost-title').focus({ preventScroll: true });
  announce('Page not found. This page does not exist.');
});

// ---- Home: always the games dashboard (in place, no reload)
async function goHome(e) {
  if (e) e.preventDefault();
  // on a missing URL, Home really leaves it: the site root (HTTP 200) opens on the games
  if (rawPath !== '/') { location.href = '/#games'; return; }
  if (body.classList.contains('state-intro')) { skipIntro(); return; }
  if (current) { await exitGame(); return; }
  if (!$('brief').hidden) { await closeBrief(); return; }
  if (body.classList.contains('state-lost')) {
    await withCurtain(() => { $('lost').hidden = true; body.classList.remove('state-lost'); body.classList.add('state-menu'); menu.hidden = false; renderBests(); });
    requestAnimationFrame(() => menu.classList.add('in'));
    $('menu-title').focus({ preventScroll: true });
    if (audio.enabled) audio.menu();
    return;
  }
  if (!menuShown) showMenu();
  else $('menu-title').focus({ preventScroll: true });
}
$('home-btn').addEventListener('click', goHome);
$('mini-home').addEventListener('click', goHome);
$('mini-back').addEventListener('click', () => $('back-btn').click());
// Exit shows a plain "404 · Page not found" screen: that only makes sense on a missing page
if (rawPath === '/') $('exit-btn').style.display = 'none';
$('brand-link').addEventListener('click', goHome);

// ---- curtain (smooth cuts between scenes)
const curtain = $('curtain');
async function withCurtain(fn) {
  if (reducedMotion) { await fn(); return; }
  curtain.classList.add('on');
  await wait(550);
  await fn();
  await wait(50);
  curtain.classList.remove('on');
}

// ---------------------------------------------------------------- intro (the entry)
let intro = null;
let skipRequested = false;
let introStarted = false;

// sound: one tap/key anywhere switches it on (the browser's required gesture)
const prompt = $('sound-prompt');
// the intro's Sound button stays visible the whole time: it is also the mute
function hidePrompt() {
  prompt.lastChild.nodeValue = audio.enabled ? 'Sound on' : 'Sound off';
  prompt.setAttribute('aria-pressed', String(audio.enabled));
  prompt.classList.toggle('on', audio.enabled);
}
function enableSoundFromGesture(e) {
  if (audio.enabled || !body.classList.contains('state-intro')) return;
  if (e && e.type === 'keydown' && (e.key === 'Escape' || e.key === 'Tab')) return;
  if (e && e.target && e.target.closest && e.target.closest('#skip-intro, #mini-home, #mini-back, #sound-prompt, .topbar')) return;
  audio.setEnabled(true);
  startBedForScene();
  syncSound();
  hidePrompt();
}
// Sound only ever starts from a Sound button (never from a stray tap). Once it
// is on, every tap, click or key re-unlocks audio if the phone suspended it
// (iOS does this often); unlock() does nothing while sound is off.
['pointerup', 'touchend', 'click', 'keydown'].forEach((t) => window.addEventListener(t, () => audio.unlock(), { capture: true, passive: true }));
// iPhones mute web audio while the ring/silent switch is on: say so, once sound is on
const iOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (iOS) {
  const foot = document.querySelector('.menu-foot');
  if (foot) foot.insertAdjacentHTML('afterend', '<p class="menu-foot">No sound on iPhone? Switch off silent mode (the switch on the side).</p>');
}
prompt.addEventListener('click', () => {
  if (audio.enabled) { audio.setEnabled(false); syncSound(); hidePrompt(); }
  else enableSoundFromGesture(null);
});

// ---- the gate: nothing plays until the visitor chooses
let noScare = false;                 // "Skip the jump scare", remembered for this visit only
function showGate() {
  body.classList.remove('state-intro');
  body.classList.add('state-gate');
  $('gate').hidden = false;
  gateLight.start();
  $('gate-go').focus({ preventScroll: true });
  announce(`${rawPath === '/' ? 'Station 404.' : `Page not found: nothing exists at ${shownPath}. The link may be old, or the address may have a typo.`} The next part has a jump scare. Choose Go to the new world, or Skip the jump scare to watch it without the attack. Home and Back are below.`);
}
function leaveGate() {
  gateLight.stop();
  $('gate').hidden = true;
  body.classList.remove('state-gate');
}
$('gate-go').addEventListener('click', () => { noScare = false; leaveGate(); runIntro(); });
$('gate-noscare').addEventListener('click', () => { noScare = true; leaveGate(); runIntro(); });
$('gate-home').addEventListener('click', goHome);
$('gate-back').addEventListener('click', () => $('back-btn').click());

// ---- the gate's light: your pointer (or finger, or keyboard focus) is a warm
// light on the sheet behind the page. Under it: the weave, many handprints
// pressed from the other side, and words scrawled in red and pale ink (some in
// the palms, one of them the address you typed). Decoration only; every word
// and button on the gate stays fully readable without it.
const gateLight = (() => {
  const gate = $('gate'), cv = $('gate-sheet');
  if (!gate || !cv) return { start() {}, stop() {} };
  const ctx = cv.getContext('2d');
  let W = 0, H = 0, raf = 0, idleT = 0, lastMove = 0, running = false;
  const L = { x: 0.5, y: 0.4, tx: 0.5, ty: 0.4 };     // in px once sized

  // ---- one handprint, drawn once at high resolution, then stamped many times
  // (fingers with joints and tapered tips, an angled thumb, palm lines, finger
  // whorls, and a patchy print where the cloth took more or less of it)
  const HW = 260, HH = 350;
  function makeHand() {
    const c = document.createElement('canvas'); c.width = HW; c.height = HH;
    const g = c.getContext('2d');
    const fingers = [            // base x, base y, angle (rad from vertical), length, width
      [99, 196, -0.15, 92, 23], [123, 188, -0.02, 106, 24], [147, 191, 0.1, 97, 23], [169, 203, 0.24, 75, 20]
    ];
    const thumb = [86, 268, -0.95, 80, 27];
    const capsule = ([x, y, a, len, w]) => {
      g.save(); g.translate(x, y); g.rotate(a);
      const t = w * 0.86;
      g.beginPath();
      g.moveTo(-w / 2, 8);
      g.lineTo(-t / 2, -len + t / 2);
      g.arc(0, -len + t / 2, t / 2, Math.PI, 0);
      g.lineTo(w / 2, 8);
      g.closePath();
      g.restore();
    };
    // the silhouette
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(104, 345);
    g.bezierCurveTo(86, 318, 74, 280, 78, 236);
    g.bezierCurveTo(80, 212, 88, 196, 100, 188);
    g.lineTo(176, 196);
    g.bezierCurveTo(188, 218, 190, 262, 182, 296);
    g.bezierCurveTo(176, 322, 166, 338, 160, 346);
    g.closePath(); g.fill();
    [...fingers, thumb].forEach((f) => { capsule(f); g.fill(); });
    // what the print did not take: the hollow of the palm, palm lines, finger
    // joints, fingertip whorls, patchiness (pads and the heel press hardest)
    g.globalCompositeOperation = 'destination-out';
    const hollow = g.createRadialGradient(134, 258, 4, 134, 258, 58);
    hollow.addColorStop(0, 'rgba(0,0,0,0.72)'); hollow.addColorStop(0.6, 'rgba(0,0,0,0.38)'); hollow.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = hollow; g.fillRect(0, 0, HW, HH);
    [...fingers, thumb].forEach(([x, y, a, len]) => {                                                    // between the joints the skin barely touches
      g.save(); g.translate(x, y); g.rotate(a);
      const mid = g.createRadialGradient(0, -len * 0.5, 1, 0, -len * 0.5, len * 0.26);
      mid.addColorStop(0, 'rgba(0,0,0,0.42)'); mid.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = mid; g.fillRect(-30, -len, 60, len); g.restore();
    });
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 1.8;
    g.beginPath(); g.moveTo(92, 238); g.bezierCurveTo(120, 226, 150, 224, 180, 232); g.stroke();        // heart line
    g.beginPath(); g.moveTo(88, 252); g.bezierCurveTo(116, 246, 140, 252, 160, 268); g.stroke();       // head line
    g.beginPath(); g.moveTo(98, 226); g.bezierCurveTo(98, 270, 108, 306, 124, 334); g.stroke();        // life line
    g.lineWidth = 1; g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.beginPath(); g.moveTo(132, 330); g.bezierCurveTo(134, 300, 138, 272, 140, 246); g.stroke();      // fate line
    [...fingers, thumb].forEach(([x, y, a, len, w], i) => {
      g.save(); g.translate(x, y); g.rotate(a);
      g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 1.3;
      (i === 4 ? [0.45] : [0.36, 0.66]).forEach((k) => {                                              // joint creases
        g.beginPath(); g.moveTo(-w * 0.42, -len * k); g.quadraticCurveTo(0, -len * k + 3, w * 0.42, -len * k); g.stroke();
      });
      g.strokeStyle = 'rgba(0,0,0,0.42)'; g.lineWidth = 0.9;                                             // whorl on the pad
      for (let r = 2; r < w * 0.42; r += 2.2) { g.beginPath(); g.ellipse(0, -len * 0.84, r, r * 1.35, 0, 0, Math.PI * 2); g.stroke(); }
      g.restore();
    });
    for (let i = 0; i < 1400; i++) {                                                                     // patchy ink, fine grain
      g.fillStyle = `rgba(0,0,0,${0.1 + Math.random() * 0.45})`;
      g.beginPath(); g.arc(Math.random() * HW, Math.random() * HH, 0.4 + Math.random() * 1.6, 0, 6.3); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    // soft, uneven edges: the cloth wicks the print outward
    const soft = document.createElement('canvas'); soft.width = HW; soft.height = HH;
    const sg = soft.getContext('2d'); sg.filter = 'blur(1.4px)'; sg.drawImage(c, 0, 0); sg.filter = 'none'; sg.globalAlpha = 0.85; sg.drawImage(c, 0, 0);
    g.clearRect(0, 0, HW, HH); g.drawImage(soft, 0, 0);
    g.globalCompositeOperation = 'source-over';
    // a pale print and a dark copy for the shadow it throws
    const tint = (col) => { const t = document.createElement('canvas'); t.width = HW; t.height = HH; const q = t.getContext('2d'); q.drawImage(c, 0, 0); q.globalCompositeOperation = 'source-in'; q.fillStyle = col; q.fillRect(0, 0, HW, HH); return t; };
    return { pale: tint('#f1e6d6'), dark: tint('#000'), palm: [131, 270] };
  }
  let HAND = null;
  // a seeded random, so each missing address gets its own wall (and it stays put on resize)
  function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const seedOf = (str) => { let h = 2166136261; for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h; };
  function stamp(x, y, sc, rot, flip, a, smear) {
    const drawOne = (dx, dy, alpha) => {
      ctx.save(); ctx.translate(x + dx, y + dy); ctx.rotate(rot); ctx.scale(sc * flip, sc);
      ctx.globalAlpha = alpha * 0.9; ctx.filter = 'blur(3px)'; ctx.drawImage(HAND.dark, -HW / 2 + 5, -HH + 7);
      ctx.globalAlpha = alpha; ctx.filter = 'blur(0.5px)'; ctx.drawImage(HAND.pale, -HW / 2, -HH);
      ctx.restore();
    };
    if (smear) for (let k = 5; k >= 1; k--) drawOne(0, k * 9 * sc, a * 0.22);   // dragged down the cloth
    drawOne(0, 0, a);
    ctx.filter = 'none'; ctx.globalAlpha = 1;
  }
  // shaky handwriting: every letter on its own slant and baseline
  function scrawl(text, x, y, size, rot, color, rnd) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ctx.font = `600 ${size}px Oswald, Impact, sans-serif`;
    ctx.fillStyle = color; ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width * 1.12;
    let cx = -w / 2;
    for (const ch of text) {
      ctx.save(); ctx.translate(cx, (rnd() - 0.5) * size * 0.14); ctx.rotate((rnd() - 0.5) * 0.16);
      ctx.fillText(ch, 0, 0); ctx.restore();
      cx += ctx.measureText(ch).width * 1.12;
    }
    ctx.restore();
    return w;
  }
  function contentBox() {
    const g = gate.getBoundingClientRect();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    gate.querySelectorAll('.gate-404, .gate-title, .gate-text, .gate-warn, .gate-actions, .gate-links').forEach((e) => {
      const b = e.getBoundingClientRect(); if (!b.width) return;
      x0 = Math.min(x0, b.left - g.left); y0 = Math.min(y0, b.top - g.top); x1 = Math.max(x1, b.right - g.left); y1 = Math.max(y1, b.bottom - g.top);
    });
    return { x0: x0 - 14, y0: y0 - 10, x1: x1 + 14, y1: y1 + 10 };
  }
  const WORDS = ['LET ME OUT', 'DON’T TURN AROUND', 'YOU’RE NOT THE FIRST', 'IT IS BEHIND THE SHEET', 'STAY', 'WHERE DID THE PAGE GO',
    'IT KNOWS YOUR PATH', 'LOST', 'HELP', 'NOT FOUND', 'STILL HERE', 'BEHIND YOU', 'NO WAY BACK', '404', 'WE WERE PAGES TOO', 'KEEP THE LIGHT ON'];
  function draw() {
    const r = gate.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width; H = r.height;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!HAND) HAND = makeHand();
    const rnd = rng(seedOf(rawPath));
    const box = contentBox();
    const inBox = (x, y, pad = 0) => x > box.x0 - pad && x < box.x1 + pad && y > box.y0 - pad && y < box.y1 + pad;
    // the weave
    for (let y = 0; y < H; y += 3) { ctx.fillStyle = `rgba(241, 230, 214, ${0.035 + 0.03 * Math.sin(y * 0.7) ** 2})`; ctx.fillRect(0, y, W, 1); }
    for (let x = 0; x < W; x += 3) { ctx.fillStyle = `rgba(241, 230, 214, ${0.025 + 0.025 * Math.cos(x * 0.9) ** 2})`; ctx.fillRect(x, 0, 1, H); }
    // folds: the sheet hangs, so long soft diagonals
    for (let i = 0; i < 6; i++) {
      const x0 = (i / 5) * W, g = ctx.createLinearGradient(x0 - 80, 0, x0 + 80, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(0,0,0,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.save(); ctx.translate(x0, 0); ctx.rotate(0.08); ctx.fillRect(-80, -50, 160, H + 100); ctx.restore();
    }
    // many hands, pressed from the other side, overlapping where they crowded
    const base = Math.max(0.3, Math.min(0.62, Math.min(W, H) / 1250));
    const n = Math.round(Math.max(14, Math.min(24, (W * H) / 42000)));
    const palms = [];
    for (let i = 0; i < n; i++) {
      // half of them crowd in clusters, the rest anywhere
      let x, y;
      if (i % 2 && palms.length) { const p = palms[Math.floor(rnd() * palms.length)]; x = p.x + (rnd() - 0.5) * 280 * base; y = p.y + (rnd() - 0.5) * 240 * base + HH * base * 0.5; }
      else {                                                       // a jittered grid, so every part of the sheet has some
        const cols = W > 700 ? 4 : 2, rows = Math.ceil(n / 2 / cols), k = Math.floor(i / 2);
        x = ((k % cols) + 0.15 + rnd() * 0.7) * (W / cols);
        y = (Math.floor(k / cols) % rows + 0.25 + rnd() * 0.7) * (H / rows) + HH * base * 0.45;
      }
      const sc = base * (0.7 + rnd() * 0.5) * (rnd() < 0.15 ? 0.62 : 1);     // a few small hands
      const rot = (rnd() - 0.5) * 1.3 + (rnd() < 0.1 ? Math.PI : 0);
      const flip = rnd() < 0.5 ? -1 : 1;
      const a = (0.13 + rnd() * 0.1) * (inBox(x, y - HH * sc * 0.5) ? 0.45 : 1);
      stamp(x, y, sc, rot, flip, a, rnd() < 0.18);
      // where its palm ended up (for words written inside it)
      const ox = (HAND.palm[0] - HW / 2) * sc * flip, oy = (HAND.palm[1] - HH) * sc;
      palms.push({ x: x + ox * Math.cos(rot) - oy * Math.sin(rot), y: y + ox * Math.sin(rot) + oy * Math.cos(rot), rot, sc });
    }
    // words: scrawled across the sheet and inside the palms, never behind the page's own text
    const words = [...WORDS];
    if (rawPath !== '/') words.push(shownPath.toUpperCase(), shownPath.toUpperCase());
    for (let i = words.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [words[i], words[j]] = [words[j], words[i]]; }
    const fs = Math.max(12, Math.min(26, W / 52));
    let placed = 0;
    const want = W < 600 ? 6 : Math.round(Math.max(9, Math.min(16, (W * H) / 62000)));
    const boxes = [];
    const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    for (let tries = 0; placed < want && tries < 240; tries++) {
      const word = words[placed % words.length];
      const p = tries % 3 === 0 && palms.length ? palms[Math.floor(rnd() * palms.length)] : null;
      const x = p ? p.x : rnd() * W, y = p ? p.y : rnd() * H;
      const size = p ? Math.max(10, fs * 0.7 * (p.sc / base)) : fs * (0.75 + rnd() * 0.6);
      ctx.font = `600 ${size}px Oswald, Impact, sans-serif`;
      const half = (ctx.measureText(word).width * 1.12) / 2 + 6;
      if (x - half < 8 || x + half > W - 8 || y < size * 1.4 || y > H - size * 1.2) continue;
      if (inBox(x - half, y, size) || inBox(x + half, y, size) || inBox(x, y, size)) continue;
      // words may touch and cross a little (they were written over each other), never pile up
      const bb = { x0: x - half, x1: x + half, y0: y - size * 0.7, y1: y + size * 0.7 };
      if (boxes.some((q) => overlap(bb, q) > 0.22 * Math.min((bb.x1 - bb.x0) * (bb.y1 - bb.y0), (q.x1 - q.x0) * (q.y1 - q.y0)))) continue;
      boxes.push(bb);
      const red = rnd() < 0.68;
      const tilt = Math.max(-0.32, Math.min(0.32, p ? Math.atan2(Math.sin(p.rot), Math.cos(p.rot)) * 0.4 : (rnd() - 0.5) * 0.5));
      scrawl(word, x, y, size, tilt,
        red ? `rgba(255, 92, 97, ${0.6 + rnd() * 0.25})` : `rgba(241, 230, 214, ${0.32 + rnd() * 0.2})`, rnd);
      placed++;
    }
    L.r = Math.max(150, Math.min(280, Math.min(W, H) * 0.42));
    gate.style.setProperty('--lr', `${Math.round(L.r)}px`);
  }
  function apply() {
    gate.style.setProperty('--lx', `${Math.round(L.x)}px`);
    gate.style.setProperty('--ly', `${Math.round(L.y)}px`);
  }
  function tick(now) {
    if (!running) return;
    raf = requestAnimationFrame(tick);
    if (!reducedMotion && now - lastMove > 3500) {           // nobody is holding the light: it drifts
      idleT += 0.006;
      L.tx = W * (0.5 + 0.36 * Math.sin(idleT * 1.3));
      L.ty = H * (0.5 + 0.34 * Math.sin(idleT * 0.9 + 1.2));
    }
    const k = reducedMotion ? 1 : 0.14;
    L.x += (L.tx - L.x) * k; L.y += (L.ty - L.y) * k;
    apply();
  }
  const aim = (x, y) => { const r = gate.getBoundingClientRect(); L.tx = x - r.left; L.ty = y - r.top; lastMove = performance.now(); };
  gate.addEventListener('pointermove', (e) => aim(e.clientX, e.clientY));
  gate.addEventListener('pointerdown', (e) => aim(e.clientX, e.clientY));
  gate.addEventListener('focusin', (e) => { const b = e.target.getBoundingClientRect(); aim(b.left + b.width / 2, b.top + b.height / 2); });
  window.addEventListener('resize', () => { if (running) draw(); });
  return {
    start() {
      if (running) return;
      running = true;
      draw();
      L.x = L.tx = W * 0.5; L.y = L.ty = H * 0.42; apply();
      lastMove = performance.now();
      document.fonts && document.fonts.load('600 20px Oswald').then(() => running && draw()).catch(() => {});
      raf = requestAnimationFrame(tick);
    },
    stop() { running = false; cancelAnimationFrame(raf); }
  };
})();

async function runIntro() {
  if (introStarted) return;          // only ever once per page load
  introStarted = true;
  body.classList.add('state-intro');
  announce(`${noScare ? 'The intro is playing without the jump scare.' : 'The intro is playing.'} Press Escape to skip to the games, or use Home.`);
  if (!webgl()) { showMenu(); return; }
  prompt.hidden = false; hidePrompt();
  try {
    const mod = await import('/game/intro.js');
    if (skipRequested) return;
    const handle = await mod.playIntro($('intro-stage'), { reducedMotion, audio, noScare, onDone: () => { intro = null; showMenu(); } });
    if (skipRequested) { handle.destroy(); return; }   // skipped while still loading
    intro = handle;
  } catch (e) {
    console.error('Intro failed, going straight to the games:', e);
    intro = null;
    showMenu();
  }
}
function skipIntro() {
  if (intro) { const i = intro; intro = null; i.skip(); return; }
  skipRequested = true;
  $('intro-stage').innerHTML = '';
  showMenu();
}
$('skip-intro').addEventListener('click', skipIntro);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && body.classList.contains('state-intro')) { e.preventDefault(); skipIntro(); }
  else if (e.key === 'Escape' && !$('brief').hidden && !current) { e.preventDefault(); closeBrief(); }   // Esc leaves a briefing
});

// ---------------------------------------------------------------- menu
const menu = $('menu');
let menuShown = false;
const readBest = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function renderBests() {
  const g = readBest('eu404_ghost_best');
  const z = readBest('eu404_zombie_best');
  $('best-ghost').textContent = g && g.level ? `Best · level ${g.level} · ${Number(g.score || 0).toLocaleString()} pts · ${fmt(g.time || 0)}` : '';
  $('best-zombie').textContent = z && z.wave ? `Best · wave ${z.wave} · ${Number(z.score || 0).toLocaleString()} pts · ${z.kills || 0} kills` : '';
}
async function showMenu() {
  if (menuShown) return;
  menuShown = true;
  hidePrompt();
  audio.stopBed(1.2);
  audio.play('transmission');        // the signal drifts as the dark gives way to the dashboard
  await withCurtain(() => {
    leaveGate();
    body.classList.remove('state-intro');
    body.classList.add('state-menu');
    $('intro').hidden = true;
    menu.hidden = false;
    renderBests();
  });
  requestAnimationFrame(() => menu.classList.add('in'));
  $('menu-title').focus({ preventScroll: true });
  if (audio.enabled) audio.menu();
  announce('Choose your nightmare: Ghost Escape or Zombie Shooter. Or go home.');
}

// pointer-following light + subtle parallax on each panel
document.querySelectorAll('.nightmare').forEach((panel) => {
  const art = panel.querySelector('.nm-art');
  panel.addEventListener('pointermove', (e) => {
    if (reducedMotion) return;
    const r = panel.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    panel.style.setProperty('--mx', `${x * 100}%`);
    panel.style.setProperty('--my', `${y * 100}%`);
    art.style.setProperty('--px', `${(0.5 - x) * 18}px`);
    art.style.setProperty('--py', `${(0.5 - y) * 12}px`);
  });
  panel.addEventListener('pointerleave', () => { art.style.setProperty('--px', '0px'); art.style.setProperty('--py', '0px'); });
  panel.addEventListener('click', () => openBrief(panel.dataset.game));
});

// ---------------------------------------------------------------- briefing (rules before play)
const touch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
const BRIEFS = {
  ghost: {
    kicker: 'Game 01 · Ghost Escape',
    title: 'Ghost Escape',
    art: '/assets/images/ghost-escape/ghost-card.jpg',
    objective: 'Run the haunted road to the red beacon, and stay ahead of her.',
    rules: [
      'She follows you. If she touches you, the run is over.',
      'Jump logs, broken road and spike traps; go around pits and rocks.',
      'At a fork, read the sign. One road is a dead end: turn back, and she will be waiting near the fork.',
      'Trip over a log and she catches up and takes a heart. Spikes, pits and wisps each cost one too. You have three; clearing a level gives one back.',
      'Levels never end. Each one is harder. The run ends when she catches you or your hearts run out.'
    ],
    desktop: ['<kbd>A</kbd><kbd>D</kbd> or <kbd>←</kbd><kbd>→</kbd>: move', '<kbd>Space</kbd> / <kbd>W</kbd> / <kbd>↑</kbd>: jump', '<kbd>S</kbd> / <kbd>↓</kbd>: turn back (on a dead-end road)', '<kbd>P</kbd> / <kbd>Esc</kbd>: pause'],
    mobile: ['◀ ▶ (hold): move left / right', '▲: jump', '▼: turn back (on a dead-end road)', 'Pause button, top right']
  },
  zombie: {
    kicker: 'Game 02 · Zombie Shooter',
    title: 'Zombie Shooter',
    art: '/assets/images/zombie-shooter/zombie-card.jpg',
    objective: 'Survive as many waves as you can. It is dark: your flashlight is all you have.',
    rules: [
      'Shoot the zombies before they reach you. Head shots count double. Walls stop bullets.',
      'Five buildings have open doors. Three have stairs up to the roof. They can follow you anywhere.',
      'They come from the street, dark alleys, holes in the road, rooftops, and from inside the buildings.',
      'Watch your health; you heal a little after every wave.',
      'Reload when the magazine is empty (12 rounds).',
      'Every wave is bigger. New kinds appear from waves 11, 21 and 31.',
      'A boss every 10 waves, each with its own weakness.'
    ],
    desktop: ['<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / arrows: move · <kbd>Shift</kbd>: sprint · <kbd>Space</kbd>: jump', 'Mouse: aim (the flashlight follows) · <kbd>F</kbd>: flashlight on / off', 'Left click (hold): shoot', '<kbd>R</kbd>: reload · <kbd>Esc</kbd>: pause'],
    mobile: ['Touch the left side and drag: move', 'Drag on the right side: aim (the flashlight follows)', 'FIRE (hold): shoot · JUMP: jump · LIGHT: flashlight on / off', 'R: reload · II: pause']
  }
};
const modules = {};
const loadModule = (which) => (modules[which] = modules[which] || import(which === 'ghost' ? '/game/ghost-escape.js' : '/game/zombie-shooter.js').then((m) => { modules[which + 'Ready'] = m; return m; }));
let briefing = null;

async function openBrief(which) {
  audio.play('ui');
  loadModule(which);                         // preload while the rules are read
  briefing = which;
  const b = BRIEFS[which];
  await withCurtain(() => {
    $('brief-kicker').textContent = b.kicker;
    $('brief-title').textContent = b.title;
    $('brief-objective').textContent = b.objective;
    $('brief-art').style.backgroundImage = `url(${b.art})`;
    $('brief-rules').innerHTML = b.rules.map((r) => `<li>${r}</li>`).join('');
    $('brief-controls-title').textContent = touch ? 'Touch controls' : 'Controls';
    $('brief-controls').innerHTML = (touch ? b.mobile : b.desktop).map((r) => `<li>${r}</li>`).join('');
    menu.hidden = true;
    menu.classList.remove('in');
    $('brief').hidden = false;
  });
  $('brief-title').focus({ preventScroll: true });
  announce(`${b.title}. ${b.objective}`);
}
async function closeBrief() {
  briefing = null;
  await withCurtain(() => { $('brief').hidden = true; menu.hidden = false; renderBests(); });
  requestAnimationFrame(() => menu.classList.add('in'));
  $('menu-title').focus({ preventScroll: true });
}
$('brief-back').addEventListener('click', closeBrief);
$('brief-start').addEventListener('click', () => startGame(briefing));

// ---------------------------------------------------------------- games
const gameSec = $('game');
const gameRoot = $('game-root');
let current = null;
let launching = false;

function createGame(which, mod) {
  const opts = { reducedMotion, audio, onExit: () => exitGame(), autoStart: true };
  if (which === 'ghost') { const g = mod.createGhostEscape(gameRoot, opts); g.play(1, true, true); return g; }
  return mod.createZombieShooter(gameRoot, opts);
}

async function startGame(which) {
  if (launching || current || !which) return;
  if (!webgl()) { announce('This game needs WebGL, which this browser does not provide.'); return; }
  launching = true;
  audio.play('ui');
  audio.stopBed(0.8);
  const ready = modules[which + 'Ready'];
  const show = () => {
    $('brief').hidden = true;
    gameSec.hidden = false;
    body.classList.remove('state-menu');
    body.classList.add('state-game');
  };
  if (ready) {
    // module already loaded: start inside this click (lets the shooter lock the mouse)
    show();
    current = createGame(which, ready);
  } else {
    await withCurtain(async () => { const mod = await loadModule(which); show(); current = createGame(which, mod); });
  }
  announce(which === 'ghost' ? 'Ghost Escape. Level 1.' : 'Zombie Shooter. Wave 1.');
  launching = false;
}

async function exitGame() {
  if (!current) return;
  await withCurtain(() => {
    const g = current;
    current = null;
    g.destroy();
    gameRoot.innerHTML = '';
    gameSec.hidden = true;
    body.classList.remove('state-game');
    body.classList.add('state-menu');
    menu.hidden = false;
    renderBests();
  });
  requestAnimationFrame(() => menu.classList.add('in'));
  $('menu-title').focus({ preventScroll: true });
  if (audio.enabled) audio.menu();
}

// ---------------------------------------------------------------- go
// opening the site shows the gate; /#games (Home), reduced motion or no WebGL
// go straight to the dashboard
if (reducedMotion || !webgl() || location.hash === '#games') showMenu();
else showGate();
