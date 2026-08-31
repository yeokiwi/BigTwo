// Not part of the test suite: a quick strength check of normal vs easy bots.
import { play, pass, requiredCardFor } from '../shared/bigtwo/engine.js';
import { chooseMove } from '../shared/bigtwo/bot.js';
import { createMatch, beginRound, finishRound, matchTotals } from '../shared/bigtwo/match.js';

const setup = (process.argv[2] || 'normal,easy,easy,easy').split(',');
const MATCHES = Number(process.argv[3] || 200);
const points = [0, 0, 0, 0];
const wins = [0, 0, 0, 0];

for (let m = 0; m < MATCHES; m++) {
  let match = createMatch();
  while (!match.complete) {
    const begun = beginRound(match, m * 977 + match.roundNumber);
    let round = begun.round;
    while (!round.finished) {
      const seat = round.turn;
      const move = chooseMove(round, seat, setup[seat]);
      round = move.action === 'play' ? play(round, seat, move.cards).state : pass(round, seat).state;
    }
    round.hands.forEach((h, i) => { if (h.length === 0) wins[i]++; });
    match = finishRound(begun.match, round).match;
  }
  matchTotals(match).forEach((p, i) => { points[i] += p; });
}
console.log('seats      :', setup.join(', '));
console.log('avg points :', points.map((p) => (p / MATCHES).toFixed(1)).join(', '), '(lower is better)');
console.log('rounds won :', wins.join(', '));
