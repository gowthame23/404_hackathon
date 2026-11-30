/**
 * ZOMBIE SHOOTER — first-person survival on a dead street. Endless waves.
 *
 * Everything is generated in code (no downloaded models): the street,
 * buildings, cars, and the zombies (jointed procedural rigs with walk cycles).
 * Non-gory: hits throw pale sparks; the dead crumble into dust.
 *
 * It is dark: the player's flashlight (a shadow-casting spot that follows the
 * view) is the light. Five buildings can be entered (rooms, doorways, a counter);
 * three have stairs to a walkable roof. Walls, floors, ramps and roofs are a small
 * collision layer (see `level`); zombies find their way with a waypoint graph and
 * come from the street, alleys, pits in the road, rooftops and the buildings.
 *
 * Waves 1–5 slow walkers · 6–10 more and faster · 11+ runners · 21+ brutes and
 * spitters (ranged) · 31+ screamers (buff others) · 51+ elite packs.
 * A boss every 10 waves, rotating: CHARGER (dodge its charge, shoot it while
 * it is stunned), SUMMONER (shoot its shield orbs first), SPLITTER (splits).
 *
 * export function createZombieShooter(root, { reducedMotion, audio, onExit, autoStart, preview }) → { destroy() }
 * preview: a silent, input-free view for the dashboard card (the flashlight sweeps the street).
 */
import * as THREE from '/vendor/three.module.min.js';

const V3 = THREE.Vector3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const BEST_KEY = 'eu404_zombie_best';


function canvasTex(w, h, draw, rep) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
  t.anisotropy = 4;
  return t;
}

function asphaltTex() {
  return canvasTex(256, 256, (ctx, w, h) => {
    const img = ctx.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const n = 38 + Math.random() * 22;
      img.data[i * 4] = n; img.data[i * 4 + 1] = n; img.data[i * 4 + 2] = n + 3; img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    ctx.strokeStyle = 'rgba(10,10,12,0.8)';
    for (let i = 0; i < 10; i++) {
      ctx.lineWidth = 1 + Math.random();
      let x = Math.random() * w, y = Math.random() * h;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (Math.random() - 0.5) * 50; y += (Math.random() - 0.5) * 50; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = `rgba(5,5,8,${0.1 + Math.random() * 0.2})`;
      ctx.beginPath(); ctx.ellipse(Math.random() * w, Math.random() * h, 10 + Math.random() * 30, 6 + Math.random() * 20, Math.random() * 3, 0, 7); ctx.fill();
    }
  }, [6, 9]);
}

function facadeTex(seed) {
  let s = seed;
  const r = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  return canvasTex(256, 512, (ctx, w, h) => {
    ctx.fillStyle = '#26262b'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { ctx.fillStyle = `rgba(0,0,0,${r() * 0.25})`; ctx.fillRect(r() * w, r() * h, 2 + r() * 6, 2 + r() * 6); }
    for (let y = 30; y < h - 40; y += 64) {
      for (let x = 22; x < w - 30; x += 58) {
        const lit = r() < 0.12;
        ctx.fillStyle = lit ? `rgba(255,${190 + r() * 40},${120 + r() * 40},0.9)` : (r() < 0.3 ? '#0c0c0f' : '#15161b');
        ctx.fillRect(x, y, 30, 40);
        ctx.strokeStyle = '#0a0a0c'; ctx.lineWidth = 3; ctx.strokeRect(x, y, 30, 40);
      }
    }
  });
}

// ---------------------------------------------------------------- world
// The street runs along z. Building fronts stand at |x| = SIDE_X. Everything the
// player and the zombies can touch lives in `level`:
//   walls    axis-aligned boxes {minX,maxX,minZ,maxZ,minY,maxY} (block bodies whose
//            vertical span overlaps them: a roof parapet blocks someone on the roof,
//            not someone in the street)
//   surfaces walkable rectangles above the street (roofs, stair ramps)
//   circles  round obstacles (pits)
//   nodes    the zombie navigation graph (street, doors, rooms, stairs, roofs)
const SIDE_X = 11.5;
const WORLD = { x: 22, z: 31 };
const BOUNDS = { x: 8.2, z: 31 };      // the open street (spawns)
const WALL_T = 0.3;
// five buildings you can walk into; three have stairs up to the roof
const ENTERABLE = [
  { side: -1, z0: -25, D: 11, W: 9, H: 4.4, roof: true },
  { side: 1, z0: -17, D: 10, W: 9, H: 4.2, roof: false },
  { side: 1, z0: -3, D: 11, W: 9, H: 4.4, roof: true, bulb: true },
  { side: -1, z0: 3, D: 10, W: 9, H: 4.2, roof: false },
  { side: -1, z0: 17, D: 11, W: 9, H: 4.4, roof: true }
];
const PITS = [[-4.2, -19.5], [4.6, 7.5], [-2.2, 24.5]];

function makeLevel() {
  return { walls: [], surfaces: [], circles: [], navBlocks: [], nodes: [], solids: [], surfacesLit: [], buildings: [], corners: [], pits: [] };
}

function groundAt(L, x, z, y, step = 0.55) {
  let best = 0;
  for (const s of L.surfaces) {
    if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
    const h = s.ramp ? s.h0 + (s.h1 - s.h0) * clamp(((s.ramp === 'z' ? z : x) - s.a0) / (s.a1 - s.a0), 0, 1) : s.h;
    if (h <= y + step && h > best) best = h;
  }
  return best;
}

/** push a body (circle of radius r, feet at y, height hgt) out of walls; true if it touched one */
function collide(L, p, y, r, hgt = 1.7) {
  let hit = false;
  for (let pass = 0; pass < 2; pass++) {
    for (const w of L.walls) {
      if (y >= w.maxY - 0.05 || y + hgt <= w.minY) continue;
      if (p.x < w.minX - r || p.x > w.maxX + r || p.z < w.minZ - r || p.z > w.maxZ + r) continue;
      const cx = clamp(p.x, w.minX, w.maxX), cz = clamp(p.z, w.minZ, w.maxZ);
      const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-8) { const d = Math.sqrt(d2); p.x = cx + (dx / d) * r; p.z = cz + (dz / d) * r; }
      else {
        const l = p.x - w.minX, rr = w.maxX - p.x, b = p.z - w.minZ, f = w.maxZ - p.z, m = Math.min(l, rr, b, f);
        if (m === l) p.x = w.minX - r; else if (m === rr) p.x = w.maxX + r; else if (m === b) p.z = w.minZ - r; else p.z = w.maxZ + r;
      }
      hit = true;
    }
  }
  for (const c of L.circles) {
    if (y > 0.3) continue;
    const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), R = c.r + r;
    if (d < R && d > 1e-6) { p.x = c.x + (dx / d) * R; p.z = c.z + (dz / d) * R; hit = true; }
  }
  return hit;
}

// does a straight walk from a to b at height y hit anything? (for the zombie AI)
function segBox(ax, az, bx, bz, minX, maxX, minZ, maxZ) {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dz = bz - az;
  for (const [p, d, lo, hi] of [[ax, dx, minX, maxX], [az, dz, minZ, maxZ]]) {
    if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return false; continue; }
    let u0 = (lo - p) / d, u1 = (hi - p) / d;
    if (u0 > u1) [u0, u1] = [u1, u0];
    t0 = Math.max(t0, u0); t1 = Math.min(t1, u1);
    if (t0 > t1) return false;
  }
  return true;
}
function clearLine(L, ax, az, bx, bz, y, r = 0.38) {
  for (const w of L.walls) {
    if (w.minY >= y + 1.6 || w.maxY <= y + 0.3) continue;
    if (segBox(ax, az, bx, bz, w.minX - r, w.maxX + r, w.minZ - r, w.maxZ + r)) return false;
  }
  for (const b of L.navBlocks) {
    if (Math.abs(b.y - y) > 0.6) continue;
    if (segBox(ax, az, bx, bz, b.minX - r, b.maxX + r, b.minZ - r, b.maxZ + r)) return false;
  }
  if (y < 0.3) for (const c of L.circles) {
    if (segBox(ax, az, bx, bz, c.x - c.r - r, c.x + c.r + r, c.z - c.r - r, c.z + c.r + r)) return false;
  }
  return true;
}

function buildNav(L, links) {
  const N = L.nodes;
  N.forEach((n) => { n.edges = []; });
  for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) {
    const a = N[i], b = N[j];
    if (Math.abs(a.y - b.y) > 0.3) continue;
    const d = Math.hypot(a.x - b.x, a.z - b.z);
    if (d > 15 || !clearLine(L, a.x, a.z, b.x, b.z, a.y)) continue;
    a.edges.push([j, d]); b.edges.push([i, d]);
  }
  for (const [i, j, oneWay] of links) {
    const a = N[i], b = N[j], d = Math.hypot(a.x - b.x, a.z - b.z) + Math.abs(a.y - b.y);
    a.edges.push([j, d]);
    if (!oneWay) b.edges.push([i, d]);
  }
}
function findPath(L, from, to) {
  const N = L.nodes, n = N.length;
  const dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  dist[from] = 0;
  for (;;) {
    let u = -1, best = Infinity;
    for (let i = 0; i < n; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
    if (u < 0 || u === to) break;
    done[u] = 1;
    for (const [v, w] of N[u].edges) if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; }
  }
  if (!isFinite(dist[to])) return null;
  const path = [];
  for (let v = to; v >= 0; v = prev[v]) path.unshift(v);
  return path;
}

