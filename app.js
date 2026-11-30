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
// light on the sheet behind the page. Under it: writing all over the cloth, a
// story in chalk told in numbered pieces, warnings about the two games in red
// ink and notes about lost pages in pencil. Decoration only; every word and
// button on the gate stays fully readable without it.
const gateLight = (() => {
  const gate = $('gate'), cv = $('gate-sheet');
  if (!gate || !cv) return { start() {}, stop() {} };
  const ctx = cv.getContext('2d');
  let W = 0, H = 0, raf = 0, idleT = 0, lastMove = 0, running = false;
  const L = { x: 0.5, y: 0.4, tx: 0.5, ty: 0.4 };     // in px once sized

  // ---- the writing on the wall: a numbered story in chalk, game warnings in red
  // ink, notes about lost pages in pencil, plus chalk rays, circles and arrows.
  // Seeded by the missing path, so each address gets its own wall (and it stays put).
  function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const seedOf = (str) => { let h = 2166136261; for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h; };
  function contentBox() {
    const g = gate.getBoundingClientRect();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    gate.querySelectorAll('.gate-404, .gate-title, .gate-text, .gate-warn, .gate-actions, .gate-links').forEach((e) => {
      const b = e.getBoundingClientRect(); if (!b.width) return;
      x0 = Math.min(x0, b.left - g.left); y0 = Math.min(y0, b.top - g.top); x1 = Math.max(x1, b.right - g.left); y1 = Math.max(y1, b.bottom - g.top);
    });
    return { x0: x0 - 14, y0: y0 - 10, x1: x1 + 14, y1: y1 + 10 };
  }
  const STORY_LONG = ['I FOLLOWED A LINK THAT WENT NOWHERE…', '…THE PAGE WAS GONE. ONLY THE SHEET WAS LEFT.', 'I PUT MY HAND ON IT.',
    'SOMETHING PUT ITS HAND BACK.', 'IT PULLED THE OTHERS THROUGH.', 'KEEP YOUR LIGHT ON. THEY DON’T LIKE IT.', 'IT’S ALREADY BEHIND YOU.'];
  const STORY_SHORT = ['I FOLLOWED A LINK THAT WENT NOWHERE', 'THE SHEET WAS STILL HANGING', 'SOMETHING PUT ITS HAND BACK', 'IT’S ALREADY BEHIND YOU'];
  // red ink: what the ones before you learned about the two places behind the sheet
  const RED = [
    'SHE NEVER RUNS. SHE DOESN’T HAVE TO.', 'THE LEFT ROAD ENDS', 'ONE ROAD IS A DEAD END', 'JUMP THE LOGS', 'IF YOU TRIP SHE TAKES A HEART',
    'READ THE SIGNS. SOME LIE.', 'FOLLOW THE RED BEACON', 'DON’T TURN BACK ON THE MAIN ROAD', 'THE WISPS DRIFT. GO AROUND.',
    'KEEP THE FLASHLIGHT ON', 'THEY COME UP FROM THE HOLES', 'THE ROOF IS NOT SAFE', '12 ROUNDS. COUNT THEM.', 'THE DOORS ARE OPEN',
    'THEY USE THE STAIRS TOO', 'AIM FOR THE HEAD', 'EVERY TENTH NIGHT SOMETHING BIG COMES', 'THE STREET NEVER EMPTIES',
    'THERE ARE SEVEN', 'YOU MISSED ONE', 'LOOK LOWER', 'KEEP LOOKING', 'READ THEM IN ORDER', 'THE LAST ONE IS ABOUT YOU', 'WHO WROTE THIS?', 'LET ME OUT'
  ];
  // pencil: notes about lost pages
  const PENCIL = [
    'THE LINK WAS OLD', 'WHO MOVED THE PAGE?', 'CHECK THE ADDRESS', 'MAYBE A TYPO. MAYBE NOT.', 'HOME IS BELOW', 'BACK STILL WORKS',
    'DAY 404', 'ERROR: NOTHING HERE', 'THE SERVER SAID 404', 'NOT FOUND ≠ NOT THERE', 'WE WERE PAGES TOO', 'NO ONE CAME BACK FOR US',
    'IT READS OVER YOUR SHOULDER', 'IT LISTENS FOR FOOTSTEPS', 'SOUND OFF IS SAFER', 'WHERE DO DELETED THINGS GO?', 'THE CACHE REMEMBERS',
    'IIII IIII IIII II', 'DON’T REFRESH', 'IT WAS HERE YESTERDAY', 'LINKS ROT', 'STATION 404'
  ];
  // shaky handwriting: every letter on its own slant and baseline
  function scrawl(text, x, y, size, rot, color, rnd, weight = 600) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ctx.font = `${weight} ${size}px Oswald, Impact, sans-serif`;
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
  function draw() {
    const r = gate.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width; H = r.height;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const rnd = rng(seedOf(rawPath));
    const box = contentBox();
    const inBox = (x, y, pad = 0) => x > box.x0 - pad && x < box.x1 + pad && y > box.y0 - pad && y < box.y1 + pad;
    const narrow = W < 600;
    const cx = W / 2, cy = H * 0.46;
    // the weave
    for (let y = 0; y < H; y += 3) { ctx.fillStyle = `rgba(241, 230, 214, ${0.035 + 0.03 * Math.sin(y * 0.7) ** 2})`; ctx.fillRect(0, y, W, 1); }
    for (let x = 0; x < W; x += 3) { ctx.fillStyle = `rgba(241, 230, 214, ${0.025 + 0.025 * Math.cos(x * 0.9) ** 2})`; ctx.fillRect(x, 0, 1, H); }
    // chalk rays out from the 404, like a ritual drawn on the floor
    const wander = (pts) => { ctx.beginPath(); pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); };
    const outsideText = () => { ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.rect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0); ctx.clip('evenodd'); };
    ctx.save(); outsideText();
    ctx.strokeStyle = 'rgba(238, 236, 226, 0.32)'; ctx.lineCap = 'round';
    for (let i = 0, rays = 9; i < rays; i++) {
      const a = (i / rays) * Math.PI * 2 + rnd() * 0.25, r0 = Math.min(W, H) * 0.3, r1 = Math.hypot(W, H) * 0.6;
      ctx.lineWidth = 2 + rnd() * 2.5;
      wander(Array.from({ length: 13 }, (_, k) => { const rr = r0 + (r1 - r0) * (k / 12), j = (rnd() - 0.5) * 3; return [cx + Math.cos(a) * rr + j, cy + Math.sin(a) * rr + j]; }));
    }
    ctx.restore();
    // chalk with grain: the cloth shows through the strokes
    const chalkImg = (text, size, weight = 700) => {
      const t = document.createElement('canvas');
      ctx.font = `${weight} ${size}px Oswald, Impact, sans-serif`;
      const tw = Math.ceil(ctx.measureText(text).width * 1.08) + 8, th = Math.ceil(size * 1.4);
      t.width = tw; t.height = th;
      const q = t.getContext('2d');
      q.font = ctx.font; q.textBaseline = 'middle'; q.fillStyle = 'rgba(238, 236, 226, 0.92)'; q.letterSpacing = '0.04em';
      q.fillText(text, 4, th / 2);
      q.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < tw * th / (size < 18 ? 34 : 16); i++) { q.fillStyle = `rgba(0,0,0,${0.25 + rnd() * 0.6})`; q.fillRect(rnd() * tw, rnd() * th, 1 + rnd() * 2, 1 + rnd() * 1.4); }
      return t;
    };
    // ---- lay out every piece of writing: free spots only, never over the page's own text
    const taken = [];
    const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    function find(text, size, weight, opts) {
      const { tries = 160, crowd: crowd0 = 0.12, steep = 0.5, shrinkTo = 0 } = opts || {};
      for (let k = 0; k < tries; k++) {
        const crowd = shrinkTo && k > tries * 0.75 ? Math.max(crowd0, 0.25) : crowd0;   // last resort: may touch another line
        if (shrinkTo && k && k % 50 === 0) size = Math.max(shrinkTo, size * 0.88);
        ctx.font = `${weight} ${size}px Oswald, Impact, sans-serif`;
        const half = ctx.measureText(text).width * 0.58 + 6;
        const x = rnd() * W, y = rnd() * H;
        const rot = narrow ? (rnd() - 0.5) * 0.3 : (rnd() - 0.5) * steep * 2;
        const hx = Math.abs(Math.cos(rot)) * half + size * 0.6, hy = Math.abs(Math.sin(rot)) * half + size * 0.6;
        if (x - hx < 4 || x + hx > W - 4 || y - hy < 4 || y + hy > H - 4) continue;
        if ([[x, y], [x - hx, y - hy], [x + hx, y + hy], [x - hx, y + hy], [x + hx, y - hy], [x - hx, y], [x + hx, y]].some(([px, py]) => inBox(px, py, 6))) continue;
        const bb = { x0: x - hx, x1: x + hx, y0: y - hy, y1: y + hy };
        const area = (bb.x1 - bb.x0) * (bb.y1 - bb.y0);
        if (taken.some((q) => overlap(bb, q) > crowd * Math.min(area, (q.x1 - q.x0) * (q.y1 - q.y0)))) continue;
        taken.push(bb);
        return { x, y, rot, size };
      }
      return null;
    }
    const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    // 1. the story first (every piece must fit), big chalk
    const story = narrow ? STORY_SHORT : STORY_LONG;
    const storyAt = shuffle(story.map((_, i) => i)).map((i) => {
      const text = `${i + 1}/${story.length}  ${story[i]}`;
      const spot = find(text, narrow ? 13 : Math.max(14, Math.min(24, W / 54)), 700, { tries: 600, crowd: 0, shrinkTo: 9, steep: 0.35 });
      return spot && { text, ...spot };
    }).filter(Boolean);
    // 2. red ink and pencil, as many as fit: about 4x the old wall
    const red = shuffle(RED.map((w) => (w === 'THERE ARE SEVEN' && narrow ? 'THERE ARE FOUR' : w)));
    const pencil = shuffle(PENCIL.slice());
    if (rawPath !== '/') { red.unshift(`${shownPath.toUpperCase()} WAS HERE`); pencil.unshift(`NOTHING EXISTS AT ${shownPath}`); }
    const want = narrow ? 26 : Math.round(Math.max(44, Math.min(72, (W * H) / 14000)));
    const notes = [];
    let ri = 0, pi = 0;                                                 // every note at most once
    for (let i = 0; notes.length < want && (ri < red.length || pi < pencil.length) && i < want * 3; i++) {
      const isRed = pi >= pencil.length || (ri < red.length && i % 5 < 3);
      const text = isRed ? red[ri++] : pencil[pi++];
      const size = isRed ? (narrow ? 11 : 12 + rnd() * 8) : (narrow ? 10 : 10 + rnd() * 5);
      const spot = find(text, size, isRed ? 600 : 500, { tries: 70, crowd: 0.18 });
      if (spot) notes.push({ text, isRed, ...spot });
    }
    // 3. paint: pencil (faint), then red ink, then the story in chalk on top
    notes.filter((n) => !n.isRed).forEach((n) => scrawl(n.text, n.x, n.y, n.size, n.rot, `rgba(205, 200, 190, ${0.38 + rnd() * 0.2})`, rnd, 500));
    notes.filter((n) => n.isRed).forEach((n) => scrawl(n.text, n.x, n.y, n.size, n.rot, `rgba(255, 92, 97, ${0.62 + rnd() * 0.3})`, rnd));
    storyAt.forEach((s) => {
      const img = chalkImg(s.text, s.size);
      ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.rot); ctx.globalAlpha = 0.9; ctx.drawImage(img, -img.width / 2, -img.height / 2); ctx.restore(); ctx.globalAlpha = 1;
    });
    // 4. chalk circles round a few warnings, and arrows from a few notes toward the next piece
    ctx.save(); outsideText(); ctx.strokeStyle = 'rgba(238, 236, 226, 0.45)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    notes.filter((n) => n.isRed).slice(0, narrow ? 2 : 6).forEach((n) => {
      ctx.font = `600 ${n.size}px Oswald, Impact, sans-serif`;
      const rx = ctx.measureText(n.text).width * 0.62 + 10, ry = n.size * 1.05;
      ctx.save(); ctx.translate(n.x, n.y); ctx.rotate(n.rot);
      ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, (rnd() - 0.5) * 0.08, 0.15, Math.PI * 2 + 0.35); ctx.stroke();   // a loop that overshoots, as drawn by hand
      ctx.restore();
    });
    for (let i = 0; i < (narrow ? 2 : 5) && storyAt.length > 1; i++) {
      const a = notes[Math.floor(rnd() * notes.length)], b = storyAt[Math.floor(rnd() * storyAt.length)];
      if (!a || !b) break;
      const mx = (a.x + b.x) / 2 + (rnd() - 0.5) * 80, my = (a.y + b.y) / 2 + (rnd() - 0.5) * 80;
      if (inBox(mx, my, 10) || Math.hypot(b.x - a.x, b.y - a.y) > W * 0.45) continue;
      const ex = a.x + (b.x - a.x) * 0.82, ey = a.y + (b.y - a.y) * 0.82;
      ctx.beginPath(); ctx.moveTo(a.x, a.y + 12); ctx.quadraticCurveTo(mx, my, ex, ey); ctx.stroke();
      const ang = Math.atan2(ey - my, ex - mx);
      ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex - Math.cos(ang - 0.45) * 12, ey - Math.sin(ang - 0.45) * 12);
      ctx.moveTo(ex, ey); ctx.lineTo(ex - Math.cos(ang + 0.45) * 12, ey - Math.sin(ang + 0.45) * 12); ctx.stroke();
    }
    ctx.restore();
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
  announce(`${noScare ? 'The intro is playing without the jump scare.' : 'The intro is playing.'} Tap, click or press Escape to skip to the games, or use Home.`);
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
// say it on screen: a tap (or click, or Esc) anywhere skips
$('skip-intro').innerHTML = window.matchMedia('(hover: none) and (pointer: coarse)').matches ? 'Tap to skip' : 'Click or <kbd>Esc</kbd> to skip';
$('skip-intro').addEventListener('click', skipIntro);
// a tap or click anywhere on the intro skips it too (except on its own buttons)
$('intro').addEventListener('pointerup', (e) => {
  if (!body.classList.contains('state-intro') || e.button > 0) return;
  if (e.target.closest && e.target.closest('.intro-mini')) return;
  skipIntro();
});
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

