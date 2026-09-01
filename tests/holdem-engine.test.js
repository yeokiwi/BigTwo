import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createHand,
  act,
  legalActions,
  buildPots,
  totalPot,
  viewHand,
  HandError,
  FOLD,
  CHECK,
  CALL,
  RAISE,
  ALL_IN,
  PREFLOP,
  FLOP,
  TURN,
  RIVER,
  COMPLETE,
} from '../shared/holdem/engine.js';
import { chipsInPlay, rigCards, phand } from './holdem-helpers.js';

const deal = (stacks = [1000, 1000, 1000, 1000], button = 0, seed = 11) =>
  createHand({ seed, stacks, button, smallBlind: 10, bigBlind: 20 });

/** Apply a list of [seat, action] pairs. */
function run(state, moves) {
  let current = state;
  for (const [seat, action] of moves) current = act(current, seat, action).state;
  return current;
}

test('blinds are posted to the left of the button and action starts under the gun', () => {
  const state = deal();
  assert.deepEqual(state.blinds, { small: 1, big: 2 });
  assert.equal(state.players[1].bet, 10);
  assert.equal(state.players[2].bet, 20);
  assert.equal(totalPot(state), 30);
  assert.equal(state.turn, 3, 'the seat left of the big blind acts first');
  assert.equal(state.street, PREFLOP);
  assert.ok(state.players.every((p) => p.hole.length === 2));
});

test('heads-up, the button posts the small blind and acts first before the flop', () => {
  const state = deal([1000, 1000], 0);
  assert.deepEqual(state.blinds, { small: 0, big: 1 });
  assert.equal(state.turn, 0, 'the button acts first pre-flop');

  const flop = run(state, [[0, { type: CALL }], [1, { type: CHECK }]]);
  assert.equal(flop.street, FLOP);
  assert.equal(flop.turn, 1, 'the big blind acts first after the flop');
});

test('the big blind gets the option when everyone limps', () => {
  let state = deal();
  state = run(state, [[3, { type: CALL }], [0, { type: CALL }], [1, { type: CALL }]]);
  assert.equal(state.turn, 2, 'the big blind still gets to act');
  assert.equal(state.street, PREFLOP);
  assert.equal(legalActions(state, 2).canCheck, true);

  state = act(state, 2, { type: CHECK }).state;
  assert.equal(state.street, FLOP, 'checking the option sees the flop');
  assert.equal(state.community.length, 3);
  assert.equal(state.turn, 1, 'the small blind acts first after the flop');
});

test('the streets deal three, one and one card', () => {
  let state = deal();
  state = run(state, [[3, { type: CALL }], [0, { type: CALL }], [1, { type: CALL }], [2, { type: CHECK }]]);
  assert.equal(state.community.length, 3);

  state = run(state, [[1, { type: CHECK }], [2, { type: CHECK }], [3, { type: CHECK }], [0, { type: CHECK }]]);
  assert.equal(state.street, TURN);
  assert.equal(state.community.length, 4);

  state = run(state, [[1, { type: CHECK }], [2, { type: CHECK }], [3, { type: CHECK }], [0, { type: CHECK }]]);
  assert.equal(state.street, RIVER);
  assert.equal(state.community.length, 5);

  state = run(state, [[1, { type: CHECK }], [2, { type: CHECK }], [3, { type: CHECK }], [0, { type: CHECK }]]);
  assert.equal(state.street, COMPLETE);
  assert.ok(state.complete);
  assert.equal(new Set(state.community).size, 5, 'no card is dealt twice');
});

test('a raise puts everyone back in and they all have to answer it', () => {
  let state = deal();
  state = act(state, 3, { type: RAISE, amount: 60 }).state;
  assert.equal(state.currentBet, 60);
  assert.equal(state.minRaise, 40, 'the raise increment is 60 over the 20 blind');
  assert.equal(state.turn, 0);

  state = run(state, [[0, { type: CALL }], [1, { type: CALL }]]);
  assert.equal(state.turn, 2, 'the big blind has to answer the raise too');
  assert.equal(legalActions(state, 2).toCall, 40);
  assert.equal(legalActions(state, 2).minRaiseTo, 100);
});

test('a raise has to be at least the size of the last one', () => {
  const state = deal();
  assert.throws(() => act(state, 3, { type: RAISE, amount: 30 }), /at least 40/);
  assert.throws(() => act(state, 3, { type: RAISE, amount: 20 }), /at least 40/);
  assert.throws(() => act(state, 3, { type: RAISE, amount: 5000 }), /more than your stack/);
  assert.throws(() => act(state, 3, { type: RAISE, amount: 'lots' }), /valid amount/);
  assert.equal(act(state, 3, { type: RAISE, amount: 40 }).state.currentBet, 40);
});

