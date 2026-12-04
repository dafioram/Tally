// End-to-end + unit tests for Tally.
//   npm test                 -> headless
//   npm run test:headed      -> visible browser window (needs a display, or run under xvfb-run)
// Screenshots are written to tests/screenshots/.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';
import * as G from '../js/game.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'tests', 'screenshots');
const HEADED = process.argv.includes('--headed');
const SLOWMO = HEADED ? 60 : 0;
fs.mkdirSync(SHOTS, { recursive: true });

/* ---------------- tiny test harness ---------------- */
let passed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) { passed++; } else { failures.push(msg); console.log(`   ✗ ${msg}`); }
}
function eq(a, b, msg) { ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`); }
async function step(name, fn) {
  console.log(`• ${name}`);
  try { await fn(); } catch (e) { failures.push(`${name}: ${e.message}`); console.log(`   ✗ threw: ${e.message.split('\n')[0]}`); }
}

/* ---------------- static server ---------------- */
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

/* ---------------- unit tests (pure logic) ---------------- */
await step('unit: totals, ranking, dealer, text', async () => {
  const g = G.createGame({ teams: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], dealer: true });
  const [a, b, c] = g.teams;
  G.setScore(g.rounds[0], a.id, 10); G.setScore(g.rounds[0], b.id, 10); G.setScore(g.rounds[0], c.id, -3);
  g.rounds.push(G.newRound());
  G.setScore(g.rounds[1], a.id, 5); // partial round
  const { totals, cum, status } = G.compute(g);
  eq([totals[a.id], totals[b.id], totals[c.id]], [15, 10, -3], 'totals include partial round');
  eq(cum[0][a.id], 10, 'running total round 1');
  eq(status, ['complete', 'partial'], 'round status');
  eq(G.standings(g).map((r) => [r.team.name, r.rank]), [['A', 1], ['B', 2], ['C', 3]], 'high-wins ranks');
  g.winMode = 'low';
  eq(G.standings(g)[0].team.name, 'C', 'low-wins leader');
  G.setScore(g.rounds[1], b.id, 5); g.winMode = 'high';
  eq(G.standings(g).map((r) => r.rank), [1, 1, 3], 'ties share rank');
  eq(G.dealerFor(g, 0), a.id, 'dealer round 1');
  eq(G.dealerFor(g, 1), b.id, 'dealer round 2');
  eq(G.dealerFor(g, 3), a.id, 'dealer wraps');
  eq(G.ordinal(1) + G.ordinal(2) + G.ordinal(3) + G.ordinal(11) + G.ordinal(22), '1st2nd3rd11th22nd', 'ordinals');
  eq(G.fmt(-1234), '−1,234', 'number format');
  ok(G.resultsText(g).includes('Tie: A & B'), 'results text shows tie');
  g.rounds.push(G.newRound(), G.newRound());
  G.trimTrailingEmpty(g);
  eq(g.rounds.length, 2, 'trailing empty rounds trimmed');
  G.setScore(g.rounds[0], a.id, -0);
  ok(Object.is(g.rounds[0].scores[a.id], 0), 'negative zero normalised');
});

/* ---------------- browser tests ---------------- */
const browser = await chromium.launch({ headless: !HEADED, slowMo: SLOWMO });
const consoleErrors = [];

async function newPage(ctxOpts = {}) {
  const context = await browser.newContext({ ...devices['Pixel 7'], ...ctxOpts });
  // Capture copied text instead of granting clipboard permissions (granting any
  // permission makes Chromium deny all others, including the screen wake lock).
  await context.addInitScript(() => {
    try {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied = t; } } });
    } catch { /* ignore */ }
  });
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  return { context, page };
}

const S = (page) => page.evaluate(() => window.__tally.state);
const key = (page, label) => page.locator(`#keypad .key:text-is("${label}")`).click();
const digits = async (page, str) => { for (const ch of str) await page.locator(`#keypad [data-act="kp-digit"][data-d="${ch}"]`).click(); };
const totals = (page) => page.$$eval('#scoreGrid .r-tot .tval', (els) => els.map((e) => e.textContent));
const headers = (page) => page.$$eval('#scoreGrid .r-hdr .team', (els) => els.map((e) => e.textContent.trim()));
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${HEADED ? 'headed' : 'headless'}-${name}.png`) });
const dialogBtn = (page, text) => page.locator('dialog[open] .btn', { hasText: text }).last().click();
const menuItem = async (page, text) => { await page.click('#menuBtn'); await page.locator('dialog[open] .menu-list button', { hasText: text }).click(); };

const { context, page } = await newPage();

await step('setup screen loads with defaults', async () => {
  await page.goto(BASE);
  await page.waitForSelector('#startBtn');
  eq(await page.locator('#su-count').textContent(), '2', 'default 2 teams');
  ok(await page.locator('#screen-setup').isVisible(), 'setup visible');
  await shot(page, '01-setup');
});

await step('create 3 teams and start', async () => {
  await page.click('[data-act="su-count"][data-d="1"]');
  eq(await page.locator('#su-count').textContent(), '3', 'count now 3');
  await page.fill('#su-name', 'Friday Hearts');
  const inputs = page.locator('[data-su="team"]');
  await inputs.nth(0).fill('Alice');
  await inputs.nth(1).fill('Bob');
  await inputs.nth(2).fill('Cara');
  // setup draft is crash-safe too
  await page.reload();
  eq(await page.locator('[data-su="team"]').nth(2).inputValue(), 'Cara', 'setup draft survives reload');
  await page.click('#startBtn');
  await page.waitForSelector('#scoreGrid');
  eq(await headers(page), ['Alice', 'Bob', 'Cara'], 'team headers');
  ok(await page.locator('#keypad').isVisible(), 'keypad open on first cell');
  eq(await page.locator('#kpTeam').textContent(), 'Alice', 'first cell selected');
  eq(await page.locator('#gameTitle').textContent(), 'Friday Hearts', 'game name in title');
});

await step('enter scores as you go (digits, quick buttons, subtract)', async () => {
  await digits(page, '12');
  eq(await page.locator('#kpVal').textContent(), '12', 'typed 12');
  await page.click('#kpNext');
  eq(await page.locator('#kpTeam').textContent(), 'Bob', 'next moves to Bob');
  await key(page, '+5'); await key(page, '+5');
  eq(await page.locator('#kpVal').textContent(), '10', 'quick +5 twice = 10');
  await page.click('#kpNext');
  await page.click('[data-act="kp-minus"]');
  ok(await page.locator('#keypad .key.q', { hasText: '−5' }).isVisible(), 'subtract mode relabels buttons');
  await key(page, '−5');
  eq(await page.locator('#kpVal').textContent(), '−5', 'subtract 5 from blank');
  eq(await totals(page), ['12', '10', '−5'], 'totals after round 1');
  ok((await page.locator('#kpNext').textContent()).includes('Next round'), 'last cell says Next round');
  await page.click('#kpNext');
  eq((await S(page)).game.rounds.length, 2, 'round 2 created');
  eq(await page.locator('.kp-sub').textContent(), 'Round 2 · Total 12', 'on round 2 Alice');
  await digits(page, '8');
  eq(await totals(page), ['20', '10', '−5'], 'partial round counted in totals');
  ok(await page.locator('#scoreGrid tbody tr:nth-child(2) .rnum.partial').count() === 1, 'round 2 marked partial');
  ok(await page.locator('#scoreGrid tbody tr:nth-child(1) .rnum.complete').count() === 1, 'round 1 marked complete');
  eq(await page.locator('#scoreGrid .total.lead .tval').textContent(), '20', 'leader highlighted');
  eq(await page.locator('#scoreGrid tbody tr:nth-child(2) td:nth-of-type(1) .cum').textContent(), '20', 'running total shown in cell');
  await shot(page, '02-game-entry');
});

await step('backspace, clear, ± and editing a past cell', async () => {
  await page.click('#kpNext'); // Bob r2
  await page.click('[data-act="kp-neg"]');
  eq(await page.locator('#kpVal').textContent(), '−', 'pending negative');
  await digits(page, '34');
  eq(await page.locator('#kpVal').textContent(), '−34', 'typed -34');
  await page.click('[data-act="kp-back"]');
  eq(await page.locator('#kpVal').textContent(), '−3', 'backspace -> -3');
  await page.click('[data-act="kp-clear"]');
  eq(await page.locator('#kpVal').textContent(), '—', 'cleared to blank');
  await digits(page, '0');
  eq((await S(page)).game.rounds[1].scores[(await S(page)).game.teams[1].id], 0, 'zero is stored as a real score');
  // tap past cell: Bob round 1 (value 10) then type -> replaces
  await page.locator('#scoreGrid tbody tr:nth-child(1) td:nth-of-type(2) button').click();
  eq(await page.locator('.kp-sub').textContent(), 'Round 1 · Total 10', 'selected Bob round 1');
  await digits(page, '7');
  eq(await page.locator('#kpVal').textContent(), '7', 'typing replaces an existing value');
  eq(await totals(page), ['20', '7', '−5'], 'totals updated after edit');
});

await step('crash safety: reload keeps everything, including selection', async () => {
  const before = await S(page);
  await page.reload();
  await page.waitForSelector('#scoreGrid');
  const after = await S(page);
  eq(after.game.rounds, before.game.rounds, 'scores identical after reload');
  eq(after.ui.sel, before.ui.sel, 'selected cell restored');
  eq(await totals(page), ['20', '7', '−5'], 'totals after reload');
});

await step('crash safety: corrupt main copy falls back to backup', async () => {
  // Simulate a crash: corrupt the main copy, then freeze storage so the dying
  // tab can't write anything more (a killed tab gets no clean shutdown).
  await page.evaluate(() => {
    localStorage.setItem('tally:state', '{"broken');
    Storage.prototype.setItem = () => {};
  });
  await page.reload();
  await page.waitForSelector('#scoreGrid');
  eq(await headers(page), ['Alice', 'Bob', 'Cara'], 'teams recovered');
  const t = await totals(page);
  ok(t[0] === '20' && t[2] === '−5', `scores recovered from backup (${t})`);
  await page.waitForSelector('.toast.show');
  ok((await page.locator('#toast').textContent()).includes('backup'), 'recovery toast shown');
  ok(await page.evaluate(() => { try { JSON.parse(localStorage.getItem('tally:state')); return true; } catch { return false; } }), 'main copy repaired');
  // restore Bob r1 = 7 in case backup was one step behind
  await page.locator('#scoreGrid tbody tr:nth-child(1) td:nth-of-type(2) button').click();
  await digits(page, '7');
});

await step('reorder teams (arrows and drag)', async () => {
  await menuItem(page, 'Teams & order');
  await page.locator('dialog[open] li').first().locator('[data-a="down"]').click();
  eq(await headers(page), ['Bob', 'Alice', 'Cara'], 'arrow moved Alice later');
  await shot(page, '03-teams-sheet');
  const handle = page.locator('dialog[open] li').nth(2).locator('.handle');
  const target = page.locator('dialog[open] li').nth(0);
  const hb = await handle.boundingBox();
  const tb = await target.boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2, tb.y + 4, { steps: 8 });
  await page.mouse.up();
  eq(await headers(page), ['Cara', 'Bob', 'Alice'], 'drag moved Cara to the front');
  await page.locator('dialog[open] [data-a="name"]').first().fill('Cara C');
  await dialogBtn(page, 'Done');
  eq(await headers(page), ['Cara C', 'Bob', 'Alice'], 'rename applied');
  eq(await totals(page), ['−5', '7', '20'], 'scores follow their team after reorder');
});

await step('add a late team, then delete it', async () => {
  await menuItem(page, 'Teams & order');
  await page.click('#addTeam');
  await dialogBtn(page, 'Done');
  eq((await headers(page)).length, 4, 'fourth team added');
  eq((await totals(page))[3], '0', 'late team starts at 0');
  await page.locator('#scoreGrid .team button').nth(3).click(); // header tap opens team editor
  await page.locator('dialog[open] li').nth(3).locator('[data-a="del"]').click();
  await dialogBtn(page, 'Delete team');
  await dialogBtn(page, 'Done');
  eq((await headers(page)).length, 3, 'team deleted');
});

await step('round menu: insert and delete a round', async () => {
  await page.locator('#scoreGrid .rnum button').nth(1).click();
  await page.locator('dialog[open] .menu-list button', { hasText: 'Insert' }).click();
  eq((await S(page)).game.rounds.length, 3, 'round inserted');
  await page.locator('#scoreGrid .rnum button').nth(1).click();
  await page.locator('dialog[open] .menu-list button', { hasText: 'Delete' }).click();
  eq((await S(page)).game.rounds.length, 2, 'empty round deleted without confirm');
  eq(await totals(page), ['−5', '7', '20'], 'totals unchanged');
});

await step('target score banner', async () => {
  await page.click('[data-act="game-settings"]');
  await page.fill('dialog[open] [data-gs="target"]', '15');
  await page.click('dialog[open] [data-gs="dealer"]');
  await dialogBtn(page, 'Done');
  ok(await page.locator('#targetBanner').isVisible(), 'banner shows when Alice passes 15');
  ok((await page.locator('#targetBanner').textContent()).includes('Alice'), 'banner names the team');
  ok(await page.locator('#scoreGrid .dealer').count() === 2, 'dealer marker on each round');
  await shot(page, '04-target-banner');
  await page.click('[data-act="target-dismiss"]');
  ok(!(await page.locator('#targetBanner').count()), 'banner dismissed');
});

await step('reset scores keeps teams and rounds', async () => {
  const roundsBefore = (await S(page)).game.rounds.length;
  await menuItem(page, 'Reset scores');
  await dialogBtn(page, 'Reset scores');
  const s = await S(page);
  eq(s.game.rounds.length, roundsBefore, 'rows kept');
  eq(s.game.teams.map((t) => t.name), ['Cara C', 'Bob', 'Alice'], 'teams kept');
  eq(await totals(page), ['0', '0', '0'], 'totals zeroed');
  ok(s.game.rounds.every((r) => Object.keys(r.scores).length === 0), 'all scores blank');
});

await step('play a few rounds with the keyboard (desktop users)', async () => {
  await page.locator('#scoreGrid tbody tr:nth-child(1) td:nth-of-type(1) button').click();
  await page.keyboard.type('10');
  await page.keyboard.press('Enter');
  await page.keyboard.type('25');
  await page.keyboard.press('Enter');
  await page.keyboard.type('5');
  await page.keyboard.press('Enter'); // -> round 2 Cara
  await page.keyboard.type('20');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // Bob blank
  await page.keyboard.type('-7');
  eq(await totals(page), ['30', '25', '−2'], 'keyboard entry totals');
});

await step('finish game with a name -> results + history', async () => {
  await page.click('#finishBtn');
  ok((await page.locator('dialog[open]').textContent()).includes('isn’t complete'), 'warns about incomplete round');
  await page.fill('#finishName', 'Test Night');
  await dialogBtn(page, 'Finish game');
  await page.waitForSelector('#winnerName');
  eq(await page.locator('#winnerName').textContent(), 'Cara C wins!', 'winner shown');
  eq(await page.$$eval('#standings .nm', (e) => e.map((x) => x.textContent)), ['Cara C', 'Bob', 'Alice'], 'standings order');
  const s = await S(page);
  eq(s.history.length, 1, 'saved to history');
  eq(s.history[0].name, 'Test Night', 'history name');
  await shot(page, '05-results');
  await page.click('[data-act="copy-results"]');
  const clip = await page.evaluate(() => window.__copied || '');
  ok(clip.includes('Test Night') && clip.includes('Winner: Cara C'), 'copied results text');
  await page.reload();
  ok(await page.locator('#winnerName').isVisible(), 'results survive reload');
});

await step('reopen a game finished by mistake', async () => {
  await page.click('#reopenBtn');
  await page.waitForSelector('#scoreGrid');
  eq((await S(page)).history.length, 0, 'removed from history while reopened');
  eq(await page.locator('#kpTeam').textContent(), 'Bob', 'cursor on first blank cell');
  await digits(page, '1');
  await page.click('#finishBtn');
  await dialogBtn(page, 'Finish game');
  eq((await S(page)).history.length, 1, 'back in history');
});

await step('rematch, then new game prompts finish/discard', async () => {
  await page.click('#rematchBtn');
  await page.waitForSelector('#scoreGrid');
  eq(await headers(page), ['Cara C', 'Bob', 'Alice'], 'same teams and order');
  eq(await totals(page), ['0', '0', '0'], 'scores start at 0');
  await digits(page, '9');
  await menuItem(page, 'New game');
  ok(await page.locator('dialog[open]', { hasText: 'Game in progress' }).isVisible(), 'asked what to do with game in progress');
  await dialogBtn(page, 'Finish & save');
  await page.waitForSelector('#startBtn');
  eq((await S(page)).history.length, 2, 'rematch saved to history');
  eq(await page.locator('[data-su="team"]').nth(0).inputValue(), 'Cara C', 'setup prefilled with last teams');
});

await step('history list and detail', async () => {
  await page.click('[data-act="go-history"]');
  eq(await page.locator('#histList > li').count(), 2, 'two games listed');
  await shot(page, '06-history');
  ok((await page.locator('#histList').textContent()).includes('Test Night'), 'named game listed');
  await page.locator('#histList .hist-item', { hasText: 'Test Night' }).click();
  ok(await page.locator('#winnerName').isVisible(), 'detail view');
  await page.locator('details.card summary').click();
  ok(await page.locator('.grid-static .grid').isVisible(), 'full grid in detail');
  await page.click('[data-act="hist-delete"]');
  await dialogBtn(page, 'Delete');
  eq(await page.locator('#histList > li').count(), 1, 'deleted from history');
  await page.click('[data-act="go-back"]');
  ok(await page.locator('#startBtn').isVisible(), 'back returns to setup');
});

await step('settings: dark mode, text size, wake lock', async () => {
  await page.click('[data-act="settings"]');
  await page.locator('dialog[open] [data-set="theme"][data-v="dark"]').click();
  eq(await page.evaluate(() => document.documentElement.dataset.appTheme), 'dark', 'dark theme applied');
  await page.locator('dialog[open] [data-set="size"][data-v="l"]').click();
  eq(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), '18px', 'large text');
  await dialogBtn(page, 'Done');
  await page.reload();
  eq(await page.evaluate(() => document.documentElement.dataset.appTheme), 'dark', 'theme persisted');
  // 8-team dark game for a stress screenshot
  for (let i = 0; i < 5; i++) await page.click('[data-act="su-count"][data-d="1"]');
  await page.click('[data-act="su-clear"]');
  await page.click('[data-act="su-win"][data-v="low"]');
  await page.click('#startBtn');
  await page.waitForSelector('#scoreGrid');
  const hasWake = await page.evaluate(() => 'wakeLock' in navigator);
  if (hasWake) {
    await page.waitForTimeout(300);
    const active = await page.evaluate(() => window.__tally.wakeLockActive);
    if (HEADED) {
      // Headless Chromium has no screen, so it always refuses wake locks; only assert with a real window.
      ok(active, `screen wake lock held during a game [${await page.evaluate(() => [window.__tally.wakeLockError, document.visibilityState, document.hasFocus()])}]`);
      await page.click('#menuBtn');
      await page.locator('dialog[open] .menu-list button[data-value="settings"]').click();
      await page.locator('#setWake').uncheck();
      await page.waitForTimeout(200);
      ok(!(await page.evaluate(() => window.__tally.wakeLockActive)), 'wake lock released when setting turned off');
      await page.locator('#setWake').check();
      await dialogBtn(page, 'Done');
      await page.waitForTimeout(200);
      ok(await page.evaluate(() => window.__tally.wakeLockActive), 'wake lock re-acquired when turned back on');
    } else {
      console.log(`   (headless: wake lock requested; browser granted: ${active})`);
    }
  }
  for (let r = 0; r < 6; r++) for (let t = 0; t < 8; t++) { await digits(page, String((r * 3 + t * 7) % 10)); await page.click('#kpNext'); }
  await shot(page, '07-dark-8-teams');
  const lead = await page.locator('#scoreGrid .total.lead .tval').first().textContent();
  const all = (await totals(page)).map((x) => Number(x.replace('−', '-')));
  eq(Number(lead), Math.min(...all), 'low-score mode highlights the lowest total');
  // sticky header/column: scroll grid and confirm header still at top
  await page.evaluate(() => { const w = document.getElementById('gridWrap'); w.scrollTop = 9999; w.scrollLeft = 9999; });
  const hdrTop = await page.locator('#scoreGrid .r-hdr th').nth(3).boundingBox();
  const wrapTop = await page.locator('#gridWrap').boundingBox();
  ok(Math.abs(hdrTop.y - wrapTop.y) <= 3, 'team header stays pinned while scrolling');
  const rnum = await page.locator('#scoreGrid .rnum').first().boundingBox();
  ok(Math.abs(rnum.x - wrapTop.x) < 2, 'round column stays pinned while scrolling sideways');
  await shot(page, '08-dark-scrolled');
});

await step('works offline once installed (service worker)', async () => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // let the SW control the page
  await page.evaluate(() => navigator.serviceWorker.ready);
  ok(await page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker controls page');
  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector('#scoreGrid');
  eq((await headers(page)).length, 8, 'app and game load offline');
  await context.setOffline(false);
});

await step('manifest is valid', async () => {
  const res = await page.request.get(BASE + 'manifest.webmanifest');
  const m = await res.json();
  ok(m.icons.some((i) => i.purpose === 'maskable'), 'has maskable icon');
  ok(m.id === '/Tally/', 'origin-scoped manifest id');
  ok(m.start_url === './' && m.display === 'standalone', 'relative start_url, standalone');
  for (const i of m.icons) ok((await page.request.get(BASE + i.src)).ok(), `icon ${i.src} served`);
});

await context.close();

await step('light-mode screenshots (phone + desktop)', async () => {
  const { context: c2, page: p2 } = await newPage({ colorScheme: 'light' });
  await p2.goto(BASE);
  await p2.click('[data-act="su-count"][data-d="1"]');
  await p2.click('#startBtn');
  for (const v of ['15', '20', '5', '30', '10']) { await digits(p2, v); await p2.click('#kpNext'); }
  await shot(p2, '09-light-phone');
  await c2.close();
  const { context: c3, page: p3 } = await newPage({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1, userAgent: undefined });
  await p3.goto(BASE);
  await p3.click('#startBtn');
  await p3.keyboard.type('42');
  await shot(p3, '10-desktop');
  await c3.close();
});

await browser.close();
server.close();

ok(consoleErrors.length === 0, `no console errors (${consoleErrors.join(' | ')})`);
console.log(`\n${HEADED ? 'HEADED' : 'HEADLESS'}: ${passed} checks passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log(' - ' + f)); process.exit(1); }
