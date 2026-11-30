/**
 * STATION 404 — the intro.
 *
 *  01 THE ENTRY      darkness; the digits 4 · 0 · 4 arrive one by one, then the
 *                    whole 404 grows until it dominates the screen.
 *  02 BEHIND IT      the 404 fades into a tight, cold-lit cloth; something
 *                    brushes past behind it, then drags at it from behind.
 *  03 THE TEARING    the fingers tighten; a tear opens near the zero; threads
 *                    stretch around it and strands snap as the hands pull it open.
 *  04 THE ATTACK     a tall, horned, hooded devil leans into the opening (face hidden,
 *                    small dark reflective eyes), tilts its head, stares… and
 *                    one hand lunges at the camera. The camera falls through.
 *
 * Technique: Three.js. A shape behind the cloth is drawn into an off-screen depth
 * texture (blurred into a height field) so the cloth bulges where it brushes
 * past. The fabric shader handles the weave, light, tear and strands. The
 * creature's hands are real skinned glTF hands (WebXR generic-hand, MIT).
 *
 * export async function playIntro(container, { reducedMotion, audio, onDone, noScare }) → { skip(), destroy() }
 *
 * noScare ("Skip the jump scare"): everything plays the same until the
 * creature has stared at you; then the scene holds still and fades to black
 * over a second. No attack, hit, flash, shake, audio cut or fall.
 */
import * as THREE from '/vendor/three.module.min.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const prog = (t, a, b) => clamp01((t - a) / (b - a));
const easeOut = (u) => 1 - Math.pow(1 - u, 3);
const easeIn = (u) => u * u * u;
const easeInOut = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
const backOut = (u) => { const c = 1.4; return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2); };
const lerp = (a, b, t) => a + (b - a) * t;

// ------------------------------------------------------------------ timeline (s)
const T = {
  d1: 0.5, d2: 1.35, d3: 2.2, dDur: 0.8,     // the digits, one by one
  grow: 3.1, growEnd: 4.7,                   // the 404 grows to dominate the screen
  fabric: 3.9, fabricEnd: 4.9,               // …and becomes back-lit fabric
  body: 4.4,                                 // something brushes past behind it
  grip: 5.9, tear: 6.4, pull: 6.8, pullEnd: 8.4,   // the cloth is dragged, tears, is pulled apart
  emerge: 7.9, eyes: 8.8, tilt: 9.4, stare: 10.0,
  attack: 10.7, hit: 11.0,                   // the sudden reach
  through: 11.25, end: 12.5
};

// The sheet, centred on the zero. Wide screens: 16:9 with 4 0 4 in a row.
// Tall screens (phones held upright): a tall sheet with 4 / 0 / 4 stacked, so
// the number fills the screen instead of sitting in a strip in the middle.
let PW = 24, PH = 13.5, PORTRAIT = false;

