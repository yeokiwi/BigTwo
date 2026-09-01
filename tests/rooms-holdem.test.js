import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomStore, PHASE } from '../server/rooms.js';
import { gameCatalogue } from '../server/games/index.js';
import { CHIP_OPTIONS, MIN_SEATS, MAX_SEATS } from '../shared/holdem/tournament.js';
import { legalActions } from '../shared/holdem/engine.js';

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
    step() {
      if (queue.length) queue.shift().fn();
    },
    drain(limit = 200000) {
      let fired = 0;
      while (queue.length) {
        if (++fired > limit) throw new Error('timers never settled');
        queue.shift().fn();
      }
      return fired;
    },
  };
}

function makeStore() {
  const scheduler = makeScheduler();
  return { store: new RoomStore({ timers: scheduler.timers, botDelay: 0 }), scheduler };
}

const pokerRoom = (store, playerId = 'p1') =>
  store.createRoom({ playerId, name: 'Alice', gameType: 'holdem' });

test('the server offers both games with their own seat ranges', () => {
  const catalogue = gameCatalogue();
  const ids = catalogue.map((game) => game.id);
  assert.deepEqual(ids.sort(), ['bigtwo', 'holdem']);

  const bigtwo = catalogue.find((g) => g.id === 'bigtwo');
  assert.equal(bigtwo.minSeats, 4);
  assert.equal(bigtwo.maxSeats, 4);
  assert.ok(bigtwo.options.roundOptions.includes(10));

  const holdem = catalogue.find((g) => g.id === 'holdem');
  assert.equal(holdem.minSeats, MIN_SEATS);
  assert.equal(holdem.maxSeats, MAX_SEATS);
  assert.deepEqual(holdem.options.chipOptions, CHIP_OPTIONS);
  assert.ok(holdem.options.speedOptions.some((s) => s.id === 'normal'));
});

test('a poker room starts as a four-seat lobby with default settings', () => {
  const { store } = makeStore();
  const room = pokerRoom(store);
  assert.equal(room.gameType, 'holdem');
  assert.equal(room.seatCount, 4);
  assert.equal(room.config.startingChips, 1000);
  assert.equal(room.config.speed, 'normal');

  const view = store.viewFor(room, 'p1');
  assert.equal(view.gameName, "Texas Hold'em");
  assert.equal(view.roundNoun, 'hand');
  assert.deepEqual(view.seatRange, { min: 2, max: 6 });
  assert.deepEqual(view.game.stacks, [1000, 1000, 1000, 1000]);
});

test('an unknown game cannot be created', () => {
  const { store } = makeStore();
  assert.throws(() => store.createRoom({ playerId: 'p1', name: 'A', gameType: 'roulette' }), /not available/);
});

test('the host picks the table size within the range poker supports', () => {
  const { store } = makeStore();
  const room = pokerRoom(store);
  assert.equal(store.setSeatCount(room, 'p1', 6), 6);
  assert.equal(room.seats.length, 6);
  assert.equal(store.viewFor(room, 'p1').seats.length, 6);

  assert.equal(store.setSeatCount(room, 'p1', 2), 2);
  assert.equal(room.seats.length, 2);

  assert.throws(() => store.setSeatCount(room, 'p1', 1), /seats 2 to 6/);
  assert.throws(() => store.setSeatCount(room, 'p1', 7), /seats 2 to 6/);
  assert.throws(() => store.setSeatCount(room, 'p2', 4), /Only the host/);
});

test('Big Two stays a four-seat game', () => {
  const { store } = makeStore();
  const room = store.createRoom({ playerId: 'p1', name: 'Alice', gameType: 'bigtwo' });
  assert.throws(() => store.setSeatCount(room, 'p1', 2), /seats 4 to 4/);
  assert.equal(store.setSeatCount(room, 'p1', 4), 4);
});

test('shrinking the table cannot drop a seated player', () => {
  const { store } = makeStore();
  const room = pokerRoom(store);
  store.setSeatCount(room, 'p1', 6);
  store.joinRoom(room.code, { playerId: 'p2', name: 'Bob' });
  store.addBot(room, 'p1');
  store.addBot(room, 'p1');
  assert.throws(() => store.setSeatCount(room, 'p1', 2), /Remove a player/);
  store.removeSeat(room, 'p1', 3);
  store.removeSeat(room, 'p1', 2);
  assert.equal(store.setSeatCount(room, 'p1', 2), 2);
});

