# Station 404 — Enter the Unknown
> The other side of the page. Built for the **haX.baby 404 Hackathon** (Haunted world).

**The place: The Other Side of the Page.** Every page on the web is printed on a thin sheet. When a page goes missing, its sheet is still hanging there, blank except for 404, and it is thinner than it looks. On the other side is where lost things go: a road where she follows you (**Ghost Escape**) and a street that never empties (**Zombie Shooter**). The intro is the sheet tearing; the games are what is behind it. **Station 404** is the stop where lost pages end up.

Every missing URL returns a **real HTTP 404** and opens on a plain gate: *"404 · Page not found · This page doesn't exist (/your/path)"*, a jump-scare warning, and **Home**, **Back** and **Sound**. Nothing plays until you choose.

## The experience

1. **The gate.** Any missing page (and the site root) opens on a calm, plain screen:
   - a large **404**, *Page not found*, and the explanation *"This page doesn't exist (/your/path). The link may be old, or the address may have a typo."*;
   - a warning with a red recording dot: *"The next part has a jump scare. You can skip it at any time."*;
   - **Go to the new world** starts the intro. **Skip the jump scare** plays the same intro but stops after the creature's stare, fades to black and opens the games, with no attack, hit, flash, shake or audio cut. The choice is remembered for the visit only;
   - **Home** (leaves the missing URL for the site root, which returns 200 and opens the games: `/#games`), **Back** (your previous page, or the site root in a fresh tab) and a **Sound** switch with an LED, off by default.
   - **A light on the sheet.** The page is the sheet, and your pointer (or finger, or keyboard focus) is a warm light on it. Under the light you find the weave, dozens of handprints pressed from the other side (overlapping where they crowded, some dragged down the cloth), and words scrawled in red and pale ink, some written inside the palms and one of them the address you typed. Each missing address gets its own wall. With no pointer, the light drifts on its own. All of it is decoration: every word and button on the gate stays fully readable without it.
   - **Sound** only ever starts from a Sound button (the gate's switch, the intro's corner line, or the top bar). Tapping anywhere else never turns it on. On iPhone the dashboard reminds you that silent mode mutes it.
   - During the intro, <kbd>Esc</kbd> or **Skip** goes straight to the games, and **Home** is always in the corner line.
   - Reduced motion, or a browser without WebGL, skips the gate and the intro and opens the games.
2. **The intro** (~12 s, then the dashboard follows on its own), built in Three.js:
   1. **The entry.** In darkness, the digits **4 · 0 · 4** arrive one by one, each with its own movement and impact. Then the whole 404 grows until it fills the screen. On a phone held upright the sheet is tall and the digits are **stacked 4 / 0 / 4**, so the number fills the phone screen too.
   2. **Something is behind it.** The 404 fades into a **tight, cold-lit membrane**.
      - Static, footsteps and distant voices: something moving behind the sheet.
      - Something brushes past behind it, then drags at the cloth from behind.
   3. **The tearing.** The fingers tighten, the cloth is dragged, and a rip opens near the zero. Threads stretch around it and loose strands snap as the hands pull it apart.
   4. **The attack.**
      - A tall, **horned, hooded devil** leans into the opening. Its face is lost in the hood until its eyes kindle like embers.
      - It tilts its head and stares, and then the devil itself lunges out of the hole at the camera (its hands only ever hold the tear open), with motion blur, a camera shake, a flicker of light, an impact and a brief audio cut.
      - The camera falls through the hole.
