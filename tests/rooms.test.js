import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomStore, GameError, PHASE, sanitizeName } from '../server/rooms.js';
import { legalMoves } from '../shared/bigtwo/rules.js';
import { DEFAULT_ROUNDS, MAX_ROUNDS, ROUND_OPTIONS } from '../shared/bigtwo/match.js';
import { classify } from '../shared/bigtwo/combos.js';

/**
 * A scheduler whose timers only fire when we drain them, so a whole match can
 * be played out synchronously in a test.
 */
function makeScheduler() {
  const queue = [];
  let nextId = 0;
  return {
    timers: {
      setTimeout: (fn) => {
        const timer = { id: ++nextId, fn };
        queue.push(timer);
        return timer.id;
      },
      clearTimeout: (id) => {
        const index = queue.findIndex((t) => t.id === id);
        if (index >= 0) queue.splice(index, 1);
      },
    },
    pending: () => queue.length,
    drain(limit = 100000) {
      let fired = 0;
      while (queue.length) {
        if (++fired > limit) throw new Error('timers never settled');
        queue.shift().fn();
      }
      return fired;
    },
    step() {
      if (queue.length) queue.shift().fn();
    },
  };
}

function makeStore() {
  const scheduler = makeScheduler();
  const store = new RoomStore({ timers: scheduler.timers, botDelay: 0 });
  return { store, scheduler };
}

test('names are cleaned up but never emptied', () => {
  assert.equal(sanitizeName('  Alice  '), 'Alice');
  assert.equal(sanitizeName('<b>Alice</b>'), 'bAliceb', 'markup characters are stripped');
  assert.equal(sanitizeName(''), 'Player');
  assert.equal(sanitizeName('x'.repeat(50)).length, 16);
});

test('a room is created with the host in seat one', () => {
  const { store } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  assert.match(room.code, /^[A-Z2-9]{4}$/);
  assert.equal(room.phase, PHASE.LOBBY);
  assert.equal(room.seats[0].name, 'Alice');
  assert.deepEqual(room.seats.slice(1), [null, null, null]);
  assert.equal(store.viewFor(room, 'p1').isHost, true);
});

test('players join, and a fourth is turned away', () => {
  const { store } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  assert.equal(store.joinRoom(room.code, { playerId: 'p2', name: 'Bob' }).seat, 1);
  assert.equal(store.joinRoom(room.code, { playerId: 'p3', name: 'Cara' }).seat, 2);
  assert.equal(store.joinRoom(room.code, { playerId: 'p4', name: 'Dan' }).seat, 3);
  assert.throws(() => store.joinRoom(room.code, { playerId: 'p5', name: 'Eve' }), /full/);
  assert.throws(() => store.joinRoom('ZZZZ', { playerId: 'p6', name: 'Fay' }), /No game found/);
});

test('rejoining with the same player id reclaims the seat', () => {
  const { store } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  store.joinRoom(room.code, { playerId: 'p2', name: 'Bob' });
  store.setConnected(room, 'p2', false);
  assert.equal(room.seats[1].connected, false);
  const again = store.joinRoom(room.code, { playerId: 'p2', name: 'Bob' });
  assert.equal(again.seat, 1);
  assert.equal(again.rejoined, true);
  assert.equal(room.seats[1].connected, true);
});

test('only the host can change the room', () => {
  const { store } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  store.joinRoom(room.code, { playerId: 'p2', name: 'Bob' });
  assert.throws(() => store.addBot(room, 'p2'), /Only the host/);
  assert.throws(() => store.startGame(room, 'p2'), /Only the host/);
  assert.throws(() => store.removeSeat(room, 'p2', 1), /Only the host/);
  assert.throws(() => store.setDifficulty(room, 'p2', 'easy'), /Only the host/);
  assert.throws(() => store.removeSeat(room, 'p1', 0), /host cannot leave/);
});

test('bots can be added, removed and re-graded in the lobby', () => {
  const { store } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  const seat = store.addBot(room, 'p1', 'easy');
  assert.equal(seat, 1);
  assert.equal(room.seats[1].isBot, true);
  assert.equal(room.seats[1].difficulty, 'easy');
  store.setDifficulty(room, 'p1', 'normal');
  assert.equal(room.seats[1].difficulty, 'normal');
  store.removeSeat(room, 'p1', 1);
  assert.equal(room.seats[1], null);
});

test('a new room defaults to ten rounds', () => {
  const { store } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  assert.equal(room.config.rounds, DEFAULT_ROUNDS);
  const view = store.viewFor(room, 'p1');
  assert.equal(view.game.totalRounds, DEFAULT_ROUNDS);
  assert.deepEqual(view.options.roundOptions, ROUND_OPTIONS);
});

