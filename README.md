# Card Table

Two real-time multiplayer card games in the browser: **[Big Two](RULES.md)** and
**[no-limit Texas Hold'em](POKER.md)**. Open a room, share the code, and fill any
empty seats with computer players.

- **Two games, one app** — pick on the home screen; the room and the lobby adapt.
- **Multiplayer** — up to four (Big Two) or six (poker) players over websockets.
- **Computer players** — two difficulties for each game, and the host can start
  at any time with bots taking the empty chairs.
- **Room codes and links** — a four-character code plus a shareable URL.
- **A real result** — Big Two plays a fixed number of rounds on penalty scoring;
  poker plays a tournament with rising blinds until one player has every chip.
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
shared/bigtwo/     Big Two rules - pure, no I/O, used by BOTH sides
  cards.js         card encoding: rank*4 + suit, so `<` is the card order
  combos.js        classify a selection, compare two combinations
  rules.js         which combinations a hand may legally play right now
  engine.js        round state machine: play / pass / trick clearing
  scoring.js       penalty points and final standings
  match.js         round-to-round bookkeeping and the match length
  bot.js           easy and normal computer players

shared/holdem/     Texas Hold'em rules - same deal, separate deck order
  cards.js         poker card encoding: 2 low, ace high, suits unranked
  evaluate.js      best five-card hand out of seven, and how hands compare
  engine.js        blinds, betting rounds, side pots and showdown
  tournament.js    rising blinds, bust-outs and finishing places
  bot.js           easy and normal computer players

server/
  index.js         express, static client, /healthz, graceful shutdown
  rooms.js         the generic host: rooms, seats, timers, reconnection
  games/           one adapter per game, all with the same small interface
  socket.js        Socket.IO events and per-player state broadcast

client/            Vite + React front end
tests/             unit suites, bot soak runs, and browser smoke tests
```

Three things are worth knowing about the design:

**The server is the only authority.** Every move is re-validated against the
server's own copy of the cards, so a tampered client cannot play a card it does
not hold or bet chips it does not have. Clients receive a *redacted* view: their
own cards in full, and only counts and chip stacks for everyone else.

**The rules live in one place.** `shared/` has no dependencies and no I/O, so the
browser imports the same code the server enforces. That is what lets the Big Two
Play button light up only for legal combinations, what powers its Hint button
(it runs the actual bot over your hand), and what keeps the poker bet slider
inside the range the server will accept.

**Adding a game means writing one adapter.** `server/rooms.js` handles seats,
codes, host controls, turn timers, disconnects and broadcasting; it never
mentions cards. Each game supplies a module in `server/games/` with the same
handful of functions — `begin`, `act`, `turnSeat`, `autoAction`, `view` — plus
metadata for its seat range, clock and settings. The client picks its table
component off the same `gameType`.

## Tests

```bash
npm test             # 126 unit and integration tests across both games
npm run simulate     # bot-only soak runs: Big Two matches and poker tournaments
npm run smoke        # Playwright: two browsers play both games end to end
```

Individual suites:

```bash
npm run simulate:bigtwo   # 200 four-bot matches of 10 rounds
npm run simulate:poker    # 100 four-bot tournaments, played to a winner
npm run smoke:bigtwo
npm run smoke:poker
npm run eval-bots         # normal vs easy Big Two bots, to check the skill gap
```

The soak runs are the main guard against rule and AI deadlocks. Big Two checks
after every turn that all 52 cards are accounted for, that every bot move passes
validation, and that each round ends with exactly one winner. Poker checks that
no bot ever produces an illegal action, that chips are conserved through every
bet and every side pot, that the pot always pays out exactly, and that each
tournament ends with one player holding every chip and a full set of finishing
places.

The smoke tests need `npm run build` to have been run and Playwright available
(`npm install --no-save playwright`). They pick up a Chromium already on the
machine via `CHROMIUM_PATH` if one is set.
