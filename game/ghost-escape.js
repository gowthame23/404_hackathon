/**
 * GHOST ESCAPE — a 3D haunted-road chase. Endless levels.
 *
 * Everything here is generated in code (no downloaded models or textures):
 *  - the road is a ribbon mesh built along a Catmull-Rom spline, with forks,
 *    dead-end branches, broken sections, pits and traps placed along it;
 *  - the forest, rocks, fences, lamps, houses and the beacon tower are
 *    procedural/instanced geometry;
 *  - the ghost and the player are procedural rigs animated every frame.
 *
 * Gameplay runs in "path space": every entity has (path, s, x) = which road,
 * distance along it, sideways offset. Collision is checked in that space,
 * so it is exact and cheap. Levels are generated from a seed with rules that
 * keep every level completable.
 *
 * Usage (from app.js):
 *   const mod = await import('/game/ghost-escape.js');
 *   if (!mod.supportsWebGL()) ...fallback...
 *   const game = mod.createGhostEscape(container, { reducedMotion, onExit });
 *   game.play(1, true, true);   // a new run from level 1, starting at once
 *   game.destroy();
 *
 * Rules: her touch ends the run; tripping over a log lets her catch you and
 * take a heart; spikes, wisps and pits cost a heart each (3 hearts).
 */
import * as THREE from '/vendor/three.module.min.js';

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------
const V3 = THREE.Vector3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function supportsWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch (e) {
    return false;
  }
}

/** Merge several (indexed or not) BufferGeometries that share position/normal/uv. */
function mergeGeometries(geos) {
  const parts = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let count = 0;
  parts.forEach((g) => { count += g.attributes.position.count; });
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  let o = 0;
  parts.forEach((g) => {
    pos.set(g.attributes.position.array, o * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    o += g.attributes.position.count;
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geos.forEach((g) => g.dispose());
  parts.forEach((g) => g.dispose());
  return out;
}

/** A cylinder whose ends sit exactly on points a and b. */
function cylinderBetween(a, b, r0, r1, seg = 6) {
  const dir = new V3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1, true);
  g.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), dir.normalize());
  g.applyQuaternion(q);
  g.translate(a.x, a.y, a.z);
  return g;
}

// ---------------------------------------------------------------------------
// Canvas textures (generated at runtime)
// ---------------------------------------------------------------------------
function canvasTexture(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
  }
  tex.anisotropy = 4;
  return tex;
}

