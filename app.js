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

// the intro's Sound button: visible the whole time, it turns sound on and off
const prompt = $('sound-prompt');
function hidePrompt() {                // (keeps its label in sync with the sound state)
  prompt.lastChild.nodeValue = audio.enabled ? 'Sound on' : 'Sound off';
  prompt.setAttribute('aria-pressed', String(audio.enabled));
  prompt.classList.toggle('on', audio.enabled);
}
function enableSound() {
  if (audio.enabled) return;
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
  else enableSound();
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

  // ---- the hands: dark, sculpted hands with forearms, reaching in from the
  // edges of the sheet. A few poses (open, clawing, gripping) are painted once
  // with light from the upper left, then placed many times.
  const HW = 300, HH = 460, WRIST = [150, 330];
  function paintHand(curl, spread, seed) {
    const rnd = rng(seed);
    const c = document.createElement('canvas'); c.width = HW; c.height = HH;
    const g = c.getContext('2d');
    g.lineCap = 'round'; g.lineJoin = 'round';
    const skin = (x0, y0, x1, y1) => {                    // shading across a limb: lit edge, body, shadow edge
      const gr = g.createLinearGradient(x0, y0, x1, y1);
      gr.addColorStop(0, '#9a92a2'); gr.addColorStop(0.18, '#5d5664'); gr.addColorStop(0.55, '#38333e'); gr.addColorStop(1, '#141217');
      return gr;
    };
    // one limb segment: a tapered capsule shaded across its width
    function segment(x, y, ang, len, w0, w1) {
      const dx = Math.sin(ang), dy = -Math.cos(ang), nx = -dy, ny = dx;
      const ex = x + dx * len, ey = y + dy * len;
      g.beginPath();
      g.moveTo(x + nx * w0 / 2, y + ny * w0 / 2);
      g.lineTo(ex + nx * w1 / 2, ey + ny * w1 / 2);
      g.arc(ex, ey, w1 / 2, ang, ang + Math.PI, true);
      g.lineTo(x - nx * w0 / 2, y - ny * w0 / 2);
      g.arc(x, y, w0 / 2, ang + Math.PI, ang, true);
      g.closePath();
      g.fillStyle = skin(x - nx * w0 / 2, y - ny * w0 / 2, x + nx * w0 / 2, y + ny * w0 / 2);
      g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 1; g.stroke();
      return [ex, ey];
    }
    // forearm, sinking back into the dark
    const fa = g.createLinearGradient(104, 0, 196, 0);
    fa.addColorStop(0, '#7d7585'); fa.addColorStop(0.25, '#423c48'); fa.addColorStop(0.7, '#25212a'); fa.addColorStop(1, '#0d0c10');
    g.beginPath(); g.moveTo(122, 320); g.bezierCurveTo(118, 380, 114, 420, 112, 460); g.lineTo(190, 460); g.bezierCurveTo(188, 420, 184, 380, 180, 320); g.closePath();
    g.fillStyle = fa; g.fill();
    // the palm
    g.beginPath(); g.moveTo(120, 348); g.bezierCurveTo(104, 306, 100, 264, 112, 236); g.lineTo(190, 240); g.bezierCurveTo(198, 272, 194, 310, 180, 348); g.closePath();
    g.fillStyle = skin(100, 0, 198, 0); g.fill();
    // tendons on the back of the hand
    g.strokeStyle = 'rgba(160,150,170,0.08)'; g.lineWidth = 2.5;
    [[122, 322, 120, 248], [140, 326, 138, 242], [158, 326, 160, 244], [175, 322, 180, 250]].forEach(([a, b, c2, d]) => { g.beginPath(); g.moveTo(a, b); g.quadraticCurveTo((a + c2) / 2 - 3, (b + d) / 2, c2, d); g.stroke(); });
    // fingers: three bones each, curling at every joint; nails catch the light
    const bases = [[117, 242, -0.18, 1.0], [139, 234, -0.05, 1.12], [161, 236, 0.07, 1.05], [182, 246, 0.22, 0.84]];
    bases.forEach(([x, y, a, k], i) => {
      let ang = a * spread + (rnd() - 0.5) * 0.12, px = x, py = y;
      const bend = curl * (0.75 + rnd() * 0.5);
      const lens = [54 * k, 36 * k, 26 * k], ws = [22, 18.5, 15.5];      // long, thin fingers
      lens.forEach((len, j) => {
        const shorten = 1 - Math.min(0.55, bend * 0.38 * (j + 1));      // curling toward you foreshortens the bone
        [px, py] = segment(px, py, ang, len * shorten, ws[j], j < 2 ? ws[j + 1] : ws[j] * 0.9);
        if (j < 2) { g.fillStyle = 'rgba(200,190,210,0.09)'; g.beginPath(); g.ellipse(px - ws[j] * 0.12, py, ws[j] * 0.34, ws[j] * 0.16, ang, 0, Math.PI * 2); g.fill(); }   // knuckle sheen
        ang += bend * (0.42 + j * 0.12) * (i < 2 ? 1 : -1) * 0.35;      // curled fingers close in toward the middle
      });
      g.save(); g.translate(px, py); g.rotate(ang);                          // the nail
      g.fillStyle = 'rgba(170,160,175,0.55)'; g.beginPath(); g.ellipse(0, -3, 5, 6.5, 0, 0, Math.PI * 2); g.fill();
      g.restore();
    });
    // the thumb, reaching across
    let tx = 112, ty = 300, ta = -0.95 + curl * 0.5;
    [[38, 25, 21], [29, 21, 17]].forEach(([len, w0, w1], j) => { [tx, ty] = segment(tx, ty, ta, len * (1 - curl * 0.25 * (j + 1)), w0, w1); ta += 0.35 + curl * 0.4; });
    g.fillStyle = 'rgba(170,160,175,0.5)'; g.beginPath(); g.ellipse(tx, ty, 5, 6, ta, 0, Math.PI * 2); g.fill();
    // the forearm sinks back into the dark
    g.globalCompositeOperation = 'destination-out';
    const fade = g.createLinearGradient(0, 350, 0, 460); fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,1)');
    g.fillStyle = fade; g.fillRect(0, 350, HW, 110);
    g.globalCompositeOperation = 'source-over';
    // light from the upper left, shadow to the lower right
    g.globalCompositeOperation = 'source-atop';
    const lit = g.createLinearGradient(40, 120, 260, 420);
    lit.addColorStop(0, 'rgba(255,240,225,0.12)'); lit.addColorStop(0.5, 'rgba(0,0,0,0)'); lit.addColorStop(1, 'rgba(0,0,0,0.45)');
    g.fillStyle = lit; g.fillRect(0, 0, HW, HH);
    g.globalCompositeOperation = 'source-over';
    return c;
  }
  let POSES = null;
  // a seeded random, so each missing address gets its own crowd (and it stays put on resize)
  function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const seedOf = (str) => { let h = 2166136261; for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h; };
  // place a hand so its wrist sits at (x, y) and its fingers point along `ang`
  function place(pose, x, y, ang, sc, flip, alpha) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.scale(sc * flip, sc);
    ctx.globalAlpha = alpha * 0.8; ctx.filter = 'blur(6px)'; ctx.drawImage(pose, -WRIST[0] + 10, -WRIST[1] + 14);   // its shadow on the cloth
    ctx.filter = 'none'; ctx.globalAlpha = alpha; ctx.drawImage(pose, -WRIST[0], -WRIST[1]);
    ctx.restore(); ctx.globalAlpha = 1;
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
    if (!POSES) POSES = [[0.1, 1.25, 1], [0.45, 1.0, 2], [0.8, 0.85, 3], [1.1, 0.7, 4], [0.3, 1.4, 5]].map(([cu, sp, sd]) => paintHand(cu, sp, sd));
    const rnd = rng(seedOf(rawPath));
    const box = contentBox();
    const inBox = (x, y, pad = 0) => x > box.x0 - pad && x < box.x1 + pad && y > box.y0 - pad && y < box.y1 + pad;
    // the weave
    for (let y = 0; y < H; y += 3) { ctx.fillStyle = `rgba(241, 230, 214, ${0.035 + 0.03 * Math.sin(y * 0.7) ** 2})`; ctx.fillRect(0, y, W, 1); }
    for (let x = 0; x < W; x += 3) { ctx.fillStyle = `rgba(241, 230, 214, ${0.025 + 0.025 * Math.cos(x * 0.9) ** 2})`; ctx.fillRect(x, 0, 1, H); }
    // hands crowd in from every edge, reaching for the middle, in layers
    const cx = W / 2, cy = H * 0.48;
    const base = Math.max(0.36, Math.min(0.78, Math.min(W, H) / 900));
    const per = W < 600 ? 3 : 5;                                  // hands per edge
    const spots = [];
    [[0, 1], [1, 0], [0, -1], [-1, 0]].forEach(([ex, ey], edge) => {   // left, top, right, bottom
      const along = edge % 2 === 0 ? H : W;
      const count = edge % 2 === 0 ? per + 1 : per;
      for (let i = 0; i < count; i++) {
        const t = (i + 0.2 + rnd() * 0.6) / count;
        const x = edge === 0 ? -20 : edge === 2 ? W + 20 : t * W;
        const y = edge === 1 ? -20 : edge === 3 ? H + 20 : t * along;
        spots.push([x, y]);
      }
    });
    const hands = [];
    spots.forEach(([x0, y0]) => {
      for (let layer = 0; layer < 2; layer++) {
        const reach = (0.12 + rnd() * 0.16) * Math.min(W, H) * (layer ? 1.35 : 1);
        const ang0 = Math.atan2(cy - y0, cx - x0);
        const ang = ang0 + (rnd() - 0.5) * 0.7;
        const x = x0 + Math.cos(ang) * reach, y = y0 + Math.sin(ang) * reach;
        hands.push({ x, y, ang: ang + Math.PI / 2, sc: base * (0.75 + rnd() * 0.45) * (layer ? 0.85 : 1), flip: rnd() < 0.5 ? -1 : 1,
          pose: POSES[Math.floor(rnd() * POSES.length)], a: layer ? 0.6 : 0.95, layer });
      }
    });
    hands.sort((a, b) => b.layer - a.layer);                       // the far layer first
    hands.forEach((h) => place(h.pose, h.x, h.y, h.ang, h.sc, h.flip, h.a * (inBox(h.x, h.y) ? 0.5 : 1)));
    // the words: written along the arms, and a few loose on the cloth, never behind the page's own text
    const words = [...WORDS];
    if (rawPath !== '/') words.push(shownPath.toUpperCase(), shownPath.toUpperCase());
    for (let i = words.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [words[i], words[j]] = [words[j], words[i]]; }
    const fs = Math.max(12, Math.min(24, W / 56));
    const boxes = [];
    const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    const want = W < 600 ? 7 : 14;
    let placed = 0, wi = 0;
    const order = [...hands.filter((h) => !h.layer), ...hands.filter((h) => h.layer)];
    for (let tries = 0; placed < want && tries < order.length + 120; tries++) {
      const word = words[wi % words.length];
      const h = order[tries];
      let x, y, rot, size;
      if (h) {                                                       // along the forearm, just behind the wrist
        const back = 70 * h.sc;
        x = h.x - Math.cos(h.ang - Math.PI / 2) * back; y = h.y - Math.sin(h.ang - Math.PI / 2) * back;
        rot = h.ang - Math.PI / 2; if (Math.cos(rot) < 0) rot += Math.PI;
        size = Math.max(10, fs * 0.8 * (h.sc / base));
      } else {
        x = rnd() * W; y = rnd() * H; rot = (rnd() - 0.5) * 0.5; size = fs * (0.8 + rnd() * 0.5);
      }
      ctx.font = `600 ${size}px Oswald, Impact, sans-serif`;
      const half = (ctx.measureText(word).width * 1.12) / 2 + 6;
      const hx = Math.abs(Math.cos(rot)) * half + size * 0.6, hy = Math.abs(Math.sin(rot)) * half + size * 0.6;
      if (x - hx < 6 || x + hx > W - 6 || y - hy < 6 || y + hy > H - 6) continue;
      if (inBox(x - hx, y, 0) || inBox(x + hx, y, 0) || inBox(x, y - hy, 0) || inBox(x, y + hy, 0) || inBox(x, y, 0)) continue;
      const bb = { x0: x - hx, x1: x + hx, y0: y - hy, y1: y + hy };
      if (boxes.some((q) => overlap(bb, q) > 0.2 * Math.min((bb.x1 - bb.x0) * (bb.y1 - bb.y0), (q.x1 - q.x0) * (q.y1 - q.y0)))) continue;
      boxes.push(bb);
      scrawl(word, x, y, size, rot, rnd() < 0.78 ? `rgba(255, 92, 97, ${0.7 + rnd() * 0.25})` : `rgba(241, 230, 214, ${0.45 + rnd() * 0.2})`, rnd);
      placed++; wi++;
    }
    L.r = Math.max(150, Math.min(280, Math.min(W, H) * 0.42));
    gate.style.setProperty('--lr', `${Math.round(L.r)}px`);
  }
  let shownX = -1, shownY = -1;
  function apply() {                                    // only touch the style when the light actually moved
    const x = Math.round(L.x), y = Math.round(L.y);
    if (x === shownX && y === shownY) return;
    shownX = x; shownY = y;
    gate.style.setProperty('--lx', `${x}px`);
    gate.style.setProperty('--ly', `${y}px`);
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
  let resizeT = 0;                                     // the wall is heavy to paint: redraw once resizing settles
  window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (running) draw(); }, 160); });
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