// ---- live previews on the dashboard cards: our own games, running silently
// behind each title (desktop with a mouse only; phones and reduced motion keep
// the still images). They exist only while the dashboard is on screen.
const silent = { play() {}, intro() {}, menu() {}, stopBed() {}, enabled: false };
const previewOK = () => !reducedMotion && window.matchMedia('(hover: hover) and (pointer: fine)').matches && webgl();
let previews = [], previewToken = 0;
async function previewsOn() {
  if (previews.length || !previewOK()) return;
  const token = ++previewToken;
  let ge, zs;
  try { [ge, zs] = await Promise.all([loadModule('ghost'), loadModule('zombie')]); } catch (e) { return; }
  if (token !== previewToken || menu.hidden) return;
  const make = {
    'play-ghost': (el) => { const g = ge.createGhostEscape(el, { reducedMotion, audio: silent }); g.attract(); return g; },
    'play-zombie': (el) => zs.createZombieShooter(el, { reducedMotion, audio: silent, preview: true })
  };
  for (const id of Object.keys(make)) {
    const card = $(id), host = document.createElement('span');
    host.className = 'nm-live'; host.setAttribute('aria-hidden', 'true');
    card.insertBefore(host, card.querySelector('.nm-shade'));
    try { previews.push({ host, game: make[id](host) }); requestAnimationFrame(() => host.classList.add('on')); } catch (e) { host.remove(); }
  }
}
function previewsOff() {
  previewToken++;
  previews.forEach(({ host, game }) => { try { game.destroy(); } catch (e) { /* already gone */ } host.remove(); });
  previews = [];
}
new MutationObserver(() => (menu.hidden ? previewsOff() : previewsOn())).observe(menu, { attributes: true, attributeFilter: ['hidden'] });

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