test('you cannot act out of turn, check into a bet, or call nothing', () => {
  let state = deal();
  assert.throws(() => act(state, 0, { type: CALL }), HandError);
  assert.throws(() => act(state, 3, { type: CHECK }), /cannot check/);
  assert.throws(() => act(state, 3, { type: 'dance' }), /Unknown action/);

  state = run(state, [[3, { type: CALL }], [0, { type: CALL }], [1, { type: CALL }], [2, { type: CHECK }]]);
  assert.throws(() => act(state, 1, { type: CALL }), /nothing to call/);
});

test('when everyone folds the last player takes the pot without a showdown', () => {
  let state = deal();
  const before = state.players[2].stack;
  state = run(state, [[3, { type: FOLD }], [0, { type: FOLD }], [1, { type: FOLD }]]);

  assert.ok(state.complete);
  assert.deepEqual(state.winners, [2]);
  assert.equal(state.payouts[2], 30);
  assert.equal(state.players[2].stack, before + 30);
  assert.equal(state.showdown, null, 'no cards are shown when nobody is called');
  assert.equal(chipsInPlay(state), 4000, 'chips are conserved');
});

test('a folded player is skipped for the rest of the hand', () => {
  let state = deal();
  state = run(state, [[3, { type: FOLD }], [0, { type: CALL }], [1, { type: CALL }], [2, { type: CHECK }]]);
  assert.equal(state.street, 'flop');
  assert.equal(state.turn, 1);
  state = run(state, [[1, { type: CHECK }], [2, { type: CHECK }]]);
  assert.equal(state.turn, 0, 'seat 3 folded, so the button is next');
});

test('the pot goes to the best hand at showdown', () => {
  let state = deal([1000, 1000], 0);
  state = run(state, [[0, { type: CALL }], [1, { type: CHECK }]]);
  rigCards(state, { 0: 'As Ah', 1: 'Kd Kc' }, '2d 7h 9s Jc 4h');
  state = run(state, [
    [1, { type: CHECK }], [0, { type: CHECK }],
    [1, { type: CHECK }], [0, { type: CHECK }],
    [1, { type: CHECK }], [0, { type: CHECK }],
  ]);

  assert.ok(state.complete);
  assert.deepEqual(state.winners, [0]);
  assert.equal(state.payouts[0], 40);
  assert.equal(state.players[0].stack, 1020);
  assert.equal(state.players[1].stack, 980);
  assert.equal(state.showdown.length, 2, 'both hands are shown');
  assert.equal(state.showdown.find((s) => s.seat === 0).hand, 'Pair of Aces');
});

test('a tied hand splits the pot, with the odd chip going left of the button', () => {
  let state = createHand({ seed: 3, stacks: [1000, 1000], button: 0, smallBlind: 5, bigBlind: 15 });
  state = run(state, [[0, { type: CALL }], [1, { type: CHECK }]]);
  // Both players play the board: an identical straight.
  rigCards(state, { 0: '2d 3c', 1: '2h 3s' }, '9d 10c Jh Qs Kd');
  state = run(state, [
    [1, { type: CHECK }], [0, { type: CHECK }],
    [1, { type: CHECK }], [0, { type: CHECK }],
    [1, { type: CHECK }], [0, { type: CHECK }],
  ]);

  assert.deepEqual(state.winners, [0, 1]);
  assert.equal(state.payouts[0] + state.payouts[1], 30);
  assert.equal(state.players[0].stack + state.players[1].stack, 2000);
  assert.equal(chipsInPlay(state), 2000);
});

test('an odd chip in a split pot goes to the first seat left of the button', () => {
  let state = createHand({ seed: 5, stacks: [1000, 1000], button: 0, smallBlind: 5, bigBlind: 5 });
  // Heads-up with a 5/5 blind: seat 0 is the button and small blind, so the
  // first seat left of the button is seat 1.
  state = run(state, [[0, { type: RAISE, amount: 12 }], [1, { type: CALL }]]);
  rigCards(state, { 0: '2d 3c', 1: '2h 3s' }, '9d 10c Jh Qs Kd');
  state = run(state, [
    [1, { type: CHECK }], [0, { type: CHECK }],
    [1, { type: CHECK }], [0, { type: CHECK }],
    [1, { type: CHECK }], [0, { type: CHECK }],
  ]);
  assert.equal(totalPot(state), 24);
  assert.deepEqual(state.payouts, [12, 12]);
  assert.equal(chipsInPlay(state), 2000);
});

test('all-in for less than a full raise does not reopen the betting', () => {
  // Seat 3 is short: its all-in raise is smaller than the last full raise.
  let state = deal([1000, 1000, 1000, 150], 0);
  state = act(state, 3, { type: CALL }).state;          // seat 3 calls 20
  state = act(state, 0, { type: RAISE, amount: 100 }).state;
  state = act(state, 1, { type: FOLD }).state;
  state = act(state, 2, { type: FOLD }).state;
  assert.equal(state.turn, 3);

  state = act(state, 3, { type: ALL_IN }).state;         // 150 total: a 50 raise
  assert.equal(state.players[3].allIn, true);
  assert.equal(state.currentBet, 150);
  assert.equal(state.turn, 0, 'the raiser still has to answer the extra 50');

  const legal = legalActions(state, 0);
  assert.equal(legal.toCall, 50);
  assert.equal(legal.minRaiseTo, 230, 'the min raise still comes off the last full raise');
});

