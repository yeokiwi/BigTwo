// Soak test: play whole matches with bots only and assert the rules engine
// never deadlocks, never loses a card and always produces exactly one winner.

import { play, pass, SEAT_COUNT } from '../shared/bigtwo/engine.js';
import { chooseMove } from '../shared/bigtwo/bot.js';
import {
  createMatch,
  beginRound,
  finishRound,
  matchResult,
  DEFAULT_ROUNDS,
} from '../shared/bigtwo/match.js';
import { validatePlay } from '../shared/bigtwo/rules.js';
import { requiredCardFor } from '../shared/bigtwo/engine.js';

const MATCHES = Number(process.argv[2] || 200);
const DIFFICULTIES = ['normal', 'normal', 'easy', 'normal'];
const MAX_TURNS = 5000;

function playRound(state, seed) {
  let round = state;
  let turns = 0;
  while (!round.finished) {
    if (++turns > MAX_TURNS) throw new Error(`round did not terminate (seed ${seed})`);

    const total = round.hands.reduce((n, h) => n + h.length, 0);
    const played = round.history
      .filter((h) => h.type === 'play')
      .reduce((n, h) => n + h.cards.length, 0);
    if (total + played !== 52) throw new Error(`card leak: ${total} + ${played} (seed ${seed})`);

    const seat = round.turn;
    const move = chooseMove(round, seat, DIFFICULTIES[seat]);
    if (move.action === 'play') {
      const check = validatePlay(round.hands[seat], move.cards, round.trick, requiredCardFor(round, seat));
      if (!check.ok) throw new Error(`bot produced an illegal move: ${check.error} (seed ${seed})`);
      round = play(round, seat, move.cards).state;
    } else {
      round = pass(round, seat).state;
    }
  }
  return round;
}

let worstTurns = 0;
const winCounts = new Array(SEAT_COUNT).fill(0);

for (let m = 0; m < MATCHES; m++) {
  let match = createMatch();
  while (!match.complete) {
    const seed = m * 1000 + match.roundNumber;
    const begun = beginRound(match, seed);
    const finished = playRound(begun.round, seed);
    if (finished.winner === null) throw new Error('round finished without a winner');
    if (finished.hands[finished.winner].length !== 0) throw new Error('winner still holds cards');
    worstTurns = Math.max(worstTurns, finished.history.length);
    match = finishRound(begun.match, finished).match;
  }
  if (match.roundScores.length !== match.totalRounds) {
    throw new Error(`match ran ${match.roundScores.length} of ${match.totalRounds} rounds`);
  }
  const result = matchResult(match);
  if (result.winners.length < 1) throw new Error('match produced no winner');
  for (const seat of result.winners) winCounts[seat] += 1;
}

console.log(`ok - ${MATCHES} matches x ${DEFAULT_ROUNDS} rounds completed`);
console.log(`     longest round: ${worstTurns} turns`);
console.log(`     match wins by seat (seat 2 is the easy bot): ${winCounts.join(', ')}`);
