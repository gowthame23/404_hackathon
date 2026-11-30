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
// light on the sheet behind the page. Under it: the weave, handprints pressed
// from the other side, and one line in red ink. Decoration only; every word
// and button on the gate stays fully readable without it.
const gateLight = (() => {
  const gate = $('gate'), cv = $('gate-sheet');
  if (!gate || !cv) return { start() {}, stop() {} };
  const ctx = cv.getContext('2d');
  let W = 0, H = 0, raf = 0, idleT = 0, lastMove = 0, running = false;
  const L = { x: 0.5, y: 0.4, tx: 0.5, ty: 0.4 };     // in px once sized

  function hand(x, y, s, rot, alpha) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(s, s);
    const shape = () => {
      ctx.beginPath(); ctx.ellipse(0, 0, 30, 36, 0, 0, Math.PI * 2);                       // palm
      [[-21, -52, 7, 24, -0.18], [-7, -60, 7.5, 28, -0.05], [8, -58, 7.5, 27, 0.06], [22, -48, 6.5, 22, 0.2]]
        .forEach(([fx, fy, r, l, a]) => { ctx.save(); ctx.translate(fx, fy); ctx.rotate(a); ctx.roundRect(-r, -l, r * 2, l * 2, r); ctx.restore(); });
      ctx.save(); ctx.translate(-34, 4); ctx.rotate(-0.9); ctx.roundRect(-7, -20, 14, 40, 7); ctx.restore();   // thumb
    };
    // pressed from behind: a soft raised shape with its shadow down and to the right
    ctx.filter = 'blur(3px)';
    ctx.translate(5, 6); shape(); ctx.fillStyle = `rgba(0, 0, 0, ${alpha * 1.6})`; ctx.fill();
    ctx.translate(-5, -6); shape(); ctx.fillStyle = `rgba(241, 230, 214, ${alpha})`; ctx.fill();
    ctx.filter = 'none';
    ctx.restore();
  }
  function draw() {
    const r = gate.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width; H = r.height;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // the weave
    for (let y = 0; y < H; y += 3) { ctx.fillStyle = `rgba(241, 230, 214, ${0.035 + 0.03 * Math.sin(y * 0.7) ** 2})`; ctx.fillRect(0, y, W, 1); }
    for (let x = 0; x < W; x += 3) { ctx.fillStyle = `rgba(241, 230, 214, ${0.025 + 0.025 * Math.cos(x * 0.9) ** 2})`; ctx.fillRect(x, 0, 1, H); }
    // folds: the sheet hangs, so long soft diagonals
    for (let i = 0; i < 6; i++) {
      const x0 = (i / 5) * W, g = ctx.createLinearGradient(x0 - 80, 0, x0 + 80, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(0,0,0,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.save(); ctx.translate(x0, 0); ctx.rotate(0.08); ctx.fillRect(-80, -50, 160, H + 100); ctx.restore();
    }
    // handprints, kept to the edges of the sheet
    const s = Math.max(0.7, Math.min(1.25, Math.min(W, H) / 640));
    hand(W * 0.11, H * 0.34, s, -0.35, 0.16);
    hand(W * 0.9, H * 0.2, s * 0.9, 0.3, 0.13);
    hand(W * 0.84, H * 0.78, s * 1.05, 0.55, 0.15);
    hand(W * 0.15, H * 0.86, s * 0.85, -0.7, 0.12);
    // one line in red recording ink, for whoever looks
    ctx.save();
    ctx.translate(W < 600 ? W * 0.5 : Math.max(W * 0.84, W / 2 + 400), H * (W < 600 ? 0.955 : 0.64)); ctx.rotate(W < 600 ? -0.03 : -0.08);
    ctx.font = `600 ${Math.round(Math.max(15, Math.min(24, W / 40)))}px Oswald, Impact, sans-serif`;
    ctx.textAlign = 'center'; ctx.letterSpacing = '0.12em';
    ctx.fillStyle = 'rgba(255, 92, 97, 0.75)';
    ctx.fillText('IT IS BEHIND THE SHEET', 0, 0);
    ctx.restore();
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
      'Spikes, pits and wisps each cost a heart. You have three; clearing a level gives one back.',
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