function noiseFill(ctx, w, h, base, spread, rnd) {
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const n = (rnd() - 0.5) * spread;
    img.data[i * 4] = clamp(base[0] + n, 0, 255);
    img.data[i * 4 + 1] = clamp(base[1] + n, 0, 255);
    img.data[i * 4 + 2] = clamp(base[2] + n * 1.1, 0, 255);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

function makeRoadTexture() {
  const rnd = mulberry32(404);
  return canvasTexture(256, 512, (ctx, w, h) => {
    noiseFill(ctx, w, h, [46, 46, 50], 26, rnd);
    // patches of wet / darker asphalt
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(10,10,14,${0.08 + rnd() * 0.18})`;
      ctx.beginPath();
      ctx.ellipse(rnd() * w, rnd() * h, 10 + rnd() * 40, 8 + rnd() * 30, rnd() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    // cracks
    ctx.strokeStyle = 'rgba(8,8,10,0.85)';
    for (let i = 0; i < 18; i++) {
      ctx.lineWidth = 0.6 + rnd() * 1.4;
      let x = rnd() * w, y = rnd() * h;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        x += (rnd() - 0.5) * 40; y += (rnd() - 0.5) * 40;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // worn, broken centre line
    ctx.fillStyle = 'rgba(190,180,150,0.32)';
    for (let y = 0; y < h; y += 64) {
      if (rnd() < 0.25) continue;
      ctx.fillRect(w / 2 - 3, y + rnd() * 8, 6, 30 + rnd() * 10);
    }
    // edges: dirt creeping in
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(30,26,20,0.9)');
    g.addColorStop(0.08, 'rgba(30,26,20,0)');
    g.addColorStop(0.92, 'rgba(30,26,20,0)');
    g.addColorStop(1, 'rgba(30,26,20,0.9)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }, null);
}

function makeDirtTexture() {
  const rnd = mulberry32(77);
  return canvasTexture(256, 256, (ctx, w, h) => {
    noiseFill(ctx, w, h, [28, 26, 22], 30, rnd);
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = `rgba(${40 + rnd() * 30},${38 + rnd() * 20},${26 + rnd() * 10},${0.25 + rnd() * 0.4})`;
      ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 3);
    }
    for (let i = 0; i < 40; i++) {           // dead grass tufts
      ctx.strokeStyle = `rgba(${60 + rnd() * 30},${58 + rnd() * 20},${36},0.5)`;
      const x = rnd() * w, y = rnd() * h;
      for (let k = 0; k < 5; k++) {
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rnd() - 0.5) * 8, y - 4 - rnd() * 8); ctx.stroke();
      }
    }
  }, [1, 1]);
}

function makeBarkTexture() {
  const rnd = mulberry32(9);
  return canvasTexture(64, 256, (ctx, w, h) => {
    noiseFill(ctx, w, h, [42, 36, 31], 22, rnd);
    ctx.strokeStyle = 'rgba(10,8,6,0.7)';
    for (let i = 0; i < 26; i++) {
      ctx.lineWidth = 1 + rnd() * 2;
      const x = rnd() * w;
      ctx.beginPath(); ctx.moveTo(x, 0);
      ctx.bezierCurveTo(x + (rnd() - 0.5) * 10, h * 0.3, x + (rnd() - 0.5) * 10, h * 0.6, x + (rnd() - 0.5) * 8, h);
      ctx.stroke();
    }
  }, [1, 2]);
}

function makeGlowTexture(inner, outer) {
  return canvasTexture(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, inner);
    g.addColorStop(0.35, outer);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  });
}

function makeMoonTexture() {
  const rnd = mulberry32(3);
  return canvasTexture(256, 256, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(235,240,250,1)');
    g.addColorStop(0.36, 'rgba(215,224,240,1)');
    g.addColorStop(0.4, 'rgba(160,180,215,0.55)');
    g.addColorStop(0.6, 'rgba(90,110,150,0.15)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 14; i++) {        // maria
      ctx.fillStyle = `rgba(140,150,175,${0.15 + rnd() * 0.2})`;
      ctx.beginPath();
      const a = rnd() * Math.PI * 2, r = rnd() * w * 0.25;
      ctx.arc(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r, 6 + rnd() * 16, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function makeSignTexture(lines, opts = {}) {
  return canvasTexture(512, 256, (ctx, w, h) => {
    const rnd = mulberry32(lines.join('').length * 31);
    noiseFill(ctx, w, h, [58, 46, 36], 28, rnd);
    ctx.strokeStyle = 'rgba(15,10,8,0.7)';
    for (let y = 0; y < h; y += h / 3) { ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y + (rnd() - 0.5) * 6); ctx.stroke(); }
    ctx.fillStyle = opts.color || 'rgba(232,224,205,0.92)';
    ctx.font = `bold ${opts.size || 84}px Impact, "Arial Narrow", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    lines.forEach((ln, i) => ctx.fillText(ln, w / 2, h / 2 + (i - (lines.length - 1) / 2) * (opts.size || 84) * 1.05));
  });
}

function makeFaceTexture() {
  return canvasTexture(256, 256, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h * 0.45, 10, w / 2, h / 2, w / 2);
    g.addColorStop(0, '#e7e5e0'); g.addColorStop(0.6, '#b9b7b4'); g.addColorStop(1, '#55565a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    const sock = (x, y) => {
      const s = ctx.createRadialGradient(x, y, 2, x, y, 34);
      s.addColorStop(0, 'rgba(0,0,0,1)'); s.addColorStop(0.55, 'rgba(10,10,14,0.95)'); s.addColorStop(1, 'rgba(40,40,48,0)');
      ctx.fillStyle = s; ctx.beginPath(); ctx.arc(x, y, 34, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#cfe9ff'; ctx.beginPath(); ctx.arc(x + 2, y + 2, 3.2, 0, Math.PI * 2); ctx.fill();
    };
    sock(92, 112); sock(164, 110);
    ctx.fillStyle = 'rgba(0,0,0,0.95)';           // long, gaping mouth
    ctx.beginPath(); ctx.ellipse(128, 190, 15, 30, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(30,30,36,0.6)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(128, 128); ctx.lineTo(122, 152); ctx.lineTo(132, 154); ctx.stroke();
    // feather into an oval so it blends into the head (no square edges)
    ctx.globalCompositeOperation = 'destination-in';
    ctx.save();
    ctx.scale(1, 1.25);
    const m = ctx.createRadialGradient(w / 2, h / 2 / 1.25, w * 0.3, w / 2, h / 2 / 1.25, w * 0.5);
    m.addColorStop(0, 'rgba(0,0,0,1)');
    m.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = m;
    ctx.fillRect(0, 0, w, h / 1.25 + 1);
    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
  });
}

// ---------------------------------------------------------------------------
// Paths (roads) in arc-length space
// ---------------------------------------------------------------------------
class Path {
  constructor(points) {
    this.curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    this.length = this.curve.getLength();
    const n = Math.ceil(this.length) + 1;
    this.P = [];
    this.T = [];
    for (let i = 0; i <= n; i++) {
      const u = clamp(i / this.length, 0, 1);
      this.P.push(this.curve.getPointAt(u));
      this.T.push(this.curve.getTangentAt(u).setY(0).normalize());
    }
  }
  /** position, tangent, right at arc length s (linear extrapolation beyond the ends) */
  frame(s, out) {
    out = out || { p: new V3(), t: new V3(), r: new V3() };
    const n = this.P.length - 1;
    if (s <= 0) {
      out.t.copy(this.T[0]);
      out.p.copy(this.P[0]).addScaledVector(out.t, s);
    } else if (s >= this.length) {
      out.t.copy(this.T[n]);
      out.p.copy(this.curve.getPointAt(1)).addScaledVector(out.t, s - this.length);
    } else {
      const i = Math.min(n - 1, Math.floor(s));
      const f = s - i;
      out.p.lerpVectors(this.P[i], this.P[i + 1], f);
      out.t.lerpVectors(this.T[i], this.T[i + 1], f).normalize();
    }
    out.r.set(-out.t.z, 0, out.t.x);
    return out;
  }
  toWorld(s, x, y, out) {
    const f = this.frame(s, TMP_FRAME);
    return (out || new V3()).copy(f.p).addScaledVector(f.r, x).setY(y);
  }
  /** project a world point onto this path near s0 → {s, x} */
  project(world, s0) {
    let s = s0;
    for (let k = 0; k < 3; k++) {
      const f = this.frame(s, TMP_FRAME);
      s += new V3().subVectors(world, f.p).dot(f.t);
    }
    const f = this.frame(s, TMP_FRAME);
    return { s, x: new V3().subVectors(world, f.p).dot(f.r) };
  }
}
const TMP_FRAME = { p: new V3(), t: new V3(), r: new V3() };

// ---------------------------------------------------------------------------
// Level design
// ---------------------------------------------------------------------------
const ROAD_W = 7;          // road width (m)
const X_LIMIT = 3.0;       // how far sideways the player can go
const START_S = 40;        // the player starts this far along the main road
const JUMP_V = 6.2;        // jump velocity (m/s)
const GRAVITY = 16;        // m/s²  → ~0.78 s airtime, ~1.2 m apex

const LEVEL_NAMES = ['The Old Road', 'The Lamp Line', 'The Hollow', 'The Crossroads', 'The Last Mile'];

/**
 * Endless difficulty. Speeds and pressure level off (exponential easing) so the
 * game keeps getting harder through variety, not just raw speed:
 *   1–5  basics · 6–10 bridges, double pits, more forks · 11–20 faster, more
 *   hidden traps, stronger surges · 21–30 drifting wisps · 31–50 fewer safe
 *   lanes · 51+ blackouts (most lamps dead, thicker fog).
 */
function levelConfig(n) {
  const k = n - 1;
  const ease = (scale) => 1 - Math.exp(-k / scale);
  const kinds = ['log', 'pit', 'rocks'];
  if (n >= 2) kinds.push('spikes', 'gap');
  if (n >= 6) kinds.push('bridge', 'twoPits');
  if (n >= 31) kinds.push('twoPits', 'rocks', 'spikes');      // reduced safe areas
  const tier = n <= 10 ? 'The Tangle' : n <= 20 ? 'The Long Night' : n <= 30 ? 'The Drift' : n <= 50 ? 'The Narrows' : 'The Unknown';
  const speed = 8.4 + 3.0 * ease(16);
  return {
    n,
    name: n <= LEVEL_NAMES.length ? LEVEL_NAMES[n - 1] : tier,
    seed: 4040 + n * 977,
    length: 300 + Math.min(k, 30) * 14,
    speed,
    ghostSpeed: speed - (0.45 - 0.25 * ease(22)),  // only just slower than you...
    targetGap: 8 + 8 * Math.exp(-k / 9),           // ...and never far behind (16 m at first, 8–9 m later)
    spacing: 11 + 13 * Math.exp(-k / 11),
    forks: Math.min(1 + Math.floor(k / 2.5), 6),
    curve: 0.006 + 0.008 * ease(15),
    kinds,
    hidden: n >= 3,
    hiddenRate: n >= 31 ? 0.55 : n >= 11 ? 0.42 : 0.3,
    misleading: n >= 4,
    combos: n >= 4,
    comboRate: 0.3 + 0.3 * ease(20),
    surge: n >= 3,
    surgeAmt: n >= 11 ? 0.5 : 0.35,
    fog: 0.028 + 0.022 * ease(20) + (n >= 51 ? 0.012 : 0),
    branchTrap: n >= 3,
    wisps: n >= 21 ? Math.min(1 + Math.floor((n - 21) / 5), 6) : 0,
    blackout: n >= 51
  };
}

/**
 * Build the abstract level: main road points, forks, branches and obstacles.
 * Rules that keep it completable:
 *  - lane obstacles never block all three lanes;
 *  - full-width obstacles (log, gap, bridge) are always shorter than a jump;
 *  - obstacles are spaced by at least `spacing`, which is always more than
 *    the distance needed to change lanes at that level's speed;
 *  - nothing is placed near forks, the start, or the exit.
 */
function designLevel(cfg) {
  const rnd = mulberry32(cfg.seed);
  const total = START_S + cfg.length + 70;

  // forks spread along the road
  const forks = [];
  for (let i = 0; i < cfg.forks; i++) {
    const s = START_S + cfg.length * ((i + 1) / (cfg.forks + 1)) + (rnd() - 0.5) * 20;
    forks.push({ s, side: rnd() < 0.5 ? -1 : 1 });
  }

  // Main road: integrate a heading with gentle wandering curves. It starts
  // `offset` metres before game-s 0 so the ghost has road behind the player.
  // At each fork the main road swings away from the dead-end side.
  const offset = 60;
  const step = 3;
  const pts = [];
  let x = 0, z = 0, h = 0, turn = 0, next = 0;
  for (let s = -offset; s <= total; s += step) {
    pts.push(new V3(x, 0, z));
    if (s >= next) { turn = (rnd() * 2 - 1) * cfg.curve; next = s + 25 + rnd() * 35; }
    let dh = s < START_S + 20 ? turn * 0.3 : turn;
    for (const f of forks) if (s >= f.s && s < f.s + 18) dh += (-f.side * 0.36) / 18;
    h += dh * step;
    x += Math.sin(h) * step;
    z -= Math.cos(h) * step;
  }
  const main = new Path(pts);
  main.sOffset = offset; // arc length along `main` = game s + offset
  return { cfg, main, forks };
}

// ---------------------------------------------------------------------------
// The game
// ---------------------------------------------------------------------------
export function createGhostEscape(container, opts = {}) {
  const reduced = !!opts.reducedMotion;
  const onExit = opts.onExit || (() => {});
  const audio = opts.audio || { play() {} };

  // ----- renderer / scene -----
  const renderer = new THREE.WebGLRenderer({ antialias: window.devicePixelRatio < 2, powerPreference: 'high-performance' });
  renderer.setPixelRatio(opts.preview ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));   // a dashboard preview renders at 1x
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.className = 'ge-canvas';
  renderer.domElement.setAttribute('aria-hidden', 'true');
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const FOG_COLOR = new THREE.Color('#020203');   // the dark swallows everything the flashlight doesn't reach
  scene.background = FOG_COLOR;
  scene.fog = new THREE.FogExp2(FOG_COLOR, 0.03);

  const camera = new THREE.PerspectiveCamera(64, 1, 0.1, 900);

  // shared textures/materials (live for the whole game)
  const tex = {
    road: makeRoadTexture(),
    dirt: makeDirtTexture(),
    bark: makeBarkTexture(),
    moon: makeMoonTexture(),
    warm: makeGlowTexture('rgba(255,220,160,1)', 'rgba(255,160,80,0.35)'),
    red: makeGlowTexture('rgba(255,80,90,1)', 'rgba(255,40,60,0.4)'),
    mist: makeGlowTexture('rgba(150,165,190,0.55)', 'rgba(110,125,150,0.18)'),
    face: makeFaceTexture()
  };
  const mat = {
    road: new THREE.MeshStandardMaterial({ map: tex.road, roughness: 0.48, metalness: 0.05, color: '#8c8c94' }),
    verge: new THREE.MeshStandardMaterial({ map: tex.dirt, roughness: 1, color: '#77705f' }),
    ground: new THREE.MeshStandardMaterial({ map: tex.dirt, roughness: 1, color: '#3b3a35' }),
    bark: new THREE.MeshStandardMaterial({ map: tex.bark, roughness: 0.95, color: '#6b6258' }),
    rock: new THREE.MeshStandardMaterial({ color: '#4a4a4f', roughness: 0.9, flatShading: true }),
    wood: new THREE.MeshStandardMaterial({ color: '#4d3c2c', roughness: 0.9 }),
    darkWood: new THREE.MeshStandardMaterial({ color: '#2d231a', roughness: 0.95 }),
    spike: new THREE.MeshStandardMaterial({ color: '#6b5238', roughness: 0.7 }),
    metal: new THREE.MeshStandardMaterial({ color: '#2b2e33', roughness: 0.6, metalness: 0.6 }),
    abyss: new THREE.MeshBasicMaterial({ color: '#000000' }),
    house: new THREE.MeshStandardMaterial({ color: '#2a2a2e', roughness: 0.95 }),
    roof: new THREE.MeshStandardMaterial({ color: '#17171a', roughness: 0.9 }),
    window: new THREE.MeshBasicMaterial({ color: '#4a3418' }),   // faint, distant amber: only the flashlight should reveal the world
    bulbOn: new THREE.MeshBasicMaterial({ color: '#ffe2b0' }),
    bulbOff: new THREE.MeshStandardMaterial({ color: '#222', roughness: 0.4 }),
    signRed: new THREE.MeshBasicMaterial({ color: '#ff5c61' })
  };
  tex.dirt.repeat.set(1, 1);
  const groundTex = tex.dirt.clone();
  groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping;
  groundTex.repeat.set(160, 160);
  groundTex.needsUpdate = true;
  mat.ground.map = groundTex;

  // ----- lights -----
  const HEMI = 0.035;                             // barely-there night fill, so silhouettes aren't pure 0
  const hemi = new THREE.HemisphereLight('#1a2232', '#000000', HEMI);
  scene.add(hemi);
  const moon = new THREE.DirectionalLight('#a9bfe2', 0.06);   // a whisper of moonlight, no shadows
  moon.castShadow = false;
  moon.shadow.mapSize.set(1024, 1024);
  const sc = moon.shadow.camera;
  sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 120;
  moon.shadow.bias = -0.0008;
  scene.add(moon, moon.target);
  const MOON_DIR = new V3(-0.45, 0.62, -0.64).normalize();

  const moonSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.moon, fog: false, depthWrite: false, transparent: true }));
  moonSprite.scale.set(70, 70, 1);
  moonSprite.visible = false;                     // no moon in the sky: total darkness

  // ----- the flashlight: a warm, focused handheld beam, ahead and a little to the right -----
  const FLASH_I = 750;
  const flash = new THREE.SpotLight('#ffd9a0', FLASH_I, 52, 0.4, 0.5, 1.5);
  flash.castShadow = true;
  flash.shadow.mapSize.set(1024, 1024);
  flash.shadow.camera.near = 0.3;
  flash.shadow.camera.far = 52;
  flash.shadow.bias = -0.0006;
  flash.shadow.radius = 3;
  scene.add(flash, flash.target);
  const flashAim = new V3(), flashRight = new V3(), flashGoal = new V3();
  let flashInit = false;
  // a very faint warm haze along the beam (no glowing patch at the feet)
  const beamGeo = new THREE.ConeGeometry(2.6, 16, 24, 1, true);
  beamGeo.translate(0, -8, 0);
  beamGeo.rotateX(-Math.PI / 2);                 // apex at the origin, opening toward +Z
  const beam = new THREE.Mesh(beamGeo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uCol: { value: new THREE.Color('#ffcf8f') }, uA: { value: 0.05 } },
    vertexShader: 'varying float vZ; varying vec3 vN; varying vec3 vV; void main(){ vZ = position.z / 16.0; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 uCol; uniform float uA; varying float vZ; varying vec3 vN; varying vec3 vV; void main(){ float edge = pow(abs(dot(vN, vV)), 1.6); float fall = smoothstep(0.0, 0.08, vZ) * pow(1.0 - clamp(vZ, 0.0, 1.0), 1.8); gl_FragColor = vec4(uCol * uA * edge * fall, 1.0); }'
  }));
  beam.frustumCulled = false;
  beam.renderOrder = 5;
  scene.add(beam);

  // pooled lamp lights (only the nearest lamps get a real light)
  const lampLights = [];
  for (let i = 0; i < 3; i++) {
    const l = new THREE.PointLight('#ffc77a', 0, 9, 2);
    scene.add(l);
    lampLights.push(l);
  }

  // ground mist sprites, recycled around the camera
  const mists = [];
  for (let i = 0; i < 18; i++) {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.mist, transparent: true, opacity: 0.018, depthWrite: false }));
    m.scale.set(22, 9, 1);
    scene.add(m);
    mists.push(m);
  }

  // ----- characters -----
  const player = buildPlayer();
  scene.add(player.root);
  const ghost = buildGhost(tex.face);
  scene.add(ghost.root);

  // ----- HUD -----
  const hud = buildHud(container);

  // ----- level state -----
  let level = null;          // built level: { cfg, main, branches, obstacles, lamps, group, ... }
  let mode = 'idle';         // idle | attract | ready | playing | paused | falling | caught | won | deadend
  let rafId = 0;
  let last = 0;
  let time = 0;
  const input = { left: false, right: false };
  const st = {};             // per-level gameplay state
  const run = { score: 0, time: 0, startLevel: 1, hp: 3 };   // the whole run (levels chain until you die)
  const MAX_HP = 3;
  const STUN = 0.65;          // seconds of hit-stun (no control)
  const INVULN = 1.8;         // seconds of damage cooldown after a hit
  const FORK_WAIT = 7;        // metres short of the fork where she waits while you are on a dead-end road
  const BEST_KEY = 'eu404_ghost_best';
  const readBest = () => { try { return Object.assign({ level: 0, score: 0, time: 0 }, JSON.parse(localStorage.getItem(BEST_KEY) || '{}')); } catch (e) { return { level: 0, score: 0, time: 0 }; } };
  const fmtTime = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

  // ===========================================================================
  // Level building
  // ===========================================================================
  function disposeLevel() {
    if (!level) return;
    scene.remove(level.group);
    level.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && o.material.userData.owned) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    });
    level = null;
  }

  function buildLevel(n) {
    disposeLevel();
    const cfg = levelConfig(n);
    const d = designLevel(cfg);
    const rnd = mulberry32(cfg.seed + 7);
    const group = new THREE.Group();
    const main = d.main;
    const OFF = main.sOffset;
    const S = (s) => s + OFF;              // game s → main path arc length
    scene.fog.density = cfg.fog * 0.85;
    hemi.intensity = cfg.blackout ? HEMI * 0.5 : HEMI;

    // ---- branches (dead ends) ----
    const branches = d.forks.map((f) => {
      const fr = main.frame(S(f.s));
      let h = Math.atan2(fr.t.x, -fr.t.z) + f.side * 0.55;
      const pts = [];
      const p = fr.p.clone();
      for (let s = 0; s <= 27; s += 3) {
        pts.push(p.clone());
        h += f.side * 0.006 * 3;
        p.x += Math.sin(h) * 3;
        p.z -= Math.cos(h) * 3;
      }
      const path = new Path(pts);
      return { fork: f, path, end: path.length - 3 };
    });

    // ---- obstacles on the main road ----
    const obstacles = [];
    const nearFork = (s) => d.forks.some((f) => s > f.s - 18 && s < f.s + 22);
    const lanes = [-2.2, 0, 2.2];
    let s = START_S + 28;
    const end = START_S + cfg.length - 24;
    while (s < end) {
      if (nearFork(s)) { s += 6; continue; }
      const kind = cfg.kinds[Math.floor(rnd() * cfg.kinds.length)];
      const hidden = cfg.hidden && rnd() < cfg.hiddenRate && (kind === 'pit' || kind === 'spikes');
      addObstacle(obstacles, 'main', kind, s, lanes, rnd, hidden);
      // Combos: a second obstacle soon after the first. After anything you must
      // JUMP, leave room to land (jump length) plus time to react before the next.
      const full = kind === 'log' || kind === 'gap' || kind === 'bridge';
      const jumpLen = cfg.speed * (2 * JUMP_V / GRAVITY);
      const comboGap = full ? Math.ceil(jumpLen + cfg.speed * 0.65) : 9;
      if (cfg.combos && rnd() < cfg.comboRate && s + comboGap < end && !nearFork(s + comboGap)) {
        const k2 = ['log', 'spikes', 'pit'][Math.floor(rnd() * 3)];
        addObstacle(obstacles, 'main', k2, s + comboGap, lanes, rnd, false);
        s += comboGap;
      }
      s += cfg.spacing + rnd() * cfg.spacing * 0.6;
    }
    // wisps drift across the road; there is always a side they are not on
    for (let i = 0; i < cfg.wisps; i++) {
      for (let tries = 0; tries < 60; tries++) {
        const ws = START_S + 40 + rnd() * (cfg.length - 70);
        if (nearFork(ws) || obstacles.some((o) => o.path === 'main' && Math.abs(o.s - ws) < 6)) continue;
        obstacles.push({ path: 'main', kind: 'wisp', s: ws, x: 0, w: 0.5, len: 1.4, h: 9, effect: 'wisp', hidden: false,
          amp: 2.5, freq: 0.9 + rnd() * 0.6, ph: rnd() * 6.28 });
        break;
      }
    }
    // a trap inside some dead-end branches, to punish the wrong choice
    branches.forEach((b, i) => {
      if (cfg.branchTrap) addObstacle(obstacles, i, rnd() < 0.5 ? 'spikes' : 'pit', 16, lanes, rnd, false);
    });

    // ---- road + verge meshes (with breaks where the road collapses) ----
    const gapsMain = obstacles.filter((o) => o.path === 'main' && (o.kind === 'gap' || o.kind === 'bridge'))
      .map((o) => [S(o.s) - o.len / 2, S(o.s) + o.len / 2]);
    group.add(ribbon(main, ROAD_W, 0.01, 0, main.length - 1, gapsMain, mat.road, 6, true));
    group.add(ribbon(main, ROAD_W + 5, 0.0, 0, main.length - 1, gapsMain, mat.verge, 8, false));
    branches.forEach((b) => {
      group.add(ribbon(b.path, ROAD_W * 0.86, 0.012, 1.5, b.path.length, [], mat.road, 6, true));
      group.add(ribbon(b.path, ROAD_W + 4, 0.002, 1.5, b.path.length, [], mat.verge, 8, false));
    });

    // ground
    const groundGeo = new THREE.PlaneGeometry(1400, 1400);
    groundGeo.rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(groundGeo, mat.ground);
    const mid = main.frame(main.length / 2).p;
    ground.position.set(mid.x, -0.03, mid.z);
    ground.receiveShadow = true;
    group.add(ground);

    // ---- obstacle meshes ----
    const pathOf = (o) => (o.path === 'main' ? main : branches[o.path].path);
    const sOf = (o) => (o.path === 'main' ? S(o.s) : o.s);
    obstacles.forEach((o) => {
      const mesh = obstacleMesh(o, pathOf(o), sOf(o), rnd);
      if (o.hidden) { mesh.visible = false; }
      o.mesh = mesh;
      group.add(mesh);
    });

    // ---- dead ends: barricade + sign ----
    branches.forEach((b) => group.add(deadEndMesh(b.path, b.path.length - 1.5, rnd)));

    // ---- fork signs + fork island ----
    const forkLamps = [];
    d.forks.forEach((f, i) => {
      group.add(forkSign(main, S(f.s) - 9, f.side, cfg.misleading, rnd));
      const island = forkIsland(main, branches[i].path, rnd);
      group.add(island);
      // the true road is lit; in later levels a lamp on the dead end lies to you
      forkLamps.push({ path: main, s: S(f.s) + 14, x: -f.side * (ROAD_W / 2 + 1.4) });
      if (cfg.misleading) forkLamps.push({ path: branches[i].path, s: 12, x: f.side * (ROAD_W * 0.43 + 1.4) });
    });

    // ---- lamps along the road ----
    const lamps = [];
    for (let ls = START_S - 20; ls < START_S + cfg.length; ls += 34 + rnd() * 16) {
      if (nearFork(ls)) continue;
      const side = rnd() < 0.5 ? -1 : 1;
      lamps.push({ path: main, s: S(ls), x: side * (ROAD_W / 2 + 1.3), on: rnd() < (cfg.blackout ? 0.15 : 0.72) });
    }
    forkLamps.forEach((l) => lamps.push(Object.assign({ on: true }, l)));
    lamps.forEach((l) => {
      const m = lampMesh(l.path, l.s, l.x, l.on);
      l.bulb = m.userData.bulb;
      l.flicker = rnd() < 0.35;
      group.add(m);
    });

    // ---- forest: instanced trees + rocks, kept off the roads ----
    const roadPts = [];
    for (let a = 0; a < main.length; a += 3) roadPts.push(main.frame(a).p.clone());
    branches.forEach((b) => { for (let a = 0; a < b.path.length; a += 3) roadPts.push(b.path.frame(a).p.clone()); });
    const clearOfRoad = (p, m) => roadPts.every((q) => (q.x - p.x) ** 2 + (q.z - p.z) ** 2 > m * m);
    group.add(forest(main, roadPts, clearOfRoad, rnd));

    // ---- fences near the start, houses, exit gate + beacon tower ----
    group.add(fence(main, S(START_S - 25), S(START_S + 70), -1, rnd));
    [S(START_S + 35), S(START_S + cfg.length * 0.6)].forEach((hs, i) => {
      group.add(house(main, hs, (i % 2 ? 1 : -1) * (24 + rnd() * 10), rnd));
    });
    const exitS = S(START_S + cfg.length);
    group.add(exitGate(main, exitS));
    const tower = beaconTower(main, exitS + 34);
    group.add(tower.group);

    scene.add(group);
    level = { cfg, main, OFF, S, branches, obstacles, lamps, group, tower, exitS: START_S + cfg.length, forks: d.forks };
  }

  function addObstacle(list, path, kind, s, lanes, rnd, hidden) {
    const pick = () => lanes[Math.floor(rnd() * lanes.length)];
    switch (kind) {
      case 'log':
        list.push({ path, kind, s, x: 0, w: ROAD_W / 2, len: 0.8, h: 0.55, effect: 'stumble', hidden });   // a low log: a small hop clears it
        break;
      case 'pit':
        list.push({ path, kind, s, x: pick(), w: 1.2, len: 2.4, h: 0, effect: 'fall', hidden });
        break;
      case 'twoPits': {
        const free = pick();
        lanes.filter((l) => l !== free).forEach((l) => list.push({ path, kind: 'pit', s, x: l, w: 1.2, len: 2.4, h: 0, effect: 'fall', hidden }));
        break;
      }
      case 'spikes':
        list.push({ path, kind, s, x: pick(), w: 1.15, len: 1.7, h: 0.55, effect: 'spikes', hidden });
        break;
      case 'rocks': {
        const free = pick();
        lanes.filter((l) => l !== free).forEach((l) => list.push({ path, kind: 'rock', s, x: l, w: 1.25, len: 2.0, h: 9, effect: 'block', hidden: false }));
        break;
      }
      case 'gap':
        list.push({ path, kind, s, x: 0, w: ROAD_W, len: 3.0, h: 0, effect: 'fall', hidden: false });
        break;
      case 'bridge':
        list.push({ path, kind, s, x: 0, w: ROAD_W, len: 3.8, h: 0, effect: 'fall', hidden: false });
        break;
      default:
        break;
    }
  }

  // ----- mesh builders -----
  function ribbon(path, width, y, s0, s1, gaps, material, vScale, shadow) {
    const pos = [], uv = [], nor = [], idx = [];
    let segStart = true;
    let base = 0;
    const inGap = (s) => gaps.some(([a, b]) => s > a && s < b);
    for (let s = s0; s <= s1; s += 1) {
      if (inGap(s)) { segStart = true; continue; }
      const f = path.frame(s);
      const l = f.p.clone().addScaledVector(f.r, -width / 2);
      const r = f.p.clone().addScaledVector(f.r, width / 2);
      // ragged edge where the road breaks off
      const nearBreak = gaps.some(([a, b]) => Math.abs(s - a) < 1.2 || Math.abs(s - b) < 1.2);
      const jag = nearBreak ? 0.6 : 0;
      pos.push(l.x, y, l.z + jag * (Math.random() - 0.5), r.x, y, r.z + jag * (Math.random() - 0.5));
      nor.push(0, 1, 0, 0, 1, 0);
      uv.push(0, s / vScale, 1, s / vScale);
      const i = pos.length / 3 - 2;
      if (!segStart) idx.push(base, base + 1, i, base + 1, i + 1, i);
      base = i;
      segStart = false;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, material);
    m.receiveShadow = shadow;
    return m;
  }

  function orient(obj, path, s, x, y) {
    const f = path.frame(s);
    obj.position.copy(f.p).addScaledVector(f.r, x).setY(y);
    obj.rotation.y = Math.atan2(f.t.x, f.t.z);
    return obj;
  }

  function rockGeo(rnd, r) {
    const g = new THREE.IcosahedronGeometry(r, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = 0.75 + rnd() * 0.45;
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.75, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    return g;
  }

  function obstacleMesh(o, path, s, rnd) {
    const g = new THREE.Group();
    if (o.kind === 'wisp') {
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 10), new THREE.MeshBasicMaterial({ color: '#cfe6ff', transparent: true, opacity: 0.85 }));
      body.material.userData.owned = true;
      body.scale.set(1, 1.25, 1);
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.9, 12, 1, true), body.material);
      tail.rotation.x = Math.PI; tail.position.y = -0.55;
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.mist, color: '#bfe0ff', transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.material.userData.owned = true;
      glow.scale.set(2.8, 2.8, 1);
      const L = new THREE.PointLight('#a8d4ff', 2.2, 7, 1.8);
      g.add(body, tail, glow, L);
      g.userData.wisp = true;
      return orient(g, path, s, 0, 1.0);
    }
    if (o.kind === 'log') {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, ROAD_W + 2.2, 10), mat.bark);
      log.rotation.z = Math.PI / 2;
      log.position.y = 0.27;
      log.castShadow = true;
      g.add(log);
      for (let i = 0; i < 4; i++) {
        const st = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.08, 0.5 + rnd() * 0.4, 5), mat.bark);
        st.position.set((rnd() - 0.5) * 6, 0.42, 0);
        st.rotation.set(rnd() - 0.5, 0, (rnd() - 0.5) * 1.6);
        g.add(st);
      }
      const root = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.6, 0.5, 9), mat.darkWood);
      root.rotation.z = Math.PI / 2;
      root.position.set((ROAD_W + 2.2) / 2, 0.45, 0);
      g.add(root);
      return orient(g, path, s, 0, 0);
    }
    if (o.kind === 'pit') {
      const hole = new THREE.Mesh(new THREE.CircleGeometry(1.35, 18), mat.abyss);
      hole.rotation.x = -Math.PI / 2;
      hole.scale.set(1, 1.15, 1);
      hole.position.y = 0.02;
      g.add(hole);
      const rim = new THREE.Mesh(new THREE.RingGeometry(1.3, 1.75, 18), new THREE.MeshStandardMaterial({ color: '#1b1714', roughness: 1 }));
      rim.material.userData.owned = true;
      rim.rotation.x = -Math.PI / 2;
      rim.position.y = 0.018;
      g.add(rim);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + rnd();
        const rk = new THREE.Mesh(rockGeo(rnd, 0.16 + rnd() * 0.14), mat.rock);
        rk.position.set(Math.cos(a) * 1.55, 0.06, Math.sin(a) * 1.75);
        g.add(rk);
      }
      return orient(g, path, s, o.x, 0);
    }
    if (o.kind === 'spikes') {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.1, 1.7), mat.darkWood);
      plank.position.y = 0.05;
      g.add(plank);
      const cone = new THREE.ConeGeometry(0.075, 0.62, 6);
      for (let i = 0; i < 14; i++) {
        const sp = new THREE.Mesh(cone, mat.spike);
        sp.position.set((rnd() - 0.5) * 2, 0.38, (rnd() - 0.5) * 1.4);
        sp.rotation.set((rnd() - 0.5) * 0.35, 0, (rnd() - 0.5) * 0.35);
        sp.castShadow = true;
        g.add(sp);
      }
      return orient(g, path, s, o.x, 0);
    }
    if (o.kind === 'rock') {
      const rk = new THREE.Mesh(rockGeo(rnd, 1.25 + rnd() * 0.3), mat.rock);
      rk.position.y = 0.6;
      rk.castShadow = true;
      g.add(rk);
      return orient(g, path, s, o.x, 0);
    }
    if (o.kind === 'gap' || o.kind === 'bridge') {
      // the chasm: a black void below the broken road
      const ch = new THREE.Mesh(new THREE.BoxGeometry(ROAD_W + 9, 8, o.len + 0.4), mat.abyss);
      ch.position.y = -3.99;
      g.add(ch);
      // broken chunks at both lips
      for (let i = 0; i < 8; i++) {
        const side = i % 2 ? 1 : -1;
        const chunk = new THREE.Mesh(new THREE.BoxGeometry(0.6 + rnd() * 0.9, 0.25, 0.4 + rnd() * 0.5), mat.rock);
        chunk.position.set((rnd() - 0.5) * ROAD_W, -0.25 - rnd() * 0.6, side * (o.len / 2 - 0.1));
        chunk.rotation.set(side * (0.3 + rnd() * 0.5), rnd(), (rnd() - 0.5) * 0.4);
        g.add(chunk);
      }
      if (o.kind === 'bridge') {
        // collapsed plank bridge: posts, sagging ropes, planks hanging into the dark
        [-1, 1].forEach((side) => {
          [-1, 1].forEach((end) => {
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.5, 6), mat.darkWood);
            post.position.set(side * (ROAD_W / 2 - 0.3), 0.7, end * (o.len / 2 + 0.3));
            post.castShadow = true;
            g.add(post);
          });
          const rope = cylinderBetween(new V3(side * (ROAD_W / 2 - 0.3), 1.35, -o.len / 2 - 0.3), new V3(side * (ROAD_W / 2 - 0.3), 0.6, 0), 0.025, 0.025, 4);
          g.add(new THREE.Mesh(rope, mat.wood));
          const rope2 = cylinderBetween(new V3(side * (ROAD_W / 2 - 0.3), 0.6, 0), new V3(side * (ROAD_W / 2 - 0.3), -1.6, o.len / 2), 0.025, 0.025, 4);
          g.add(new THREE.Mesh(rope2, mat.wood));
        });
        for (let i = 0; i < 6; i++) {
          const pl = new THREE.Mesh(new THREE.BoxGeometry(ROAD_W - 1.2, 0.08, 0.32), mat.wood);
          const hang = i < 3;
          pl.position.set((rnd() - 0.5) * 0.6, hang ? -0.4 - i * 0.55 : -0.8 - (i - 3) * 0.7, (hang ? -1 : 1) * (o.len / 2 - 0.25));
          pl.rotation.set((hang ? 1 : -1) * (1.0 + rnd() * 0.4), 0, (rnd() - 0.5) * 0.4);
          g.add(pl);
        }
      }
      return orient(g, path, s, 0, 0);
    }
    return g;
  }

  function deadEndMesh(path, s, rnd) {
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, ROAD_W + 3, 9), mat.bark);
      log.rotation.z = Math.PI / 2;
      log.rotation.y = (rnd() - 0.5) * 0.25;
      log.position.set(0, 0.35 + i * 0.6, (rnd() - 0.5) * 0.4);
      log.castShadow = true;
      g.add(log);
    }
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.6, 6), mat.darkWood);
    post.position.set(-1.2, 1.3, -0.8);
    g.add(post);
    const signMat = new THREE.MeshStandardMaterial({ map: makeSignTexture(['DEAD', 'END']), roughness: 0.9 });
    signMat.userData.owned = true;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.85), signMat);
    sign.position.set(-1.2, 2.25, -0.72);
    sign.rotation.set(0, Math.PI, 0.08);
    g.add(sign);
    return orient(g, path, s, 0, 0);
  }

  function forkSign(main, s, side, misleading, rnd) {
    const g = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.8, 6), mat.darkWood);
    post.position.y = 1.4;
    g.add(post);
    // the true board points along the main road (away from `side`)
    const trueMat = new THREE.MeshStandardMaterial({ map: makeSignTexture([side > 0 ? '◀ EXIT' : 'EXIT ▶'], { size: 76 }), roughness: 0.9 });
    trueMat.userData.owned = true;
    const b1 = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.5), trueMat);
    b1.position.set(0, 2.35, 0.1);
    b1.rotation.set(0, Math.PI, -side * 0.06);
    g.add(b1);
    if (misleading) {
      // a second, lying board: "SAFE" pointing down the dead end
      const lieMat = new THREE.MeshStandardMaterial({ map: makeSignTexture([side > 0 ? 'SAFE ▶' : '◀ SAFE'], { size: 70, color: 'rgba(210,205,190,0.8)' }), roughness: 0.9 });
      lieMat.userData.owned = true;
      const b2 = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.48), lieMat);
      b2.position.set(0, 1.8, 0.1);
      b2.rotation.set(0, Math.PI, side * 0.1);
      g.add(b2);
    }
    return orient(g, main, s, side * (ROAD_W / 2 + 0.9), 0);
  }

  function forkIsland(main, branchPath, rnd) {
    // rocks + a dead tree in the wedge between the two roads
    const g = new THREE.Group();
    const a = branchPath.frame(13).p;
    const b = main.project(a, 0);
    const pm = main.frame(b.s).p;
    const c = pm.clone().lerp(a, 0.5);
    for (let i = 0; i < 4; i++) {
      const rk = new THREE.Mesh(rockGeo(rnd, 0.6 + rnd() * 0.6), mat.rock);
      rk.position.set(c.x + (rnd() - 0.5) * 1.6, 0.3, c.z + (rnd() - 0.5) * 1.6);
      rk.castShadow = true;
      g.add(rk);
    }
    const tree = new THREE.Mesh(treeGeometry(rnd, 7), mat.bark);
    tree.position.set(c.x, 0, c.z);
    tree.castShadow = true;
    g.add(tree);
    return g;
  }

  function lampMesh(path, s, x, on) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 5.2, 6), mat.metal);
    pole.position.y = 2.6;
    pole.castShadow = true;
    g.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.3), mat.metal);
    const inward = x > 0 ? -1 : 1;
    arm.position.set(inward * 0.6, 5.1, 0);
    arm.rotation.y = Math.PI / 2;
    g.add(arm);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.35, 8, 1, true), mat.metal);
    head.position.set(inward * 1.2, 4.95, 0);
    g.add(head);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), on ? mat.bulbOn : mat.bulbOff);
    bulb.position.set(inward * 1.2, 4.82, 0);
    g.add(bulb);
    if (on) {
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.warm, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.scale.set(2.6, 2.6, 1);
      bulb.add(glow);
      g.userData.glow = glow;
    }
    orient(g, path, s, x, 0);
    g.userData.bulb = bulb;
    return g;
  }

  function treeGeometry(rnd, height) {
    const parts = [];
    const top = new V3((rnd() - 0.5) * 0.8, height, (rnd() - 0.5) * 0.8);
    parts.push(cylinderBetween(new V3(0, -0.2, 0), top, 0.32 + rnd() * 0.12, 0.05, 7));
    const nb = 4 + Math.floor(rnd() * 3);
    for (let i = 0; i < nb; i++) {
      const t = 0.35 + rnd() * 0.5;
      const a = new V3().lerpVectors(new V3(0, 0, 0), top, t);
      const ang = rnd() * Math.PI * 2;
      const len = (1 - t) * height * (0.5 + rnd() * 0.4);
      const b = a.clone().add(new V3(Math.cos(ang) * len, len * (0.35 + rnd() * 0.5), Math.sin(ang) * len));
      parts.push(cylinderBetween(a, b, 0.07 + (1 - t) * 0.08, 0.012, 5));
      // twigs
      const mid = a.clone().lerp(b, 0.6);
      const ang2 = ang + (rnd() - 0.5) * 1.6;
      const c = mid.clone().add(new V3(Math.cos(ang2) * len * 0.4, len * 0.3, Math.sin(ang2) * len * 0.4));
      parts.push(cylinderBetween(mid, c, 0.03, 0.008, 4));
    }
    return mergeGeometries(parts);
  }

  function forest(main, roadPts, clearOfRoad, rnd) {
    const g = new THREE.Group();
    const variants = [treeGeometry(rnd, 9), treeGeometry(rnd, 12), treeGeometry(rnd, 7.5)];
    const placements = [[], [], []];
    const rocks = [];
    const m = new THREE.Matrix4();
    for (let a = -30; a < main.length + 20; a += 2.6) {
      const f = main.frame(a);
      for (let k = 0; k < 3; k++) {
        const side = rnd() < 0.5 ? -1 : 1;
        const dist = 6.2 + Math.pow(rnd(), 1.6) * 38;
        const p = f.p.clone().addScaledVector(f.r, side * dist).add(new V3((rnd() - 0.5) * 3, 0, (rnd() - 0.5) * 3));
        if (!clearOfRoad(p, 5.6)) continue;
        if (rnd() < 0.18) { if (clearOfRoad(p, 4.8)) rocks.push(p); continue; }
        placements[Math.floor(rnd() * 3)].push({ p, s: 0.75 + rnd() * 0.6, r: rnd() * Math.PI * 2, lean: (rnd() - 0.5) * 0.12 });
      }
    }
    variants.forEach((geo, vi) => {
      const list = placements[vi];
      const im = new THREE.InstancedMesh(geo, mat.bark, list.length);
      list.forEach((t, i) => {
        m.compose(t.p, new THREE.Quaternion().setFromEuler(new THREE.Euler(t.lean, t.r, t.lean)), new V3(t.s, t.s, t.s));
        im.setMatrixAt(i, m);
      });
      im.castShadow = true;
      g.add(im);
    });
    const rg = rockGeo(rnd, 0.7);
    const ri = new THREE.InstancedMesh(rg, mat.rock, rocks.length);
    rocks.forEach((p, i) => {
      const k = 0.5 + rnd() * 1.4;
      m.compose(p.clone().setY(0.15 * k), new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(), rnd() * 6, rnd())), new V3(k, k, k));
      ri.setMatrixAt(i, m);
    });
    g.add(ri);
    return g;
  }

  function fence(main, s0, s1, side, rnd) {
    const g = new THREE.Group();
    const posts = [];
    for (let s = s0; s < s1; s += 2.4) {
      if (rnd() < 0.08) continue;
      const p = main.toWorld(s, side * (ROAD_W / 2 + 2.2), 0);
      posts.push({ p, tilt: (rnd() - 0.5) * 0.3 });
    }
    const pg = new THREE.BoxGeometry(0.12, 1.4, 0.12);
    pg.translate(0, 0.7, 0);
    const im = new THREE.InstancedMesh(pg, mat.darkWood, posts.length);
    const m = new THREE.Matrix4();
    posts.forEach((q, i) => {
      m.compose(q.p, new THREE.Quaternion().setFromEuler(new THREE.Euler(q.tilt, 0, q.tilt * 0.6)), new V3(1, 0.8 + rnd() * 0.4, 1));
      im.setMatrixAt(i, m);
    });
    im.castShadow = true;
    g.add(im);
    const rails = [];
    for (let i = 0; i < posts.length - 1; i++) {
      if (rnd() < 0.15) continue;
      [0.55, 1.05].forEach((y) => {
        const a = posts[i].p.clone().setY(y + (rnd() - 0.5) * 0.12);
        const b = posts[i + 1].p.clone().setY(y + (rnd() - 0.5) * 0.12);
        rails.push(cylinderBetween(a, b, 0.04, 0.04, 4));
      });
    }
    if (rails.length) g.add(new THREE.Mesh(mergeGeometries(rails), mat.darkWood));
    return g;
  }

  function house(main, s, x, rnd) {
    const g = new THREE.Group();
    const w = 7 + rnd() * 3, d = 6 + rnd() * 2, h = 5 + rnd() * 2;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat.house);
    body.position.y = h / 2;
    body.castShadow = true;
    g.add(body);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.78, 3.4, 4), mat.roof);
    roof.position.y = h + 1.6;
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1, 1, d / w);
    g.add(roof);
    const winGeo = new THREE.PlaneGeometry(0.9, 1.2);
    for (let i = 0; i < 4; i++) {
      const lit = rnd() < 0.4;
      const win = new THREE.Mesh(winGeo, lit ? mat.window : mat.roof);
      win.position.set(-w / 2 + 1.4 + i * (w - 2.8) / 3, i % 2 ? h * 0.7 : h * 0.35, d / 2 + 0.02);
      g.add(win);
    }
    const f = main.frame(s);
    g.position.copy(f.p).addScaledVector(f.r, x);
    g.lookAt(f.p);
    return g;
  }

  function exitGate(main, s) {
    const g = new THREE.Group();
    [-1, 1].forEach((side) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 5, 8), mat.metal);
      post.position.set(side * (ROAD_W / 2 + 0.4), 2.5, 0);
      post.castShadow = true;
      g.add(post);
    });
    const signMat = new THREE.MeshBasicMaterial({ map: makeSignTexture(['EXIT'], { size: 110, color: '#ffd9a0' }), toneMapped: false });
    signMat.userData.owned = true;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W + 1, 1.2), signMat);
    sign.position.set(0, 4.6, 0);
    sign.rotation.y = Math.PI;
    g.add(sign);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.warm, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.set(14, 6, 1);
    glow.position.set(0, 4.6, 0.3);
    g.add(glow);
    return orient(g, main, s, 0, 0);
  }

  function beaconTower(main, s) {
    const g = new THREE.Group();
    const parts = [];
    const H = 38;
    const leg = (x, z) => [new V3(x * 3.2, 0, z * 3.2), new V3(x * 0.5, H, z * 0.5)];
    const legs = [leg(1, 1), leg(-1, 1), leg(-1, -1), leg(1, -1)];
    legs.forEach(([a, b]) => parts.push(cylinderBetween(a, b, 0.14, 0.08, 5)));
    for (let y = 4; y < H; y += 4.5) {
      const t = y / H;
      const ring = legs.map(([a, b]) => new V3().lerpVectors(a, b, t));
      const t2 = Math.min(1, (y + 4.5) / H);
      const ring2 = legs.map(([a, b]) => new V3().lerpVectors(a, b, t2));
      for (let i = 0; i < 4; i++) {
        parts.push(cylinderBetween(ring[i], ring[(i + 1) % 4], 0.05, 0.05, 4));
        parts.push(cylinderBetween(ring[i], ring2[(i + 1) % 4], 0.035, 0.035, 4));
      }
    }
    parts.push(cylinderBetween(new V3(0, H, 0), new V3(0, H + 6, 0), 0.06, 0.03, 5));
    const mesh = new THREE.Mesh(mergeGeometries(parts), mat.metal);
    g.add(mesh);
    const beacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.red, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
    beacon.scale.set(5, 5, 1);
    beacon.position.y = H + 6.2;
    g.add(beacon);
    const f = main.frame(s);
    g.position.copy(f.p).addScaledVector(f.r, -10);
    return { group: g, beacon };
  }

  // ===========================================================================
  // Characters
  // ===========================================================================
  function buildPlayer() {
    const root = new THREE.Group();
    const body = new THREE.Group();          // rotates / bobs
    root.add(body);
    const coat = new THREE.MeshStandardMaterial({ color: '#3a3430', roughness: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: '#1d1a18', roughness: 0.9 });
    const skin = new THREE.MeshStandardMaterial({ color: '#9b8a7c', roughness: 0.8 });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.5, 4, 10), coat);
    torso.position.y = 1.12;
    torso.castShadow = true;
    body.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), skin);
    head.position.y = 1.62;
    head.castShadow = true;
    body.add(head);
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), dark);
    hood.position.y = 1.64;
    hood.rotation.x = 0.35;
    body.add(hood);
    const limb = (len, r, m) => {
      const pivot = new THREE.Group();
      const g = new THREE.CapsuleGeometry(r, len, 3, 6);
      g.translate(0, -len / 2 - r, 0);
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = true;
      pivot.add(mesh);
      return pivot;
    };
    const legL = limb(0.62, 0.085, dark), legR = limb(0.62, 0.085, dark);
    legL.position.set(-0.11, 0.86, 0); legR.position.set(0.11, 0.86, 0);
    const armL = limb(0.48, 0.065, coat), armR = limb(0.48, 0.065, coat);
    armL.position.set(-0.29, 1.38, 0); armR.position.set(0.29, 1.38, 0);
    body.add(legL, legR, armL, armR);
    // flashlight in the right hand (the beam itself is a scene SpotLight aimed each frame)
    const torch = new THREE.Group();
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.22, 10), new THREE.MeshStandardMaterial({ color: '#1e1e22', metalness: 0.6, roughness: 0.45 }));
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.042, 12), new THREE.MeshBasicMaterial({ color: '#fff0cf', side: THREE.DoubleSide }));
    lens.rotation.x = Math.PI / 2;
    lens.position.y = -0.112;
    torch.add(tube, lens);
    torch.position.set(0, -0.68, 0);
    armL.add(torch);
    const tip = new THREE.Object3D();            // where the beam leaves the lens
    tip.position.set(0, -0.82, 0);
    armL.add(tip);
    return { root, body, legL, legR, armL, armR, tip, phase: 0 };
  }

  function buildGhost(faceTex) {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    const cloth = new THREE.MeshStandardMaterial({
      color: '#d5d9df', roughness: 0.95, transparent: true, opacity: 0.9,
      emissive: '#3c5878', emissiveIntensity: 0.85, side: THREE.DoubleSide
    });
    // dress: lathe profile from hem to shoulders
    const prof = [
      [0.62, 0.0], [0.58, 0.15], [0.5, 0.45], [0.4, 0.8], [0.3, 1.1], [0.24, 1.3], [0.26, 1.45], [0.27, 1.55], [0.2, 1.63], [0.07, 1.68]
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const dressGeo = new THREE.LatheGeometry(prof, 28);
    const base = dressGeo.attributes.position.array.slice();
    const dress = new THREE.Mesh(dressGeo, cloth);
    dress.castShadow = true;
    body.add(dress);
    // torn hem strips
    const strips = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const sg = new THREE.PlaneGeometry(0.22, 0.5, 1, 3);
      sg.translate(0, -0.25, 0);
      const sm = new THREE.Mesh(sg, cloth);
      sm.position.set(Math.cos(a) * 0.58, 0.05, Math.sin(a) * 0.58);
      sm.rotation.y = -a + Math.PI / 2;
      body.add(sm);
      strips.push(sm);
    }
    // head with face, and long black hair
    const headG = new THREE.Group();
    headG.position.y = 1.86;
    body.add(headG);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), new THREE.MeshStandardMaterial({ color: '#c9c7c4', roughness: 0.8 }));
    skull.scale.set(0.9, 1.12, 0.95);
    headG.add(skull);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.27, 0.33), new THREE.MeshBasicMaterial({ map: faceTex, transparent: true }));
    face.position.set(0, -0.01, 0.155);
    headG.add(face);
    const hairMat = new THREE.MeshStandardMaterial({ color: '#050506', roughness: 0.6, side: THREE.DoubleSide });
    const hair = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const front = Math.cos(a) > 0.55;                    // strands in front of the face
      const len = front ? 0.62 : 1.0 + Math.random() * 0.3;
      const hg = new THREE.PlaneGeometry(front ? 0.05 : 0.11, len, 1, 4);
      hg.translate(0, -len / 2, 0);
      const h = new THREE.Mesh(hg, hairMat);
      h.position.set(Math.sin(a) * 0.15, 0.13, Math.cos(a) * 0.15);
      h.rotation.y = a;
      h.rotation.x = front ? -0.05 : 0.08;
      headG.add(h);
      hair.push(h);
    }
    // arms reaching forward, long fingers
    const armMat = new THREE.MeshStandardMaterial({ color: '#bdbab6', roughness: 0.8 });
    const arms = [-1, 1].map((side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.26, 1.5, 0.02);
      const ag = new THREE.CapsuleGeometry(0.045, 0.62, 3, 6);
      ag.rotateX(Math.PI / 2);
      ag.translate(0, 0, 0.36);
      const arm = new THREE.Mesh(ag, armMat);
      pivot.add(arm);
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.07, 0.4, 8, 1, true), cloth);
      sleeve.rotation.x = Math.PI / 2;
      sleeve.position.z = 0.15;
      pivot.add(sleeve);
      for (let k = 0; k < 4; k++) {
        const fg = new THREE.CapsuleGeometry(0.012, 0.16, 2, 4);
        fg.rotateX(Math.PI / 2);
        fg.translate(0, 0, 0.09);
        const fm = new THREE.Mesh(fg, armMat);
        fm.position.set((k - 1.5) * 0.022, -0.01, 0.74);
        fm.rotation.set(0.25 + k * 0.05, (k - 1.5) * 0.12, 0);
        pivot.add(fm);
      }
      body.add(pivot);
      return pivot;
    });
    const light = new THREE.PointLight('#8fc8ff', 4, 13, 1.6);
    light.position.y = 1.4;
    root.add(light);
    return { root, body, dressGeo, base, strips, headG, hair, arms, light };
  }

  function animateGhost(t, reach, speed) {
    const gst = ghost;
    gst.body.position.y = 0.35 + Math.sin(t * 2.1) * 0.08;     // floating
    // cloth hem ripple
    const p = gst.dressGeo.attributes.position;
    const b = gst.base;
    for (let i = 0; i < p.count; i++) {
      const x = b[i * 3], y = b[i * 3 + 1], z = b[i * 3 + 2];
      const k = clamp(1 - y / 1.0, 0, 1);
      if (k <= 0) continue;
      const a = Math.atan2(z, x);
      const w = Math.sin(a * 5 + t * 3.2) * 0.06 * k + Math.sin(a * 9 - t * 4.1) * 0.03 * k;
      const r = 1 + w + speed * 0.02 * k;
      p.setXYZ(i, x * r, y + Math.sin(a * 3 + t * 2.5) * 0.03 * k, z * r - speed * 0.05 * k * k);
    }
    p.needsUpdate = true;
    gst.strips.forEach((sm, i) => { sm.rotation.x = 0.4 * speed * 0.1 + Math.sin(t * 4 + i) * 0.25; });
    gst.hair.forEach((h, i) => { h.rotation.z = Math.sin(t * 1.7 + i * 0.7) * 0.06; });
    gst.headG.rotation.z = Math.sin(t * 0.7) * 0.12 + 0.1;
    gst.headG.rotation.x = 0.15 + reach * 0.2;
    gst.arms.forEach((a, i) => {
      a.rotation.x = lerp(1.25, -0.05, reach) + Math.sin(t * 3 + i) * 0.06;  // hanging → reaching
      a.rotation.y = (i ? -1 : 1) * lerp(0.05, 0.18, reach);
    });
    gst.light.intensity = 2.6 + Math.sin(t * 13) * 0.3 + reach * 2;
  }

  function animatePlayer(dt, speedNow, airborne) {
    const pl = player;
    pl.phase += dt * speedNow * 1.45;
    const sw = airborne ? 0.5 : Math.min(1, speedNow / 6);
    const a = Math.sin(pl.phase) * 0.85 * sw;
    pl.legL.rotation.x = airborne ? -0.6 : a;
    pl.legR.rotation.x = airborne ? 0.4 : -a;
    pl.armL.rotation.x = -1.05 + a * 0.06;           // flashlight arm (her right hand) held out in front
    pl.armL.rotation.z = 0.12;
    pl.armR.rotation.x = a * 0.9;
    pl.body.position.y = airborne ? 0 : Math.abs(Math.cos(pl.phase)) * 0.06 * sw;
    pl.body.rotation.x = 0.12 * sw;
  }

  // ===========================================================================
  // HUD
  // ===========================================================================
  function buildHud(root) {
    const el = (tag, cls, html) => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (html !== undefined) e.innerHTML = html;
      return e;
    };
    const wrap = el('div', 'ge-hud');
    wrap.hidden = true;
    const vignette = el('div', 'ge-vignette');
    const top = el('div', 'ge-top');
    const levelEl = el('div', 'ge-level');
    const bar = el('div', 'ge-progress', '<span class="ge-progress-fill"></span><span class="ge-progress-tower" aria-hidden="true"></span>');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', 'Distance to the exit');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    const pauseBtn = el('button', 'ge-btn ge-pause', 'Pause');
    pauseBtn.type = 'button';
    const scoreEl = el('div', 'ge-scoreline');
    const hearts = el('div', 'ge-hearts');
    hearts.setAttribute('role', 'img');
    top.append(levelEl, hearts, bar, scoreEl, pauseBtn);
    const meter = el('div', 'ge-meter');
    meter.setAttribute('aria-live', 'off');
    const toast = el('div', 'ge-toast');
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    const touch = el('div', 'ge-touch',
      '<div class="ge-tpad ge-tpad--lr">' +
      '<button type="button" class="ge-tbtn ge-arrow" data-k="left" aria-label="Move left">◀</button>' +
      '<button type="button" class="ge-tbtn ge-arrow" data-k="right" aria-label="Move right">▶</button>' +
      '</div>' +
      '<div class="ge-tpad ge-tpad--ud">' +
      '<button type="button" class="ge-tbtn ge-arrow" data-k="jump" aria-label="Jump">▲</button>' +
      '<button type="button" class="ge-tbtn ge-arrow" data-k="turn" aria-label="Turn back (at a dead end)">▼</button>' +
      '</div>');
    const overlay = el('div', 'ge-overlay');
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'false');
    wrap.append(vignette, top, meter, toast, touch, overlay);
    root.appendChild(wrap);
    return {
      wrap, vignette, levelEl, bar, scoreEl, hearts, fill: bar.querySelector('.ge-progress-fill'), pauseBtn, meter, toast, touch, overlay
    };
  }

  let toastTimer = 0;
  function toast(msg, ms = 1600, sub) {
    hud.toast.textContent = msg;
    if (sub) { const e = document.createElement('span'); e.className = 'ge-toast-sub'; e.textContent = sub; hud.toast.append(e); }
    hud.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => hud.toast.classList.remove('show'), ms);
  }

  function showOverlay(html, buttons, side) {
    hud.overlay.classList.toggle('ge-overlay--side', !!side);
    hud.overlay.innerHTML = `<div class="ge-card">${html}<div class="ge-actions"></div></div>`;
    const actions = hud.overlay.querySelector('.ge-actions');
    buttons.forEach((b, i) => {
      const btn = document.createElement(b.href ? 'a' : 'button');
      btn.className = 'btn' + (i === 0 ? ' btn--primary' : '');
      btn.textContent = b.label;
      if (b.href) btn.href = b.href; else { btn.type = 'button'; btn.addEventListener('click', b.onClick); }
      actions.appendChild(btn);
    });
    hud.overlay.hidden = false;
    const first = actions.querySelector('button, a');
    if (first) first.focus({ preventScroll: true });
  }
  function hideOverlay() { hud.overlay.hidden = true; hud.overlay.innerHTML = ''; }

  // same test the CSS uses to show the on-screen arrows
  const TOUCH_UI = window.matchMedia('(hover: none) and (pointer: coarse), (max-width: 640px)').matches;
  const CONTROLS_HTML = TOUCH_UI
    ? '<ul class="keys">' +
      '<li><kbd>◀</kbd><kbd>▶</kbd> move (hold)</li>' +
      '<li><kbd>▲</kbd> jump the logs, gaps and spikes</li>' +
      '<li><kbd>▼</kbd> turn back at a dead end</li></ul>'
    : '<ul class="keys">' +
    '<li><kbd>←</kbd><kbd>→</kbd> or <kbd>A</kbd><kbd>D</kbd> move</li>' +
    '<li><kbd>Space</kbd> / <kbd>↑</kbd> jump the logs, gaps and spikes</li>' +
    '<li><kbd>↓</kbd> / <kbd>S</kbd> turn back at a dead end</li>' +
    '<li><kbd>P</kbd> / <kbd>Esc</kbd> pause</li></ul>';

  // ===========================================================================
  // Game flow
  // ===========================================================================
  function resetRun() {
    Object.assign(st, {
      path: 'main', s: START_S, x: 0, y: 0, vy: 0, dir: 1,
      speedMult: 1, stumbleT: 0, grabT: 0, turnT: 0, turning: false,
      g: START_S - level.cfg.targetGap - 2, ghostPath: 'main', ghostX: 0, ghostDelay: 0.5,
      fallT: 0, caughtT: 0, wonT: 0, surgeT: 0, closeness: 0,
      yaw: 0, introT: 0, deadEndShown: false,
      stunT: 0, invulnT: 0, hitFlash: 0, knockV: 0
    });
    level.obstacles.forEach((o) => { o.hit = false; if (o.hidden && o.mesh) o.mesh.visible = false; });
  }

  function currentPath() {
    return st.path === 'main' ? level.main : level.branches[st.path].path;
  }
  function pathS() {  // arc length on the current path
    return st.path === 'main' ? level.S(st.s) : st.s;
  }

  function attract() {
    if (!level || level.cfg.n !== 1) buildLevel(1);
    resetRun();
    mode = 'attract';
    hud.wrap.hidden = true;
    player.root.visible = false;
    ghost.root.visible = true;
    st.attractS = START_S - 10;
    start();
  }

  function play(n, newRun, immediate) {
    if (newRun || n === 1) { run.score = 0; run.time = 0; run.startLevel = n; run.hp = MAX_HP; }
    input.left = input.right = false;
    buildLevel(n);
    resetRun();
    mode = 'ready';
    st.introT = 0;
    player.root.visible = true;
    ghost.root.visible = true;
    hud.wrap.hidden = false;
    hud.levelEl.textContent = `Level ${n}`;
    // a fresh HUD: nothing left over from the previous run
    hud.fill.style.width = '0%';
    hud.scoreEl.textContent = `${Math.floor(run.score).toLocaleString()} · ${fmtTime(run.time)}`;
    hud.meter.textContent = ''; hud.meter.classList.remove('danger');
    hud.toast.classList.remove('show');
    hud.hearts.classList.remove('hit');
    const extra = [];
    if (n === 1) extra.push('She is behind you. Run for the red beacon. Trip over a log and she catches you and takes a heart.');
    if (level.forks.length) extra.push('At a fork, read the sign. One road is a <strong>dead end</strong>.');
    if (level.cfg.hidden) extra.push('Some pits and traps stay hidden until you are close.');
    if (level.cfg.misleading) extra.push('Not every sign tells the truth. Trust <strong>EXIT</strong>.');
    if (level.cfg.wisps) extra.push('Wisps drift across the road. Slip past on the side they are not.');
    if (level.cfg.blackout) extra.push('The lights are out.');
    showOverlay(
      `<p class="kicker">Ghost Escape · Level ${n}</p><h3>${level.cfg.name}</h3>` +
      `<p>${extra.join(' ')}</p>${CONTROLS_HTML}`,
      [
        { label: 'Run', onClick: beginRun },
        { label: 'Game select', onClick: () => onExit('menu') }
      ],
      true
    );
    renderHearts();
    start();
    if (immediate) beginRun();     // the briefing screen already explained the rules
  }

  function beginRun() {
    hideOverlay();
    mode = 'playing';
    toast('Run.', 900);
  }

  function pause() {
    if (mode !== 'playing') return;
    mode = 'paused';
    showOverlay(`<p class="kicker">Paused · Level ${level.cfg.n}</p><h3>Hold your breath.</h3>` + CONTROLS_HTML, [
      { label: 'Resume', onClick: () => { hideOverlay(); mode = 'playing'; last = performance.now(); } },
      { label: 'Restart run', onClick: () => play(1, true) },
      { label: 'Game select', onClick: () => onExit('menu') }
    ]);
  }

  function gameOver(kind) {
    const msg = {
      caught: 'She caught you.',
      fall: 'You fell into the dark.',
      spikes: 'The spikes stopped you.',
      wisp: 'A wisp took you.'
    }[kind];
    const n = level.cfg.n;
    const best = readBest();
    const merged = { level: Math.max(best.level, n), score: Math.max(best.score, Math.floor(run.score)), time: Math.max(best.time, Math.floor(run.time)) };
    const isBest = n > best.level || Math.floor(run.score) > best.score;
    try { localStorage.setItem(BEST_KEY, JSON.stringify(merged)); } catch (e) { /* storage blocked */ }
    showOverlay(
      `<p class="kicker">Run over</p><h3>${msg}</h3>
       <dl class="stats">
         <div><dt>Level reached</dt><dd>${n}</dd></div>
         <div><dt>Survival time</dt><dd>${fmtTime(run.time)}</dd></div>
         <div><dt>Score</dt><dd>${Math.floor(run.score).toLocaleString()}</dd></div>
         <div><dt>Personal best</dt><dd>Level ${merged.level} · ${merged.score.toLocaleString()}</dd></div>
       </dl>${isBest ? '<p class="new-best">New personal best</p>' : ''}`,
      [
        { label: 'Restart', onClick: () => play(1, true) },
        { label: 'Game select', onClick: () => onExit('menu') }
      ]);
  }

  function victory() {
    const n = level.cfg.n;
    run.score += 250 * n;
    const healed = run.hp < MAX_HP;
    run.hp = Math.min(MAX_HP, run.hp + 1);
    renderHearts();
    const best = readBest();
    try {
      localStorage.setItem(BEST_KEY, JSON.stringify({ level: Math.max(best.level, n + 1), score: Math.max(best.score, Math.floor(run.score)), time: Math.max(best.time, Math.floor(run.time)) }));
    } catch (e) { /* storage blocked */ }
    showOverlay(`<p class="kicker">Level ${n} cleared · +${250 * n}</p><h3>She is still out there.</h3>
      <p>${Math.floor(run.score).toLocaleString()} points · ${fmtTime(run.time)}</p>
      <p class="ge-heart-note">${healed ? '+1 heart · ' : ''}${run.hp} of ${MAX_HP} hearts</p>`, [
      { label: `Level ${n + 1}`, onClick: () => play(n + 1) },
      { label: 'Game select', onClick: () => onExit('menu') }
    ]);
  }

  // ----- input -----
  function onKey(e, down) {
    if (mode === 'idle' || mode === 'attract') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const onControl = e.target instanceof Element && e.target.closest('button, a, input, textarea, select');
    if (down && (k === 'Escape' || k === 'p' || k === 'P')) {
      if (mode === 'playing') { e.preventDefault(); pause(); }
      return;
    }
    if (mode !== 'playing') return;
    if (onControl && !k.startsWith('Arrow')) return;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') { input.left = down; e.preventDefault(); }
    else if (k === 'ArrowRight' || k === 'd' || k === 'D') { input.right = down; e.preventDefault(); }
    else if (down && (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W')) { e.preventDefault(); jump(); }
    else if (down && (k === 'ArrowDown' || k === 's' || k === 'S')) { e.preventDefault(); turnBack(); }
  }
  const keyDown = (e) => onKey(e, true);
  const keyUp = (e) => onKey(e, false);
  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', keyUp);

  hud.pauseBtn.addEventListener('click', () => pause());


  // lost: the index of a heart that just broke (it shatters and the row shakes)
  function renderHearts(lost = -1) {
    hud.hearts.innerHTML = Array.from({ length: MAX_HP }, (_, i) => `<span class="${i < run.hp ? 'on' : ''}${i === lost ? ' lost' : ''}"></span>`).join('');
    hud.hearts.setAttribute('aria-label', `Health: ${run.hp} of ${MAX_HP}`);
    if (lost >= 0) {
      hud.hearts.classList.remove('hit'); void hud.hearts.offsetWidth; hud.hearts.classList.add('hit');
    }
  }
  hud.touch.querySelectorAll('.ge-tbtn').forEach((b) => {
    const k = b.dataset.k;
    const press = (v) => (e) => {
      e.preventDefault();
      b.classList.toggle('down', v);
      if (v && b.setPointerCapture) { try { b.setPointerCapture(e.pointerId); } catch (err) { /* ok */ } }
      if (mode !== 'playing') return;
      if (k === 'left') input.left = v;
      else if (k === 'right') input.right = v;
      else if (v && k === 'jump') jump();
      else if (v && k === 'turn') turnBack();
    };
    b.addEventListener('pointerdown', press(true));
    b.addEventListener('pointerup', press(false));
    b.addEventListener('pointerleave', press(false));
    b.addEventListener('pointercancel', press(false));
  });

  /**
   * The player is hit: health drops at once, control is taken away for a short
   * stun, a controlled knockback is applied, the screen reacts, then control
   * returns. A cooldown stops one long contact from draining every heart.
   */
  function hurt(kind, o) {
    if (st.invulnT > 0 || mode !== 'playing') return false;
    // her touch ends the run; the road's hazards cost one heart each
    const before = run.hp;
    run.hp = kind === 'ghost' ? 0 : run.hp - 1;
    renderHearts(kind === 'ghost' ? -1 : before - 1);
    const left = run.hp === 1 ? 'Last heart left. Careful!' : `${run.hp} hearts left`;
    st.stunT = STUN;
    st.invulnT = INVULN;
    st.hitFlash = 1;
    st.vy = 0;
    input.left = input.right = false;
    if (kind === 'ghost') {
      st.g -= 9;                                // she is thrown back by the contact
      st.knockV = 3.5 * st.dir;                 // and you are shoved forward a little
      toast('She touched you', 1100);
    } else if (kind === 'spikes' || kind === 'wisp') {
      if (o) o.hit = true;
      st.knockV = -4 * st.dir;                  // knocked back out of it
      toast(kind === 'spikes' ? 'Spikes!' : 'The wisp burns', 1700, run.hp > 0 ? left : '');
      // you already paid a heart: the stun must not also hand you to her
      const at = st.path === 'main' ? st.s : level.branches[st.path].fork.s;
      st.g = Math.min(st.g, at - Math.max(7, level.cfg.targetGap * 0.85));
    } else if (kind === 'trip') {
      // you went down: she is on you at once, takes a heart, then is thrown off
      st.grabT = STUN + 0.2;
      toast('She caught you', 1700, run.hp > 0 ? left : '');
    } else if (kind === 'fall') {
      // climb out just before the hole
      const back = o ? o.s - o.len / 2 - 2.2 : st.s - 3;
      st.s = st.dir > 0 ? back : o ? o.s + o.len / 2 + 2.2 : st.s + 3;
      st.y = 0; st.vy = 0;
      st.g = Math.min(st.g, (st.path === 'main' ? st.s : st.s + level.branches[st.path].fork.s) - 10);
      st.grabT = 0;
      toast('You fell!', 1700, run.hp > 0 ? left : '');
    }
    audio.play('hurt');
    if (run.hp <= 0) {
      const modes = { ghost: 'caught', trip: 'caught', spikes: 'caughtSpikes', wisp: 'caughtWisp', fall: 'falling' };
      mode = modes[kind] || 'caught';
      st.caughtT = 0; st.fallT = 0;
      audio.play(kind === 'fall' ? 'fall' : 'caught');
    }
    return true;
  }

  function jump() {
    if (st.y <= 0.001 && !st.turning && st.stunT <= 0) { st.vy = JUMP_V; audio.play('jump'); }
  }
  function turnBack() {
    if (st.turning || st.y > 0.001 || st.stunT > 0) return;
    // only on a dead-end road: on the main road turning back would just run you into her
    if (st.path === 'main' || st.dir < 0) { if (st.path === 'main') toast('No turning back. Run!', 900); return; }
    st.turning = true;
    st.turnT = 0;
    st.dir = -st.dir;
    st.deadEndShown = false;
    input.left = input.right = false;
  }

  function onVisibility() {
    if (document.hidden) {
      if (mode === 'playing') pause();
      cancelAnimationFrame(rafId);
      rafId = 0;
    } else if (mode !== 'idle') {
      start();
    }
  }
  document.addEventListener('visibilitychange', onVisibility);

  function onResize() {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < h ? 74 : 64;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', onResize);
  onResize();

  // ===========================================================================
  // Simulation
  // ===========================================================================
  const tmpA = new V3(), tmpB = new V3(), camPos = new V3(), camLook = new V3();
  let camInit = false;

  function step(dt) {
    const cfg = level.cfg;

    if (mode === 'playing') {
      // ---- sideways + forward motion ----
      st.stunT = Math.max(0, st.stunT - dt);
      st.invulnT = Math.max(0, st.invulnT - dt);
      st.hitFlash = Math.max(0, st.hitFlash - dt * 1.8);
      const stunned = st.stunT > 0;
      // input is ignored during hit-stun
      const lat = stunned ? 0 : (input.right ? 1 : 0) - (input.left ? 1 : 0);
      if (!st.turning) st.x = clamp(st.x + clamp(lat, -1, 1) * 6.6 * dt * st.dir, -X_LIMIT, X_LIMIT);
      st.stumbleT = Math.max(0, st.stumbleT - dt);
      st.speedMult = st.stumbleT > 0 ? 0.5 : damp(st.speedMult, 1, 3, dt);
      let v = cfg.speed * st.speedMult;
      if (stunned) v = 0;                                   // stopped dead while stunned
      if (st.knockV) {                                     // controlled knockback, decays quickly
        st.s += st.knockV * dt;
        st.knockV *= Math.exp(-6 * dt);
        if (Math.abs(st.knockV) < 0.05) st.knockV = 0;
      }
      if (st.turning) {
        st.turnT += dt;
        v = 0;
        if (st.turnT > 0.32) st.turning = false;
      }

      // ---- dead end: the road stops ----
      if (st.path !== 'main') {
        const b = level.branches[st.path];
        if (st.dir > 0 && st.s >= b.end) {
          v = 0;
          st.s = b.end;
          if (!st.deadEndShown) { st.deadEndShown = true; toast(TOUCH_UI ? 'DEAD END. Turn back! (▼)' : 'DEAD END. Turn back! (↓ / S)', 2400); }
        }
      }
      st.s += v * st.dir * dt;
      run.time += dt;
      if (st.dir > 0) run.score += v * dt;

      // ---- jump physics ----
      if (st.y > 0 || st.vy > 0) {
        st.vy -= GRAVITY * dt;
        st.y = Math.max(0, st.y + st.vy * dt);
        if (st.y === 0) st.vy = 0;
      }

      // ---- switching roads at forks ----
      if (st.path === 'main') {
        for (let i = 0; i < level.forks.length; i++) {
          const f = level.forks[i];
          if (st.dir > 0 && st.s >= f.s && st.s - v * dt < f.s + 0.001) {
            if (st.x * f.side > 0.55) {
              const w = level.main.toWorld(level.S(st.s), st.x, 0, tmpA);
              const pr = level.branches[i].path.project(w, 0.5);
              st.path = i; st.s = Math.max(0.2, pr.s); st.x = clamp(pr.x, -X_LIMIT, X_LIMIT);
              break;
            }
          }
          // the wedge between the two roads
          if (st.s > f.s + 5 && st.s < f.s + 12 && st.x * f.side > 1.7 && st.y < 0.9 && st.stumbleT <= 0) {
            st.stumbleT = 0.5; st.x = -f.side * 0.5; toast('Rocks!', 900);
          }
        }
      } else if (st.s < 0) {
        const b = level.branches[st.path];
        const w = b.path.toWorld(st.s, st.x, 0, tmpA);
        const pr = level.main.project(w, level.S(b.fork.s));
        st.path = 'main'; st.s = pr.s - level.OFF;
        // back on the main road: you turn to face the tower again, away from the dead end
        st.x = clamp(-b.fork.side * 1.2, -X_LIMIT, X_LIMIT);
        if (st.dir < 0) { st.dir = 1; st.turning = true; st.turnT = 0; }
        st.s = Math.max(st.s, b.fork.s + 0.05);
      }
      if (st.path === 'main' && st.s < 4) { st.s = 4; }

      // ---- obstacles ----
      for (const o of level.obstacles) {
        if (o.kind === 'wisp') o.x = Math.sin(time * o.freq + o.ph) * o.amp;
        if (o.path !== st.path || o.hit) continue;
        const ds = st.s - o.s;
        if (o.hidden && o.mesh && !o.mesh.visible && Math.abs(ds) < 13) {
          o.mesh.visible = true;
          o.mesh.position.y = -0.4;
        }
        if (Math.abs(ds) > o.len / 2 + 0.35 || Math.abs(st.x - o.x) > o.w + 0.3) continue;
        if (o.effect === 'fall' && st.y <= 0.02) {
          // tolerance: a sliver at the very edge of a gap does not count
          if (o.kind !== 'pit' || Math.abs(st.x - o.x) < o.w) { if (hurt('fall', o)) break; }
        } else if (o.effect === 'wisp') {
          if (hurt('wisp', null)) break;
        } else if (o.effect === 'spikes' && st.y < o.h) {
          if (hurt('spikes', o)) break;
        } else if (o.effect === 'stumble' && st.y < o.h) {
          o.hit = true; st.stumbleT = 0.6; audio.play('trip');
          if (!hurt('trip', o)) toast('You tripped!', 900);      // (during the damage cooldown it is only a stumble)
        } else if (o.effect === 'block') {
          o.hit = false; st.stumbleT = 0.45;
          st.x = clamp(st.x + (st.x >= o.x ? 1 : -1) * 0.9, -X_LIMIT, X_LIMIT);
          st.s -= 0.6 * st.dir;
        }
      }

      // ---- the ghost ----
      const playerMain = st.path === 'main' ? st.s : level.branches[st.path].fork.s;
      st.ghostDelay -= dt;
      let gv = st.ghostDelay > 0 ? 0 : cfg.ghostSpeed;
      const gap = playerMain - st.g;
      if (cfg.surge && gap < 11) {                 // she lunges when she is close
        st.surgeT += dt;
        gv *= 1 + cfg.surgeAmt * Math.max(0, Math.sin(st.surgeT * 3.2));
      }
      // rubber band: she closes in fast if you get too far ahead
      if (gap > cfg.targetGap) gv = Math.min(cfg.speed * 1.25, cfg.ghostSpeed + (gap - cfg.targetGap) * 0.9);
      // fairness: once she is close she never outruns a player who keeps running.
      // Only your mistakes (trips, dead ends, turning back) let her catch you.
      else gv = Math.min(gv, cfg.speed * 0.97);
      st.g += gv * dt;
      // on a dead-end road she does not follow you in: she waits on the main
      // road just short of the fork, so a wrong turn costs time, not the run
      if (st.path !== 'main') st.g = Math.min(st.g, level.branches[st.path].fork.s - FORK_WAIT);
      // after a trip she is right on top of you while you are down, then thrown back
      if (st.grabT > 0) {
        const at = st.path === 'main' ? st.s : level.branches[st.path].fork.s;
        st.grabT -= dt;
        st.g = st.grabT > 0 ? at - 1.25 : at - Math.max(9, cfg.targetGap * 0.9);
      }
      st.ghostX = damp(st.ghostX, st.x, 1.6, dt);
      let caught = false;
      if (st.path === 'main') {
        caught = st.g >= st.s - 0.9;
      } else {
        const b = level.branches[st.path];
        const gb = st.g - b.fork.s;
        caught = gb > 0 && gb >= st.s - 0.9;
      }
      st.closeness = clamp(1 - (st.path === 'main' ? st.s - st.g : (st.s + level.branches[st.path].fork.s) - st.g) / 16, 0, 1);
      if (caught) {
        if (!hurt('ghost')) st.g = Math.min(st.g, (st.path === 'main' ? st.s : st.s + level.branches[st.path].fork.s) - 1.2);
      }

      // ---- the tower: escaped ----
      if (st.path === 'main' && st.s >= level.exitS) { mode = 'won'; st.wonT = 0; audio.play('win'); }

      // ---- HUD ----
      const prog = clamp((st.s - START_S) / (level.exitS - START_S), 0, 1);
      hud.fill.style.width = (prog * 100).toFixed(1) + '%';
      hud.bar.setAttribute('aria-valuenow', String(Math.round(prog * 100)));
      const dist = Math.max(0, Math.round(st.path === 'main' ? st.s - st.g : st.s + level.branches[st.path].fork.s - st.g));
      hud.meter.textContent = dist < 6 ? 'SHE IS RIGHT BEHIND YOU' : `She is ${dist} m behind you`;
      hud.meter.classList.toggle('danger', dist < 10);
      hud.scoreEl.textContent = `${Math.floor(run.score).toLocaleString()} · ${fmtTime(run.time)}`;
      hud.wrap.classList.toggle('ge-hit', st.hitFlash > 0);
      hud.vignette.style.setProperty('--hit', st.hitFlash.toFixed(3));
    }

    if (mode === 'falling') {
      st.fallT += dt;
      st.vy -= GRAVITY * 0.6 * dt;
      st.y += st.vy * dt;
      if (st.fallT > 1.25) { mode = 'over'; gameOver('fall'); }
    }
    if (mode === 'caught' || mode === 'caughtSpikes' || mode === 'caughtWisp') {
      st.caughtT += dt;
      if (mode === 'caught') st.g = damp(st.g, (st.path === 'main' ? st.s : st.s + level.branches[st.path].fork.s) - 1.9, 7, dt);
      if (st.caughtT > 1.3) { const k = mode === 'caught' ? 'caught' : mode === 'caughtWisp' ? 'wisp' : 'spikes'; mode = 'over'; gameOver(k); }
    }
    if (mode === 'won') {
      st.wonT += dt;
      st.s += level.cfg.speed * Math.max(0, 1 - st.wonT) * dt;
      st.g -= 4 * dt;                               // she falls back into the fog
      if (st.wonT > 1.6) { mode = 'over'; victory(); }
    }
    if (mode === 'ready') {
      st.introT += dt;
    }
  }

  // ---- place characters, camera, lights each frame ----
  function render(dt) {
    const cfg = level.cfg;
    const path = currentPath();
    const ps = pathS();
    const f = path.frame(ps);
    const fwd = tmpA.copy(f.t).multiplyScalar(st.dir);
    const shakeOn = !reduced;

    // player
    const pw = path.toWorld(ps, st.x, st.y, player.root.position);
    const targetYaw = Math.atan2(fwd.x, fwd.z);
    st.yaw = st.turning ? damp(st.yaw, targetYaw, 12, dt) : targetYaw;
    player.root.rotation.y = st.yaw;
    const moving = mode === 'playing' && !st.turning;
    const sp = moving ? cfg.speed * st.speedMult : (mode === 'won' ? 3 : 0);
    animatePlayer(dt, sp, st.y > 0.02);
    if (mode === 'falling') player.root.rotation.x = Math.min(1.2, st.fallT * 1.6);
    else player.root.rotation.x = 0;
    // in the caught close-up the camera is where your head is
    player.root.visible = mode !== 'attract' && !(mode === 'caught' && st.caughtT > 0.15);

    // ghost: on the main road (or inside the branch the player took)
    let gPath = level.main, gS = level.S(st.g);
    if (st.path !== 'main') {
      const b = level.branches[st.path];
      if (st.g > b.fork.s) { gPath = b.path; gS = st.g - b.fork.s; }
    }
    if (mode === 'attract') { gPath = level.main; gS = level.S(st.attractS + 34); }
    const gw = gPath.toWorld(gS, mode === 'attract' ? Math.sin(time * 0.3) * 1.2 : st.ghostX, 0, ghost.root.position);
    // face the player (or the camera in the menu)
    const lookAtP = mode === 'attract' ? camPos : pw;
    ghost.root.rotation.y = Math.atan2(lookAtP.x - gw.x, lookAtP.z - gw.z);
    const reach = mode === 'attract' ? 0.4 : clamp(st.closeness * 1.2, 0, 1);
    animateGhost(time, reach, mode === 'playing' ? cfg.ghostSpeed : 1);

    // camera
    let desiredPos, desiredLook;
    if (mode === 'attract') {
      st.attractS += dt * 2.2;
      if (st.attractS > level.exitS - 60) st.attractS = START_S - 10;
      const af = level.main.frame(level.S(st.attractS));
      desiredPos = tmpB.copy(af.p).addScaledVector(af.r, Math.sin(time * 0.2) * 1.2).setY(2.4 + Math.sin(time * 0.35) * 0.3);
      desiredLook = camLook.copy(level.main.frame(level.S(st.attractS + 20)).p).setY(1.6);
    } else if (mode === 'ready') {
      // a slow push-in on her, floating in the fog behind you
      const toP = new V3().subVectors(pw, gw).setY(0).normalize();
      const side = new V3(-toP.z, 0, toP.x);
      const push = Math.min(1, st.introT / 4);
      desiredPos = tmpB.copy(gw).addScaledVector(toP, 6.5 - push * 1.6).addScaledVector(side, -2.4).setY(1.7);
      desiredLook = camLook.copy(gw).addScaledVector(side, -1.6).setY(1.75);
    } else if (mode === 'caught' && st.caughtT > 0.15) {
      // you turn around: her face, inches away
      const toG = new V3().subVectors(gw, pw).setY(0).normalize();
      desiredPos = tmpB.copy(pw).addScaledVector(toG, -0.9).setY(1.75);
      desiredLook = camLook.copy(gw).setY(2.05);
    } else if (mode === 'falling') {
      desiredPos = camPos.clone();
      desiredLook = camLook.copy(pw);
    } else {
      const back = 6.6 + st.closeness * 3.2;
      desiredPos = tmpB.copy(pw).setY(st.y * 0.5).addScaledVector(fwd, -back).add(new V3(0, 3.9 + st.closeness * 0.8, 0));
      desiredLook = camLook.copy(pw).setY(1.2 + st.y * 0.3).addScaledVector(fwd, 6.5);
    }
    if (!camInit) { camPos.copy(desiredPos); camInit = true; }
    const ck = mode === 'caught' ? 9 : (mode === 'ready' ? 2.2 : 6);
    camPos.x = damp(camPos.x, desiredPos.x, ck, dt);
    camPos.y = damp(camPos.y, desiredPos.y, ck, dt);
    camPos.z = damp(camPos.z, desiredPos.z, ck, dt);
    camera.position.copy(camPos);
    if (shakeOn && (mode === 'playing' || mode === 'caught')) {
      const amp = mode === 'caught' ? 0.08 : st.closeness * 0.05;
      camera.position.x += (Math.random() - 0.5) * amp;
      camera.position.y += (Math.random() - 0.5) * amp;
    }
    camera.lookAt(desiredLook);

    // flashlight: from the lens toward the road ahead and slightly right, smoothed as you turn
    {
      flashRight.set(-fwd.z, 0, fwd.x).normalize();          // the player's right-hand side
      if (mode === 'attract' || !player.root.visible) {
        flash.position.copy(camera.position).addScaledVector(flashRight, 0.35);
        flash.position.y -= 0.3;
        flashGoal.copy(desiredLook);
      } else {
        player.root.updateMatrixWorld(true);
        player.tip.getWorldPosition(flash.position);
        flashGoal.copy(pw).addScaledVector(fwd, 24).addScaledVector(flashRight, 2.2);
        flashGoal.y = pw.y + 0.6;
      }
      if (!flashInit) { flashAim.copy(flashGoal); flashInit = true; }
      flashAim.x = damp(flashAim.x, flashGoal.x, 10, dt);
      flashAim.y = damp(flashAim.y, flashGoal.y, 10, dt);
      flashAim.z = damp(flashAim.z, flashGoal.z, 10, dt);
      flash.target.position.copy(flashAim);
      flash.target.updateMatrixWorld();
      // a slight hand tremor and a rare weak-battery dip
      flash.intensity = FLASH_I * (0.97 + Math.sin(time * 9.1) * 0.015 + Math.sin(time * 2.3) * 0.015) * (Math.random() < 0.004 ? 0.55 : 1);
      beam.position.copy(flash.position);
      beam.lookAt(flashAim);
    }

    // moon & shadow follow the action
    const focus = mode === 'attract' ? camPos : pw;
    moon.position.copy(focus).addScaledVector(MOON_DIR, 60);
    moon.target.position.copy(focus);
    moonSprite.position.copy(camera.position).addScaledVector(MOON_DIR, 420);

    // lamps: give the 3 nearest lit lamps a real light; flicker some
    const lit = level.lamps.filter((l) => l.on);
    lit.forEach((l) => { l.d = l.bulb.getWorldPosition(tmpB).distanceToSquared(focus); });
    lit.sort((a, b) => a.d - b.d);
    lampLights.forEach((L, i) => {
      const l = lit[i];
      if (!l) { L.intensity = 0; return; }
      l.bulb.getWorldPosition(L.position);
      L.position.y -= 0.3;
      let k = 1;
      if (l.flicker) k = Math.random() < 0.06 ? 0.1 : (0.8 + Math.sin(time * 23 + i) * 0.2);
      L.intensity = 3.2 * k;
    });

    // tower beacon blinks
    if (level.tower) level.tower.beacon.material.opacity = 0.35 + 0.65 * (Math.sin(time * 3) > 0.2 ? 1 : 0.25);

    // ground mist drifts around the camera
    mists.forEach((m, i) => {
      const a = (i / mists.length) * Math.PI * 2 + time * 0.02;
      const r = 10 + (i % 5) * 9;
      m.position.set(focus.x + Math.cos(a) * r, 1.2 + (i % 3) * 0.5, focus.z + Math.sin(a) * r);
    });

    // wisps float across the road
    level.obstacles.forEach((o) => {
      if (o.kind !== 'wisp' || !o.mesh) return;
      orient(o.mesh, level.main, level.S(o.s), o.x, 1.0 + Math.sin(time * 2 + o.ph) * 0.15);
    });

    // hidden traps rise up when revealed
    level.obstacles.forEach((o) => {
      if (o.mesh && o.mesh.visible && o.mesh.position.y < 0) o.mesh.position.y = Math.min(0, o.mesh.position.y + dt * 2.2);
    });

    // HUD: vignette tightens as she gets close
    const c = mode === 'caught' ? 1 : st.closeness || 0;
    hud.vignette.style.opacity = (0.25 + c * 0.75).toFixed(3);

    renderer.render(scene, camera);
  }

  function frame(now) {
    rafId = requestAnimationFrame(frame);
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000 || 0.016));   // never negative (first frame)
    last = now;
    time += dt;
    if (!level) return;
    if (mode !== 'paused' && mode !== 'over') step(dt);
    render(dt);
  }

  function start() {
    if (rafId) return;
    last = performance.now();
    rafId = requestAnimationFrame(frame);
  }

  function destroy() {
    cancelAnimationFrame(rafId);
    rafId = 0;
    mode = 'idle';
    window.removeEventListener('keydown', keyDown);
    window.removeEventListener('keyup', keyUp);
    window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', onVisibility);
    disposeLevel();
    scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    });
    Object.values(tex).forEach((t) => t.dispose());
    Object.values(mat).forEach((m) => m.dispose());
    groundTex.dispose();
    renderer.dispose();
    renderer.domElement.remove();
    hud.wrap.remove();
  }

  function stopToMenu() {
    hideOverlay();
    attract();
  }

  const api = {
    attract,
    play,
    menu: stopToMenu,
    destroy,
    get mode() { return mode; },
    /** read-only snapshot for automated play-testing (used only with ?debug) */
    jumpTo(n) { play(n, true); },
    /** testing: put the runner on the main road at s (lane x), with her the usual gap behind */
    place(s, x) { st.path = 'main'; st.dir = 1; st.s = s; st.x = x; st.g = s - level.cfg.targetGap; },
    debugState() {
      if (!level) return null;
      return {
        mode, s: st.s, x: st.x, y: st.y, g: st.g, path: st.path, dir: st.dir, n: level.cfg.n,
        speed: level.cfg.speed, exitS: level.exitS,
        forks: level.forks.map((f) => ({ s: f.s, side: f.side })),
        obstacles: level.obstacles.map((o) => ({ path: o.path, kind: o.kind, s: o.s, x: o.x, w: o.w, len: o.len }))
      };
    }
  };
  // automated play-testing only: /any-missing-page?debug
  if (/[?&]debug/.test(window.location.search)) window.__stationWorld = api;
  return api;
}