3. **Choose your nightmare** (the games dashboard), reached through a slow fade and a drifting wash of static. Two full-height cinematic panels: **Ghost Escape** (*Run. Hide. Survive.*) and **Zombie Shooter** (*Fight. Survive. Repeat.*).
4. **The briefing.** Before either game starts, its objective, rules and controls (desktop or touch, whichever you're on), then **Start game** / **Back to game selection**.

## Ghost Escape

A pale woman in white follows you down a continuous, curving 3D road at night. Reach the red beacon to clear the level. Levels chain without end.

- **Her touch ends the run.** If she reaches you, it's over at once.
- **Health:** 3 hearts, for the road's hazards.
  - A spike trap or a wisp costs a heart, followed by a **hit-stun** of about 0.65 s (input ignored, a controlled knockback, a red flash). She is pushed back at the same time, so paying a heart never also hands you to her.
  - Falling into a pit costs a heart, and you climb out just before it.
  - Every lost heart is shown plainly: the heart breaks with a flash, the row shakes, and the message says how many are left (*"Spikes! · 2 hearts left"*, *"Last heart left. Careful!"*).
  - A **1.8 s damage cooldown** follows every hit. Clearing a level gives a heart back, and the level card says so (*"+1 heart · 3 of 3 hearts"*).
  - **Trip over a log and she catches you:** you go down, she is on you at once (you see her loom up behind you, with a red flash), she takes a heart, then she is thrown back so you can run on. On your last heart, a trip ends the run. The log is low: a small hop clears it.
- **The road:** forks with dead ends, logs, pits, broken road, collapsed bridges, spike traps, rock walls, hidden traps and lying signs, plus wisps from level 21.
- **Endless difficulty:**

  | Levels | What changes |
  |---|---|
  | 1–5 | Basics |
  | 6–10 | Bridges, double pits, more forks |
  | 11–20 | Faster, more hidden traps, stronger surges |
  | 21–30 | Drifting wisps |
  | 31–50 | Fewer safe lanes |
  | 51+ | Blackouts |

  Speeds level off, so later levels get harder through variety, not raw speed.
- **Fairness:**
  - Levels are generated by rules: a lane is always free, every jump has room to land, and spacing allows lane changes.
  - She never outruns a player who keeps running.
  - **Dead ends:** she does not follow you onto a dead-end road. She waits on the main road a few metres short of the fork, so a wrong turn costs time and leaves her close, but never traps you. Coming back out, you turn to face the tower automatically.
  - **Turning back** only works on a dead-end road; on the main road it would only run you into her.
- **Controls:**
  - **Desktop:** <kbd>A</kbd><kbd>D</kbd>/<kbd>←</kbd><kbd>→</kbd> move, <kbd>Space</kbd>/<kbd>W</kbd>/<kbd>↑</kbd> jump, <kbd>S</kbd>/<kbd>↓</kbd> turn back (dead ends), <kbd>P</kbd>/<kbd>Esc</kbd> pause.
  - **Phones:** four large arrow buttons: **◀ ▶** (hold) under the left thumb, **▲** jump and **▼** turn back under the right. The level card shows these instead of keyboard keys.

## Zombie Shooter

First person on a dead street at night. It is almost completely dark: **your flashlight is the only real light**.

- **The flashlight:**
  - a shadow-casting spotlight held in the left hand, pointed wherever you look (mouse or touch drag), trailing the view slightly;
  - warm, with real falloff, a soft edge and shadows on zombies, walls and floors;
  - it adapts when you stand close to a wall, so it never blows out to white;
  - <kbd>F</kbd> switches it off and on.
- **Buildings you can enter:**
  - five buildings with open doors: front room, a small side room, a back room through an inner doorway, a counter;
  - real collision: walls, doorways, counters, cars and the solid buildings between them all stop you (and bullets);
  - three of them have **stairs to the roof**, with a parapet, a rail around the stair hatch, and a gap on the street side where you can drop down. A long drop hurts.
- **Zombies:**
  - they come from the street ends, the dark alleys, **holes in the road** (crawling out), **rooftops** (dropping down to the street, landing hard), and from **inside the buildings**;
  - they find you with a navigation graph: along the street, through doors and rooms, up the stairs to the roof;
  - and they go straight for you when there is a clear way.
- **The basics:** shoot, reload (12-round magazine), headshots, health, score.
- **Zombie health bars:** a small bar floats over each zombie once it is hit or close to you, shrinking from green through yellow to red. It sits behind walls like the zombie does, and bosses keep their big bar at the top of the screen.
- **Endless waves:**
  - New zombie types arrive as waves climb: runners from wave 11, brutes and spitters (ranged) from 21, screamers (buff others) from 31, and elite packs from 51.
  - **A boss every 10 waves**, each with its own mechanic:
    - **The Charger:** dodge its charge, then shoot it while it is stunned (walls stun it too).
    - **The Summoner:** destroy its shield orbs first.
    - **The Splitter:** splits into smaller zombies when it dies.
- **Non-gory:** hits throw pale sparks and the dead crumble into dust.
- **Controls:**
  - **Desktop:** <kbd>WASD</kbd> move, <kbd>Shift</kbd> sprint, <kbd>Space</kbd> jump, mouse aim (the flashlight follows), click or hold to fire, <kbd>R</kbd> reload, <kbd>F</kbd> flashlight, <kbd>Esc</kbd> pause.
  - **Phones:** touch the left side and drag to move (a stick appears under your thumb), drag on the right to aim, **FIRE** (a tap fires at once; hold to keep firing), **R** reload, **JUMP**, and **LIGHT** for the flashlight.

**Personal bests** for each game are stored separately in `localStorage` and survive a refresh.

## How it is built

- **No build step.** The site is static HTML, CSS and ES modules. Heavy modules load with `import()` only when needed.
- **`game/intro.js`:**
  - The fabric is a dense plane with a custom shader: weave, back-light, ink, tear, strands and stretched threads.
  - The creature's hands at the tear are **real skinned glTF hands**, posed joint by joint. The model ships with unchained bones, so the finger chains are rebuilt at load.
  - The shape behind the cloth is rendered from the viewer's camera, on its own layer, with a depth range covering only the space just behind the cloth, into an off-screen texture.
  - Two half-resolution blur passes turn that into a **two-scale height field**: a tight layer that keeps every finger readable, and a wide tent for the stretched membrane. The fabric is pushed out by it and lit from the upper left, using normals and contact shadows taken from the height field. So whatever brushes past shows up as **relief in the cloth**, never as a picture.
- **`game/ghost-escape.js`:**
  - A spline road, instanced forest, and procedural ghost and player.
  - Collision in path space.
  - Health, hit-stun and knockback.
- **`game/zombie-shooter.js`:**
  - Procedural street, buildings and zombie rigs, raycast hits (walls block them), and the wave and boss logic.
  - The collision layer: axis-aligned wall boxes with height ranges (a parapet blocks you on the roof, not in the street), walkable surfaces (stair ramps, roofs) with step-up and gravity, and round obstacles (the pits).
  - The navigation: about 125 waypoints (street grid, doors, rooms, stairs, roofs, alley mouths), linked where a straight walk is clear, plus stair links and one-way roof-drop links. Zombies run Dijkstra on it, skip waypoints they can already see past, and re-plan every ~0.7 s.
- **`game/audio.js`:**
  - Every sound is **synthesised in code**, with no audio files:
    - an intro bed of rumble, wind, drone and a faint wavering hiss;
    - bursts of static, distant murmuring voices, footsteps;
    - an impact for each digit;
    - cloth touches, rubbing, creaking and breathing;
    - a layered rip;
    - the attack impact with a brief audio cut, then the whoosh;
    - a sweep of static into the dashboard, then a quieter bed for the menu.
  - It has master volume and mute, never plays the same sound twice within 60 ms, and stops the intro bed when the intro ends.
- **Performance:**
  - the pixel ratio is capped (lower on small or low-core devices);
  - the shadow texture is half resolution;
  - shadow sampling is switched off when nothing is behind the cloth;
  - rendering pauses when the tab is hidden;
  - every scene disposes its GPU resources when you leave.
- **Fallbacks:**
  - **No JavaScript:** a plain 404 with a Home link.
  - **No WebGL:** straight to the games, with a message.
  - **`prefers-reduced-motion`:** no intro and no camera shake; straight to the games.

```
404.html · index.html · style.css · app.js
tests/    run.js (browser checks) · serve.js (local server with a real 404) · package.json
game/     intro.js · ghost-escape.js · zombie-shooter.js · audio.js
vendor/   three.module.min.js · jsm/loaders/GLTFLoader.js · jsm/utils/BufferGeometryUtils.js (+ licence)
assets/   fonts/ · models/creature/ · images/   (see assets/README.md)
```

## Run, deploy, verify

- **Run locally:** `node tests/serve.js` and open <http://127.0.0.1:8405/any/missing/page>. It serves real files with 200 and `404.html` with status 404 for everything else, like Vercel. No install needed (Node 18+).
- **Deploy:** import the repo into Vercel. There are no rewrites, so unknown paths are served `404.html` with status **404**.
- **Verify:**
  ```bash
  curl -I https://<site>/ghost             # HTTP/2 404
  curl -I https://<site>/deep/lost/page    # HTTP/2 404
  ```

**Automated tests (in this repo):** `tests/run.js`, 31 browser checks against the local 404 server.

```bash
cd tests
npm install
npx playwright install chromium
npm test        # prints PASS/FAIL per check; exit code 1 if any fails
BASE_URL=https://station-404-murex.vercel.app npm test   # the same checks against the live site
```

It checks: `/ghost`, `/deep/lost/page` and `/a/b/c` return 404 and show the gate with the missing path; `/` returns 200; the intro does not start before a button; a stray tap or key never turns sound on, and the Sound switch does; keyboard order on the gate (Go to the new world → Skip the jump scare → Home → Back → Sound); Enter starts the intro and Esc reaches the games; **Skip the jump scare** stops before the attack (the intro clock never reaches the attack at 10.7 s) and then opens the games; Home on the gate and during the intro; Back in a fresh tab goes to `/`; reduced motion skips the gate and intro; at 360 px the gate fits with no horizontal overflow and Ghost Escape loads; Home on a missing page lands on `/` with status 200; Esc closes a briefing; at 1280, 390 and 360 px the briefing's Start button is in view and overlaps no rules; on phones the top bar says *404 · Page not found*; Exit is hidden on `/`; and no console errors other than Chrome's note about the 404 document itself.

**Also checked during development** (with throwaway Playwright scripts that are not included in the repo):
- **Intro:** the digits appear one by one, the tear opens and the hands grip it, the creature appears and the attack plays; on a phone held upright the 404 is stacked and fills the screen.
- **Ghost Escape:** a hazard drops hearts 3 → 2 with *"2 hearts left"*; her touch ends the run; the dead-end fix (she waits short of the fork, you turn back and run on); a play-testing bot cleared levels 1, 6 and 21 with all three hearts; levels 21, 51 and 80 generate and run.
- **Zombie Shooter:** 15 mechanics checks (flashlight, entering buildings, stairs and roofs, zombies through doors, out of pits, off roofs and up the stairs, all five spawn kinds); a shot zombie's health bar matches its health; bosses at waves 10, 20, 30 and 60.
- **Phones (360 px, touch events):** a tap on Sound turns sound on; the four arrows in Ghost Escape; the shooter's stick, FIRE, JUMP and LIGHT.

## Accessibility and safety

- **Always on screen:** a plain explanation (on phones, a compact *404 · Page not found*), Home, Back, Sound (and volume while sound is on), on one line at any width; after the intro, also **Exit**, which closes everything and leaves a plain *404 · Page not found* screen (Home or Back returns to the games).
- **Keyboard:** everything works with the keyboard, focus moves into each new screen, and game keys are ignored while a button has focus.
- **Screen readers:** a live region announces each scene.
- **One sudden moment, done safely:** the creature's lunge at the end of the intro.
  - **Warned before it starts**, on the gate, with a **Skip the jump scare** option that plays the intro without it.
  - No blood, and **no flashing strobe**.
  - Skippable at any time (<kbd>Esc</kbd>, Skip, Home), and never shown with reduced motion.
- **No sound until you press a Sound button**, and a visible Sound switch on every screen.

## Credits, licences, disclosure

| Item | Licence / source |
|---|---|
| three.js r170, GLTFLoader, BufferGeometryUtils | MIT |
| Hand models: WebXR Input Profiles *generic-hand* | MIT, © Amazon (`assets/models/creature/`) |
| Oswald, Inter fonts (Fontsource) | SIL OFL 1.1 |
| Game-panel art (`assets/images/*/…-card.jpg`) | AI-generated by the author with ChatGPT (OpenAI); no gore |

**AI tools:**
- **Claude Code (Anthropic):** the intro, both games, the UI, the gate, the audio, the tests and this README.
- **Antigravity:** early code.
- **ChatGPT (OpenAI), image generation by the author:** the two game-panel images, and reference pictures used for the look and feel. The reference pictures are not included in this repo or on the site.

**Reference clips:** while building the intro, we studied a few short clips collected by the author (hands pressing through fabric) for timing and motion. We did not make them. They are not included in this repo or on the site: the intro is entirely real-time 3D.

**Generated in code:** all geometry, the shaders, the characters other than the hand models, and every sound were made for this sprint.
