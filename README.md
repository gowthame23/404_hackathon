# Station 404: The Other Side of the Page

A 404 page for the [haX.baby 404 Hackathon](https://hax.baby/hack404), Haunted world.

- **Live site:** <https://station-404-murex.vercel.app>
- **A broken link:** <https://station-404-murex.vercel.app/this-page-does-not-exist> (real HTTP 404)
- **Story:** [STORY.md](STORY.md)

## Project story

Every page on the web is printed on a thin sheet. When a page goes missing, its sheet is still hanging there, blank except for 404, and something is behind it. **Station 404** is the stop where lost pages end up.

1. **A plain 404 first.** *"This page doesn't exist (/your/path). The link may be old, or the address may have a typo."* Home, Back, Exit and a Sound switch (off) are always on screen.
2. **A light on the sheet.** Your mouse or finger is a flashlight. Under it, the page is covered in writing:
   - a story in chalk, split into numbered pieces to hunt for (*1/7 … 7/7*);
   - warnings about the games in red ink;
   - notes about lost pages in pencil, including the address you typed.
3. **A short 3D intro.** The 404 becomes cloth, hands tear it open, and a creature leans through. It is announced first, has a **Skip the jump scare** option, and a tap, Esc or Skip leaves at any time.
4. **Two games behind the sheet**, shown live on the menu cards:
   - **Ghost Escape:** run from her down a haunted road with forks and dead ends. Her touch ends the run, and tripping costs a heart.
   - **Zombie Shooter:** a dark street lit only by your flashlight, with buildings and rooftops you can enter, and endless waves.

## Stack

- Static HTML, CSS and JavaScript modules. No framework and no build step.
- [three.js](https://threejs.org) r170 for the 3D intro and the games.
- Every sound is synthesised with the Web Audio API (no audio files).
- Hosted on Vercel.

| File | What it does |
|---|---|
| `404.html`, `index.html` | The page. Vercel serves `404.html` for every unknown path; `index.html` is `/`. |
| `app.js` | The flow (gate, intro, menu, briefings, games, Home, Back, Exit, sound) and the writing on the sheet. |
| `game/intro.js` | The 3D intro: cloth shader, tear, hands, creature. |
| `game/ghost-escape.js` | Ghost Escape. |
| `game/zombie-shooter.js` | Zombie Shooter. |
| `game/audio.js` | All sound. |
| `style.css` | All styles. |
| `tests/` | A local server with real 404s, and the browser tests. |

## Run locally

Needs Node 18+ and nothing to install:

```bash
node tests/serve.js
# open http://127.0.0.1:8405/any/missing/page   → the 404 page, with status 404
# open http://127.0.0.1:8405/                   → the home route, with status 200
```

## 404 routing setup

`vercel.json` is only:

```json
{ "cleanUrls": true }
```

There are no rewrites and no catch-all. Vercel serves `404.html` with status **404** for any path that is not a real file, shallow or nested. Asset paths are absolute (`/app.js`, `/style.css`), so they load on nested URLs too.

```bash
curl -I https://station-404-murex.vercel.app/ghost            # HTTP/1.1 404 Not Found
curl -I https://station-404-murex.vercel.app/deep/lost/page   # HTTP/1.1 404 Not Found
curl -I https://station-404-murex.vercel.app/                 # HTTP/1.1 200 OK
```

## Tests

```bash
cd tests && npm install && npx playwright install chromium
npm test                                                  # 32 browser checks, local server
BASE_URL=https://station-404-murex.vercel.app npm test    # the same checks on the live site
```

**They check:**
- **Routing:** real 404s on shallow and nested paths, and 200 on `/`.
- **The gate:** it names the path; nothing plays before a button; a stray tap never starts sound.
- **Keyboard:** the focus order, Enter, and Esc.
- **Skip the jump scare:** it stops before the attack.
- **Leaving:** a tap skips the intro; Home goes to `/` from the gate, the intro and a game; Back works in a fresh tab; Exit is on screen.
- **Reduced motion.**
- **Phones:** 360 and 390 px layouts; briefings with no overlap.
- **Errors:** no console errors.

## Accessibility and safety

- Silent until you press Sound, and a visible Sound switch on every screen.
- The jump scare is announced first and can be skipped before or during it. No blood, no strobe.
- `prefers-reduced-motion` skips the intro. The keyboard works everywhere, and focus is visible.
- Works at 360 px, with touch controls in both games.
- Lighthouse (mobile, on `/`): Accessibility 100, Best Practices 100, Performance 98.
- No trackers, no analytics, and no third-party requests.

## AI disclosure

- **Claude Code (Anthropic):** wrote most of the code under my direction (the intro, both games, the gate and the writing on the sheet, the UI, the sound, the tests) and this README.
- **Antigravity:** helped with early code.
- **ChatGPT (OpenAI):** made the two game images (shown on the briefing screens, and on the menu cards when 3D or motion is off) and some look-and-feel reference pictures, which are not in this repo.

## Asset credits

| Asset | Licence |
|---|---|
| three.js r170, GLTFLoader, BufferGeometryUtils | MIT (`vendor/three.LICENSE.txt`) |
| Hand models: WebXR Input Profiles *generic-hand* | MIT, © Amazon (`assets/models/creature/`) |
| Oswald and Inter fonts (Fontsource) | SIL OFL 1.1 (`assets/fonts/`) |
| Two game images | Made with ChatGPT for this project |

**Mood references, studied but not included:** a few clips of hands pressing through fabric, a painting by A.D. Lovett of hands reaching from the dark, and a film still of chalk writing on a floor. Nothing from them is used on the site or in the repo.
