// End-to-end smoke test for the poker table: two browsers create and join a
// heads-up-plus-bots tournament, act on real hands, and play through to a
// showdown summary.
//
// Requires `npm run build` and Playwright. Run with: npm run smoke:poker

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { chromium } from 'playwright';

const PRESET_CHROMIUM = [
  process.env.CHROMIUM_PATH,
  '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
].find((p) => p && fs.existsSync(p));

const PORT = process.env.SMOKE_PORT || 4322;
const BASE = `http://127.0.0.1:${PORT}`;
const SHOT_DIR = process.env.SHOT_DIR || null;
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
  const context = { viewport: { width: 420, height: 940 } };
  const host = await (await browser.newContext(context)).newPage();
  const guest = await (await browser.newContext(context)).newPage();
  for (const page of [host, guest]) {
    page.on('pageerror', (err) => {
      console.log(`  FAIL page error: ${err.message}`);
      failures.push(`page error: ${err.message}`);
    });
  }

  // --- pick poker on the home screen ---------------------------------------
  await host.goto(BASE);
  await host.waitForSelector('.game-option');
  check('the home screen offers both games', (await host.locator('.game-option').count()) === 2);

  await host.getByPlaceholder('e.g. Alex').fill('Alice');
  await host.getByRole('button', { name: /Texas Hold/ }).first().click();
  await host.getByRole('button', { name: /^Create a Texas Hold/ }).click();
  await host.waitForSelector('.room-code');
  const code = (await host.textContent('.room-code')).trim();
  check(`created a poker room (${code})`, /^[A-Z0-9]{4}$/.test(code));
  check('the lobby says which game it is', /Texas Hold/.test(await host.textContent('.lobby-header')));

  // --- poker-specific host settings ----------------------------------------
  const selects = host.locator('.host-controls select');
  check('the host gets seats, chips, blinds and difficulty', (await selects.count()) === 4);
  await selects.nth(0).selectOption('3');        // three seats
  await selects.nth(1).selectOption('1000');     // starting chips
  await selects.nth(2).selectOption('turbo');    // blinds go up fast
  await host.waitForFunction(() => document.querySelectorAll('.seat-row').length === 3);
  check('the table resizes to three seats', (await host.locator('.seat-row').count()) === 3);

  // --- guest joins ---------------------------------------------------------
  await guest.goto(`${BASE}/#/r/${code}`);
  await guest.getByPlaceholder('e.g. Alex').fill('Bob');
  await guest.getByRole('button', { name: 'Join' }).click();
  await guest.waitForSelector('.room-code');
  await host.waitForSelector('text=Bob');
  check('the guest joined the poker room', (await host.locator('.seat-row').count()) === 3);

  if (SHOT_DIR) await host.screenshot({ path: `${SHOT_DIR}/pk-lobby.png`, fullPage: true });

  // --- start: the last seat becomes a bot ----------------------------------
  await host.getByRole('button', { name: /Start with 1 bot/ }).click();
  await host.waitForSelector('.poker-me', { timeout: 10000 });
  await guest.waitForSelector('.poker-me', { timeout: 10000 });

  check('the host was dealt two hole cards', (await host.locator('.my-hole .card').count()) === 2);
  check('the guest was dealt two hole cards', (await guest.locator('.my-hole .card').count()) === 2);
  check('blinds are shown', /Blinds \d+\/\d+/.test(await host.textContent('.poker-bar')));
  check('there is a pot', /Pot/.test(await host.textContent('.poker-center')));
  check(
    'chips are on the table',
    (await host.textContent('.scoreboard')).includes('last player standing wins'),
  );

  // --- nobody can see anyone else's hole cards -----------------------------
  const hostHole = await host.$$eval('.my-hole .card', (els) => els.map((e) => e.getAttribute('aria-label')));
  const guestVisible = await guest.$$eval('.card:not(.back):not(.slot)', (els) =>
    els.map((e) => e.getAttribute('aria-label')),
  );
  const guestBoard = await guest.$$eval('.community .card:not(.slot)', (els) =>
    els.map((e) => e.getAttribute('aria-label')),
  );
  const guestHole = await guest.$$eval('.my-hole .card', (els) => els.map((e) => e.getAttribute('aria-label')));
  const leaked = hostHole.filter(
    (c) => guestVisible.includes(c) && !guestBoard.includes(c) && !guestHole.includes(c),
  );
  check('the host\'s hole cards do not reach the guest', leaked.length === 0);

  // --- play real hands -----------------------------------------------------
  const actOnce = async (page) => {
    const raise = page.getByRole('button', { name: /^(Raise|Bet)…$/ });
    const call = page.getByRole('button', { name: /^Call/ });
    const checkBtn = page.getByRole('button', { name: /^Check$/ });
    if (await checkBtn.count()) {
      await checkBtn.click();
      return 'check';
    }
    if (await call.count()) {
      await call.click();
      return 'call';
    }
    if (await raise.count()) {
      await raise.click();
      await page.getByRole('button', { name: /^(Raise to|Bet) / }).click();
      return 'raise';
    }
    return null;
  };

  let acted = 0;
  let sawShowdown = false;
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline && (acted < 6 || !sawShowdown)) {
    for (const page of [host, guest]) {
      if (await page.locator('.modal').count()) {
        const text = await page.textContent('.modal');
        if (/wins|Split pot/.test(text)) sawShowdown = true;
        continue;
      }
      if (await page.locator('.turn-flag').count()) {
        const did = await actOnce(page);
        if (did) acted += 1;
      }
    }
    if (SHOT_DIR && sawShowdown && !fs.existsSync(`${SHOT_DIR}/pk-handend.png`)) {
      const withModal = (await host.locator('.modal').count()) ? host : guest;
      await withModal.screenshot({ path: `${SHOT_DIR}/pk-handend.png`, fullPage: true });
    }
    await host.waitForTimeout(300);
  }

  check(`both players took real actions (${acted})`, acted >= 6);
  check('a hand played out to a summary', sawShowdown);

  if (SHOT_DIR) {
    // Wait for a moment with no modal so the table itself is visible.
    for (let i = 0; i < 30 && (await host.locator('.modal').count()); i++) {
      await host.waitForTimeout(400);
    }
    await host.screenshot({ path: `${SHOT_DIR}/pk-table.png`, fullPage: true });
  }

  // --- the tournament keeps its own books ----------------------------------
  // The summary sits up for a few seconds before the next hand is dealt, so
  // give the counter time to move rather than reading it mid-break.
  let dealtAgain = false;
  try {
    await host.waitForFunction(
      () => /Hand ([2-9]|\d\d)/.test(document.querySelector('.poker-bar')?.textContent ?? ''),
      null,
      { timeout: 25_000 },
    );
    dealtAgain = true;
  } catch {
    dealtAgain = false;
  }
  check('the next hand is dealt after the summary', dealtAgain);

  // --- a refresh keeps the same seat ---------------------------------------
  await guest.reload();
  await guest.waitForSelector('.poker-me', { timeout: 10000 });
  check('a refresh reclaims the same seat', (await guest.textContent('.my-name')).includes('Bob'));
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}

if (failures.length) {
  console.error(`\n${failures.length} smoke check(s) failed:`);
  for (const f of failures) console.error(` - ${f}`);
  process.exit(1);
}
console.log('\npoker smoke test passed');
process.exit(0);