function buildWorld(scene) {
  scene.background = new THREE.Color('#020203');
  scene.fog = new THREE.FogExp2('#020203', 0.05);
  // almost nothing but the flashlight: a whisper of night fill so silhouettes aren't pure 0
  scene.add(new THREE.HemisphereLight('#1c2536', '#000000', 0.06));
  const moon = new THREE.DirectionalLight('#a9bfe2', 0.05);
  moon.position.set(-8, 20, -10);
  scene.add(moon);

  const L = makeLevel();
  const owned = [];
  const mat = (o) => { const m = new THREE.MeshStandardMaterial(o); owned.push(m); return m; };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 100), mat({ map: asphaltTex(), roughness: 0.55, color: '#8a8a90' }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  // centre line + sidewalks
  const lineMat = mat({ color: '#9b9070', roughness: 0.8 });
  for (let z = -40; z < 40; z += 6) {
    const l = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 2.6), lineMat);
    l.rotation.x = -Math.PI / 2; l.position.set(0, 0.01, z);
    scene.add(l);
  }
  const walkMat = mat({ color: '#3a3a3e', roughness: 0.9 });
  [-1, 1].forEach((s) => {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 100), walkMat);
    w.rotation.x = -Math.PI / 2; w.position.set(s * 9.85, 0.012, 0); w.receiveShadow = true;
    scene.add(w);
  });

  // a box that is drawn, blocks bodies and stops bullets
  const box = (minX, maxX, minY, maxY, minZ, maxZ, m, opt = {}) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(maxX - minX, maxY - minY, maxZ - minZ), m);
    mesh.position.set((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);
    mesh.castShadow = opt.cast !== false; mesh.receiveShadow = true;
    scene.add(mesh);
    if (opt.solid !== false) { L.walls.push({ minX, maxX, minZ, maxZ, minY, maxY }); L.solids.push(mesh); }
    L.surfacesLit.push(mesh);
    return mesh;
  };

  // ---- the five enterable buildings
  const plaster = mat({ color: '#6d6a64', roughness: 0.95 });
  const inner = mat({ color: '#4d4a45', roughness: 0.95 });
  const floorM = mat({ color: '#3b3029', roughness: 0.85 });
  const stairM = mat({ color: '#55504a', roughness: 0.9 });
  const roofM = mat({ color: '#2e2d2b', roughness: 0.95 });
  const trimM = mat({ color: '#2a2623', roughness: 0.8 });
  const links = [];
  const node = (x, z, y, tag) => { L.nodes.push({ x, z, y, tag }); return L.nodes.length - 1; };
  ENTERABLE.forEach((b, bi) => {
    const { side, z0, D, W, H } = b, t = WALL_T;
    // local (u: into the building from its street face, v: along the street) → world
    const X = (u) => side * (SIDE_X + u);
    const R = (u0, u1, v0, v1) => ({ minX: Math.min(X(u0), X(u1)), maxX: Math.max(X(u0), X(u1)), minZ: z0 + v0, maxZ: z0 + v1 });
    const wbox = (u0, u1, v0, v1, y0, y1, m, opt) => { const r = R(u0, u1, v0, v1); return box(r.minX, r.maxX, y0, y1, r.minZ, r.maxZ, m, opt); };
    const front = mat({ map: facadeTex(77 + bi * 13), color: '#8c8780', roughness: 0.9, emissive: '#ffffff', emissiveIntensity: 0.04 });
    front.emissiveMap = front.map;
    const doorV0 = D / 2 - 1.1, doorV1 = D / 2 + 1.1;
    // shell
    wbox(0, t, 0, doorV0, 0, H, front);
    wbox(0, t, doorV1, D, 0, H, front);
    wbox(0, t, doorV0, doorV1, 2.7, H, front);                        // over the door
    wbox(W - t, W, 0, D, 0, H, plaster);
    wbox(0, W, 0, t, 0, H, plaster);
    wbox(0, W, D - t, D, 0, H, plaster);
    // floor
    const fl = R(t, W - t, t, D - t);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(fl.maxX - fl.minX, fl.maxZ - fl.minZ), floorM);
    floor.rotation.x = -Math.PI / 2; floor.position.set((fl.minX + fl.maxX) / 2, 0.015, (fl.minZ + fl.maxZ) / 2); floor.receiveShadow = true;
    scene.add(floor);
    // inner wall A (front room | back room), doorway near the side wall
    const aU = W / 2;
    wbox(aU - t / 2, aU + t / 2, t, 1.4, 0, H, inner);
    wbox(aU - t / 2, aU + t / 2, 2.9, D - t, 0, H, inner);
    wbox(aU - t / 2, aU + t / 2, 1.4, 2.9, 2.5, H, inner);
    // inner wall B: a small side room off the front room (a corridor-like door)
    const bV = D - 3.2;
    wbox(t, 1.1, bV, bV + t, 0, H, inner);
    wbox(2.5, aU - t / 2, bV, bV + t, 0, H, inner);
    wbox(1.1, 2.5, bV, bV + t, 2.5, H, inner);
    // a counter in the front room
    wbox(aU - 1.7, aU - 1.1, D / 2 + 0.8, bV - 0.9, 0, 1.0, trimM);
    // open door leaf, swung against the wall (decor)
    wbox(t, t + 1.0, doorV1 - 0.06, doorV1, 0, 2.6, trimM, { solid: false });

    const nodes = {};
    nodes.out = node(X(-1.5), z0 + D / 2, 0, 'street');
    nodes.door = node(X(1.1), z0 + D / 2, 0, 'in' + bi);
    nodes.fr = node(X(W / 4), z0 + 2.0, 0, 'in' + bi);
    nodes.fr2 = node(X(1.4), z0 + bV - 0.9, 0, 'in' + bi);
    nodes.sideIn = node(X(1.8), z0 + bV + 1.3, 0, 'in' + bi);
    nodes.side = node(X(W / 4 + 0.4), z0 + D - 1.4, 0, 'in' + bi);
    nodes.a0 = node(X(aU - 0.9), z0 + 2.15, 0, 'in' + bi);
    nodes.a1 = node(X(aU + 0.9), z0 + 2.15, 0, 'in' + bi);
    nodes.br = node(X(aU + 1.4), z0 + D / 2 + 0.5, 0, 'in' + bi);
    nodes.br2 = node(X(aU + 1.4), z0 + D - 1.3, 0, 'in' + bi);
    const info = { ...b, X, nodes, inside: R(t, W - t, t, D - t), spawnInside: nodes.br2 };

    if (b.roof) {
      // stairs along the back wall, from the floor to a hatch in the roof
      const su0 = W - 1.75, su1 = W - t, vs0 = 1.4, vs1 = 1.4 + H * 1.5;
      const steps = Math.round(H / 0.22);
      for (let i = 0; i < steps; i++) {
        const a = vs0 + ((vs1 - vs0) * i) / steps, bb = vs0 + ((vs1 - vs0) * (i + 1)) / steps;
        wbox(su0, su1, a, bb, 0, (H * (i + 1)) / steps, stairM, { solid: false });
      }
      const sr = R(su0, su1, vs0, vs1);
      L.surfaces.push({ ...sr, ramp: 'z', a0: sr.minZ, a1: sr.maxZ, h0: 0, h1: H });
      // a rail on the open side (also stops anyone walking under the stairs)
      wbox(su0 - 0.1, su0, vs0 + 1.2, vs1, 0, H + 0.95, trimM);
      // roof, with the hatch over the upper stairs
      const hv0 = vs0 + (vs1 - vs0) * 0.3;
      const pieces = [[0, W, 0, hv0], [0, W, vs1, D], [0, su0 - 0.1, hv0, vs1]];
      pieces.forEach(([u0, u1, v0, v1]) => {
        wbox(u0, u1, v0, v1, H - 0.25, H, roofM, { solid: false });
        L.surfaces.push({ ...R(u0, u1, v0, v1), h: H });
      });
      L.navBlocks.push({ ...R(su0 - 0.1, W, hv0, vs1), y: H });
      wbox(su0 - 0.1, W - 0.2, hv0 - 0.1, hv0, H, H + 0.95, trimM);   // a rail on the hatch's far edge
      // parapet with a gap on the street side (you, and they, can drop down there)
      const pH = H + 0.75, jv0 = 1.6, jv1 = 3.4;
      wbox(0, 0.2, 0, jv0, H, pH, plaster);
      wbox(0, 0.2, jv1, D, H, pH, plaster);
      wbox(W - 0.2, W, 0, D, H, pH, plaster);
      wbox(0, W, 0, 0.2, H, pH, plaster);
      wbox(0, W, D - 0.2, D, H, pH, plaster);
      // stair + roof nodes
      nodes.sb = node(X(W - 1.0), z0 + vs0 - 0.5, 0, 'in' + bi);
      nodes.s1 = node(X(W - 1.0), z0 + (vs0 + vs1) / 2, H / 2, 'stairs' + bi);
      nodes.st = node(X(W - 1.0), z0 + vs1 + 0.6, H, 'roof' + bi);
      nodes.rk = node(X(W - 2.6), z0 + D - 1.2, H, 'roof' + bi);
      nodes.rc = node(X(W / 2 - 1), z0 + D / 2, H, 'roof' + bi);
      nodes.rb = node(X(2.0), z0 + D - 1.4, H, 'roof' + bi);
      nodes.rf = node(X(0.9), z0 + (jv0 + jv1) / 2, H, 'roof' + bi);
      nodes.land = node(X(-1.8), z0 + (jv0 + jv1) / 2, 0, 'street');
      links.push([nodes.sb, nodes.s1], [nodes.s1, nodes.st], [nodes.rf, nodes.land, true]);
      info.roofRect = R(0.3, W - 0.3, 0.3, D - 0.3);
      info.spawnRoof = [nodes.rc, nodes.rb, nodes.rk];
    } else {
      wbox(0, W, 0, D, H - 0.25, H, roofM, { solid: false });
    }
    if (b.bulb) {
      const bulb = new THREE.PointLight('#ffd7a0', 3, 7, 2);
      bulb.position.set(X(W / 4), H - 0.6, z0 + D / 2);
      scene.add(bulb);
      L.bulb = bulb;
    }
    L.buildings.push(info);
  });

  // ---- the rest of the street: solid facades (gaps between them are dark alleys)
  [-1, 1].forEach((side) => {
    const mine = ENTERABLE.filter((b) => b.side === side).sort((a, b) => a.z0 - b.z0);
    let z = -WORLD.z - 4;
    let k = 0;
    const end = WORLD.z + 4;
    while (z < end) {
      const nextB = mine.find((b) => b.z0 + b.D > z);
      if (nextB && z >= nextB.z0 - 0.01) { z = nextB.z0 + nextB.D + 0.2; continue; }
      const limit = nextB ? nextB.z0 - 0.2 : end;
      let d = Math.min(rand(6, 10), limit - z);
      if (d < 2.6) {                      // too narrow for a building: a dark alley
        z = limit + 0.4;
        continue;
      }
      const w = rand(7, 10), hgt = rand(8, 18);
      const tex = facadeTex(Math.floor(rand(1, 9999)));
      tex.repeat.set(1, hgt / 14);
      tex.wrapT = THREE.RepeatWrapping;
      const m = mat({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.05, roughness: 0.9 });
      const x0 = SIDE_X, x1 = SIDE_X + w;
      box(Math.min(side * x0, side * x1), Math.max(side * x0, side * x1), 0, hgt, z, z + d, m);
      const gap = k % 3 === 1 ? 3.5 : 0.2;
      z += d + gap;
      k++;
    }
  });
  // dark corners: the mouths of the alleys between buildings, and the far ends of the
  // sidewalks. Only points with room to stand (no wall within reach) are kept.
  {
    const free = (x, z) => !L.walls.some((w) => w.minY < 1.6 && x > w.minX - 0.6 && x < w.maxX + 0.6 && z > w.minZ - 0.6 && z < w.maxZ + 0.6)
      && !ENTERABLE.some((b) => Math.sign(x) === b.side && Math.abs(x) > SIDE_X - 0.6 && z > b.z0 - 0.6 && z < b.z0 + b.D + 0.6);
    for (const side of [-1, 1]) {
      for (let z = -WORLD.z + 2; z <= WORLD.z - 2; z += 0.5) {
        const x = side * (SIDE_X + 1.5);
        if (free(x, z) && !L.corners.some((c) => Math.abs(c.z - z) < 3 && Math.sign(c.x) === side)) L.corners.push({ x, z });
      }
      for (const z of [-28.5, 28.5]) if (free(side * 10.3, z)) L.corners.push({ x: side * 10.3, z });
    }
  }
  // the world's edge (no walking off into the void)
  const edgeM = mat({ color: '#111', roughness: 1 });
  [[-WORLD.x - 1, -WORLD.x, -WORLD.z - 5, WORLD.z + 5], [WORLD.x, WORLD.x + 1, -WORLD.z - 5, WORLD.z + 5]].forEach(([a, b, c, d]) => box(a, b, 0, 20, c, d, edgeM, { cast: false }));

  // ---- wrecked cars (collide, stop bullets)
  const carCols = ['#3b2f2a', '#2a3036', '#3a3a30', '#30262b'];
  const cars = [[-4.6, -14, 0.25], [4.8, -2, -0.4], [-3.8, 9, 0.9], [3.9, 20, 0.15], [-5.2, -24, -0.2]];
  const colliders = [];
  cars.forEach(([x, z, ry], i) => {
    const g = new THREE.Group();
    const bm = mat({ color: carCols[i % carCols.length], roughness: 0.6, metalness: 0.4 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.75, 4.3), bm); body.position.y = 0.6; g.add(body);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.6, 2.2), bm); cab.position.set(0, 1.25, -0.2); g.add(cab);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.45, 2.0), mat({ color: '#0d1116', roughness: 0.15, metalness: 0.6 }));
    glass.position.set(0, 1.28, -0.2); g.add(glass);
    const wm = mat({ color: '#111', roughness: 0.9 });
    [[-0.95, -1.35], [0.95, -1.35], [-0.95, 1.35], [0.95, 1.35]].forEach(([wx, wz]) => {
      const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.25, 12), wm);
      wh.rotation.z = Math.PI / 2; wh.position.set(wx, 0.36, wz); g.add(wh);
    });
    if (i === 1) {  // a tail light still flickering
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.05), new THREE.MeshBasicMaterial({ color: '#ff3040' }));
      tl.position.set(0.6, 0.75, 2.16); g.add(tl);
      const pl = new THREE.PointLight('#ff2030', 1.5, 6, 1.8); pl.position.set(0.6, 0.8, 2.6); g.add(pl);
      g.userData.flicker = pl;
    }
    g.position.set(x, 0, z); g.rotation.y = ry;
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; L.solids.push(o); } });
    scene.add(g);
    colliders.push({ x, z, ry, hw: 1.1, hd: 2.3, obj: g });
    // for the AI, the car's axis-aligned extent
    const ex = Math.abs(Math.cos(ry)) * 1.1 + Math.abs(Math.sin(ry)) * 2.3, ez = Math.abs(Math.sin(ry)) * 1.1 + Math.abs(Math.cos(ry)) * 2.3;
    L.navBlocks.push({ minX: x - ex, maxX: x + ex, minZ: z - ez, maxZ: z + ez, y: 0 });
  });

  // ---- pits in the road: they climb out of these
  const pitM = new THREE.MeshBasicMaterial({ color: '#000000' }); owned.push(pitM);
  const rubM = mat({ color: '#3d3a36', roughness: 1 });
  PITS.forEach(([x, z]) => {
    const hole = new THREE.Mesh(new THREE.CircleGeometry(1.05, 24), pitM);
    hole.rotation.x = -Math.PI / 2; hole.position.set(x, 0.02, z); scene.add(hole);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.16, 6, 24), rubM);
    lip.rotation.x = -Math.PI / 2; lip.position.set(x, 0.05, z); lip.scale.z = 0.6; lip.receiveShadow = true; scene.add(lip);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + rand(-0.3, 0.3);
      const c = new THREE.Mesh(new THREE.DodecahedronGeometry(rand(0.12, 0.26), 0), rubM);
      c.position.set(x + Math.cos(a) * rand(1.2, 1.7), 0.08, z + Math.sin(a) * rand(1.2, 1.7)); scene.add(c);
    }
    L.circles.push({ x, z, r: 1.15 });
    L.pits.push({ x, z });
  });

  // ---- street nodes (a grid along the road and both sidewalks)
  for (let zz = -29; zz <= 29; zz += 5.8) for (const xx of [-9.9, -5.2, 0, 5.2, 9.9]) {
    if (L.circles.some((c) => Math.hypot(c.x - xx, c.z - zz) < c.r + 0.6)) continue;
    if (L.navBlocks.some((b) => b.y === 0 && xx > b.minX - 0.5 && xx < b.maxX + 0.5 && zz > b.minZ - 0.5 && zz < b.maxZ + 0.5)) continue;
    node(xx, zz, 0, 'street');
  }
  L.corners.forEach((c) => { c.node = node(c.x, c.z, 0, 'street'); });
  buildNav(L, links);

  // street lamps: only two still work, weakly
  const lamps = [];
  const poleMat = mat({ color: '#25282d', metalness: 0.6, roughness: 0.5 });
  [[-8.4, -18], [8.4, -6], [-8.4, 6], [8.4, 18], [-8.4, 28]].forEach(([x, z], i) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 6, 8), poleMat);
    pole.position.set(x, 3, z); scene.add(pole);
    const on = i === 1 || i === 3;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshBasicMaterial({ color: on ? '#ffd9a0' : '#1a1a1a' }));
    head.position.set(x * 0.9, 5.9, z); scene.add(head);
    if (!on) return;
    const Lt = new THREE.PointLight('#ffc27a', 4, 9, 2);
    Lt.position.set(x * 0.9, 5.6, z); scene.add(Lt);
    lamps.push({ L: Lt, head, base: 4, flicker: i === 3 });
  });

  // barricades + a burning barrel at both ends
  const conc = mat({ color: '#5c5a55', roughness: 0.95 });
  [-1, 1].forEach((end) => {
    for (let x = -7; x <= 7; x += 2.3) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.9, 0.6), conc);
      b.position.set(x + rand(-0.2, 0.2), 0.45, end * 34 + rand(-0.3, 0.3)); b.rotation.y = rand(-0.15, 0.15);
      scene.add(b);
    }
  });
  const fire = new THREE.PointLight('#ff7a2a', 4, 9, 1.8);
  fire.position.set(6, 1.3, -30);
  scene.add(fire);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.9, 12), mat({ color: '#3a2a20', roughness: 0.8, metalness: 0.3 }));
  barrel.position.set(6, 0.45, -30); scene.add(barrel);

  return { colliders, lamps, fire, owned, level: L };
}