test('the host sets the starting chips and the blind speed', () => {
  const { store } = makeStore();
  const room = pokerRoom(store);
  store.configure(room, 'p1', { startingChips: 5000, speed: 'turbo' });
  assert.equal(room.config.startingChips, 5000);
  assert.equal(room.config.speed, 'turbo');

  assert.throws(() => store.configure(room, 'p1', { startingChips: 123 }), /Starting chips must be/);
  assert.throws(() => store.configure(room, 'p1', { speed: 'sonic' }), /Unknown blind speed/);
  assert.equal(room.config.startingChips, 5000, 'a rejected value changes nothing');
});

test('starting a poker game deals a hand, posts blinds and fills seats with bots', () => {
  const { store, scheduler } = makeStore();
  const room = pokerRoom(store);
  store.joinRoom(room.code, { playerId: 'p2', name: 'Bob' });
  store.startGame(room, 'p1', { startingChips: 2000, speed: 'turbo' });

  assert.equal(room.phase, PHASE.PLAYING);
  assert.equal(room.seats.filter((s) => s.isBot).length, 2);

  const view = store.viewFor(room, 'p1');
  assert.equal(view.game.handNumber, 1);
  assert.equal(view.game.blinds.small, 20, 'blinds scale with a 2000 stack');
  assert.equal(view.game.blinds.big, 40);
  assert.equal(view.game.hand.hole.length, 2, 'you can see your own two cards');
  assert.equal(view.game.hand.pot, 60);
  // Stacks are live: the blinds have already left the two seats that posted.
  assert.equal(view.game.stacks.reduce((a, b) => a + b, 0) + view.game.hand.pot, 8000);
  assert.equal(view.game.stacks[view.game.hand.blinds.small], 1980);
  assert.equal(view.game.stacks[view.game.hand.blinds.big], 1960);
  assert.ok(scheduler.pending() > 0, 'somebody is on the clock');
});

test('a poker player only ever sees their own hole cards', () => {
  const { store } = makeStore();
  const room = pokerRoom(store);
  store.joinRoom(room.code, { playerId: 'p2', name: 'Bob' });
  store.startGame(room, 'p1');

  for (const [playerId, seat] of [['p1', 0], ['p2', 1]]) {
    const view = store.viewFor(room, playerId);
    assert.deepEqual(view.game.hand.hole, room.game.hand.players[seat].hole);
    const serialized = JSON.stringify(view);
    assert.ok(!serialized.includes('"deck"'), 'the deck is never sent');
    const parsed = JSON.parse(serialized);
    for (const other of parsed.game.hand.players) {
      if (other.seat !== seat) assert.equal(other.hole, null, 'other hole cards stay hidden');
    }
  }
  assert.deepEqual(store.viewFor(room, 'stranger').game.hand.hole, [], 'spectators see no cards');
});

test('a human folds, calls and raises through the store', () => {
  const { store, scheduler } = makeStore();
  const room = pokerRoom(store);
  store.startGame(room, 'p1');

  let guard = 0;
  while (room.game.hand.turn !== 0 && room.phase === PHASE.PLAYING) {
    assert.ok(++guard < 200, 'never reached the human turn');
    scheduler.step();
  }
  if (room.phase !== PHASE.PLAYING) return; // the hand ended before it got to us

  const legal = legalActions(room.game.hand, 0);
  const before = room.game.hand.players[0].stack;
  if (legal.canCall) {
    store.playerAction(room, 'p1', { type: 'call' });
    assert.equal(room.game.hand.players[0].stack, before - legal.callAmount);
  } else {
    store.playerAction(room, 'p1', { type: 'check' });
    assert.equal(room.game.hand.players[0].stack, before);
  }
  assert.notEqual(room.game.hand.turn, 0, 'the action moved on');
});

test('illegal poker actions are refused with a readable message', () => {
  const { store, scheduler } = makeStore();
  const room = pokerRoom(store);
  store.startGame(room, 'p1');

  let guard = 0;
  while (room.game.hand.turn !== 0 && room.phase === PHASE.PLAYING) {
    assert.ok(++guard < 200);
    scheduler.step();
  }
  if (room.phase !== PHASE.PLAYING) return;

  assert.throws(() => store.playerAction(room, 'p1', { type: 'raise', amount: 5 }), /at least/);
  assert.throws(() => store.playerAction(room, 'p1', { type: 'raise', amount: 999999 }), /more than your stack/);
  assert.throws(() => store.playerAction(room, 'stranger', { type: 'fold' }), /not seated/);
});

