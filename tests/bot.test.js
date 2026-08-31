import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseMove } from '../shared/bigtwo/bot.js';
import { play, pass, startRound, requiredCardFor, movesFor } from '../shared/bigtwo/engine.js';
import { validatePlay } from '../shared/bigtwo/rules.js';
import { classify } from '../shared/bigtwo/combos.js';
import { hand } from './helpers.js';

function scripted(hands, turn, extra = {}) {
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
    playCount: 1,
    ...extra,
  };
}

for (const difficulty of ['easy', 'normal']) {
  test(`the ${difficulty} bot only ever produces legal actions`, () => {
    for (let seed = 0; seed < 40; seed++) {
      let state = startRound({ seed });
      let guard = 0;
      while (!state.finished) {
        assert.ok(++guard < 500, 'bot game did not terminate');
        const seat = state.turn;
        const move = chooseMove(state, seat, difficulty);
        if (move.action === 'pass') {
          assert.notEqual(state.trick, null, 'a bot must not pass while leading');
          state = pass(state, seat).state;
        } else {
          const check = validatePlay(
            state.hands[seat],
            move.cards,
            state.trick,
            requiredCardFor(state, seat),
          );
          assert.ok(check.ok, `illegal bot move: ${check.error}`);
          state = play(state, seat, move.cards).state;
        }
      }
      assert.equal(state.hands[state.winner].length, 0);
    }
  });
}

test('a bot passes when it cannot beat the trick', () => {
  const state = scripted(
    [hand('3d 3c 4h 5s'), hand('9d 9c Jh Qs'), hand('10d 10c Kh As'), hand('Jd Jc 2h 2s')],
    0,
    { trick: classify(hand('2d 2c')), trickOwner: 3 },
  );
  assert.equal(movesFor(state, 0).length, 0);
  assert.deepEqual(chooseMove(state, 0, 'normal'), { action: 'pass' });
  assert.deepEqual(chooseMove(state, 0, 'easy'), { action: 'pass' });
});

test('a bot always takes a move that empties its hand', () => {
  const state = scripted(
    [hand('3d 3c'), hand('9d 9c Jh Qs'), hand('10d 10c Kh As'), hand('Jd Jc 2h 2s')],
    0,
    { trick: classify(hand('2d 2c')), trickOwner: 3 },
  );
  // Seat 0's pair of 3s cannot beat a pair of 2s, so it must pass here...
  assert.deepEqual(chooseMove(state, 0, 'normal'), { action: 'pass' });
  // ...but when leading, going out is taken immediately even though it means
  // playing its whole hand.
  const leading = { ...state, trick: null, trickOwner: null };
  assert.deepEqual(chooseMove(leading, 0, 'normal').cards, hand('3d 3c'));
});

test('the easy bot dumps its lowest card when it leads', () => {
  const state = scripted(
    [hand('3d 7c 9h 2s'), hand('4d 4c 5h 6s'), hand('8d 8c Jh Qs'), hand('10d 10c Kh As')],
    0,
  );
  assert.deepEqual(chooseMove(state, 0, 'easy').cards, hand('3d'));
});

test('the normal bot holds back a 2 rather than spending it on a small trick', () => {
  const state = scripted(
    [hand('2s 9d 9c 8h 7s 6d 5c 4h'), hand('3d 3c 4d 4c 5d 5s 6c 7h'), hand('Jd Jc Qh Qs Kd Kc Ah Ad'), hand('10d 10c 8c 8s 7c 6h 5h 4s')],
    0,
    { trick: classify(hand('Ac')), trickOwner: 2 },
  );
  // Only the 2 of spades can win this trick, and with everyone still holding
  // eight cards it is not worth burning.
  assert.deepEqual(chooseMove(state, 0, 'normal'), { action: 'pass' });
});

test('the normal bot stops holding back once an opponent is nearly out', () => {
  const state = scripted(
    [hand('2s 9d 9c 8h 7s 6d 5c 4h'), hand('3d'), hand('Jd Jc Qh Qs Kd Kc Ah Ad'), hand('10d 10c 8c 8s 7c 6h 5h 4s')],
    0,
    { trick: classify(hand('Ac')), trickOwner: 2 },
  );
  assert.deepEqual(chooseMove(state, 0, 'normal').cards, hand('2s'));
});