// ---------------------------------------------------------------- zombie rigs
const TYPES = {
  walker:    { hp: 3,  speed: 1.5, scale: 1.0, pts: 100, dmg: 9,  skin: '#7f8a80', shirt: ['#3a3a44', '#4a3f35', '#2e3a3a', '#463a3a'] },
  runner:    { hp: 2,  speed: 3.7, scale: 0.92, pts: 150, dmg: 7, skin: '#8a8c86', shirt: ['#2c2c33', '#3b3030'], lean: 0.45 },
  brute:     { hp: 10, speed: 1.25, scale: 1.4, pts: 300, dmg: 18, skin: '#6e7a70', shirt: ['#2a2520'], wide: 1.35 },
  spitter:   { hp: 3,  speed: 1.6, scale: 1.0, pts: 220, dmg: 8, skin: '#8c8f74', shirt: ['#3a3a28'], ranged: true },
  screamer:  { hp: 3,  speed: 1.9, scale: 1.05, pts: 250, dmg: 8, skin: '#9aa3ad', shirt: ['#20242c'], aura: true },
  splitling: { hp: 2,  speed: 3.2, scale: 0.75, pts: 80,  dmg: 6, skin: '#8b8778', shirt: ['#3d3628'] },
  // bosses
  charger:   { hp: 40, speed: 1.6, scale: 2.0, pts: 2500, dmg: 35, skin: '#5f6a62', shirt: ['#1d1b19'], wide: 1.5, boss: 'The Charger' },
  summoner:  { hp: 24, speed: 1.1, scale: 1.7, pts: 2500, dmg: 12, skin: '#9aa0a8', shirt: ['#15161c'], boss: 'The Summoner', robe: true },
  splitter:  { hp: 22, speed: 1.4, scale: 1.75, pts: 2500, dmg: 16, skin: '#857f6c', shirt: ['#2c271d'], wide: 1.6, boss: 'The Splitter' }
};

function buildZombie(type, eyeTex) {
  const T = TYPES[type];
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const skin = new THREE.MeshStandardMaterial({ color: T.skin, roughness: 0.85 });
  const cloth = new THREE.MeshStandardMaterial({ color: T.shirt[Math.floor(Math.random() * T.shirt.length)], roughness: 0.95 });
  const pants = new THREE.MeshStandardMaterial({ color: '#202126', roughness: 0.95 });
  const parts = [];
  const tag = (m, part) => { m.userData.part = part; parts.push(m); return m; };
  const wide = T.wide || 1;

  const hips = new THREE.Group(); hips.position.y = 0.95; body.add(hips);
  const torso = tag(new THREE.Mesh(new THREE.BoxGeometry(0.5 * wide, 0.62, 0.28 * wide), cloth), 'body');
  torso.position.y = 0.36; hips.add(torso);
  if (T.robe) {
    const robe = tag(new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.2, 14, 1, true), cloth), 'body');
    robe.position.y = -0.35; hips.add(robe);
  }
  const neck = new THREE.Group(); neck.position.y = 0.7; hips.add(neck);
  const head = tag(new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 12), skin), 'head');
  head.scale.set(0.95, 1.12, 1.0); head.position.y = 0.17; neck.add(head);
  // sunken eyes: two dim points
  [-1, 1].forEach((s) => {
    const e = new THREE.Sprite(new THREE.SpriteMaterial({ map: eyeTex, color: '#f2e9c8', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.85 }));
    e.scale.set(0.09, 0.09, 1); e.position.set(s * 0.055, 0.2, 0.13); neck.add(e);
  });
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.08), new THREE.MeshStandardMaterial({ color: '#141010', roughness: 1 }));
  jaw.position.set(0, 0.07, 0.11); neck.add(jaw);

  const limb = (len, r, m) => {
    const p = new THREE.Group();
    const g = new THREE.CapsuleGeometry(r, len, 3, 8); g.translate(0, -len / 2 - r, 0);
    const mesh = tag(new THREE.Mesh(g, m), 'body');
    p.add(mesh);
    return p;
  };
  const armL = limb(0.55, 0.06 * wide, skin), armR = limb(0.55, 0.06 * wide, skin);
  armL.position.set(-0.3 * wide, 0.62, 0); armR.position.set(0.3 * wide, 0.62, 0);
  hips.add(armL, armR);
  const legL = limb(0.72, 0.08 * wide, pants), legR = limb(0.72, 0.08 * wide, pants);
  legL.position.set(-0.12 * wide, 0, 0); legR.position.set(0.12 * wide, 0, 0);
  hips.add(legL, legR);
  if (T.robe) { legL.visible = legR.visible = false; }

  root.scale.setScalar(T.scale);
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.userData.root = root; } });
  return { root, body, hips, neck, head, armL, armR, legL, legR, parts, mats: [skin, cloth, pants], phase: Math.random() * 6.28 };
}

function animateZombie(z, dt, moving, speed, t) {
  const rig = z.rig;
  rig.phase += dt * (moving ? 2.2 + speed * 1.4 : 0.6);
  const s = Math.sin(rig.phase);
  const lean = (TYPES[z.type].lean || 0.12) + (z.charging ? 0.5 : 0);
  rig.hips.rotation.x = lean;
  rig.legL.rotation.x = moving ? s * 0.7 : 0;
  rig.legR.rotation.x = moving ? -s * 0.7 : 0;
  // arms reaching forward, swaying
  const reach = -1.35 + Math.sin(rig.phase * 0.5 + 1) * 0.12;
  rig.armL.rotation.x = reach + s * 0.12;
  rig.armR.rotation.x = reach - s * 0.12;
  rig.armL.rotation.z = 0.12; rig.armR.rotation.z = -0.12;
  rig.neck.rotation.z = Math.sin(t * 0.9 + rig.phase) * 0.18;
  rig.neck.rotation.x = 0.2;
  rig.body.position.y = moving ? Math.abs(Math.cos(rig.phase)) * 0.05 : 0;
}

function eyeTexture() {
  return canvasTex(32, 32, (ctx) => {
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, 'rgba(255,255,240,1)'); g.addColorStop(0.3, 'rgba(255,240,200,0.5)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 32, 32);
  });
}