export async function playIntro(container, opts = {}) {
  const audio = opts.audio || { play() {}, intro() {} };
  const reduced = !!opts.reducedMotion;
  {
    const w = container.clientWidth || innerWidth, h = container.clientHeight || innerHeight;
    PORTRAIT = h > w * 1.15;
    PW = PORTRAIT ? 16 : 24;
    PH = PORTRAIT ? 30 : 13.5;
  }

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const lowEnd = (navigator.hardwareConcurrency || 4) <= 4 || Math.min(innerWidth, innerHeight) < 500;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lowEnd ? 1.25 : 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.domElement.className = 'intro-canvas';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#020203');
  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 200);
  scene.add(camera);
  const rig = new THREE.Group();         // everything lives in camera space
  camera.add(rig);

  // ------------------------------------------------------------------ assets
  try { await document.fonts.load('700 200px Oswald'); } catch (e) { /* fallback font */ }
  let GLTFLoader = null;
  try { ({ GLTFLoader } = await import('/vendor/jsm/loaders/GLTFLoader.js')); } catch (e) { GLTFLoader = null; }
  const loadHand = (url) => (GLTFLoader ? new GLTFLoader().loadAsync(url).catch(() => null) : Promise.resolve(null));
  // the creature's hands, seen at the tear and in the attack
  const [hL, hR] = await Promise.all([
    loadHand('/assets/models/creature/hand-left.glb'), loadHand('/assets/models/creature/hand-right.glb')
  ]);

  // ------------------------------------------------------------------ the printed 404 (also each digit)
  const FONT = `700 ${PORTRAIT ? 820 : 760}px Oswald, Impact, "Arial Narrow", sans-serif`;
  const CW = PORTRAIT ? 1366 : 2048, CH = PORTRAIT ? 2560 : 1152, GAP = PORTRAIT ? 760 : 470;
  // where digit i (-1, 0, 1) sits on the sheet: in a row, or stacked
  const digitXY = (i) => (PORTRAIT ? [CW / 2, CH / 2 + i * GAP + 30] : [CW / 2 + i * GAP, CH / 2 + 30]);
  function digitCanvas(ch, bone) {
    const c = document.createElement('canvas');
    c.width = CW; c.height = CH;
    const ctx = c.getContext('2d');
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = FONT;
    if (ch === null) {
      ctx.fillStyle = '#000';
      ['4', '0', '4'].forEach((d, i) => ctx.fillText(d, ...digitXY(i - 1)));
    } else {
      ctx.fillStyle = bone;
      ctx.fillText(ch.d, ...digitXY(ch.i));
    }
    // worn ink / grain
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 2600; i++) {
      ctx.fillStyle = `rgba(0,0,0,${0.12 + Math.random() * 0.5})`;
      ctx.beginPath(); ctx.arc(Math.random() * CW, Math.random() * CH, Math.random() * 3, 0, 6.3); ctx.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }
  const ink = digitCanvas(null);
  // each digit is its own sheet with the digit in exactly the place it has in the final 404
  const digits = [-1, 0, 1].map((i, k) => {
    const tex = digitCanvas({ d: k === 1 ? '0' : '4', i }, '#e9e3d8');
    const m = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false }));
    rig.add(m);
    return m;
  });

  // ------------------------------------------------------------------ shadow map (what is behind the fabric)
  let SHW = 512, SHH = 288;      // resized with the screen (half resolution)
  const shadowRT = new THREE.WebGLRenderTarget(SHW, SHH, { type: THREE.UnsignedByteType });
  const SHADOW_LAYER = 1;
  const shadowScene = rig;   // shadow casters live in fabric space (the rig), on their own layer
  // the viewer's own camera, but its depth range covers only the few units
  // behind the cloth: what it records is exactly the silhouette the viewer would see
  const shadowCam = new THREE.PerspectiveCamera(50, 1, 1, 4);
  shadowCam.layers.set(SHADOW_LAYER);
  camera.add(shadowCam);
  // closeness to the fabric is written as brightness (near = white), presence as alpha
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking, side: THREE.DoubleSide });
  const bodyBlob = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), depthMat);
  bodyBlob.scale.set(2.4, 4.2, 0.6);
  shadowScene.add(bodyBlob);

  // a face, pushed against the membrane from behind (only ever seen as relief in the cloth)
  // the pressure map: what is behind the cloth, turned into a smooth height field
  // (two light blur passes at half resolution, half-float so the lighting doesn't band)
  const hOpts = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
  const heightA = new THREE.WebGLRenderTarget(SHW, SHH, hOpts);
  const heightB = new THREE.WebGLRenderTarget(SHW, SHH, hOpts);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadScene = new THREE.Scene();
  const hBlurU = { uSrc: { value: null }, uDir: { value: new THREE.Vector2() }, uFirst: { value: 1 }, uLo: { value: 0.7 }, uHi: { value: 0.95 } };
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: hBlurU, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */`
      uniform sampler2D uSrc; uniform vec2 uDir; uniform float uFirst, uLo, uHi; varying vec2 vUv;
      // first pass: closeness to the cloth → how far it is pushed out (contact = 1)
      vec2 h(vec2 uv) {
        vec4 c = texture2D(uSrc, uv);
        if (uFirst > 0.5) { float v = c.a * smoothstep(uLo, uHi, c.r); return vec2(v, v); }
        return c.rg;
      }
      void main() {
        // R: a tight gaussian keeps every finger readable
        float w[4]; w[0] = 0.383; w[1] = 0.242; w[2] = 0.061; w[3] = 0.006;
        float sh = h(vUv).r * w[0];
        for (int i = 1; i < 4; i++) { vec2 o = uDir * float(i) * 0.9; sh += (h(vUv + o).r + h(vUv - o).r) * w[i]; }
        // G: a wide triangle kernel = the stretched membrane tenting away from each contact
        float wd = 0.0, ws = 0.0;
        for (int i = -7; i <= 7; i++) { float k = 8.0 - abs(float(i)); wd += h(vUv + uDir * float(i) * 3.2).g * k; ws += k; }
        gl_FragColor = vec4(sh, wd / ws, 0.0, 1.0);
      }`
  }));
  quadScene.add(quad);
  function buildHeight() {
    hBlurU.uSrc.value = shadowRT.texture; hBlurU.uFirst.value = 1; hBlurU.uDir.value.set(1 / SHW, 0);
    renderer.setRenderTarget(heightA); renderer.render(quadScene, quadCam);
    hBlurU.uSrc.value = heightA.texture; hBlurU.uFirst.value = 0; hBlurU.uDir.value.set(0, 1 / SHH);
    renderer.setRenderTarget(heightB); renderer.render(quadScene, quadCam);
  }

  // ------------------------------------------------------------------ the fabric
  const fabricU = {
    uInk: { value: ink }, uShadow: { value: heightB.texture },
    uReveal: { value: 0 }, uBack: { value: 0 }, uTime: { value: 0 },
    uHole: { value: 0 }, uPull: { value: 0 }, uSnap: { value: 0 }, uBulge: { value: 0.5 },
    uTexel: { value: new THREE.Vector2(1 / SHW, 1 / SHH) }, uGrip: { value: 0 }, uShadowOn: { value: 0 },
    uDraw: { value: new THREE.Vector2(1, 1) }, uInkK: { value: 0.85 }
  };
  const fabricMat = new THREE.ShaderMaterial({
    uniforms: fabricU,
    transparent: true,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      uniform sampler2D uShadow; uniform vec2 uTexel;
      uniform float uHole, uPull, uBulge, uTime, uGrip, uShadowOn;
      varying vec2 vUv; varying vec3 vView; varying float vR; varying float vA; varying vec2 vQ; varying float vPress;
      float holeR(float a) {
        return uHole * (1.0 + 0.22 * sin(a * 3.0 + 1.1) + 0.1 * sin(a * 7.0 + 0.3) + 0.05 * sin(a * 17.0 + 2.0));
      }
      // how far the membrane is pushed out here (the blurred pressure map)
      float press(vec2 uv, float rad) {
        if (uShadowOn < 0.5) return 0.0;
        vec2 hh = texture2D(uShadow, uv).rg;
        return hh.r * 0.55 + pow(hh.g, 1.25) * 0.75;
      }
      void main() {
        vUv = uv;
        vec3 p = position;
        // the tear is a horizontal rip centred on the zero, pulled wider by the hands
        vec2 q = vec2(p.x / (1.0 + 1.1 * uPull), p.y * 1.5);
        float r = length(q);
        float a = atan(q.y, q.x);
        float R = max(holeR(a), 0.0001);
        // fingertips push the cloth toward the viewer; wider contact makes a softer dome
        vec4 clip0 = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vec2 suv = clip0.xy / clip0.w * 0.5 + 0.5;
        float pr = press(suv, 1.8);
        p.z += uBulge * pr;
        // while gripping, the cloth is dragged back toward the hands (tension wrinkles)
        p.z -= uGrip * 0.25 * exp(-r * r / 4.0);
        p.z += uGrip * 0.04 * sin(p.y * 9.0 + p.x * 1.5) * exp(-r * r / 6.0);
        // threads around the opening are pulled apart and back into the dark
        float band = (uHole > 0.0) ? exp(-max(r - R, 0.0) * 4.5) : 0.0;
        p.x += sign(p.x) * uPull * 0.28 * band;
        p.y += sign(p.y) * uPull * 0.12 * band;
        p.z -= 0.3 * band * uPull;
        // cloth sways a little
        p.z += 0.025 * sin(p.x * 0.8 + uTime * 0.9) * sin(p.y * 1.1 + uTime * 0.6);
        vR = r / R; vA = a; vQ = q; vPress = pr;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vView = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uInk, uShadow; uniform vec2 uTexel, uDraw;
      uniform float uReveal, uBack, uHole, uSnap, uTime, uPull, uShadowOn, uInkK;
      varying vec2 vUv; varying vec3 vView; varying float vR; varying float vA; varying vec2 vQ; varying float vPress;
      float hash(float n) { return fract(sin(n) * 43758.5453); }
      float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash2(i), hash2(i + vec2(1, 0)), u.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), u.x), u.y);
      }
      float H(vec2 uv) { vec2 hh = texture2D(uShadow, uv).rg; return hh.r * 0.55 + pow(hh.g, 1.25) * 0.75; }
      // the membrane's relief: surface normal from the height field, and the
      // shadow each bump throws away from the light (down and to the right)
      vec4 relief(vec2 uv) {
        if (uShadowOn < 0.5) return vec4(0.0, 0.0, 1.0, 0.0);
        vec2 e = uTexel * 1.0;
        float h0 = H(uv);
        float hx = H(uv + vec2(e.x, 0.0)) - H(uv - vec2(e.x, 0.0));
        float hy = H(uv + vec2(0.0, e.y)) - H(uv - vec2(0.0, e.y));
        vec3 n = normalize(vec3(-hx * 4.2, -hy * 4.2, 1.0));
        vec2 toL = normalize(vec2(-0.75, 0.66)) * uTexel;
        float sh = 0.0;
        sh = max(sh, H(uv + toL * 3.0) - h0 - 0.02);
        sh = max(sh, (H(uv + toL * 7.0) - h0 - 0.04) * 0.8);
        sh = max(sh, (H(uv + toL * 13.0) - h0 - 0.07) * 0.6);
        return vec4(n, clamp(sh * 4.6, 0.0, 1.0));
      }
      void main() {
        // ---- inside the tear: darkness, and a few loose strands bridging it
        if (uHole > 0.0 && vR < 1.0) {
          float strand = 0.0;
          for (int i = 0; i < 12; i++) {
            float fi = float(i);
            float alive = step(uSnap * 1.15 - 0.1, hash(fi * 7.3));
            float xi = (fi / 11.0 - 0.5) * 1.7 * uHole;
            float x = xi + 0.12 * uHole * sin(vQ.y * 2.5 + fi * 1.7) + 0.06 * sin(vQ.y * 9.0 + fi);
            float wdt = 0.012 + 0.008 * hash(fi);
            strand = max(strand, alive * (1.0 - smoothstep(wdt * 0.5, wdt, abs(vQ.x - x))));
          }
          if (strand < 0.05) discard;
          gl_FragColor = vec4(vec3(0.42, 0.4, 0.37) * strand * uBack, uReveal * strand);
          return;
        }
        // ---- the weave: warp and weft, stretched around the opening
        vec2 uvw = vUv * vec2(${PW.toFixed(1)}, ${PH.toFixed(1)}) * 22.0;
        if (uHole > 0.0) uvw += normalize(vQ + 1e-4) * exp(-(vR - 1.0) * 3.0) * 5.0 * (0.3 + uPull);
        float fw = max(fwidth(uvw.x), fwidth(uvw.y));
        float wx = 0.5 + 0.5 * cos(uvw.x * 6.2832);
        float wy = 0.5 + 0.5 * cos(uvw.y * 6.2832);
        float over = step(0.5, fract((floor(uvw.x) + floor(uvw.y)) * 0.5));
        float weave = mix(mix(wx, wy, over), 0.5, clamp(fw * 1.4, 0.0, 1.0));
        float fibre = noise(uvw * 0.21) * 0.25 + noise(vUv * 40.0) * 0.15;
        // a fine, tight stretch fabric: cold grey, the weave only just visible
        vec3 cloth = vec3(0.79, 0.82, 0.83) * (0.95 + 0.06 * weave) * (0.94 + fibre * 0.14);
        // ---- one cold key light from the upper left, falling off to darkness lower right
        vec2 sc = gl_FragCoord.xy / uDraw;
        vec2 kd = (sc - vec2(0.22, 0.86)) * vec2(uDraw.x / uDraw.y, 1.0);
        float key = uBack * (0.07 + 1.25 * exp(-dot(kd, kd) / 0.42));
        // ---- the relief: whatever presses from behind is lit like a shape in the cloth
        vec4 rl = relief(sc);
        vec3 L = normalize(vec3(-0.62, 0.62, 0.48));
        float lamb = clamp(dot(rl.xyz, L), 0.0, 1.0) / dot(vec3(0.0, 0.0, 1.0), L);   // 1 on the flat sheet
        float light = key * mix(0.12, 1.0, clamp(lamb, 0.0, 1.6)) * (1.0 - 0.86 * rl.w);
        // ---- ink of the printed 404, lit with the cloth
        float inkA = texture2D(uInk, vUv).a;
        vec3 col = cloth * light;
        col = mix(col, cloth * light * 0.16, inkA * uInkK);
        // ---- film grain
        col += (hash2(gl_FragCoord.xy + fract(uTime * 7.3) * 91.0) - 0.5) * 0.045 * uBack;
        // ---- frayed, paler fibres along the torn lip; shadow just outside it
        if (uHole > 0.0) {
          float lip = 1.0 - smoothstep(1.0, 1.12 + noise(vec2(vA * 30.0, 0.0)) * 0.15, vR);
          col = mix(col, vec3(0.62, 0.6, 0.56) * (0.4 + uBack * 0.6), lip * 0.7);
          col *= 1.0 - 0.55 * exp(-(vR - 1.0) * 3.0);
        }
        // ---- front light from the viewer side, shaped by the surface (derivative normal)
        vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
        if (!gl_FrontFacing) n = -n;
        col += cloth * 0.1 * key * clamp(dot(n, normalize(vec3(-0.4, 0.5, 0.8))), 0.0, 1.0);
        gl_FragColor = vec4(col, uReveal);
      }`
  });
  const fabric = new THREE.Mesh(PORTRAIT ? new THREE.PlaneGeometry(PW, PH, lowEnd ? 90 : 124, lowEnd ? 160 : 220) : new THREE.PlaneGeometry(PW, PH, lowEnd ? 160 : 220, lowEnd ? 90 : 124), fabricMat);
  rig.add(fabric);

  // the darkness behind (seen through the tear)
  const voidPlane = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: '#020304' }));
  voidPlane.position.z = -7;
  rig.add(voidPlane);

  // ------------------------------------------------------------------ lights (for the creature and the hands)
  const ambient = new THREE.HemisphereLight('#6d7d9c', '#0a0a0c', 0);
  rig.add(ambient);
  const rim = new THREE.SpotLight('#8ea6d6', 0, 16, 0.75, 0.6, 1.1);   // cold light from above-behind, like the reference
  rim.position.set(0.8, 3.6, -4.2); rim.target.position.set(0, 0, -1.6); rig.add(rim, rim.target);
  const front = new THREE.PointLight('#d6d0c6', 0, 14, 1.1);           // faint light from the viewer's side
  rig.add(front);
  const flash = new THREE.PointLight('#d8e2ff', 0, 10, 1.4);          // the attack
  rig.add(flash);

  // ------------------------------------------------------------------ hands (real skinned hands)
  // model frame: fingers -Y, palm +X (left) / -X (right), thumb -Z.  Ours: fingers +X, back of hand +Y.
  const skin = new THREE.MeshStandardMaterial({ color: '#a9a49c', roughness: 0.55, metalness: 0, emissive: '#0d0b0b', emissiveIntensity: 0.6 });
  const armMat = new THREE.MeshStandardMaterial({ color: '#3c3936', roughness: 0.9 });
  const HAND_SCALE = 7.5;
  function prepHand(gltf, isRight, material, visibleArm, scale = HAND_SCALE) {
    if (!gltf) return null;
    const root = new THREE.Group();
    const fix = new THREE.Group();
    fix.quaternion.setFromRotationMatrix(isRight
      ? new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1))
      : new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, -1)));
    fix.scale.set(scale, scale * 1.14, scale);   // a little too long: not quite human
    const model = gltf.scene;
    const bones = {};
    const proxies = [];
    model.traverse((o) => {
      if (o.isBone) bones[o.name] = o;
      if (o.isMesh) { o.material = material; o.frustumCulled = false; }
      // (proxies disabled: with a double-sided depth material the skinned hands draw fine)
    });
    // Shadow copies: a skinned mesh does not draw into the shadow camera here, so
    // each frame the posed hand is copied (skinned on the CPU) into a plain mesh.
    const proxyMeshes = proxies.map((sk) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sk.geometry.attributes.position.count * 3), 3));
      if (sk.geometry.index) g.setIndex(sk.geometry.index);
      const m = new THREE.Mesh(g, material);
      m.frustumCulled = false;
      m.position.copy(sk.position); m.quaternion.copy(sk.quaternion); m.scale.copy(sk.scale);
      sk.parent.add(m);
      sk.visible = false;
      return { sk, m, v: new THREE.Vector3() };
    });
    function syncProxies() {
      proxyMeshes.forEach(({ sk, m, v }) => {
        sk.skeleton.update();
        const pa = m.geometry.attributes.position;
        for (let i = 0; i < pa.count; i++) { sk.getVertexPosition(i, v); pa.setXYZ(i, v.x, v.y, v.z); }
        pa.needsUpdate = true;
      });
    }
    // The model's bones are all siblings under the armature, so bending a knuckle
    // would not carry the rest of the finger. Chain them (keeping world transforms,
    // so the bind pose is unchanged): wrist → metacarpal → … → tip.
    model.updateMatrixWorld(true);
    if (bones.wrist) {
      for (const f of ['index-finger', 'middle-finger', 'ring-finger', 'pinky-finger', 'thumb']) {
        let par = bones.wrist;
        for (const c of ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip']) {
          const bn = bones[`${f}-${c}`];
          if (bn) { par.attach(bn); par = bn; }
        }
      }
      model.updateMatrixWorld(true);
    }
    const w = new THREE.Vector3();
    if (bones.wrist) bones.wrist.getWorldPosition(w);
    model.position.copy(w).negate();
    fix.add(model);
    root.add(fix);
    // a thin forearm sinking back into the dark (scene hands only)
    if (visibleArm) {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 2.4, 6, 14), armMat);
      arm.rotation.z = 0.08;
      arm.position.set(-0.12, -1.35, 0);
      root.add(arm);
    }
    const rest = {};
    Object.keys(bones).forEach((k) => { rest[k] = bones[k].quaternion.clone(); });
    const fingers = ['index', 'middle', 'ring', 'pinky'];
    const phase = fingers.map(() => Math.random() * 6.28);
    const qa = new THREE.Quaternion();
    // measured on the model: each bone points along its local -Z; -X flexes the
    // finger toward the palm (checked on both hands); Y fans the fingers apart
    const FLEX = new THREE.Vector3(1, 0, 0), FAN = new THREE.Vector3(0, 1, 0);
    const sgn = isRight ? -1 : 1;
    function bend(name, ang, spread) {
      const b = bones[name]; if (!b) return;
      b.quaternion.copy(rest[name]).multiply(qa.setFromAxisAngle(FLEX, -ang));
      if (spread) b.quaternion.multiply(qa.setFromAxisAngle(FAN, spread * sgn));
    }
    /** curl 0..1 (negative = fingers bent back, pressed flat), spread, time, nervous finger movement */
    function pose(curl, spread, t, nervous) {
      fingers.forEach((f, i) => {
        const c = curl + Math.sin(t * (1.6 + i * 0.37) + phase[i]) * 0.12 * nervous;
        bend(`${f}-finger-phalanx-proximal`, c * 1.0, (i - 1.5) * 0.12 * spread);
        bend(`${f}-finger-phalanx-intermediate`, Math.max(-0.15, c * 1.2));
        bend(`${f}-finger-phalanx-distal`, Math.max(-0.1, c * 0.8));
      });
      bend('thumb-phalanx-proximal', curl * 0.4, 0.25 * Math.min(spread, 1.1) * sgn);
      bend('thumb-phalanx-distal', curl * 0.5);
      if (proxyMeshes.length) { root.updateMatrixWorld(true); syncProxies(); }
    }
    return { root, pose };
  }
  const handL = prepHand(hL, false, skin, true);
  const handR = prepHand(hR, true, skin, true);
  if (handL) { rig.add(handL.root); handL.root.visible = false; }
  if (handR) { rig.add(handR.root); handR.root.visible = false; }
  bodyBlob.layers.set(SHADOW_LAYER);

  const basisQ = (x, y) => {
    const X = x.clone().normalize();
    const Y = y.clone().sub(X.clone().multiplyScalar(y.dot(X))).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, new THREE.Vector3().crossVectors(X, Y)));
  };
  // gripping the torn edges from behind: fingers wrap outward over the lip
  const qGripL = basisQ(new THREE.Vector3(-1, 0.15, 0.25), new THREE.Vector3(0, 0.1, 1));
  const qGripR = basisQ(new THREE.Vector3(1, -0.1, 0.25), new THREE.Vector3(0, 0.1, 1));

  // ------------------------------------------------------------------ the entity (hooded, mostly hidden)
  const entity = new THREE.Group();
  rig.add(entity);
  const robeMat = new THREE.MeshStandardMaterial({ color: '#2f2d2b', roughness: 1, side: THREE.DoubleSide });
  // tall, thin robe with a ragged hem
  const robeProf = [[0.05, 3.25], [0.35, 3.2], [0.78, 2.85], [0.95, 2.4], [0.85, 1.6], [0.8, 0.6], [0.9, -0.6], [1.05, -1.8]].map(([r, y]) => new THREE.Vector2(r, y));
  const robeGeo = new THREE.LatheGeometry(robeProf, 40);
  {
    const pa = robeGeo.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const y = pa.getY(i);
      if (y < -1.2) pa.setY(i, y + (Math.random() - 0.5) * 0.5);
      const k = 1 + (Math.random() - 0.5) * (y > 2.2 ? 0.16 : 0.07);   // ragged cloth
      pa.setX(i, pa.getX(i) * k); pa.setZ(i, pa.getZ(i) * k);
    }
    robeGeo.computeVertexNormals();
  }
  const robe = new THREE.Mesh(robeGeo, robeMat);
  robe.position.y = -2.4;
  entity.add(robe);
  // the head: a deep hood, the face lost inside it
  const head = new THREE.Group();
  head.position.set(0, 1.0, 0.1);
  entity.add(head);
  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.7, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.74), robeMat);
  hood.rotation.x = -(Math.PI * 0.5 - 0.12);    // the opening faces the viewer
  hood.scale.set(0.95, 1.15, 1.3);
  hood.position.set(0, 0.06, -0.08);
  head.add(hood);
  const hoodInner = new THREE.Mesh(new THREE.SphereGeometry(0.58, 24, 18), new THREE.MeshBasicMaterial({ color: '#030303', side: THREE.BackSide }));
  hoodInner.scale.set(0.9, 1.05, 1.2);
  head.add(hoodInner);
  // a face deep in the shadow: narrow, faintly asymmetric, barely lit
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 18), new THREE.MeshStandardMaterial({ color: '#3f3c39', roughness: 0.75 }));
  face.scale.set(0.78, 1.18, 0.72);
  face.position.set(0.02, -0.12, 0.08);
  face.rotation.z = 0.04;
  head.add(face);
  // deep sockets with small, dark, wet eyes that only catch a glint
  const eyes = [[-0.1, 0.03], [0.115, 0.045]].map(([x, y]) => {
    const g = new THREE.Group();
    g.position.set(x, y - 0.06, 0.3);
    const socket = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 10), new THREE.MeshBasicMaterial({ color: '#050404' }));
    socket.scale.set(1.15, 0.85, 0.5);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), new THREE.MeshBasicMaterial({ color: '#2a0402' }));
    eye.position.z = 0.02;
    // the devil's eyes: embers that kindle when it looks at you
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 10), new THREE.MeshBasicMaterial({ color: '#ff3a14', transparent: true, opacity: 0, toneMapped: false }));
    glint.position.set(0, 0, 0.035);
    g.add(socket, eye, glint);
    head.add(g);
    return { g, glint };
  });
  // horns: two ridged, curving horns breaking out through the hood
  const hornMat = new THREE.MeshStandardMaterial({ color: '#4a3b30', roughness: 0.5, metalness: 0.05, emissive: '#3a0a05', emissiveIntensity: 1 });   // a faint ember under-glow, so they read against the dark
  [-1, 1].forEach((sd) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0), new THREE.Vector3(sd * 0.16, 0.2, -0.02),
      new THREE.Vector3(sd * 0.3, 0.46, -0.16), new THREE.Vector3(sd * 0.3, 0.72, -0.38), new THREE.Vector3(sd * 0.2, 0.86, -0.6)
    ]);
    const TS = 40, RS = 12;
    const g = new THREE.TubeGeometry(curve, TS, 0.085, RS, false);
    const pa = g.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3();
    for (let i = 0; i < pa.count; i++) {
      const seg = Math.floor(i / (RS + 1)), u = seg / TS;
      curve.getPointAt(u, c);
      v.fromBufferAttribute(pa, i).sub(c);
      const taper = Math.pow(1 - u, 0.85) * (1 + 0.08 * Math.sin(u * 60));   // tapering, ridged
      v.multiplyScalar(Math.max(0.02, taper)).add(c);
      pa.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    const horn = new THREE.Mesh(g, hornMat);
    horn.position.set(sd * 0.3, 0.42, 0.12);
    head.add(horn);
  });
  // ember light inside the hood (kindles with the eyes)
  const ember = new THREE.PointLight('#ff3010', 0, 1.6, 2);
  ember.position.set(0, -0.05, 0.45);
  head.add(ember);
  entity.visible = false;

  // ------------------------------------------------------------------ sizing
  let fullZ = 8;          // the 404 fills the screen
  let introZ = 18;        // where the digits settle before the 404 grows
  function resize() {
    const w = container.clientWidth || innerWidth, h = container.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const db = renderer.getDrawingBufferSize(new THREE.Vector2());
    fabricU.uDraw.value.copy(db);
    SHW = Math.max(64, Math.round(db.x / 2)); SHH = Math.max(64, Math.round(db.y / 2));
    shadowRT.setSize(SHW, SHH);
    heightA.setSize(SHW, SHH); heightB.setSize(SHW, SHH);
    fabricU.uTexel.value.set(1 / SHW, 1 / SHH);
    const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    if (PORTRAIT) {
      // the stacked 404 fills the height; the sheet always covers the width
      const textH = (2 * GAP + 640) / (CH / PH);
      fullZ = Math.max((textH * 1.16) / (2 * tanH), (PW * 0.92) / (2 * tanH * camera.aspect));
    } else {
      const textW = PW * 0.7;   // the three digits span ~70% of the sheet
      fullZ = Math.max((textW * 1.02) / (2 * tanH * camera.aspect), (PH * 0.62) / (2 * tanH));
    }
    introZ = fullZ * 1.9;
  }
  resize();
  window.addEventListener('resize', resize);

  // ------------------------------------------------------------------ run
  let raf = 0, t0 = 0, done = false, finished = false, shake = 0;
  const fired = {};
  const once = (k, fn) => { if (!fired[k]) { fired[k] = true; fn(); } };
  const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const noScare = !!opts.noScare;
  const HOLD = T.stare + 0.35;          // no-scare: the scene stops here (before the attack cues at T.attack - 0.3)
  const FADE = 1.0;                     // ...and fades to black over this long

  function frame() {
    if (done) return;
    raf = requestAnimationFrame(frame);
    const tReal = (performance.now() - t0) / 1000;
    const t = noScare ? Math.min(tReal, HOLD) : tReal;
    fabricU.uTime.value = t;
    if (window.__introProbe) window.__introProbe.t = t;   // test hook: set only by the test harness

    // ===== 01 THE ENTRY: the digits, one by one ============================
    const starts = [T.d1, T.d2, T.d3];
    digits.forEach((m, i) => {
      const u = prog(t, starts[i], starts[i] + T.dDur);
      const e = backOut(u);
      m.material.opacity = Math.min(1, u * 2.2) * (1 - prog(t, T.fabric, T.fabricEnd));
      m.position.z = lerp(-40, 0, easeOut(u)) + (e - easeOut(u)) * 1.2;
      m.position.y = lerp(i === 1 ? 2.5 : -2.5, 0, easeOut(u));
      m.rotation.y = (1 - easeOut(u)) * (i - 1) * 0.6;
      m.rotation.x = (1 - easeOut(u)) * 0.25;
      if (u > 0.82) once('d' + i, () => { audio.play('digit'); shake = Math.max(shake, 0.1); });
    });
    // the whole 404 grows until it dominates the screen
    const grow = easeInOut(prog(t, T.grow, T.growEnd));
    let z = -lerp(introZ, fullZ, grow);

    // ===== 02 BEHIND IT: the 404 fades into the cloth; something brushes past =====
    const fab = easeInOut(prog(t, T.fabric, T.fabricEnd));
    fabricU.uReveal.value = fab;
    fabricU.uInkK.value = lerp(0.85, 0.45, easeInOut(prog(t, T.body, T.grip)));
    fabricU.uBack.value = fab * (0.95 + 0.05 * Math.sin(t * 2.1)) * (t > T.attack ? 1 - prog(t, T.attack, T.through) * 0.7 : 1);
    if (t > T.fabric) once('fabric', () => audio.play('cloth'));
    // the transmission: interference in the dark, footsteps and distant voices behind the cloth
    if (t > 0.15) once('static0', () => audio.play('static'));
    if (t > T.body) once('steps', () => audio.play('steps'));
    if (t > T.body + 0.9) once('voices', () => audio.play('voices'));
    if (t > T.tear) once('staticTear', () => audio.play('static'));
    if (t > T.attack - 0.3) once('staticAttack', () => audio.play('static'));

    // a broad shape passes behind the cloth, brushing it, then backs away
    const bodyIn = prog(t, T.body, T.grip);
    bodyBlob.visible = t > T.body && t < T.emerge;
    bodyBlob.position.set(lerp(-9, 0.5, easeInOut(bodyIn)) + Math.sin(t * 0.7) * 0.3, -1.2,
      lerp(-1.25, -3.4, prog(t, T.grip - 0.4, T.grip + 0.2)));

    // the cloth is dragged from behind just before it gives
    const grip = easeIn(prog(t, T.grip, T.tear + 0.2));
    fabricU.uGrip.value = grip * (1 - prog(t, T.pull, T.pull + 0.6));
    if (t > T.grip) once('grip', () => audio.play('creak'));

    // ===== 03 THE TEARING ======================================================
    const jerk = (u) => clamp01(u + Math.sin(u * Math.PI * 5) * 0.05);
    let hole = 0;
    if (t >= T.tear) hole = 0.08 + 0.32 * easeOut(prog(t, T.tear, T.pull));
    if (t >= T.pull) hole = 0.4 + 1.45 * easeInOut(jerk(prog(t, T.pull, T.pullEnd)));
    const pull = easeInOut(jerk(prog(t, T.pull, T.pullEnd))) * 0.9;
    fabricU.uHole.value = hole;
    fabricU.uPull.value = pull;
    fabricU.uSnap.value = prog(t, T.pull, T.pullEnd + 0.8);
    if (t > T.tear) once('tear1', () => { audio.play('rip'); shake = Math.max(shake, 0.12); });
    if (t > T.pull + 0.5) once('tear2', () => audio.play('rip'));
    if (t > T.pullEnd - 0.4) once('tear3', () => { audio.play('rip'); audio.play('thud'); shake = Math.max(shake, 0.15); });

    // physical hands appear at the lips once there is an opening
    const handsVisible = t > T.pull && t < T.end;
    ambient.intensity = 1.1 * prog(t, T.pull, T.pull + 0.8);
    if (!entity.visible) { front.intensity = 7 * prog(t, T.pull, T.pull + 0.8); front.position.set(0.6, 1.2, 0.6); }
    const holeHalfW = hole * (1 + 1.4 * pull) + 0.9 * pull * 0.6;
    if (handL) {
      handL.root.visible = handsVisible;
      if (handsVisible) {
        const inn = easeOut(prog(t, T.pull, T.pull + 0.6));
        handL.root.position.set(-holeHalfW * 0.92 + 0.55, lerp(-0.6, 0.05, inn), lerp(-1.6, 0.1, inn));
        handL.root.quaternion.copy(qGripL);
        handL.pose(0.55, 0.9, t, 0.6);
      }
    }
    if (handR) {
      handR.root.visible = handsVisible;
      if (handsVisible) {
        const inn = easeOut(prog(t, T.pull + 0.2, T.pull + 0.8));
        let p = v3(holeHalfW * 0.92 - 0.55, lerp(-0.7, -0.15, inn), lerp(-1.6, 0.1, inn));
        const q = qGripR.clone();
        let curl = 0.55, spread = 0.9;
        // the hands only hold the tear open; in the attack they tighten on the edge
        if (t >= T.attack) curl = lerp(0.55, 0.8, easeIn(prog(t, T.attack, T.hit)));
        handR.root.position.copy(p);
        handR.root.quaternion.copy(q);
        handR.pose(curl, spread, t, 0.4);
      }
    }

    // ===== 04 THE ENTITY: leans into the opening, eyes, tilt, stare ===========
    entity.visible = t > T.emerge - 0.2 && t < T.through;
    if (entity.visible) {
      const em = easeInOut(prog(t, T.emerge, T.eyes + 0.4));
      entity.position.set(0.1, lerp(-0.6, -0.1, em), lerp(-5.2, -1.9, em));
      entity.scale.setScalar(1.05);
      // slow, deliberate: small sway, a pause, then an unnatural tilt
      const tilt = easeInOut(prog(t, T.tilt, T.tilt + 0.7));
      head.rotation.z = -0.42 * tilt + Math.sin(t * 0.9) * 0.015;
      head.rotation.x = 0.12 - 0.08 * tilt;
      head.position.x = 0.06 * tilt;
      entity.rotation.y = Math.sin(t * 0.4) * 0.04;
      // the eyes catch the light, one then the other
      eyes[0].glint.material.opacity = prog(t, T.eyes, T.eyes + 0.5);
      eyes[1].glint.material.opacity = prog(t, T.eyes + 0.35, T.eyes + 0.85);
      ember.intensity = 1.8 * prog(t, T.eyes, T.eyes + 0.85) * (0.85 + 0.15 * Math.sin(t * 11));
      // THE ATTACK: the creature itself lunges out of the hole, face first, at the camera
      if (t > T.attack) {
        const u = easeIn(prog(t, T.attack, T.hit));
        entity.position.z = lerp(entity.position.z, fullZ - (PORTRAIT ? 2.1 : 1.35), u);
        entity.position.y = lerp(entity.position.y, -1.05, u);       // the hood fills the frame
        head.rotation.z = lerp(head.rotation.z, 0, u);
        head.rotation.x = lerp(head.rotation.x, -0.15, u);
        eyes[0].glint.material.opacity = eyes[1].glint.material.opacity = 1;
      }
      rim.intensity = 90 * prog(t, T.emerge, T.eyes);
      front.intensity = 9 * prog(t, T.emerge, T.eyes);
      front.position.set(0.6, 1.2, 0.6);
      once('emerge', () => audio.play('breath'));
      if (t > T.eyes) once('eyes', () => audio.play('rumble'));
    }
    if (t > T.attack) once('attack', () => audio.play('attack'));
    if (t > T.hit) once('hit', () => { shake = Math.max(shake, 0.5); audio.play('impact'); });
    // distorted, flickering light around the hit
    flash.position.set(0.3, 0.2, fullZ - 2.5);
    flash.intensity = t > T.attack && t < T.through ? (Math.random() < 0.5 ? 5 : 1.5) * prog(t, T.attack, T.hit) : 0;
    // motion blur during the lunge
    const blurU = t > T.attack && t < T.through + 0.1 ? Math.sin(prog(t, T.attack, T.through + 0.1) * Math.PI) : 0;
    renderer.domElement.style.filter = blurU > 0.02 && !reduced ? `blur(${(blurU * 3.5).toFixed(2)}px) contrast(${(1 + blurU * 0.25).toFixed(2)})` : '';

    // ===== the camera passes through the opening ===============================
    if (t >= T.through) {
      const u = easeIn(prog(t, T.through, T.end));
      fabricU.uHole.value = hole + u * 9;
      z = lerp(z, 3, u);
      once('through', () => audio.play('whoosh'));
    }
    rig.position.set(0, 0, z);
    shake *= 0.88;
    if (!reduced && shake > 0.005) { rig.position.x += (Math.random() - 0.5) * shake; rig.position.y += (Math.random() - 0.5) * shake; }
    rig.rotation.z = !reduced && t > T.attack && t < T.through ? (Math.random() - 0.5) * 0.02 : 0;

    // ----- render: first what is behind the cloth (shadow map), then the scene
    const shadowsActive = fab > 0 && t > T.body && t < T.pullEnd + 0.4;
    fabricU.uShadowOn.value = shadowsActive ? 1 : 0;
    if (shadowsActive) {
      renderer.setRenderTarget(shadowRT);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      const bg = scene.background; scene.background = null;
      const dist = -rig.position.z;
      shadowCam.fov = camera.fov; shadowCam.aspect = camera.aspect;
      const n = Math.max(0.05, dist - 0.7), f = dist + 3.5;
      shadowCam.near = n; shadowCam.far = f;
      // the depth material writes 1 - window z; find that value at the cloth and 0.9 behind it
      const rAt = (d) => 1 - (0.5 * ((f + n) / (f - n) - (2 * f * n) / ((f - n) * d)) + 0.5);
      hBlurU.uHi.value = rAt(dist); hBlurU.uLo.value = rAt(dist + 0.9);
      shadowCam.updateProjectionMatrix();
      renderer.render(scene, shadowCam);
      scene.background = bg;
      buildHeight();
      renderer.setRenderTarget(null);
      renderer.setClearColor(0x020203, 1);
    }
    if (noScare) {
      shake = 0;
      renderer.domElement.style.opacity = String(1 - clamp01((tReal - HOLD) / FADE));
    }
    renderer.render(scene, camera);
    if (noScare ? tReal >= HOLD + FADE : t >= T.end) finish();
  }

  function finish() {
    if (finished) return;
    finished = true;
    destroy();
    if (opts.onDone) opts.onDone();
  }
  function destroy() {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', onVis);
    [scene].forEach((s) => s.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && o.material.dispose) o.material.dispose();
    }));
    digits.forEach((m) => m.material.map && m.material.map.dispose());
    ink.dispose();
    shadowRT.dispose(); heightA.dispose(); heightB.dispose();
    quad.geometry.dispose(); quad.material.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  }
  function onVis() {
    if (done) return;
    if (document.hidden) cancelAnimationFrame(raf);
    else raf = requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', onVis);

  if (audio.intro) audio.intro();
  t0 = performance.now();
  raf = requestAnimationFrame(frame);
  return { skip() { finish(); }, destroy, duration: noScare ? HOLD + FADE : T.end };
}
