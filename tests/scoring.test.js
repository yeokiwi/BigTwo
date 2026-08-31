import test from 'node:test';
import assert from 'node:assert/strict';
import { penaltyFor, multiplierFor, roundScores, totals, matchStandings, TOTAL_ROUNDS } from '../shared/bigtwo/scoring.js';
import { createMatch, beginRound, finishRound, matchResult } from '../shared/bigtwo/match.js';

test('penalty multipliers kick in at 10 and 13 cards', () => {
  assert.equal(multiplierFor(0), 1);
  assert.equal(multiplierFor(9), 1);
  assert.equal(multiplierFor(10), 2);
  assert.equal(multiplierFor(12), 2);
  assert.equal(multiplierFor(13), 3);

  assert.equal(penaltyFor(0), 0, 'the winner scores nothing');
  assert.equal(penaltyFor(1), 1);
  assert.equal(penaltyFor(9), 9);
  assert.equal(penaltyFor(10), 20);
  assert.equal(penaltyFor(12), 24);
  assert.equal(penaltyFor(13), 39);
});

test('round scores follow the leftover cards', () => {
  assert.deepEqual(roundScores([0, 4, 10, 13]), [0, 4, 20, 39]);
});

test('totals add up across rounds', () => {
  const rounds = [
    [0, 4, 20, 39],
    [5, 0, 3, 2],
  ];
  assert.deepEqual(totals(rounds), [5, 4, 23, 41]);
});

test('the lowest total wins the match', () => {
  const rounds = [
    [0, 4, 20, 39],
    [5, 0, 3, 2],
  ];
  const { winners, standings } = matchStandings(rounds);
  assert.deepEqual(winners, [1]);
  assert.equal(standings[0].seat, 1);
  assert.equal(standings[0].points, 4);
  assert.deepEqual(standings.map((s) => s.place), [1, 2, 3, 4]);
});

test('ties on points are broken by rounds won', () => {
  const rounds = [
    [0, 1, 5, 5],
    [0, 1, 5, 5],
    [4, 2, 0, 5],
  ];
  // Seats 0 and 1 both total 4 points, but seat 0 won two rounds and seat 1 none.
  const { standings, winners, totals: sums } = matchStandings(rounds);
  assert.deepEqual(sums, [4, 4, 10, 15]);
  assert.deepEqual(winners, [0]);
  assert.equal(standings[0].seat, 0);
  assert.equal(standings[0].wins, 2);
  assert.equal(standings[1].seat, 1);
  assert.equal(standings[1].place, 2);
});

test('players level on points and wins share the place', () => {
  const rounds = [[0, 0, 5, 5]];
  const { winners, standings } = matchStandings(rounds);
  assert.deepEqual(winners.sort(), [0, 1]);
  assert.deepEqual(standings.map((s) => s.place), [1, 1, 3, 3]);
});

test('a match runs exactly ten rounds', () => {
  let match = createMatch();
  assert.equal(match.totalRounds, TOTAL_ROUNDS);
  let guard = 0;
  while (!match.complete) {
    if (++guard > 50) throw new Error('match never completed');
    const begun = beginRound(match, guard);
    // Force a result: seat (round-1) % 4 goes out with everyone else holding 5.
    const winner = (begun.match.roundNumber - 1) % 4;
    const fakeRound = {
      ...begun.round,
      winner,
      finished: true,
      hands: begun.round.hands.map((h, i) => (i === winner ? [] : h.slice(0, 5))),
    };
    match = finishRound(begun.match, fakeRound).match;
  }
  assert.equal(match.roundNumber, TOTAL_ROUNDS);
  assert.equal(match.roundScores.length, TOTAL_ROUNDS);
  assert.equal(matchResult(match).winners.length >= 1, true);
});

test('the winner of a round leads the next one', () => {
  let match = createMatch();
  const first = beginRound(match, 1);
  const finished = { ...first.round, winner: 2, finished: true, hands: [[1], [2], [], [3]] };
  match = finishRound(first.match, finished).match;
  const second = beginRound(match, 2);
  assert.equal(second.round.turn, 2);
  assert.equal(second.round.requiredCard, null);
});