// ---------------------------------------------------------------- the game
export function createZombieShooter(root, opts = {}) {
  const audio = opts.audio || { play() {} };
  const onExit = opts.onExit || (() => {});
  const reduced = !!opts.reducedMotion;
  const touch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;

  const renderer = new THREE.WebGLRenderer({ antialias: window.devicePixelRatio < 2, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.domElement.className = 'game-canvas';
  root.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const world = buildWorld(scene);
  const L = world.level;
  const eyeTex = eyeTexture();
  const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 220);
  scene.add(camera);

  // ----- the blaster (view model)
  const gun = new THREE.Group();
  const gunMetal = new THREE.MeshStandardMaterial({ color: '#2a2d33', metalness: 0.7, roughness: 0.35 });
  const gBody = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.13, 0.5), gunMetal); gun.add(gBody);
  const gBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.34, 10), gunMetal);
  gBarrel.rotation.x = Math.PI / 2; gBarrel.position.set(0, 0.02, -0.38); gun.add(gBarrel);
  const gGrip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.18, 0.1), gunMetal); gGrip.position.set(0, -0.13, 0.12); gGrip.rotation.x = 0.3; gun.add(gGrip);
  const coilMat = new THREE.MeshBasicMaterial({ color: '#9fd2ff' });
  const gCoil = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 16), coilMat); gCoil.position.set(0, 0.02, -0.18); gun.add(gCoil);
  gun.position.set(0.2, -0.2, -0.46);
  gun.scale.setScalar(0.45);
  camera.add(gun);
  const muzzle = new THREE.PointLight('#bfe3ff', 0, 6, 2);
  muzzle.position.set(0.24, -0.18, -1.0);
  camera.add(muzzle);
  // the flashlight: a shadow-casting spot held in the left hand, just below the eye
  // (the blaster is on the right, out of the cone).
  // It points wherever you look (mouse / touch drag), trailing the view a touch.
  const TORCH_I = 160;
  const torch = new THREE.SpotLight('#fff0d2', TORCH_I, 44, 0.4, 0.55, 1.35);
  torch.position.set(-0.2, -0.14, -0.1);
  torch.castShadow = true;
  torch.shadow.mapSize.set(1024, 1024);
  torch.shadow.camera.near = 0.25;
  torch.shadow.camera.far = 44;
  torch.shadow.bias = -0.0004;
  torch.shadow.radius = 2;
  camera.add(torch);
  camera.add(torch.target);
  torch.target.position.set(-0.04, -0.06, -10);
  const torchLag = { x: 0, y: 0 };
  // a faint fill so your own gun is not pitch black
  const handFill = new THREE.PointLight('#c8d4e6', 0.25, 1.6, 2);
  handFill.position.set(0.15, -0.1, -0.3);
  camera.add(handFill);

  // ----- HUD
  const hud = document.createElement('div');
  hud.className = 'zs-hud';
  hud.innerHTML = `
    <div class="zs-top">
      <div class="zs-wave"><span class="zs-label">Wave</span><b class="zs-wave-n">1</b><span class="zs-left"></span></div>
      <div class="zs-score"><span class="zs-label">Score</span><b class="zs-score-n">0</b></div>
      <button type="button" class="zs-pause-btn" aria-label="Pause">II</button>
    </div>
    <div class="zs-boss" hidden><span class="zs-boss-name"></span><span class="zs-boss-bar"><i></i></span><span class="zs-boss-hint"></span></div>
    <div class="zs-cross" aria-hidden="true"><i></i></div>
    <div class="zs-msg" role="status" aria-live="polite"></div>
    <div class="zs-bottom">
      <div class="zs-health"><span class="zs-label">Health</span><span class="zs-hbar"><i></i></span><b class="zs-hp">100</b></div>
      <div class="zs-ammo"><b class="zs-mag">12</b><span>/ 12</span><span class="zs-reload-hint"></span></div>
    </div>
    <div class="zs-damage" aria-hidden="true"></div>
    <div class="zs-touch" ${touch ? '' : 'hidden'}>
      <div class="zs-stick"><i></i></div>
      <button type="button" class="zs-tbtn zs-fire" aria-label="Fire">FIRE</button>
      <button type="button" class="zs-tbtn zs-reload" aria-label="Reload">R</button>
      <button type="button" class="zs-tbtn zs-jump" aria-label="Jump">JUMP</button>
      <button type="button" class="zs-tbtn zs-light" aria-label="Flashlight on or off">LIGHT</button>
    </div>
    <div class="zs-overlay" hidden></div>`;
  root.appendChild(hud);
  const $ = (s) => hud.querySelector(s);
  const ui = {
    wave: $('.zs-wave-n'), left: $('.zs-left'), score: $('.zs-score-n'), hp: $('.zs-hp'), hbar: $('.zs-hbar i'),
    mag: $('.zs-mag'), reloadHint: $('.zs-reload-hint'), msg: $('.zs-msg'), dmg: $('.zs-damage'), cross: $('.zs-cross'),
    boss: $('.zs-boss'), bossName: $('.zs-boss-name'), bossBar: $('.zs-boss-bar i'), bossHint: $('.zs-boss-hint'),
    overlay: $('.zs-overlay'), stick: $('.zs-stick'), knob: $('.zs-stick i'), fireBtn: $('.zs-fire'), reloadBtn: $('.zs-reload'), jumpBtn: $('.zs-jump'), lightBtn: $('.zs-light'),
    pauseBtn: $('.zs-pause-btn')
  };

  // ----- state
  const st = {
    mode: 'ready', // ready | playing | paused | over
    pos: new V3(0, 1.6, 12), yaw: 0, pitch: 0, vel: new V3(), feet: 0, vy: 0, grounded: true, torchOn: true,
    hp: 100, mag: 12, reloading: 0, fireCd: 0, firing: false,
    wave: 0, toSpawn: 0, spawnCd: 0, intermission: 0, kills: 0, score: 0, time: 0,
    shake: 0, bob: 0, recoil: 0
  };
  const MAG = 12;
  const keys = {};
  const zombies = [];
  const projectiles = [];
  const fx = [];
  let boss = null;
  let msgTimer = 0;

  function message(text, ms = 1800) {
    ui.msg.textContent = text;
    ui.msg.classList.add('show');
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => ui.msg.classList.remove('show'), ms);
  }

  // ----- wave design (endless, with a levelling-off curve)
  function waveDef(w) {
    const k = w - 1;
    const isBoss = w % 10 === 0;
    const bossType = ['charger', 'summoner', 'splitter'][Math.floor(w / 10 - 1) % 3];
    const types = [['walker', 10]];
    if (w >= 6) types.push(['walker', 4]);
    if (w >= 11) types.push(['runner', 3 + Math.min(4, (w - 11) * 0.3)]);
    if (w >= 21) types.push(['brute', 2], ['spitter', 2]);
    if (w >= 31) types.push(['screamer', 1.5]);
    return {
      isBoss, bossType,
      count: Math.round(Math.min(110, (6 + k * 2.1 + Math.max(0, w - 20) * 0.8) * (isBoss ? 0.5 : 1))),
      types,
      speedMult: 1 + 0.55 * (1 - Math.exp(-k / 14)) + (w >= 51 ? 0.15 : 0),
      hpMult: 1 + Math.max(0, w - 10) * 0.025,
      dmgMult: 1 + Math.min(1, k * 0.02),
      maxAlive: Math.min(26, 6 + Math.floor(w * 0.55)),
      interval: Math.max(0.3, 1.7 - w * 0.035),
      elite: w >= 51
    };
  }
  let def = waveDef(1);

  function pickType() {
    const total = def.types.reduce((a, [, wt]) => a + wt, 0);
    let r = Math.random() * total;
    for (const [t, wt] of def.types) { r -= wt; if (r <= 0) return t; }
    return 'walker';
  }

  // where they come from. Returns { p, kind } with kind street | corner | pit | roof | inside
  function playerOnRoof(b) { return b.roofRect && st.feet > b.H - 0.6 && st.pos.x > b.roofRect.minX - 1 && st.pos.x < b.roofRect.maxX + 1 && st.pos.z > b.roofRect.minZ - 1 && st.pos.z < b.roofRect.maxZ + 1; }
  function spawnPoint(minDist, kindWanted) {
    const far = (x, z) => Math.hypot(x - st.pos.x, z - st.pos.z) >= minDist;
    const roofs = L.buildings.filter((b) => b.roof && !playerOnRoof(b));
    for (let i = 0; i < 40; i++) {
      const roll = Math.random();
      const kind = kindWanted || (roll < 0.3 ? 'street' : roll < 0.5 ? 'corner' : roll < 0.72 ? 'pit' : roll < 0.88 ? 'roof' : 'inside');
      if (kind === 'street') {
        const z = (Math.random() < 0.5 ? -1 : 1) * (BOUNDS.z - rand(0, 2)), x = rand(-7, 7);
        if (far(x, z)) return { p: new V3(x, 0, z), kind };
      } else if (kind === 'corner' && L.corners.length) {
        const c = L.corners[Math.floor(Math.random() * L.corners.length)];
        if (far(c.x, c.z)) return { p: new V3(c.x, 0, c.z), kind };
      } else if (kind === 'pit') {
        const c = L.pits[Math.floor(Math.random() * L.pits.length)];
        if (far(c.x, c.z)) return { p: new V3(c.x, 0, c.z), kind };
      } else if (kind === 'roof' && roofs.length) {
        const b = roofs[Math.floor(Math.random() * roofs.length)];
        const n = L.nodes[b.spawnRoof[Math.floor(Math.random() * b.spawnRoof.length)]];
        if (far(n.x, n.z) || kindWanted) return { p: new V3(n.x, n.y, n.z), kind };
      } else if (kind === 'inside') {
        const b = L.buildings[Math.floor(Math.random() * L.buildings.length)];
        const n = L.nodes[b.spawnInside];
        const inThere = st.pos.x > b.inside.minX && st.pos.x < b.inside.maxX && st.pos.z > b.inside.minZ && st.pos.z < b.inside.maxZ;
        if (!inThere && (far(n.x, n.z) || kindWanted)) return { p: new V3(n.x, 0, n.z), kind };
      }
    }
    return { p: new V3(0, 0, st.pos.z > 0 ? -BOUNDS.z : BOUNDS.z), kind: 'street' };
  }

  // ----- health bars over the zombies (bosses use the big bar at the top)
  const BAR_W = 0.72, BAR_H = 0.075;
  const barBgGeo = new THREE.PlaneGeometry(BAR_W + 0.05, BAR_H + 0.05);
  const barFillGeo = new THREE.PlaneGeometry(BAR_W, BAR_H).translate(BAR_W / 2, 0, 0);   // grows from the left
  const barBgMat = new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.6, fog: false, depthWrite: false });
  function makeBar() {
    const g = new THREE.Group();
    const bg = new THREE.Mesh(barBgGeo, barBgMat);
    const fill = new THREE.Mesh(barFillGeo, new THREE.MeshBasicMaterial({ color: '#7fd36b', fog: false, toneMapped: false, depthWrite: false }));
    fill.position.set(-BAR_W / 2, 0, 0.002);
    bg.renderOrder = 5; fill.renderOrder = 6;
    g.add(bg, fill);
    g.visible = false;
    scene.add(g);
    return { g, fill };
  }
  const barCol = new THREE.Color();
  function updateBars() {
    for (const z of zombies) {
      if (!z.bar) continue;
      const r = z.rig.root.position;
      const d = Math.hypot(r.x - st.pos.x, r.z - st.pos.z);
      const f = clamp(z.hp / z.maxHp, 0, 1);
      // shown once it has been hit, or when it is close; never while rising or crumbling
      z.bar.g.visible = st.mode !== 'preview' && !z.dying && z.rise <= 0 && d < 26 && (f < 1 || d < 11);
      if (!z.bar.g.visible) continue;
      z.bar.g.position.set(r.x, r.y + 1.95 * TYPES[z.type].scale + 0.25, r.z);
      z.bar.g.quaternion.copy(camera.quaternion);
      z.bar.fill.scale.x = Math.max(0.001, f);
      z.bar.fill.material.color.copy(barCol.setHSL(0.33 * f, 0.75, 0.5));
    }
  }

  function spawn(type, at, extra = {}) {
    const T = TYPES[type];
    const rig = buildZombie(type, eyeTex);
    const sp = at && at.isVector3 ? { p: at, kind: 'street' } : (at || spawnPoint(14));
    const p = sp.p;
    rig.root.position.copy(p);
    scene.add(rig.root);
    const hpMult = T.boss ? 1 + Math.max(0, st.wave / 10 - 1) * 0.5 : def.hpMult;
    const z = {
      type, rig, hp: T.hp * hpMult, maxHp: T.hp * hpMult,
      speed: T.speed * (T.boss ? 1 : def.speedMult) * rand(0.9, 1.12) * (def.elite && !T.boss ? 1.12 : 1),
      dmg: T.dmg * def.dmgMult, attackCd: 0, dying: 0, flash: 0, gen: extra.gen || 0,
      state: 'walk', timer: rand(2, 4), orbs: null, chargeDir: null,
      kind: sp.kind, baseY: p.y, vy: 0, grounded: true, path: null, pi: 0, repath: 0, stumble: 0,
      // they come up out of the dark: crawl out of a pit, climb over a parapet, or rise in a corner
      rise: sp.kind === 'pit' ? 2.4 : sp.kind === 'roof' ? 1.2 : 0.9
    };
    z.riseMax = z.rise;
    if (!T.boss) z.bar = makeBar();
    if (sp.kind === 'pit') { dust(new V3(p.x, 0.2, p.z), 1.4); audio.play('groan'); }
    if (type === 'summoner') {
      z.orbs = [0, 1, 2].map((i) => {
        const orb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), new THREE.MeshBasicMaterial({ color: '#a8d0ff' }));
        orb.userData.part = 'orb'; orb.userData.root = rig.root; orb.userData.orbIndex = i;
        scene.add(orb);
        return { mesh: orb, hp: 3, a: (i / 3) * Math.PI * 2 };
      });
    }
    if (T.aura) {
      const aura = new THREE.PointLight('#9fc0ff', 2.5, 4, 2); aura.position.y = 1.4; rig.root.add(aura);
    }
    rig.root.position.y = p.y - 1.6;
    zombies.push(z);
    if (T.boss) {
      boss = z;
      ui.boss.hidden = false;
      ui.bossName.textContent = T.boss;
      ui.bossHint.textContent = {
        charger: 'Dodge the charge. Shoot it while it is stunned.',
        summoner: 'Destroy its three shield orbs first.',
        splitter: 'It splits when it dies. Keep moving.'
      }[type];
      audio.play('boss');
    }
    return z;
  }

  function startWave() {
    st.wave += 1;
    def = waveDef(st.wave);
    st.toSpawn = def.count;
    st.spawnCd = 1.2;
    ui.wave.textContent = st.wave;
    if (def.isBoss) {
      const name = TYPES[def.bossType].boss;
      message(`Wave ${st.wave} · ${name}`, 2600);
      st.bossPending = 1.5;   // the boss arrives a moment after the title
    } else {
      message(`Wave ${st.wave}`, 1600);
    }
    audio.play('wave');
  }

  // ----- input
  function lock() {
    if (touch) return;
    const el = renderer.domElement;
    if (document.pointerLockElement !== el && el.requestPointerLock) {
      try { const r = el.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* not allowed */ }
    }
  }
  const onMouseMove = (e) => {
    if (st.mode !== 'playing') return;
    if (document.pointerLockElement === renderer.domElement || st.dragLook) {
      st.yaw -= e.movementX * 0.0022;
      st.pitch = clamp(st.pitch - e.movementY * 0.0022, -1.2, 1.2);
      torchLag.x = clamp(torchLag.x + e.movementX * 0.0009, -0.35, 0.35);
      torchLag.y = clamp(torchLag.y - e.movementY * 0.0009, -0.3, 0.3);
    }
  };
  const onMouseDown = (e) => {
    if (st.mode !== 'playing' || touch) return;
    if (e.button === 0) {
      if (document.pointerLockElement !== renderer.domElement) { lock(); st.dragLook = true; }
      st.firing = true;
    }
  };
  const onMouseUp = (e) => { if (e.button === 0) { st.firing = false; st.dragLook = false; } };
  const onKey = (e, down) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (down && (k === 'escape' || k === 'p')) {
      if (st.mode === 'playing') { e.preventDefault(); pause(); }
      return;
    }
    if (st.mode !== 'playing') return;
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift', ' ', 'f'].includes(k)) e.preventDefault();
    keys[k] = down;
    if (down && k === 'r') reload();
    if (down && k === ' ' && st.grounded) { st.vy = 6.2; st.grounded = false; }
    if (down && k === 'f' && !e.repeat) { st.torchOn = !st.torchOn; audio.play('empty'); }
  };
  const kd = (e) => onKey(e, true), ku = (e) => onKey(e, false);
  const onLockChange = () => {
    if (document.pointerLockElement !== renderer.domElement && st.mode === 'playing' && !touch && st.wasLocked) pause();
    st.wasLocked = document.pointerLockElement === renderer.domElement;
  };
  window.addEventListener('mousemove', onMouseMove);
  renderer.domElement.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('keydown', kd);
  window.addEventListener('keyup', ku);
  document.addEventListener('pointerlockchange', onLockChange);
  ui.pauseBtn.addEventListener('click', () => pause());

  // touch: left stick moves, drag anywhere else looks, buttons fire / reload
  const stick = { id: null, x: 0, y: 0, cx: 0, cy: 0 };
  const look = { id: null, x: 0, y: 0 };
  function onTouchStart(e) {
    if (st.mode !== 'playing') return;
    for (const t of e.changedTouches) {
      if (t.target.closest('.zs-tbtn, .zs-pause-btn')) continue;
      if (t.clientX < window.innerWidth * 0.42 && stick.id === null) {
        stick.id = t.identifier; stick.cx = t.clientX; stick.cy = t.clientY; stick.x = stick.y = 0;
        ui.stick.style.left = (t.clientX - 50) + 'px'; ui.stick.style.top = (t.clientY - 50) + 'px';
        ui.stick.classList.add('on');
      } else if (look.id === null) {
        look.id = t.identifier; look.x = t.clientX; look.y = t.clientY;
      }
    }
  }
  function onTouchMove(e) {
    for (const t of e.changedTouches) {
      if (t.identifier === stick.id) {
        const dx = t.clientX - stick.cx, dy = t.clientY - stick.cy;
        const raw = Math.min(1, Math.hypot(dx, dy) / 45);
        const m = raw < 0.15 ? 0 : (raw - 0.15) / 0.85;   // dead zone
        const a = Math.atan2(dy, dx);
        stick.x = Math.cos(a) * m; stick.y = Math.sin(a) * m;
        ui.knob.style.transform = `translate(${stick.x * 32}px, ${stick.y * 32}px)`;
        e.preventDefault();
      } else if (t.identifier === look.id) {
        st.yaw -= (t.clientX - look.x) * 0.005;
        st.pitch = clamp(st.pitch - (t.clientY - look.y) * 0.005, -1.1, 1.1);
        look.x = t.clientX; look.y = t.clientY;
        e.preventDefault();
      }
    }
  }
  function onTouchEnd(e) {
    for (const t of e.changedTouches) {
      if (t.identifier === stick.id) { stick.id = null; stick.x = stick.y = 0; ui.knob.style.transform = ''; ui.stick.classList.remove('on'); }
      if (t.identifier === look.id) look.id = null;
    }
  }
  root.addEventListener('touchstart', onTouchStart, { passive: true });
  root.addEventListener('touchmove', onTouchMove, { passive: false });
  root.addEventListener('touchend', onTouchEnd);
  root.addEventListener('touchcancel', onTouchEnd);
  // a press fires at once (so even a very quick tap shoots); holding keeps firing
  const holdFire = (v) => (e) => {
    e.preventDefault();
    if (st.mode !== 'playing') return;
    st.firing = v;
    if (v && st.fireCd <= 0) shoot();
  };
  ui.fireBtn.addEventListener('pointerdown', holdFire(true));
  ui.fireBtn.addEventListener('pointerup', holdFire(false));
  ui.fireBtn.addEventListener('pointerleave', holdFire(false));
  ui.reloadBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); reload(); });
  ui.jumpBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); if (st.mode === 'playing' && st.grounded) { st.vy = 6.2; st.grounded = false; } });
  ui.lightBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); if (st.mode === 'playing') { st.torchOn = !st.torchOn; audio.play('empty'); ui.lightBtn.classList.toggle('off', !st.torchOn); } });

  // ----- weapon
  const ray = new THREE.Raycaster();
  ray.far = 80;
  function reload() {
    if (st.reloading > 0 || st.mag === MAG || st.mode !== 'playing') return;
    st.reloading = 1.25;
    ui.reloadHint.textContent = 'Reloading…';
    audio.play('reload');
  }
  function shoot() {
    if (st.mag <= 0) { audio.play('empty'); reload(); st.fireCd = 0.25; return; }
    st.mag -= 1;
    st.fireCd = 0.15;
    st.recoil = 1;
    muzzle.intensity = 9;
    audio.play('shot');
    ray.setFromCamera(new THREE.Vector2(0, 0), camera);
    const targets = [];
    zombies.forEach((z) => { if (!z.dying) z.rig.parts.forEach((p) => targets.push(p)); if (z.orbs) z.orbs.forEach((o) => o.hp > 0 && targets.push(o.mesh)); });
    const hits = ray.intersectObjects(targets.concat(L.solids), false);
    const muzzleW = new V3(0.2, -0.18, -0.66).applyMatrix4(camera.matrixWorld);
    let end = ray.ray.at(40, new V3());
    if (hits.length) {
      const h = hits[0];
      end = h.point.clone();
      const rootObj = h.object.userData.root;
      const z = rootObj && zombies.find((q) => q.rig.root === rootObj);
      if (z) damageZombie(z, h.object, h.point);
      else sparks(h.point, '#d8d2c4', 4);      // it hit a wall
    }
    tracer(muzzleW, end);
    if (st.mag === 0) reload();
  }

  function damageZombie(z, part, point) {
    let dmg = 1;
    const headshot = part.userData.part === 'head';
    if (part.userData.part === 'orb') {
      const orb = z.orbs[part.userData.orbIndex];
      orb.hp -= 1;
      sparks(point, '#bfe3ff', 8);
      audio.play('hit');
      if (orb.hp <= 0) { orb.mesh.visible = false; message(z.orbs.some((o) => o.hp > 0) ? 'Shield orb destroyed' : 'Shield down. Shoot it now!', 1200); }
      hitMarker(false);
      return;
    }
    if (headshot) dmg = 2;
    if (z.type === 'summoner' && z.orbs && z.orbs.some((o) => o.hp > 0)) { sparks(point, '#9fd2ff', 5); message('Shielded. Destroy the orbs!', 900); return; }
    if (z.type === 'charger') {
      // its hide is thick unless it is stunned against something
      dmg *= z.state === 'stunned' ? 2.5 : 0.3;
    }
    z.hp -= dmg;
    z.flash = 0.08;
    sparks(point, headshot ? '#ffffff' : '#d9d2c4', headshot ? 10 : 6);
    audio.play('hit');
    hitMarker(headshot);
    if (z.hp <= 0) kill(z, headshot);
  }

  function kill(z, headshot) {
    if (z.dying) return;
    z.dying = 0.001;
    st.kills += 1;
    const pts = TYPES[z.type].pts * (headshot ? 1.5 : 1);
    st.score += Math.round(pts);
    dust(z.rig.root.position.clone().add(new V3(0, 1, 0)), TYPES[z.type].scale);
    if (z.orbs) z.orbs.forEach((o) => { scene.remove(o.mesh); o.mesh.geometry.dispose(); o.mesh.material.dispose(); });
    // the splitter (and its children) break apart
    if (z.type === 'splitter' || (z.type === 'splitling' && z.gen === 1)) {
      const n = z.type === 'splitter' ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const p = z.rig.root.position.clone().add(new V3(Math.cos(a) * 1.2, 0, Math.sin(a) * 1.2));
        p.x = clamp(p.x, -BOUNDS.x, BOUNDS.x); p.z = clamp(p.z, -BOUNDS.z, BOUNDS.z); p.y = 0;
        const c = spawn('splitling', p, { gen: z.type === 'splitter' ? 1 : 2 });
        c.rise = 0;
        c.rig.root.position.y = 0;
        if (z.type === 'splitling') c.rig.root.scale.multiplyScalar(0.75);
      }
    }
    if (z === boss) {
      boss = null;
      ui.boss.hidden = true;
      message('Boss down', 1600);
    }
  }

  function hitMarker(head) {
    ui.cross.classList.remove('hit', 'head');
    void ui.cross.offsetWidth;
    ui.cross.classList.add(head ? 'head' : 'hit');
  }

  // ----- effects
  const sparkGeo = new THREE.SphereGeometry(0.025, 4, 3);
  function sparks(p, color, n) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(sparkGeo, new THREE.MeshBasicMaterial({ color, transparent: true }));
      m.position.copy(p);
      scene.add(m);
      fx.push({ m, v: new V3(rand(-2, 2), rand(0.5, 3), rand(-2, 2)), life: rand(0.2, 0.4), g: 6 });
    }
  }
  const dustGeo = new THREE.SphereGeometry(0.06, 5, 4);
  function dust(p, scale) {
    for (let i = 0; i < 26; i++) {
      const m = new THREE.Mesh(dustGeo, new THREE.MeshBasicMaterial({ color: '#4a4844', transparent: true, opacity: 0.8 }));
      m.position.copy(p).add(new V3(rand(-0.3, 0.3), rand(-0.8, 0.6), rand(-0.3, 0.3)).multiplyScalar(scale));
      m.scale.setScalar(rand(0.6, 1.8) * scale);
      scene.add(m);
      fx.push({ m, v: new V3(rand(-0.6, 0.6), rand(0.2, 1.2), rand(-0.6, 0.6)), life: rand(0.7, 1.3), g: -0.3, fade: true });
    }
  }
  const tracerMat = new THREE.LineBasicMaterial({ color: '#cfe8ff', transparent: true, opacity: 0.9 });
  function tracer(a, b) {
    const g = new THREE.BufferGeometry().setFromPoints([a, b]);
    const l = new THREE.Line(g, tracerMat.clone());
    scene.add(l);
    fx.push({ m: l, life: 0.06, line: true });
  }

  // ----- overlays
  function showOverlay(html, buttons) {
    ui.overlay.innerHTML = `<div class="zs-card">${html}<div class="zs-actions"></div></div>`;
    const actions = ui.overlay.querySelector('.zs-actions');
    buttons.forEach((b, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn' + (i === 0 ? ' btn--primary' : '');
      btn.textContent = b.label;
      btn.addEventListener('click', b.onClick);
      actions.appendChild(btn);
    });
    ui.overlay.hidden = false;
    const f = actions.querySelector('button'); if (f) f.focus({ preventScroll: true });
  }
  function hideOverlay() { ui.overlay.hidden = true; ui.overlay.innerHTML = ''; }

  const CONTROLS = touch
    ? '<ul class="keys"><li>Left thumb: move</li><li>Drag right side: aim</li><li>FIRE (hold) · R reload</li></ul>'
    : '<ul class="keys"><li><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move · <kbd>Shift</kbd> sprint</li><li>Mouse aim · click / hold to fire</li><li><kbd>R</kbd> reload · <kbd>Esc</kbd> pause</li></ul>';

  function ready() {
    st.mode = 'ready';
    showOverlay(`<p class="kicker">Zombie Shooter</p><h3>Fight. Survive. Repeat.</h3>${CONTROLS}`, [
      { label: 'Start', onClick: begin },
      { label: 'Back', onClick: () => onExit('menu') }
    ]);
  }
  function begin() {
    hideOverlay();
    st.mode = 'playing';
    lock();
    if (st.wave === 0) startWave();
    last = performance.now();
  }
  function pause() {
    if (st.mode !== 'playing') return;
    st.mode = 'paused';
    st.firing = false;
    Object.keys(keys).forEach((k) => { keys[k] = false; });
    if (document.pointerLockElement) document.exitPointerLock();
    showOverlay(`<p class="kicker">Paused · Wave ${st.wave}</p><h3>Catch your breath.</h3>${CONTROLS}`, [
      { label: 'Resume', onClick: begin },
      { label: 'Restart', onClick: restart },
      { label: 'Game select', onClick: () => onExit('menu') }
    ]);
  }
  function gameOver() {
    st.mode = 'over';
    st.firing = false;
    if (document.pointerLockElement) document.exitPointerLock();
    audio.play('caught');
    let best = { wave: 0, score: 0, kills: 0, time: 0 };
    try { best = Object.assign(best, JSON.parse(localStorage.getItem(BEST_KEY) || '{}')); } catch (e) { /* ignore */ }
    const newBest = st.score > best.score || st.wave > best.wave;
    const merged = { wave: Math.max(best.wave, st.wave), score: Math.max(best.score, st.score), kills: Math.max(best.kills, st.kills), time: Math.max(best.time, Math.round(st.time)) };
    try { localStorage.setItem(BEST_KEY, JSON.stringify(merged)); } catch (e) { /* storage blocked */ }
    const t = Math.round(st.time);
    showOverlay(
      `<p class="kicker">You were overrun</p><h3>Wave ${st.wave}</h3>
       <dl class="stats">
         <div><dt>Zombies defeated</dt><dd>${st.kills}</dd></div>
         <div><dt>Survival time</dt><dd>${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}</dd></div>
         <div><dt>Score</dt><dd>${st.score.toLocaleString()}</dd></div>
         <div><dt>Personal best</dt><dd>Wave ${merged.wave} · ${merged.score.toLocaleString()}</dd></div>
       </dl>${newBest ? '<p class="new-best">New personal best</p>' : ''}`,
      [{ label: 'Restart', onClick: restart }, { label: 'Game select', onClick: () => onExit('menu') }]
    );
  }
  function restart() {
    zombies.slice().forEach(removeZombie);
    zombies.length = 0;
    projectiles.slice().forEach((p) => { scene.remove(p.m); p.m.geometry.dispose(); p.m.material.dispose(); });
    projectiles.length = 0;
    boss = null; ui.boss.hidden = true;
    Object.assign(st, { pos: new V3(0, 1.6, 12), yaw: 0, pitch: 0, feet: 0, vy: 0, grounded: true, hp: 100, mag: MAG, reloading: 0, wave: 0, toSpawn: 0, kills: 0, score: 0, time: 0, intermission: 0, bossPending: 0 });
    begin();
  }

  function removeZombie(z) {
    scene.remove(z.rig.root);
    z.rig.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    if (z.orbs) z.orbs.forEach((o) => { scene.remove(o.mesh); o.mesh.geometry.dispose(); o.mesh.material.dispose(); });
    if (z.bar) { scene.remove(z.bar.g); z.bar.fill.material.dispose(); z.bar = null; }
    const i = zombies.indexOf(z);
    if (i >= 0) zombies.splice(i, 1);
  }

  // ----- collision helpers
  function pushOutOfCars(p, r) {
    for (const c of world.colliders) {
      // into the car's local frame
      const dx = p.x - c.x, dz = p.z - c.z;
      const cos = Math.cos(-c.ry), sin = Math.sin(-c.ry);
      let lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
      const hx = c.hw + r, hz = c.hd + r;
      if (Math.abs(lx) < hx && Math.abs(lz) < hz) {
        const ox = hx - Math.abs(lx), oz = hz - Math.abs(lz);
        if (ox < oz) lx = Math.sign(lx || 1) * hx; else lz = Math.sign(lz || 1) * hz;
        const cb = Math.cos(c.ry), sb = Math.sin(c.ry);
        p.x = c.x + lx * cb - lz * sb;
        p.z = c.z + lx * sb + lz * cb;
        return true;
      }
    }
    return false;
  }

  // nearest navigation node; `reachable` requires a clear straight walk to it on this level
  function nearestNode(x, z, y, reachable) {
    let best = -1, bd = Infinity, fallback = -1, fd = Infinity;
    L.nodes.forEach((n, i) => {
      const d = Math.hypot(n.x - x, n.z - z) + Math.abs(n.y - y) * 3;
      if (Math.abs(n.y - y) < 1.0 && d < fd) { fd = d; fallback = i; }
      if (d >= bd) return;
      if (reachable && (Math.abs(n.y - y) > 0.9 || !clearLine(L, x, z, n.x, n.z, Math.min(y, n.y), 0.3))) return;
      bd = d; best = i;
    });
    return best >= 0 ? best : fallback;
  }

  // ----- update
  const fwd = new V3(), right = new V3(), tmp = new V3();
  function update(dt) {
    st.time += dt;
    // movement
    let mx = 0, mz = 0;
    if (keys.w || keys.arrowup) mz += 1;
    if (keys.s || keys.arrowdown) mz -= 1;
    if (keys.a || keys.arrowleft) mx -= 1;
    if (keys.d || keys.arrowright) mx += 1;
    if (stick.id !== null) { mx += stick.x; mz -= stick.y; }
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    const speed = keys.shift ? 7.5 : 5;
    fwd.set(-Math.sin(st.yaw), 0, -Math.cos(st.yaw));
    right.set(Math.cos(st.yaw), 0, -Math.sin(st.yaw));
    const target = new V3().addScaledVector(fwd, mz * speed).addScaledVector(right, mx * speed);
    st.vel.lerp(target, 1 - Math.exp(-12 * dt));
    st.pos.addScaledVector(st.vel, dt);
    st.pos.x = clamp(st.pos.x, -WORLD.x, WORLD.x);
    st.pos.z = clamp(st.pos.z, -WORLD.z, WORLD.z);
    pushOutOfCars(st.pos, 0.4);
    collide(L, st.pos, st.feet, 0.38);
    // stand on whatever is underfoot (street, floor, stair ramp, roof); fall otherwise
    const gnd = groundAt(L, st.pos.x, st.pos.z, st.feet);
    if (st.vy <= 0 && st.grounded && st.feet - gnd <= 0.5) { st.feet = gnd; st.vy = 0; }
    else {
      st.vy -= 22 * dt;
      st.feet += st.vy * dt;
      st.grounded = false;
      if (st.feet <= gnd) {
        if (st.vy < -10) { hurt(Math.min(25, (-st.vy - 10) * 4)); st.shake = 0.25; }   // a long drop hurts
        st.feet = gnd; st.vy = 0; st.grounded = true;
      }
    }
    st.pos.y = st.feet + 1.6;
    st.bob += dt * st.vel.length() * 1.7;

    // weapon
    st.fireCd -= dt;
    if (st.reloading > 0) {
      st.reloading -= dt;
      if (st.reloading <= 0) { st.mag = MAG; ui.reloadHint.textContent = ''; }
    } else if (st.firing && st.fireCd <= 0) shoot();

    // waves
    if (st.bossPending > 0) {
      st.bossPending -= dt;
      if (st.bossPending <= 0) { st.bossPending = 0; spawn(def.bossType, spawnPoint(18)); }
    }
    if (st.toSpawn > 0) {
      st.spawnCd -= dt;
      const alive = zombies.filter((z) => !z.dying).length;
      if (st.spawnCd <= 0 && alive < def.maxAlive) {
        const pack = def.elite ? Math.min(3, st.toSpawn) : 1;
        for (let i = 0; i < pack; i++) { spawn(pickType()); st.toSpawn -= 1; }
        st.spawnCd = def.interval * rand(0.7, 1.3);
        if (Math.random() < 0.35) audio.play('groan');
      }
    } else if (!zombies.some((z) => !z.dying) && !boss && !(st.bossPending > 0) && st.intermission <= 0 && st.wave > 0) {
      const bonus = 300 * st.wave;
      st.score += bonus;
      st.hp = Math.min(100, st.hp + 25);
      message(`Wave ${st.wave} cleared  +${bonus}`, 1800);
      st.intermission = 3.2;
    }
    if (st.intermission > 0) {
      st.intermission -= dt;
      if (st.intermission <= 0) startWave();
    }

    // zombies
    const screamers = zombies.filter((z) => z.type === 'screamer' && !z.dying);
    for (const z of zombies.slice()) {
      const r = z.rig.root;
      if (z.dying) {
        z.dying += dt;
        r.scale.y = Math.max(0.01, r.scale.y * (1 - dt * 3));
        r.position.y -= dt * 0.8;
        if (z.dying > 0.7) removeZombie(z);
        continue;
      }
      if (z.rise > 0) {                                                   // still coming up
        z.rise = Math.max(0, z.rise - dt);
        const u = 1 - z.rise / z.riseMax;
        r.position.y = z.baseY - 1.6 * (1 - u * u * (3 - 2 * u));
        if (z.kind === 'pit') {                                            // crawling out: on hands, then up
          z.rig.hips.rotation.x = 1.25 * (1 - u) + 0.12;
          z.rig.armL.rotation.x = z.rig.armR.rotation.x = -2.6 + Math.sin(st.time * 9) * 0.35 * (1 - u);
        }
        r.rotation.y = Math.atan2(st.pos.x - r.position.x, st.pos.z - r.position.z);
        continue;
      }
      // gravity: they step up stairs and drop off roofs like the player does
      const zg = groundAt(L, r.position.x, r.position.z, r.position.y);
      if (z.vy <= 0 && z.grounded && r.position.y - zg <= 0.5) { r.position.y = zg; z.vy = 0; }
      else {
        z.vy -= 22 * dt; r.position.y += z.vy * dt; z.grounded = false;
        if (r.position.y <= zg) { if (z.vy < -7) { z.stumble = 0.8; dust(r.position.clone().setY(zg + 0.1), 1); audio.play('thud'); } r.position.y = zg; z.vy = 0; z.grounded = true; }
      }
      if (z.stumble > 0) { z.stumble -= dt; animateZombie(z, dt, false, 0, st.time); z.rig.hips.rotation.x = 0.9 * (z.stumble / 0.8); continue; }
      // where to walk: straight at you when there is a clear way on the same level,
      // otherwise along the navigation graph (doors, rooms, stairs, roof edges)
      const toP = tmp.set(st.pos.x - r.position.x, 0, st.pos.z - r.position.z);
      const dist = toP.length();
      let tx = st.pos.x, tz = st.pos.z;
      const sameLevel = Math.abs(st.feet - r.position.y) < 0.8;
      if (!(sameLevel && clearLine(L, r.position.x, r.position.z, st.pos.x, st.pos.z, r.position.y, 0.3))) {
        z.repath -= dt;
        if (!z.path || z.repath <= 0) {
          z.repath = rand(0.5, 0.9);
          const from = nearestNode(r.position.x, r.position.z, r.position.y, true);
          const goal = nearestNode(st.pos.x, st.pos.z, st.feet, false);
          z.path = from >= 0 && goal >= 0 ? findPath(L, from, goal) : null;
          z.pi = 0;
          // skip waypoints it can already walk past (no doubling back to the nearest node)
          while (z.path && z.pi + 1 < z.path.length) {
            const n = L.nodes[z.path[z.pi + 1]];
            if (Math.abs(n.y - r.position.y) > 0.3 || !clearLine(L, r.position.x, r.position.z, n.x, n.z, r.position.y, 0.3)) break;
            z.pi += 1;
          }
        }
        if (z.path && z.pi < z.path.length) {
          const n = L.nodes[z.path[z.pi]];
          if (Math.hypot(n.x - r.position.x, n.z - r.position.z) < 0.7 && Math.abs(n.y - r.position.y) < 1.0) z.pi += 1;
          const n2 = L.nodes[z.path[Math.min(z.pi, z.path.length - 1)]];
          tx = n2.x; tz = n2.z;
        }
      } else z.path = null;
      const to = new V3(tx - r.position.x, 0, tz - r.position.z);
      if (to.lengthSq() > 1e-6) to.normalize();
      let sp = z.speed;
      if (screamers.some((s) => s !== z && s.rig.root.position.distanceTo(r.position) < 7)) sp *= 1.4;
      let moving = true;

      if (z.type === 'charger') {
        z.timer -= dt;
        if (z.state === 'walk' && dist < 16 && z.timer <= 0) { z.state = 'windup'; z.timer = 1.1; audio.play('boss'); message('It is going to charge!', 1000); }
        else if (z.state === 'windup') { moving = false; sp = 0; r.rotation.y = Math.atan2(to.x, to.z); if (z.timer <= 0) { z.state = 'charge'; z.timer = 1.5; z.chargeDir = to.clone(); z.charging = true; } }
        else if (z.state === 'charge') {
          const np = r.position.clone().addScaledVector(z.chargeDir, 15 * dt);
          const wall = Math.abs(np.x) > WORLD.x || Math.abs(np.z) > WORLD.z + 1 || collide(L, np.clone(), r.position.y, 0.9);
          const car = pushOutOfCars(np.clone(), 1.1);
          if (dist < 1.6) { hurt(z.dmg); st.vel.addScaledVector(z.chargeDir, 9); z.state = 'walk'; z.timer = 3; z.charging = false; }
          else if (wall || car || z.timer <= 0) { z.state = 'stunned'; z.timer = 2.4; z.charging = false; st.shake = 0.3; message('Stunned! Shoot it now!', 1200); }
          else r.position.copy(np);
          moving = true; sp = 0;
        } else if (z.state === 'stunned') { moving = false; sp = 0; r.rotation.z = Math.sin(st.time * 20) * 0.05; if (z.timer <= 0) { z.state = 'walk'; z.timer = 2.5; r.rotation.z = 0; } }
      }
      if (z.type === 'summoner') {
        z.timer -= dt;
        if (dist < 11) { to.negate(); }               // keeps its distance
        if (z.timer <= 0) {
          z.timer = 4.5;
          for (let i = 0; i < 3; i++) {
            const p = r.position.clone().add(new V3(rand(-2, 2), 0, rand(-2, 2)));
            collide(L, p, r.position.y, 0.4); p.y = groundAt(L, p.x, p.z, r.position.y);
            spawn('walker', p);
          }
          message('It summons more of them!', 900);
        }
        z.orbs.forEach((o, i) => {
          o.a += dt * 1.6;
          o.mesh.position.set(r.position.x + Math.cos(o.a) * 1.6, 2.1 + Math.sin(st.time * 2 + i) * 0.25, r.position.z + Math.sin(o.a) * 1.6);
        });
        if (dist < 11 && dist > 9) moving = false;
      }
      if (TYPES[z.type].ranged) {
        z.timer -= dt;
        if (dist < 10) { moving = false; if (z.timer <= 0) { lob(r.position, z.dmg); z.timer = rand(2.2, 3.2); } }
      }

      const near = dist < 1.15 && sameLevel;
      if (moving && sp > 0 && !near) {
        const step = to.clone().multiplyScalar(sp * dt);
        r.position.add(step);
        r.position.x = clamp(r.position.x, -WORLD.x, WORLD.x);
        r.position.z = clamp(r.position.z, -WORLD.z - 3, WORLD.z + 3);
        pushOutOfCars(r.position, 0.4 * TYPES[z.type].scale);
        collide(L, r.position, r.position.y, 0.32 * Math.min(1.4, TYPES[z.type].scale), 1.6);
      }
      if (z.state !== 'charge') r.rotation.y = z.path ? Math.atan2(to.x, to.z) : Math.atan2(st.pos.x - r.position.x, st.pos.z - r.position.z);
      // separation so they do not stack
      for (const o of zombies) {
        if (o === z || o.dying) continue;
        const d = r.position.distanceTo(o.rig.root.position);
        if (d < 0.7 && d > 0.0001) r.position.addScaledVector(tmp.subVectors(r.position, o.rig.root.position).normalize(), (0.7 - d) * 0.5);
      }
      // melee
      z.attackCd -= dt;
      if (dist < 1.3 * TYPES[z.type].scale && Math.abs(st.feet - r.position.y) < 1.2 && z.attackCd <= 0 && z.state !== 'stunned') { hurt(z.dmg); z.attackCd = 0.95; }
      animateZombie(z, dt, moving && !near, sp, st.time);
      z.flash -= dt;
      z.rig.mats[0].emissive.setRGB(z.flash > 0 ? 0.8 : (z.state === 'windup' ? 0.4 : 0), z.flash > 0 ? 0.8 : 0, z.flash > 0 ? 0.8 : 0);
      if (z.state === 'stunned') z.rig.mats[1].emissive.setRGB(0.5, 0.25, 0.05); else z.rig.mats[1].emissive.setRGB(0, 0, 0);
    }

    // projectiles (spitters)
    for (const p of projectiles.slice()) {
      p.v.y -= 9 * dt;
      p.m.position.addScaledVector(p.v, dt);
      if (p.m.position.distanceTo(st.pos) < 0.8) { hurt(p.dmg); killProj(p); }
      else if (p.m.position.y < groundAt(L, p.m.position.x, p.m.position.z, p.m.position.y) || collide(L, p.m.position.clone(), p.m.position.y - 0.2, 0.1, 0.4)) { sparks(p.m.position, '#b8a8ff', 6); killProj(p); }
    }

    // boss bar
    if (boss) ui.bossBar.style.width = (clamp(boss.hp / boss.maxHp, 0, 1) * 100).toFixed(1) + '%';

    // HUD
    ui.score.textContent = st.score.toLocaleString();
    ui.hp.textContent = Math.max(0, Math.ceil(st.hp));
    ui.hbar.style.width = Math.max(0, st.hp) + '%';
    ui.hbar.classList.toggle('low', st.hp < 30);
    ui.mag.textContent = st.mag;
    const left = st.toSpawn + zombies.filter((z) => !z.dying).length;
    ui.left.textContent = left > 0 ? `${left} left` : '';
    if (st.hp <= 0) gameOver();
  }

  function lob(from, dmg) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshBasicMaterial({ color: '#b8a8ff' }));
    m.position.copy(from); m.position.y += 1.5;
    scene.add(m);
    const target = st.pos.clone().add(st.vel.clone().multiplyScalar(0.5));
    const d = new V3(target.x - m.position.x, 0, target.z - m.position.z);
    const flight = Math.max(0.6, d.length() / 9);
    const v = d.divideScalar(flight);
    v.y = (target.y - 0.4 - m.position.y) / flight + 0.5 * 9 * flight;
    projectiles.push({ m, v, dmg });
  }
  function killProj(p) { scene.remove(p.m); p.m.geometry.dispose(); p.m.material.dispose(); projectiles.splice(projectiles.indexOf(p), 1); }

  function hurt(d) {
    if (st.mode !== 'playing') return;
    st.hp -= d;
    st.shake = Math.max(st.shake, 0.18);
    ui.dmg.classList.remove('on'); void ui.dmg.offsetWidth; ui.dmg.classList.add('on');
    audio.play('hurt');
  }

  // ----- render loop
  let raf = 0, last = performance.now(), frameNo = 0, torchNear = 9, torchAdapt = 1;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000 || 0.016));   // never negative (first frame)
    last = now;
    if (st.mode === 'playing') update(dt);
    else if (st.mode === 'preview') {                    // the dashboard card: the flashlight sweeps the street as they come
      st.previewT = (st.previewT || 0) + dt;
      st.yaw = Math.sin(st.previewT * 0.22) * 0.55;
      st.pitch = -0.04 + Math.sin(st.previewT * 0.31) * 0.05;
      st.hp = 1e9;
      update(dt);
      st.pos.set(0, 1.6, 12); st.feet = 0;
      if (st.previewT > 24) { st.previewT = 0.01; zombies.slice().forEach(removeZombie); st.toSpawn = 0; startWave(); }
    }
    // effects keep animating
    for (const f of fx.slice()) {
      f.life -= dt;
      if (f.line) { f.m.material.opacity = Math.max(0, f.life / 0.06); }
      else {
        f.v.y -= (f.g || 0) * dt;
        f.m.position.addScaledVector(f.v, dt);
        if (f.fade) f.m.material.opacity = Math.max(0, f.life);
      }
      if (f.life <= 0) { scene.remove(f.m); if (f.line) f.m.geometry.dispose(); f.m.material.dispose(); fx.splice(fx.indexOf(f), 1); }
    }
    // camera
    camera.position.copy(st.pos);
    if (!reduced) {
      camera.position.y += Math.sin(st.bob) * 0.04;
      if (st.shake > 0.005) { camera.position.x += (Math.random() - 0.5) * st.shake; camera.position.y += (Math.random() - 0.5) * st.shake; }
    }
    st.shake *= 0.88;
    camera.rotation.set(0, 0, 0, 'YXZ');
    camera.rotation.order = 'YXZ';
    camera.rotation.y = st.yaw;
    camera.rotation.x = st.pitch;
    st.recoil *= 0.82;
    gun.position.set(0.2, -0.2 + (reduced ? 0 : Math.sin(st.bob * 2) * 0.006), -0.46 + st.recoil * 0.035);
    gun.rotation.x = st.recoil * 0.1 - (st.reloading > 0 ? 0.35 * Math.sin(Math.min(1, (1.25 - st.reloading) / 1.25) * Math.PI) : 0);
    muzzle.intensity *= 0.6;
    coilMat.color.setHSL(0.58, 0.8, 0.7 + st.recoil * 0.25);
    // lamps flicker, fire breathes
    world.lamps.forEach((l) => { if (l.flicker) l.L.intensity = Math.random() < 0.08 ? 0.3 : l.base; });
    world.fire.intensity = 3.5 + Math.sin(now * 0.013) * 1 + Math.random() * 0.8;
    world.colliders.forEach((c) => { if (c.obj.userData.flicker) c.obj.userData.flicker.intensity = Math.random() < 0.1 ? 0 : 1.5; });
    if (L.bulb) L.bulb.intensity = Math.random() < 0.05 ? 0.2 : 3;
    // the flashlight: follows the view, trailing it slightly; rare weak-battery flicker
    torchLag.x *= Math.exp(-7 * 0.016); torchLag.y *= Math.exp(-7 * 0.016);
    torch.target.position.set(-0.04 + torchLag.x * 6, -0.06 + torchLag.y * 6, -10);
    // eye adaptation: right up against a wall the beam would blow out to white, so it
    // dims with the distance to whatever is straight ahead (checked every few frames)
    if ((frameNo = (frameNo + 1) % 4) === 0) {
      // along the beam itself (it starts in the left hand, not at the eye)
      torch.updateMatrixWorld(); torch.target.updateMatrixWorld();
      const o = torch.getWorldPosition(new V3()), d = torch.target.getWorldPosition(new V3()).sub(o).normalize();
      ray.set(o, d);
      const prevFar = ray.far; ray.far = 9;
      const h = ray.intersectObjects(L.surfacesLit, false)[0];
      ray.far = prevFar;
      torchNear = h ? h.distance : 9;
    }
    torchAdapt += (clamp(Math.pow(torchNear / 7, 1.35), 0.02, 1) - torchAdapt) * 0.25;   // ≈ same brightness on a near wall as at 7 m
    torch.intensity = st.torchOn ? TORCH_I * torchAdapt * (Math.random() < 0.003 ? 0.35 : 1) : 0;
    updateBars();
    renderer.render(scene, camera);
  }

  function onResize() {
    const w = root.clientWidth || innerWidth, h = root.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < h ? 82 : 72;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', onResize);
  onResize();
  const onVis = () => { if (document.hidden && st.mode === 'playing') pause(); };
  document.addEventListener('visibilitychange', onVis);

  if (opts.preview) {
    // a silent, input-free preview for the dashboard card: no HUD, no pointer lock
    st.mode = 'preview';
    renderer.domElement.style.pointerEvents = 'none';
    renderer.setPixelRatio(1);
    startWave();
    // a few already in the beam, so the card is never empty
    [[-1.6, 5.5], [1.2, 3.5], [2.6, 7], [-0.4, 1.5]].forEach(([x, z]) => { const q = spawn('walker', new V3(x, 0, z)); q.rise = 0.01; });
  } else if (opts.autoStart) begin(); else ready();   // the briefing screen already showed the rules
  raf = requestAnimationFrame(frame);

  function destroy() {
    cancelAnimationFrame(raf);
    if (document.pointerLockElement) document.exitPointerLock();
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    window.removeEventListener('keydown', kd);
    window.removeEventListener('keyup', ku);
    window.removeEventListener('resize', onResize);
    document.removeEventListener('pointerlockchange', onLockChange);
    document.removeEventListener('visibilitychange', onVis);
    scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) { if (o.material.map) o.material.map.dispose(); if (o.material.emissiveMap) o.material.emissiveMap.dispose(); o.material.dispose(); }
    });
    eyeTex.dispose();
    renderer.dispose();
    renderer.domElement.remove();
    hud.remove();
  }

  const api = {
    destroy,
    debugState: () => ({ mode: st.mode, wave: st.wave, hp: st.hp, kills: st.kills, score: st.score, alive: zombies.filter((z) => !z.dying).length, toSpawn: st.toSpawn, boss: boss ? boss.type : null, pos: st.pos.toArray(), feet: st.feet }),
    // test hooks: aim at the nearest zombie and jump waves (only with ?debug)
    _debug: {
      aimNearest() {
        let best = null, bd = 1e9;
        zombies.forEach((z) => { if (z.dying || z.rig.root.position.y < 0) return; const d = z.rig.root.position.distanceTo(st.pos); if (d < bd) { bd = d; best = z; } });
        if (!best) return false;
        let target = best.rig.root.position.clone(); target.y += 1.25 * TYPES[best.type].scale;
        if (best.orbs && best.orbs.some((o) => o.hp > 0)) target = best.orbs.find((o) => o.hp > 0).mesh.position.clone();
        const d = target.sub(st.pos);
        st.yaw = Math.atan2(-d.x, -d.z);
        st.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
        return true;
      },
      setWave(w) { st.wave = w - 1; st.toSpawn = 0; st.bossPending = 0; st.intermission = 0; zombies.slice().forEach(removeZombie); boss = null; ui.boss.hidden = true; startWave(); },
      godMode() { st.hp = 1e9; },
      // test hooks for the level: teleport, look, spawn at a kind of place, inspect
      teleport(x, z, feet = 0) { st.pos.set(x, feet + 1.6, z); st.feet = feet; st.vy = 0; st.grounded = true; st.vel.set(0, 0, 0); },
      look(yaw, pitch) { st.yaw = yaw; st.pitch = pitch; },
      lookAt(x, y, z) { const d = new V3(x, y, z).sub(st.pos); st.yaw = Math.atan2(-d.x, -d.z); st.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z)); },
      clear() { st.toSpawn = 0; st.bossPending = 0; zombies.slice().forEach(removeZombie); boss = null; ui.boss.hidden = true; st.intermission = 1e9; },
      spawnKind(kind, type = 'walker') { const z = spawn(type, spawnPoint(0, kind)); return { kind: z.kind, pos: z.rig.root.position.toArray() }; },
      spawnAt(x, z, y = 0, type = 'walker') { const q = spawn(type, new V3(x, y, z)); q.rise = 0.01; return true; },
      zombies: () => zombies.filter((z) => !z.dying).map((z) => ({ type: z.type, hp: +(z.hp / z.maxHp).toFixed(2), bar: z.bar ? +z.bar.fill.scale.x.toFixed(2) : null, barShown: z.bar ? z.bar.g.visible : null, kind: z.kind, pos: z.rig.root.position.toArray().map((v) => +v.toFixed(2)), rising: z.rise > 0, pathing: !!z.path, stumble: z.stumble > 0, path: z.path ? z.path.map((i) => L.nodes[i].tag + '@' + L.nodes[i].x.toFixed(1) + ',' + L.nodes[i].z.toFixed(1) + ',' + L.nodes[i].y) : null, pi: z.pi })),
      level: () => ({ buildings: L.buildings.map((b) => ({ side: b.side, z0: b.z0, D: b.D, W: b.W, H: b.H, roof: b.roof, door: L.nodes[b.nodes.door], out: L.nodes[b.nodes.out], sb: b.nodes.sb != null ? L.nodes[b.nodes.sb] : null, st: b.nodes.st != null ? L.nodes[b.nodes.st] : null, br: L.nodes[b.nodes.br2] })), pits: L.pits, corners: L.corners.map((c) => [+c.x.toFixed(1), +c.z.toFixed(1)]), nodes: L.nodes.length, isolated: L.nodes.map((n, i) => ({ i, tag: n.tag, x: +n.x.toFixed(2), z: +n.z.toFixed(2), y: n.y, e: n.edges.length })).filter((n) => n.e < 2) }),
      torch: () => { torch.updateMatrixWorld(); const near = torchNear, adapt = torchAdapt; const p = torch.getWorldPosition(new V3()), t = torch.target.getWorldPosition(new V3()); return { on: st.torchOn, intensity: torch.intensity, angle: torch.angle, distance: torch.distance, castShadow: torch.castShadow, near, adapt, dir: t.sub(p).normalize().toArray().map((v) => +v.toFixed(3)), camDir: camera.getWorldDirection(new V3()).toArray().map((v) => +v.toFixed(3)) }; },
      player: () => ({ pos: st.pos.toArray().map((v) => +v.toFixed(2)), feet: +st.feet.toFixed(2), grounded: st.grounded, hp: st.hp })
    }
  };
  if (/[?&]debug/.test(location.search)) window.__zombie = api;
  return api;
}