test('a tournament runs to a single winner and hands out every place', () => {
  const { store, scheduler } = makeStore();
  const room = pokerRoom(store);
  store.joinRoom(room.code, { playerId: 'p2', name: 'Bob' });
  store.startGame(room, 'p1', { seats: 4, startingChips: 1000, speed: 'turbo' });

  // Nobody acts, so every seat is played by the server on its timers.
  scheduler.drain();

  assert.equal(room.phase, PHASE.MATCH_END);
  const view = store.viewFor(room, 'p1');
  assert.ok(view.game.result, 'there is a result');
  assert.equal(typeof view.game.result.winner, 'number');
  assert.equal(view.game.stacks.reduce((a, b) => a + b, 0), 4000, 'chips are conserved');
  assert.equal(view.game.stacks[view.game.result.winner], 4000, 'the winner has them all');

  const places = view.game.placements.slice().sort((a, b) => a - b);
  assert.deepEqual(places, [1, 2, 3, 4]);
  assert.ok(view.game.handNumber > 1, 'it took more than one hand');

  // A rematch keeps the same table and settings.
  store.playAgain(room, 'p1');
  assert.equal(room.phase, PHASE.PLAYING);
  const restarted = store.viewFor(room, 'p1').game;
  assert.equal(restarted.handNumber, 1);
  assert.equal(restarted.stacks.reduce((a, b) => a + b, 0) + restarted.hand.pot, 4000);
  assert.ok(restarted.stacks.every((stack) => stack >= 960), 'everyone is back to a full stack');
});

test('a heads-up tournament also finishes', () => {
  const { store, scheduler } = makeStore();
  const room = pokerRoom(store);
  store.startGame(room, 'p1', { seats: 2, startingChips: 500, speed: 'turbo' });
  assert.equal(room.seatCount, 2);
  scheduler.drain();

  assert.equal(room.phase, PHASE.MATCH_END);
  const view = store.viewFor(room, 'p1');
  assert.equal(view.game.stacks.reduce((a, b) => a + b, 0), 1000);
  assert.deepEqual(view.game.placements.slice().sort(), [1, 2]);
});

test('a six-handed tournament also finishes', () => {
  const { store, scheduler } = makeStore();
  const room = pokerRoom(store);
  store.startGame(room, 'p1', { seats: 6, startingChips: 1000, speed: 'turbo' });
  scheduler.drain();

  assert.equal(room.phase, PHASE.MATCH_END);
  const view = store.viewFor(room, 'p1');
  assert.equal(view.game.stacks.reduce((a, b) => a + b, 0), 6000);
  assert.deepEqual(view.game.placements.slice().sort((a, b) => a - b), [1, 2, 3, 4, 5, 6]);
});

test('the summary between hands names the winner and what they won', () => {
  const { store, scheduler } = makeStore();
  const room = pokerRoom(store);
  store.startGame(room, 'p1', { speed: 'turbo' });

  let guard = 0;
  while (room.phase === PHASE.PLAYING) {
    assert.ok(++guard < 5000);
    scheduler.step();
  }
  assert.equal(room.phase, PHASE.ROUND_END);

  const last = store.viewFor(room, 'p1').game.lastHand;
  assert.equal(last.number, 1);
  assert.ok(last.winners.length >= 1);
  assert.equal(last.winnerNames.length, last.winners.length);
  assert.equal(last.pot, last.payouts.reduce((a, b) => a + b, 0));
  assert.ok(last.pot > 0);

  // The host can deal the next hand without waiting out the break.
  store.nextRound(room, 'p1');
  assert.equal(room.phase, PHASE.PLAYING);
  assert.equal(store.viewFor(room, 'p1').game.handNumber, 2);
});

test('leaving a poker game mid-tournament hands the seat to a bot', () => {
  const { store, scheduler } = makeStore();
  const room = pokerRoom(store);
  store.joinRoom(room.code, { playerId: 'p2', name: 'Bob' });
  store.startGame(room, 'p1', { speed: 'turbo' });

  store.leaveRoom(room, 'p1');
  assert.equal(room.seats[0].isBot, true);
  assert.equal(room.hostPlayerId, 'p2');

  scheduler.drain();
  assert.equal(room.phase, PHASE.MATCH_END, 'the tournament still finishes');
});
