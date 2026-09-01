import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseAction, handStrength, preflopStrength } from '../shared/holdem/bot.js';
import { createHand, act, legalActions, CHECK, CALL, FOLD, RAISE, ALL_IN } from '../shared/holdem/engine.js';
import { phand, rigCards } from './holdem-helpers.js';

test('premium hole cards rate above trash', () => {
  const strength = (codes) => preflopStrength(phand(codes));
  assert.ok(strength('As Ah') > strength('Ks Kh'));
  assert.ok(strength('Ks Kh') > strength('As Ks'), 'a big pair beats big cards');
  assert.ok(strength('As Ks') > strength('Ad Kh'), 'suited is worth something');
  assert.ok(strength('Ad Kh') > strength('7d 2c'));
  assert.ok(strength('2s 2h') > strength('7d 2c'));
});

test('made hands rate above unmade ones, and the board alone counts for little', () => {
  const quads = handStrength(phand('9d 9c'), phand('9h 9s 2d 5c Kh'));
  const pair = handStrength(phand('Ad Kc'), phand('Ah 7s 2d 5c 9h'));
  const air = handStrength(phand('3d 4c'), phand('Ah 7s 9d Jc Kh'));
  assert.ok(quads > pair && pair > air);

  // A straight on the board that both players share is worth nothing.
  const boardOnly = handStrength(phand('2d 3c'), phand('9d 10c Jh Qs Kd'));
  assert.ok(boardOnly <= 0.2, `playing the board should be discounted, got ${boardOnly}`);

  // ...but a straight that uses the hole cards is a real hand.
  const wheel = handStrength(phand('3d 4c'), phand('Ah 7s 2d 5c Kh'));
  assert.ok(wheel > 0.7, `a wheel using both hole cards is strong, got ${wheel}`);
});

test('a flush draw is worth more than the same hand with no draw', () => {
  const draw = handStrength(phand('Ah 4h'), phand('Kh 9h 2c'));
  const dry = handStrength(phand('Ah 4d'), phand('Ks 9c 2d'));
  assert.ok(draw > dry);
});

for (const difficulty of ['easy', 'normal']) {
  test(`the ${difficulty} bot only ever returns a legal action`, () => {
    for (let seed = 0; seed < 60; seed++) {
      let hand = createHand({
        seed,
        stacks: [1000, 1000, 1000, 1000],
        button: seed % 4,
        smallBlind: 10,
        bigBlind: 20,
      });
      let guard = 0;
      while (!hand.complete) {
        assert.ok(++guard < 300, 'hand did not finish');
        const seat = hand.turn;
        const legal = legalActions(hand, seat);
        const action = chooseAction(hand, seat, difficulty);

        if (action.type === CHECK) assert.ok(legal.canCheck, 'checked into a bet');
        if (action.type === CALL) assert.ok(legal.canCall, 'called nothing');
        if (action.type === RAISE) {
          assert.ok(legal.canRaise);
          assert.ok(action.amount >= legal.minRaiseTo && action.amount <= legal.maxRaiseTo);
        }
        if (action.type === ALL_IN) assert.ok(legal.canRaise);
        hand = act(hand, seat, action).state;
      }
    }
  });
}

test('a bot checks rather than folding when it costs nothing', () => {
  let hand = createHand({ seed: 4, stacks: [1000, 1000], button: 0, smallBlind: 10, bigBlind: 20 });
  rigCards(hand, { 0: '7d 2c', 1: 'Ah Ad' });
  hand = act(hand, 0, { type: CALL }).state;
  // Seat 1 is the big blind with a free look; it must not fold.
  const action = chooseAction({ ...hand, players: hand.players }, 1, 'easy');
  assert.notEqual(action.type, FOLD);
});

test('a bot folds junk when the price is high', () => {
  let hand = createHand({ seed: 9, stacks: [1000, 1000], button: 0, smallBlind: 10, bigBlind: 20 });
  rigCards(hand, { 0: 'Ah Ad', 1: '7d 2c' });
  hand = act(hand, 0, { type: RAISE, amount: 400 }).state;
  assert.equal(chooseAction(hand, 1, 'normal').type, FOLD);
  assert.equal(chooseAction(hand, 1, 'easy').type, FOLD);
});

test('the normal bot puts chips in with a monster', () => {
  let hand = createHand({ seed: 12, stacks: [1000, 1000], button: 0, smallBlind: 10, bigBlind: 20 });
  hand = act(hand, 0, { type: CALL }).state;
  hand = act(hand, 1, { type: CHECK }).state;
  rigCards(hand, { 0: '9d 9c', 1: '3d 4c' }, '9h 9s 2d 5c Kh');

  // Seat 0 flopped four of a kind: it should be betting, not checking it down.
  const move = chooseAction({ ...hand, turn: 0 }, 0, 'normal');
  assert.ok([RAISE, ALL_IN].includes(move.type), `expected a bet, got ${move.type}`);
});
