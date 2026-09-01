# Big Two

A real-time, multiplayer [Big Two](RULES.md) card game for the browser. Open a
room, share the code, and fill any empty seats with computer players. Ten rounds
decide the winner — or however many the host picks.

- **Multiplayer** — up to four humans in a room over websockets.
- **Computer players** — two difficulties, and the host can start a game at any
  time with bots taking the empty chairs.
- **Room codes and links** — a four-character code plus a shareable URL.
- **Match length is the host's call** — ten rounds by default, anything from 1 to 20.
- **Classic penalty scoring** — lowest total at the end wins.
- **Survives a refresh** — a returning player reclaims their seat; while they are
  away a bot covers their turns so the table never stalls.
- **One process** — the Node server serves the built client, so it deploys to
  Railway as a single service.

## Quick start

```bash
npm install
npm run dev          # server on :3000, client on :5173
```

Open <http://localhost:5173>, create a game, and either open a second browser
window with the invite link or just start with bots.

To run the production layout locally:

```bash
npm run build        # installs client deps and builds client/dist
npm start            # serves the built client and the websocket API on :3000
```

## Deploying to Railway

1. Push this repository to GitHub.
2. In Railway, **New Project → Deploy from GitHub repo** and pick it.
3. That is the whole setup. Nixpacks detects Node, runs `npm install`, then
   `npm run build` (which builds the client), then `npm start`.

`railway.json` pins the start command, a `/healthz` healthcheck, and a single
replica. Railway injects `PORT`; the server reads it and falls back to 3000.

**Keep it at one replica.** Games live in the memory of the process that hosts
them, so a second instance would not see the first one's rooms. One small
instance comfortably handles many concurrent tables. Moving to multiple replicas
would mean putting rooms in Redis and adding a Socket.IO adapter.

Optional environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Set automatically by Railway. |
| `CORS_ORIGIN` | reflect the request origin | Restrict websocket origins if you serve the client from another domain. |

## How it fits together

```
shared/bigtwo/     the rules engine - pure, no I/O, used by BOTH sides
  cards.js         card encoding: rank*4 + suit, so `<` is the card order
  combos.js        classify a selection, compare two combinations
  rules.js         which combinations a hand may legally play right now
  engine.js        round state machine: play / pass / trick clearing
  scoring.js       penalty points and final standings
  match.js         the ten-round bookkeeping
  bot.js           easy and normal computer players

server/
  index.js         express, static client, /healthz, graceful shutdown
  rooms.js         rooms, seats, bot turns, timers, reconnection
  socket.js        Socket.IO events and per-player state broadcast

client/            Vite + React front end
tests/             unit suites, a bot soak run, and a browser smoke test
```

Two things are worth knowing about the design:

**The server is the only authority.** Every play is re-validated against the
server's copy of the hand, so a tampered client cannot play a card it does not
hold. Clients receive a *redacted* view: their own hand in full, and nothing but
a card count for everyone else.

**The rules live in one place.** `shared/bigtwo` has no dependencies and no I/O,
so the browser imports the same `validatePlay` the server enforces. That is what
lets the Play button light up only for legal combinations, and what powers the
Hint button — it runs the actual bot over your hand.

## Tests

```bash
npm test         # 66 unit and integration tests (rules, engine, scoring, rooms)
npm run simulate # 200 bot-only matches: no illegal moves, no stalls, no lost cards
npm run smoke    # Playwright: two browsers create, join, start and play a game
```

`npm run smoke` needs `npm run build` to have been run and Playwright available
(`npm install --no-save playwright`). It picks up a Chromium already on the
machine via `CHROMIUM_PATH` if one is set.

The simulation is the main guard against rule and AI deadlocks: it plays 2,000
rounds, checking after every turn that all 52 cards are accounted for, that
every bot move passes validation, and that each round terminates with exactly
one winner.
