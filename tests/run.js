// Station 404 browser checks.
//   cd tests && npm install && npx playwright install chromium && npm test
// Starts its own server (tests/serve.js: 404.html with status 404 for unknown
// paths, like Vercel) and drives Chromium. Exit code 1 if any check fails.
const { chromium } = require('playwright');
const { server } = require('./serve.js');

const PORT = 8417;
// BASE_URL=https://your-site npm test  runs the same checks against a live deploy
const BASE = (process.env.BASE_URL || `http://127.0.0.1:${PORT}`).replace(/\/$/, '');
const ATTACK_T = 10.7;          // game/intro.js T.attack: the jump scare starts here
let failed = 0;
const ok = (cond, msg) => { if (!cond) failed++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); };

(async () => {
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  // software WebGL so it runs on machines without a GPU
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=user-gesture-required'] });
  const errors = [];
  async function page(opts = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 }, ...opts });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    // the 404 document itself is reported by Chrome as a failed resource: that one is expected
    p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('status of 404')) errors.push(m.text()); });
    await p.addInitScript(() => { window.__introProbe = { t: 0, max: 0 }; setInterval(() => { window.__introProbe.max = Math.max(window.__introProbe.max, window.__introProbe.t); }, 16); });
    return p;
  }
  const menuShown = (p) => p.waitForSelector('#menu:not([hidden])', { timeout: 60000 });
  const isState = (p, s) => p.evaluate((s) => document.body.classList.contains(s), s);

  // 1. missing pages: real 404 and the gate
  for (const path of ['/ghost', '/deep/lost/page', '/a/b/c']) {
    const p = await page();
    const r = await p.goto(BASE + path);
    await p.waitForSelector('#gate:not([hidden])');
    ok(r.status() === 404, `${path} returns HTTP ${r.status()} and shows the gate`);
    if (path === '/ghost') {
      ok((await p.textContent('#gate-path')) === '/ghost', 'the gate names the missing path');
      ok(await p.isVisible('#gate-home') && await p.isVisible('#gate-back') && await p.isVisible('#gate-sound'), 'gate shows Home, Back and Sound');
      // 2. nothing starts before the button
      await p.waitForTimeout(2500);
      ok(await p.$('#intro-stage canvas') === null && !(await isState(p, 'state-intro')), 'the intro does not start before a button is pressed');
      // 3. a stray tap never turns sound on
      await p.mouse.click(60, 700);
      await p.keyboard.press('Shift');
      ok((await p.textContent('#gate-sound .gate-sound-label')) === 'Sound off', 'sound stays off after a stray tap or key');
      // the Sound switch does turn it on, and off again
      await p.click('#gate-sound');
      ok((await p.getAttribute('#gate-sound', 'aria-pressed')) === 'true', 'the gate Sound switch turns sound on');
      await p.click('#gate-sound');
      ok((await p.getAttribute('#gate-sound', 'aria-pressed')) === 'false', '...and off again');
      // keyboard order on the gate
      const order = [];
      await p.focus('#gate-go');
      for (let i = 0; i < 5; i++) { order.push(await p.evaluate(() => document.activeElement.id)); await p.keyboard.press('Tab'); }
      ok(order.join() === 'gate-go,gate-noscare,gate-home,gate-back,gate-sound', 'focus order: ' + order.join(' → '));
      // 4. Enter starts the intro; 6a. Esc skips to the games
      await p.focus('#gate-go');
      await p.keyboard.press('Enter');
      await p.waitForSelector('#intro-stage canvas', { timeout: 60000 });
      ok(await isState(p, 'state-intro'), 'Enter on "Go to the new world" starts the intro');
      await p.waitForTimeout(1500);
      await p.keyboard.press('Escape');
      await menuShown(p);
      ok(true, 'Esc during the intro reaches the games');
    }
    await p.context().close();
  }

  // 5. Skip the jump scare: the intro plays, stops before the attack, and the games follow
  {
    const p = await page();
    await p.goto(BASE + '/no/scare');
    await p.click('#gate-noscare');
    await p.waitForSelector('#intro-stage canvas', { timeout: 60000 });
    await menuShown(p);
    const max = await p.evaluate(() => window.__introProbe.max);
    ok(max > 9.5 && max < ATTACK_T, `"Skip the jump scare" plays the intro to ${max.toFixed(2)} s (attack starts at ${ATTACK_T} s), then the games`);
    await p.context().close();
  }

  // a tap anywhere on the intro skips to the games
  {
    const p = await page({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await p.goto(BASE + '/tap/skip');
    await p.tap('#gate-go');
    await p.waitForSelector('#intro-stage canvas', { timeout: 60000 });
    await p.waitForTimeout(1200);
    await p.tap('#intro', { position: { x: 195, y: 300 } });
    await menuShown(p);
    ok(true, 'a tap anywhere on the intro skips to the games');
    await p.context().close();
  }

  // 6b. Home on the gate and Home during the intro
  {
    const p = await page();
    await p.goto(BASE + '/home/test');
    await p.click('#gate-home');
    await p.waitForURL(BASE + '/', { timeout: 15000 }); await p.waitForSelector('#gate:not([hidden])');
    ok(true, 'Home on the gate goes to the start page (/)');
    await p.goto(BASE + '/home/test2');
    await p.click('#gate-go');
    await p.waitForSelector('#intro-stage canvas', { timeout: 60000 });
    await p.click('#mini-home');
    await p.waitForURL(BASE + '/', { timeout: 15000 }); await p.waitForSelector('#gate:not([hidden])');
    ok(true, 'Home during the intro goes to the start page (/)');
    await p.context().close();
  }

  // Back in a fresh tab (no history) goes to the site root
  {
    const p = await page();
    await p.goto(BASE + '/fresh/tab');
    await Promise.all([p.waitForURL(BASE + '/', { timeout: 5000 }).catch(() => {}), p.click('#gate-back')]);
    ok(p.url() === BASE + '/', 'Back in a fresh tab goes to ' + p.url().replace(BASE, ''));
    await p.context().close();
  }

  // 7. reduced motion skips the gate and the intro
  {
    const p = await page({ reducedMotion: 'reduce' });
    await p.goto(BASE + '/reduced');
    await menuShown(p);
    ok(await p.isHidden('#gate') && await p.$('#intro-stage canvas') === null, 'reduced motion: straight to the games, no gate, no intro');
    await p.context().close();
  }

  // 8. the site root
  {
    const p = await page();
    const r = await p.goto(BASE + '/');
    await p.waitForSelector('#gate:not([hidden])');
    ok(r.status() === 200, `/ returns HTTP ${r.status()} and shows the gate`);
    await p.context().close();
  }

  // 10. phone width: no horizontal overflow, the gate fits, the games load
  {
    const p = await page({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
    await p.goto(BASE + '/phone');
    await p.waitForSelector('#gate:not([hidden])');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '360 px: gate has no horizontal overflow');
    const box = await p.locator('#gate-go').boundingBox();
    ok(box && box.x >= 0 && box.x + box.width <= 360, '360 px: "Go to the new world" fits');
    await p.tap('#gate-noscare');
    await menuShown(p);
    await p.waitForTimeout(800);
    await p.tap('#play-ghost');
    await p.waitForSelector('#brief:not([hidden])');
    await p.waitForTimeout(600);
    await p.tap('#brief-start');
    await p.waitForSelector('#game-root canvas', { timeout: 60000 });
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '360 px: Ghost Escape loads with no horizontal overflow');
    await p.context().close();
  }

  // Home really leaves the missing URL; Esc closes a briefing; the briefing never overlaps; Exit hidden on /
  {
    const p = await page();
    await p.goto(BASE + '/leave/me');
    const [resp] = await Promise.all([p.waitForNavigation(), p.click('#gate-home')]);
    await p.waitForSelector('#gate:not([hidden])');
    ok(new URL(p.url()).pathname === '/' && resp.status() === 200, `Home on a missing page goes to ${new URL(p.url()).pathname} (HTTP ${resp.status()}), the start page`);
    await p.goto(BASE + '/#games'); await p.reload();
    await menuShown(p);
    ok(await p.isVisible('#exit-btn'), 'Exit is on screen on the site root too');
    // Home from inside a game also goes to the start page
    await p.waitForTimeout(800);
    await p.click('#play-ghost'); await p.waitForSelector('#brief:not([hidden])'); await p.waitForTimeout(600);
    await p.click('#brief-start'); await p.waitForSelector('#game-root canvas', { timeout: 60000 });
    await p.click('#home-btn');
    await p.waitForSelector('#gate:not([hidden])', { timeout: 15000 });
    ok(new URL(p.url()).pathname === '/' && new URL(p.url()).hash === '', 'Home from a game goes to the start page (/)');
    await p.goto(BASE + '/#games'); await p.reload();
    await menuShown(p);
    await p.waitForTimeout(800);
    await p.click('#play-zombie');
    await p.waitForSelector('#brief:not([hidden])');
    await p.waitForTimeout(700);
    await p.keyboard.press('Escape');
    await p.waitForSelector('#brief', { state: 'hidden', timeout: 5000 }).catch(() => {});
    ok(await p.isHidden('#brief') && await p.isVisible('#menu'), 'Esc closes a briefing');
    await p.context().close();
  }
  for (const [w, h, touch] of [[1280, 720, false], [390, 844, true], [360, 740, true]]) {
    const p = await page({ viewport: { width: w, height: h }, isMobile: touch, hasTouch: touch });
    await p.goto(BASE + '/brief/check#games');
    await menuShown(p);
    await p.waitForTimeout(800);
    await p.click('#play-zombie');
    await p.waitForSelector('#brief:not([hidden])');
    await p.waitForTimeout(800);
    const r = await p.evaluate(() => {
      const a = document.querySelector('.brief-actions').getBoundingClientRect();
      const hit = [...document.querySelectorAll('#brief-rules li, #brief-controls li, .brief-cols h3')].filter((e) => { const q = e.getBoundingClientRect(); return q.bottom > a.top + 1 && q.top < a.bottom - 1 && q.right > a.left && q.left < a.right; });
      return { overlap: hit.length, startInView: a.top >= 0 && a.bottom <= innerHeight };
    });
    ok(r.overlap === 0 && r.startInView, `${w} px: briefing buttons are in view and overlap no rules or controls`);
    if (touch) ok(await p.isVisible('.brand-lost') && /404/.test(await p.textContent('.brand-lost')), `${w} px: the top bar says "404 · Page not found"`);
    await p.context().close();
  }

  // 9. no console errors anywhere above
  ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));

  await browser.close();
  server.close();
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