test('the host sets the match length before the game starts', () => {
  const { store } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  store.joinRoom(room.code, { playerId: 'p2', name: 'Bob' });

  assert.equal(store.configure(room, 'p1', { rounds: 5 }).rounds, 5);
  assert.equal(room.config.rounds, 5);
  assert.equal(room.game, null, 'nothing is dealt while the room is still a lobby');
  assert.equal(store.viewFor(room, 'p2').game.totalRounds, 5, 'everyone sees the new length');

  assert.throws(() => store.configure(room, 'p2', { rounds: 3 }), /Only the host/);
  assert.throws(() => store.configure(room, 'p1', { rounds: 0 }), /between 1 and 20/);
  assert.throws(() => store.configure(room, 'p1', { rounds: MAX_ROUNDS + 1 }), /between 1 and 20/);
  assert.throws(() => store.configure(room, 'p1', { rounds: 'many' }), /between 1 and 20/);
  assert.equal(room.config.rounds, 5, 'a rejected value changes nothing');

  store.startGame(room, 'p1');
  assert.equal(room.game.match.totalRounds, 5, 'the choice carries into the match');
  assert.throws(() => store.configure(room, 'p1', { rounds: 10 }), /already started/);
});

test('the match length can also be set as the game is started', () => {
  const { store } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  store.startGame(room, 'p1', { botDifficulty: 'easy', rounds: 3 });
  assert.equal(room.config.rounds, 3);
  assert.equal(room.game.match.totalRounds, 3);
  assert.equal(store.viewFor(room, 'p1').game.totalRounds, 3);
});

test('an out-of-range length at start time is refused and nothing begins', () => {
  const { store } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  assert.throws(() => store.startGame(room, 'p1', { rounds: 99 }), /between 1 and 20/);
  assert.equal(room.phase, PHASE.LOBBY);
  assert.equal(room.game, null);
  assert.equal(room.config.rounds, DEFAULT_ROUNDS);
});

test('starting the game fills the empty seats with bots', () => {
  const { store, scheduler } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  store.joinRoom(room.code, { playerId: 'p2', name: 'Bob' });
  store.startGame(room, 'p1', { botDifficulty: 'easy' });

  assert.equal(room.phase, PHASE.PLAYING);
  assert.equal(room.seats.filter((s) => s.isBot).length, 2);
  assert.ok(room.seats.every((s) => s !== null));
  assert.equal(room.game.match.roundNumber, 1);
  assert.equal(room.game.round.hands.flat().length, 52);
  assert.ok(scheduler.pending() > 0, 'a turn is scheduled');
  assert.throws(() => store.startGame(room, 'p1'), /already started/);
});

test('a player view only ever contains that player\'s own cards', () => {
  const { store } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  store.joinRoom(room.code, { playerId: 'p2', name: 'Bob' });
  store.startGame(room, 'p1');

  for (const [playerId, seat] of [['p1', 0], ['p2', 1]]) {
    const view = store.viewFor(room, playerId);
    assert.deepEqual(view.game.round.hand, room.game.round.hands[seat]);
    assert.deepEqual(view.game.round.counts, [13, 13, 13, 13]);
    const text = JSON.stringify(view);
    const otherCards = room.game.round.hands
      .filter((_, i) => i !== seat)
      .flat()
      .filter((card) => !room.game.round.hands[seat].includes(card));
    const parsed = JSON.parse(text);
    assert.equal(parsed.game.round.hand.length, 13);
    assert.ok(otherCards.every((card) => !parsed.game.round.hand.includes(card)));
  }
});

test('a spectator view carries no hand at all', () => {
  const { store } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  store.startGame(room, 'p1');
  assert.deepEqual(store.viewFor(room, 'nobody').game.round.hand, []);
  assert.equal(store.viewFor(room, 'nobody').you, null);
});

test('a human can play and pass through the store', () => {
  const { store, scheduler } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  store.startGame(room, 'p1');

  // Let the bots act until it is the human's turn.
  let guard = 0;
  while (room.game.round.turn !== 0 && room.phase === PHASE.PLAYING) {
    assert.ok(++guard < 200, 'never reached the human turn');
    scheduler.step();
  }

  const trick = room.game.round.trick;
  const options = legalMoves(room.game.round.hands[0], trick, room.game.round.playCount === 0 ? room.game.round.requiredCard : null);
  if (options.length > 0) {
    const before = room.game.round.hands[0].length;
    store.playerAction(room, 'p1', { type: 'play', cards: options[0].cards });
    assert.equal(room.game.round.hands[0].length, before - options[0].size);
    assert.equal(classify(room.game.round.trick.cards).key, options[0].key);
  } else {
    store.playerAction(room, 'p1', { type: 'pass' });
    assert.equal(room.game.round.passed[0], true);
  }
  assert.notEqual(room.game.round.turn, 0, 'the turn moved on');
  assert.throws(() => store.playerAction(room, 'p1', { type: 'pass' }), /not your turn/);
  assert.throws(() => store.playerAction(room, 'stranger', { type: 'play', cards: [] }), /not seated/);
});

