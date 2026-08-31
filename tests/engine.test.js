import test from 'node:test';
import assert from 'node:assert/strict';
import { startRound, play, pass, movesFor, canPass, viewRound, requiredCardFor } from '../shared/bigtwo/engine.js';
import { THREE_OF_DIAMONDS, findOpeningSeat, deal } from '../shared/bigtwo/cards.js';
import { hand, card } from './helpers.js';

/** Build a round with hand-picked hands so scenarios are deterministic. */
function scriptedRound(hands, turn = 0, extra = {}) {
  return {
    seats: 4,
    hands: hands.map((h) => h.slice().sort((a, b) => a - b)),
    turn,
    leadSeat: turn,
    trick: null,
    trickOwner: null,
    passed: [false, false, false, false],
    requiredCard: null,
    finished: false,
    winner: null,
    history: [],
    playCount: 0,
    ...extra,
  };
}

test('the first round is opened by the holder of the 3 of diamonds', () => {
  for (const seed of [1, 7, 42, 99, 1234]) {
    const state = startRound({ seed });
    assert.equal(state.turn, findOpeningSeat(deal(seed)));
    assert.ok(state.hands[state.turn].includes(THREE_OF_DIAMONDS));
    assert.equal(requiredCardFor(state, state.turn), THREE_OF_DIAMONDS);
    // Every legal opening move contains the 3 of diamonds.
    for (const move of movesFor(state, state.turn)) {
      assert.ok(move.cards.includes(THREE_OF_DIAMONDS));
    }
  }
});

test('the opening play is rejected without the 3 of diamonds', () => {
  const state = startRound({ seed: 42 });
  const seat = state.turn;
  const other = state.hands[seat].find((c) => c !== THREE_OF_DIAMONDS);
  assert.throws(() => play(state, seat, [other]), /3 of diamonds/);
  const ok = play(state, seat, [THREE_OF_DIAMONDS]);
  assert.equal(ok.state.hands[seat].length, 12);
  assert.equal(ok.state.turn, (seat + 1) % 4);
});

test('later rounds are led freely by the previous winner', () => {
  const state = startRound({ seed: 42, leadSeat: 2 });
  assert.equal(state.turn, 2);
  assert.equal(state.requiredCard, null);
  assert.equal(requiredCardFor(state, 2), null);
});

test('only the player on turn may act', () => {
  const state = startRound({ seed: 42 });
  const other = (state.turn + 1) % 4;
  assert.throws(() => play(state, other, [state.hands[other][0]]), /not your turn/);
  assert.throws(() => pass(state, other), /not your turn/);
});

test('the player leading a trick cannot pass', () => {
  const state = startRound({ seed: 42, leadSeat: 0 });
  assert.equal(canPass(state, 0), false);
  assert.throws(() => pass(state, 0), /must play/);
});

test('a play must match the size of the trick', () => {
  let state = scriptedRound([
    hand('3d 3c 4h 5s'),
    hand('4d 4c 4h 7s'),
    hand('5d 5c 8h 9s'),
    hand('6d 6c 10h Js'),
  ]);
  state = play(state, 0, hand('3d 3c')).state;
  assert.throws(() => play(state, 1, hand('7s')), /must play 2 cards/i);
  assert.throws(() => play(state, 1, hand('4d 4c 4h')), /must play 2 cards/i);
  assert.throws(() => play(state, 1, hand('4d 7s')), /not a valid combination/);
  state = play(state, 1, hand('4d 4c')).state;
  assert.equal(state.trickOwner, 1);
});

test('a play must beat the current trick', () => {
  let state = scriptedRound([
    hand('4h 5s 6d 7c'),
    hand('4d 4c 8h 9s'),
    hand('5d 5c 10h Js'),
    hand('6c 6h Qd Ks'),
  ]);
  state = play(state, 0, hand('4h')).state;
  assert.throws(() => play(state, 1, hand('4d')), /does not beat/i, 'same rank, lower suit');
  state = play(state, 1, hand('9s')).state;
  assert.throws(() => play(state, 2, hand('5d')), /does not beat/i);
  state = play(state, 2, hand('10h')).state;
  assert.equal(state.trickOwner, 2);
});

test('three passes clear the trick and hand the lead back to its owner', () => {
  let state = scriptedRound([
    hand('3d 4c 5h 6s'),
    hand('7d 8c 9h 10s'),
    hand('Jd Qc Kh As'),
    hand('2d 2c 2h 2s'),
  ]);
  state = play(state, 0, hand('3d')).state;
  assert.equal(state.turn, 1);
  state = pass(state, 1).state;
  state = pass(state, 2).state;
  const result = pass(state, 3);
  assert.ok(result.events.some((e) => e.type === 'trickClear' && e.seat === 0));
  state = result.state;
  assert.equal(state.trick, null);
  assert.equal(state.turn, 0, 'the trick owner leads again');
  assert.deepEqual(state.passed, [false, false, false, false], 'passes reset');
});

test('a player who passed is skipped until the trick clears', () => {
  let state = scriptedRound([
    hand('3d 4c 5h 6s'),
    hand('7d 8c 9h 10s'),
    hand('Jd Qc Kh As'),
    hand('2d 2c 2h 2s'),
  ]);
  state = play(state, 0, hand('3d')).state;
  state = pass(state, 1).state;
  state = play(state, 2, hand('Jd')).state;
  assert.equal(state.turn, 3, 'seat 1 is skipped');
  state = play(state, 3, hand('2d')).state;
  assert.equal(state.turn, 0, 'seat 1 is still out of this trick');
});

test('emptying a hand ends the round immediately', () => {
  let state = scriptedRound([
    hand('3d 3c'),
    hand('4d 4c 5h'),
    hand('5d 5c 6h'),
    hand('6d 6c 7h'),
  ]);
  const result = play(state, 0, hand('3d 3c'));
  state = result.state;
  assert.ok(state.finished);
  assert.equal(state.winner, 0);
  assert.equal(state.turn, null);
  const end = result.events.find((e) => e.type === 'roundEnd');
  assert.deepEqual(end.cardsLeft, [0, 3, 3, 3]);
  assert.deepEqual(end.scores, [0, 3, 3, 3]);
  assert.throws(() => play(state, 1, hand('4d 4c')), /already over/);
});

test('the player view never leaks another player\'s hand', () => {
  const state = startRound({ seed: 42 });
  const view = viewRound(state, 1);
  assert.deepEqual(view.hand, state.hands[1]);
  assert.deepEqual(view.counts, [13, 13, 13, 13]);
  const serialized = JSON.stringify(view);
  for (const seat of [0, 2, 3]) {
    for (const card of state.hands[seat]) {
      if (state.hands[1].includes(card)) continue;
      assert.ok(
        !JSON.parse(serialized).hand.includes(card),
        'other hands must not appear in a player view',
      );
    }
  }
});

test('a play of cards not held is rejected', () => {
  const state = scriptedRound([hand('3d 3c'), hand('4d 4c'), hand('5d 5c'), hand('6d 6c')]);
  assert.throws(() => play(state, 0, [card('As')]), /do not hold/);
});
