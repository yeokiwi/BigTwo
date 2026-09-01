// End-to-end smoke test: boots the built app, drives two real browsers through
// creating and joining a room, starts a game with bots, and plays a card.
//
// Requires the client to be built (`npm run build`) and Playwright available.
// Run with: npm run smoke

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { chromium } from 'playwright';

// Prefer a Chromium already on the machine (CI images often ship one) over
// whatever build this Playwright version would download.
const PRESET_CHROMIUM = [
  process.env.CHROMIUM_PATH,
  '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
].find((p) => p && fs.existsSync(p));

const PORT = process.env.SMOKE_PORT || 4321;
const BASE = `http://127.0.0.1:${PORT}`;
const failures = [];

const check = (label, condition) => {
  if (condition) console.log(`  ok   ${label}`);
  else {
    console.log(`  FAIL ${label}`);
    failures.push(label);
  }
};

async function waitForServer(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`server did not start at ${url}`);
}

const server = spawn(process.execPath, ['server/index.js'], {
  env: { ...process.env, PORT: String(PORT), NODE_ENV: 'production' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
server.stdout.on('data', (chunk) => process.stdout.write(`[server] ${chunk}`));

let browser;
try {
  await waitForServer(`${BASE}/healthz`);
  console.log('server up');

  browser = await chromium.launch(PRESET_CHROMIUM ? { executablePath: PRESET_CHROMIUM } : {});
  const host = await (await browser.newContext({ viewport: { width: 420, height: 900 } })).newPage();
  const guest = await (await browser.newContext({ viewport: { width: 420, height: 900 } })).newPage();
  for (const page of [host, guest]) {
    page.on('pageerror', (err) => {
      console.log(`  FAIL page error: ${err.message}`);
      failures.push(`page error: ${err.message}`);
    });
  }

  // --- host creates a room -------------------------------------------------
  await host.goto(BASE);
  await host.waitForSelector('.game-option');
  await host.getByPlaceholder('e.g. Alex').fill('Alice');
  await host.getByRole('button', { name: /Big Two/ }).first().click();
  await host.getByRole('button', { name: /^Create a Big Two game$/ }).click();
  await host.waitForSelector('.room-code');
  const code = (await host.textContent('.room-code')).trim();
  check(`host created room (${code})`, /^[A-Z0-9]{4}$/.test(code));
  check('host lands on the room url', host.url().includes(`#/r/${code}`));

  // --- guest joins via the shared link -------------------------------------
  await guest.goto(`${BASE}/#/r/${code}`);
  await guest.getByPlaceholder('e.g. Alex').fill('Bob');
  await guest.getByRole('button', { name: 'Join' }).click();
  await guest.waitForSelector('.room-code');
  await host.waitForSelector('text=Bob');
  check('guest joined and both see two players', (await host.locator('.seat-row').count()) === 4);
  check('guest is not the host', (await guest.locator('.host-controls').count()) === 0);

  // --- the host picks how many rounds the match runs -----------------------
  const roundsSelect = host.locator('.host-controls select').first();
  check('the length defaults to ten rounds', (await roundsSelect.inputValue()) === '10');
  check('Big Two has no seat picker', (await host.locator('.host-controls select').count()) === 2);
  await roundsSelect.selectOption('5');
  await guest.waitForFunction(() => /5 rounds/.test(document.body.textContent), null, { timeout: 5000 });
  check('the guest sees the length the host chose', /5 rounds/.test(await guest.textContent('body')));

  // --- host starts the game, empty seats become bots -----------------------
  await host.getByRole('button', { name: /Start with 2 bots/ }).click();
  await host.waitForSelector('.hand .card', { timeout: 10000 });
  await guest.waitForSelector('.hand .card', { timeout: 10000 });
  check('host was dealt 13 cards', (await host.locator('.hand .card').count()) === 13);
  check('guest was dealt 13 cards', (await guest.locator('.hand .card').count()) === 13);
  check('two bots took the empty seats', (await host.locator('.seat-panel .tag.bot').count()) === 2);
  check('scoreboard shows round 1 of 5', /Round 1 of 5/.test(await host.textContent('.scoreboard')));

  // --- whoever holds the 3 of diamonds opens -------------------------------
  const findTurnPage = async () => {
    for (const page of [host, guest]) {
      if (await page.locator('.turn-flag').count()) return page;
    }
    return null;
  };

  const waitForHumanTurn = async (timeoutMs = 25000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const page = await findTurnPage();
      if (page) return page;
      await host.waitForTimeout(400);
    }
    return null;
  };

  // Take human turns until one of them is actually able to play cards: the
  // hint runs the shared bot, which sometimes correctly says "pass".
  let played = false;
  let sawTurn = false;
  for (let attempt = 0; attempt < 6 && !played; attempt++) {
    const turnPage = await waitForHumanTurn();
    if (!turnPage) break;
    sawTurn = true;

    const before = await turnPage.locator('.hand .card').count();
    await turnPage.getByRole('button', { name: 'Hint' }).click();
    const playButton = turnPage.getByRole('button', { name: /^Play/ });

    if (await playButton.isEnabled()) {
      await playButton.click();
      await turnPage.waitForFunction(
        (n) => document.querySelectorAll('.hand .card').length < n,
        before,
        { timeout: 10000 },
      );
      check('the played cards left the hand', (await turnPage.locator('.hand .card').count()) < before);
      const other = turnPage === host ? guest : host;
      await other.waitForSelector('.trick-cards .card', { timeout: 10000 });
      check('the other player sees the play on the table', (await other.locator('.trick-cards .card').count()) > 0);
      played = true;
    } else {
      await turnPage.getByRole('button', { name: 'Pass' }).click();
      await turnPage.waitForSelector('.turn-flag', { state: 'detached', timeout: 10000 });
    }
  }
  check('a human got the turn', sawTurn);
  check('a human played a legal combination', played);

  // --- nobody can see anyone else's cards ----------------------------------
  const guestHand = await guest.$$eval('.hand .card', (els) => els.map((e) => e.getAttribute('aria-label')));
  const hostVisible = await host.$$eval('.card:not(.back)', (els) => els.map((e) => e.getAttribute('aria-label')));
  const hostHand = await host.$$eval('.hand .card', (els) => els.map((e) => e.getAttribute('aria-label')));
  const leaked = guestHand.filter((c) => hostVisible.includes(c) && !hostHand.includes(c));
  const tableCards = await host.$$eval('.trick-cards .card', (els) => els.map((e) => e.getAttribute('aria-label')));
  check('no opponent cards leak into the host page', leaked.every((c) => tableCards.includes(c)));

  // --- a refresh keeps the same seat ---------------------------------------
  await guest.reload();
  await guest.waitForSelector('.hand .card', { timeout: 10000 });
  check('a refresh reclaims the same seat', (await guest.locator('.my-name').textContent()).includes('Bob'));
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}

if (failures.length) {
  console.error(`\n${failures.length} smoke check(s) failed:`);
  for (const f of failures) console.error(` - ${f}`);
  process.exit(1);
}
console.log('\nsmoke test passed');
process.exit(0);