test('an idle human is played for once their turn times out', () => {
  const { store, scheduler } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  store.startGame(room, 'p1');

  let guard = 0;
  while (room.game.round.turn !== 0 && room.phase === PHASE.PLAYING) {
    assert.ok(++guard < 200);
    scheduler.step();
  }
  assert.ok(room.turnDeadline > Date.now(), 'a countdown is running for the human');
  scheduler.step(); // the turn timer fires
  assert.notEqual(room.game.round.turn, 0, 'the server acted for the idle player');
});

test('a full match runs ten rounds and produces a winner', () => {
  const { store, scheduler } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  store.joinRoom(room.code, { playerId: 'p2', name: 'Bob' });
  store.startGame(room, 'p1', { botDifficulty: 'normal' });

  // Nobody acts, so every seat is played by the server: the match runs to the
  // end purely on timers.
  scheduler.drain();

  assert.equal(room.phase, PHASE.MATCH_END);
  assert.equal(room.game.match.roundScores.length, 10);
  assert.equal(room.game.match.complete, true);

  const view = store.viewFor(room, 'p1');
  assert.equal(view.game.scoreboard.rounds.length, 10);
  assert.equal(view.game.result.winners.length >= 1, true);
  assert.equal(view.game.result.standings.length, 4);

  // Each round has exactly one player on zero, and totals match the rows.
  const expected = [0, 0, 0, 0];
  for (const row of view.game.scoreboard.rounds) {
    assert.equal(row.filter((p) => p === 0).length, 1);
    row.forEach((points, seat) => { expected[seat] += points; });
  }
  assert.deepEqual(view.game.scoreboard.totals, expected);
  const best = Math.min(...view.game.scoreboard.totals);
  assert.ok(view.game.result.winners.every((seat) => view.game.scoreboard.totals[seat] === best));

  // The host can immediately start a fresh match with the same seats.
  store.playAgain(room, 'p1');
  assert.equal(room.phase, PHASE.PLAYING);
  assert.equal(room.game.match.roundNumber, 1);
  assert.deepEqual(store.viewFor(room, 'p1').game.scoreboard.totals, [0, 0, 0, 0]);
});

test('a three-round match ends after three rounds, not ten', () => {
  const { store, scheduler } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  store.startGame(room, 'p1', { rounds: 3 });

  scheduler.drain();

  assert.equal(room.phase, PHASE.MATCH_END);
  const view = store.viewFor(room, 'p1');
  assert.equal(view.game.scoreboard.rounds.length, 3);
  assert.equal(view.game.totalRounds, 3);
  assert.equal(view.game.result.winners.length >= 1, true);

  // A rematch keeps the length the host picked.
  store.playAgain(room, 'p1');
  assert.equal(room.game.match.totalRounds, 3);
  assert.equal(store.viewFor(room, 'p1').game.scoreboard.rounds.length, 0);
});

test('the host can skip the break between rounds', () => {
  const { store, scheduler } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  store.startGame(room, 'p1');

  let guard = 0;
  while (room.phase === PHASE.PLAYING) {
    assert.ok(++guard < 5000);
    scheduler.step();
  }
  assert.equal(room.phase, PHASE.ROUND_END);
  assert.equal(room.game.lastRound.number, 1);
  assert.equal(room.game.lastRound.scores[room.game.lastRound.winner], 0);

  store.nextRound(room, 'p1');
  assert.equal(room.phase, PHASE.PLAYING);
  assert.equal(room.game.match.roundNumber, 2);
  assert.equal(room.game.round.turn, room.game.lastRound.winner, 'the previous winner leads');
});

test('leaving mid-match hands the seat to a bot and moves the host on', () => {
  const { store, scheduler } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  store.joinRoom(room.code, { playerId: 'p2', name: 'Bob' });
  store.startGame(room, 'p1');

  store.leaveRoom(room, 'p1');
  assert.equal(room.seats[0].isBot, true);
  assert.equal(room.hostPlayerId, 'p2', 'the remaining human becomes host');
  assert.equal(store.viewFor(room, 'p2').isHost, true);

  scheduler.drain();
  assert.equal(room.phase, PHASE.MATCH_END, 'the match still finishes');
});

test('the room disappears when the last human leaves', () => {
  const { store } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  store.leaveRoom(room, 'p1');
  assert.equal(store.rooms.has(room.code), false);
  assert.throws(() => store.get(room.code), GameError);
});

test('sweep clears out rooms nobody is connected to', () => {
  const { store } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice' });
  store.setConnected(room, 'p1', false);
  room.updatedAt = Date.now() - 60 * 60 * 1000;
  store.sweep();
  assert.equal(store.rooms.has(room.code), false);
});
