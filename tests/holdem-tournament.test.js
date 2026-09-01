import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createTournament,
  beginHand,
  finishHand,
  blindsFor,
  handsUntilRaise,
  aliveSeats,
  standings,
  SPEEDS,
  DEFAULT_STARTING_CHIPS,
} from '../shared/holdem/tournament.js';

/** A finished hand shaped the way the engine leaves one. */
const handWith = (stacks) => ({ players: stacks.map((stack) => ({ stack })) });

test('everyone starts with the same stack', () => {
  const tournament = createTournament({ seats: 5, startingChips: 2000 });
  assert.deepEqual(tournament.stacks, [2000, 2000, 2000, 2000, 2000]);
  assert.deepEqual(aliveSeats(tournament), [0, 1, 2, 3, 4]);
  assert.equal(tournament.finished, false);
  assert.equal(tournament.handNumber, 0);
});

test('blinds start small and scale with the starting stack', () => {
  const standard = createTournament({ startingChips: DEFAULT_STARTING_CHIPS });
  assert.deepEqual(blindsFor(standard), { small: 10, big: 20, level: 1, isLast: false });

  const deep = createTournament({ startingChips: 5000 });
  assert.deepEqual(blindsFor(deep), { small: 50, big: 100, level: 1, isLast: false });

  const short = createTournament({ startingChips: 500 });
  assert.deepEqual(blindsFor(short), { small: 5, big: 10, level: 1, isLast: false });
});

test('the blinds go up once a level is played out', () => {
  const speed = SPEEDS.turbo.handsPerLevel;
  let tournament = createTournament({ seats: 3, speed: 'turbo' });
  assert.equal(handsUntilRaise(tournament), speed);

  const level1 = blindsFor(tournament);
  for (let hand = 0; hand < speed; hand++) {
    const begun = beginHand(tournament, hand + 1);
    tournament = finishHand(begun.tournament, handWith([1200, 900, 900])).tournament;
  }
  const level2 = blindsFor(tournament);
  assert.equal(tournament.level, 1);
  assert.ok(level2.big > level1.big, 'the big blind went up');
});

test('the blinds stop climbing at the top of the ladder', () => {
  const tournament = { ...createTournament(), level: 99 };
  const blinds = blindsFor(tournament);
  assert.equal(blinds.isLast, true);
  assert.ok(blinds.big > 0);
});

test('the button moves to the next player who still has chips', () => {
  let tournament = createTournament({ seats: 4, button: 0 });
  const first = beginHand(tournament, 1);
  assert.equal(first.tournament.button, 0, 'the first hand uses the button it was given');

  // Seat 1 busts, so the button should skip over them next time.
  tournament = finishHand(first.tournament, handWith([1500, 0, 1000, 1500])).tournament;
  const second = beginHand(tournament, 2);
  assert.equal(second.tournament.button, 2);
  assert.equal(second.hand.players[1].inHand, false, 'a busted seat is dealt out');
});

test('busting out fills in the finishing places from the bottom', () => {
  let tournament = createTournament({ seats: 4 });
  let begun = beginHand(tournament, 1);
  let result = finishHand(begun.tournament, handWith([2000, 0, 1000, 1000]));
  assert.deepEqual(result.busted, [1]);
  assert.equal(result.tournament.placements[1], 4, 'first out finishes last');
  assert.equal(result.finished, false);

  begun = beginHand(result.tournament, 2);
  result = finishHand(begun.tournament, handWith([3000, 0, 0, 1000]));
  assert.deepEqual(result.busted, [2]);
  assert.equal(result.tournament.placements[2], 3);

  begun = beginHand(result.tournament, 3);
  result = finishHand(begun.tournament, handWith([4000, 0, 0, 0]));
  assert.equal(result.finished, true);
  assert.equal(result.winner, 0);
  assert.deepEqual(result.tournament.placements, [1, 4, 3, 2]);
});

test('when two players bust in one hand the bigger stack finishes higher', () => {
  let tournament = createTournament({ seats: 4 });
  tournament = { ...tournament, stacks: [2000, 800, 1200, 0], placements: [null, null, null, 4] };
  const begun = beginHand(tournament, 1);
  const result = finishHand(begun.tournament, handWith([4000, 0, 0, 0]));

  assert.deepEqual(result.busted, [2, 1], 'the 1200 stack outlasted the 800');
  assert.equal(result.tournament.placements[2], 2);
  assert.equal(result.tournament.placements[1], 3);
  assert.equal(result.tournament.winner, 0);
  assert.deepEqual(result.tournament.placements, [1, 3, 2, 4]);
});

test('standings put the chip leader on top and the busted at the bottom', () => {
  const tournament = {
    ...createTournament({ seats: 4 }),
    stacks: [500, 2500, 0, 1000],
    placements: [null, null, 4, null],
  };
  const table = standings(tournament);
  assert.deepEqual(table.map((row) => row.seat), [1, 3, 0, 2]);
  assert.equal(table[0].chips, 2500);
  assert.equal(table[3].place, 4);
});

test('a hand cannot be dealt to fewer than two players', () => {
  const tournament = { ...createTournament({ seats: 4 }), stacks: [4000, 0, 0, 0] };
  assert.throws(() => beginHand(tournament, 1), /at least two/);
  const over = { ...tournament, finished: true };
  assert.throws(() => beginHand(over, 1), /already over/);
});