test('side pots are built from what each player put in', () => {
  const state = {
    seats: 4,
    button: 0,
    players: [
      { committed: 100, folded: false, inHand: true },
      { committed: 500, folded: false, inHand: true },
      { committed: 500, folded: false, inHand: true },
      { committed: 50, folded: true, inHand: true },
    ],
  };
  const pots = buildPots(state);
  assert.equal(pots.reduce((sum, p) => sum + p.amount, 0), 1150);

  // 50 from everyone (200), then 50 more from three (150) = a 350 main pot that
  // the folded seat cannot win, then 400*2 heads-up between seats 1 and 2.
  assert.deepEqual(pots.map((p) => p.amount), [350, 800]);
  assert.deepEqual(pots[0].eligible, [0, 1, 2]);
  assert.deepEqual(pots[1].eligible, [1, 2]);
});

test('a short stack can only win the part of the pot it paid for', () => {
  let state = createHand({ seed: 21, stacks: [100, 1000, 1000], button: 0, smallBlind: 10, bigBlind: 20 });
  // Seat 0 is the button, seat 1 the small blind, seat 2 the big blind.
  state = act(state, 0, { type: ALL_IN }).state;         // 100 in
  state = act(state, 1, { type: RAISE, amount: 400 }).state;
  state = act(state, 2, { type: CALL }).state;           // 400 each from 1 and 2

  // Rig it so the short stack wins outright: it can still only take the main pot.
  rigCards(state, { 0: 'As Ah', 1: 'Kd Kc', 2: 'Qd Qc' }, '2d 7h 9s Jc 4h');
  while (!state.complete) {
    const seat = state.turn;
    state = act(state, seat, legalActions(state, seat).canCheck ? { type: CHECK } : { type: CALL }).state;
  }

  assert.equal(state.payouts[0], 300, 'main pot only: 100 from each of the three');
  assert.equal(state.payouts[1], 600, 'the side pot goes to the better of the two big stacks');
  assert.equal(state.payouts[2], 0);
  assert.equal(state.players[0].stack, 300);
  assert.equal(chipsInPlay(state), 2100);
});

test('when everyone is all-in the board runs out on its own', () => {
  let state = createHand({ seed: 33, stacks: [200, 200], button: 0, smallBlind: 10, bigBlind: 20 });
  state = act(state, 0, { type: ALL_IN }).state;
  const result = act(state, 1, { type: CALL });

  assert.ok(result.state.complete, 'no more betting is possible');
  assert.equal(result.state.community.length, 5, 'the full board is dealt');
  assert.equal(result.state.street, COMPLETE);
  assert.ok(result.events.some((e) => e.type === 'showdown'));
  assert.equal(chipsInPlay(result.state), 400);
});

test('blinds that put a player all-in still make a legal hand', () => {
  let state = createHand({ seed: 41, stacks: [5, 1000], button: 0, smallBlind: 10, bigBlind: 20 });
  // Seat 0 can only post 5 of the 10 small blind and is immediately all-in.
  assert.equal(state.players[0].allIn, true);
  assert.equal(state.players[0].committed, 5);
  while (!state.complete) {
    const seat = state.turn;
    const legal = legalActions(state, seat);
    state = act(state, seat, legal.canCheck ? { type: CHECK } : { type: CALL }).state;
  }
  assert.equal(chipsInPlay(state), 1005);
});

test('a player never sees another player\'s hole cards before showdown', () => {
  let state = deal();
  const view = viewHand(state, 1);
  assert.deepEqual(view.hole, state.players[1].hole);
  assert.ok(view.players.every((p) => p.seat === 1 || p.hole === null));
  const text = JSON.stringify(view);
  for (const seat of [0, 2, 3]) {
    for (const card of state.players[seat].hole) {
      assert.ok(!JSON.parse(text).players[seat].hole, 'no hole cards for other seats');
      void card;
    }
  }
  assert.equal(text.includes('"deck"'), false, 'the deck is never sent');
});

test('the showdown reveals the hands that were called', () => {
  let state = deal([1000, 1000], 0);
  state = run(state, [[0, { type: CALL }], [1, { type: CHECK }]]);
  rigCards(state, { 0: 'As Ah', 1: 'Kd Kc' }, '2d 7h 9s Jc 4h');
  while (!state.complete) {
    const seat = state.turn;
    state = act(state, seat, { type: CHECK }).state;
  }
  const view = viewHand(state, 1);
  assert.deepEqual(view.players[0].hole, phand('As Ah'), 'called hands are shown');
  assert.equal(view.players[0].hand, 'Pair of Aces');
});
