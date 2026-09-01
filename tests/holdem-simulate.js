// Soak test: play whole poker tournaments with bots only and assert the engine
// never deadlocks, never invents or loses a chip, and always crowns a winner.

import { act, legalActions, totalPot } from '../shared/holdem/engine.js';
import { chooseAction } from '../shared/holdem/bot.js';
import {
  createTournament,
  beginHand,
  finishHand,
  aliveSeats,
} from '../shared/holdem/tournament.js';

const TOURNAMENTS = Number(process.argv[2] || 100);
const SEATS = Number(process.argv[3] || 4);
const DIFFICULTIES = ['normal', 'normal', 'easy', 'normal', 'easy', 'normal'];
const MAX_HANDS = 500;
const MAX_ACTIONS = 400;

let longestTournament = 0;
let biggestHand = 0;
const wins = new Array(SEATS).fill(0);
let totalHands = 0;

for (let t = 0; t < TOURNAMENTS; t++) {
  const startingChips = 1000;
  let tournament = createTournament({ seats: SEATS, startingChips, speed: 'turbo', button: t % SEATS });
  const bank = startingChips * SEATS;
  let hands = 0;

  while (!tournament.finished) {
    if (++hands > MAX_HANDS) throw new Error(`tournament ${t} never ended`);
    const seed = t * 10007 + hands;
    const begun = beginHand(tournament, seed);
    let hand = begun.hand;
    tournament = begun.tournament;

    let actions = 0;
    while (!hand.complete) {
      if (++actions > MAX_ACTIONS) throw new Error(`hand ${hands} of tournament ${t} never ended`);
      const seat = hand.turn;
      if (seat === null || seat === undefined) throw new Error('no player on turn in a live hand');

      const legal = legalActions(hand, seat);
      const action = chooseAction(hand, seat, DIFFICULTIES[seat % DIFFICULTIES.length]);

      // Every action a bot returns has to be one the rules allow.
      if (action.type === 'check' && !legal.canCheck) throw new Error('bot checked into a bet');
      if (action.type === 'call' && !legal.canCall) throw new Error('bot called nothing');
      if ((action.type === 'raise' || action.type === 'allIn') && !legal.canRaise) {
        throw new Error('bot raised when it could not');
      }
      if (action.type === 'raise' && (action.amount < legal.minRaiseTo || action.amount > legal.maxRaiseTo)) {
        throw new Error(`bot raised to an illegal ${action.amount}`);
      }

      const before = hand.players.reduce((sum, p) => sum + p.stack, 0) + totalPot(hand);
      hand = act(hand, seat, action).state;
      const after = hand.players.reduce((sum, p) => sum + p.stack, 0)
        + (hand.complete ? 0 : totalPot(hand));
      if (before !== after) throw new Error(`chips changed during a hand: ${before} -> ${after}`);
      biggestHand = Math.max(biggestHand, actions);
    }

    if (hand.winners.length === 0) throw new Error('a finished hand has no winner');
    const paid = hand.payouts.reduce((sum, n) => sum + n, 0);
    if (paid !== totalPot(hand)) throw new Error(`pot ${totalPot(hand)} paid out as ${paid}`);

    const result = finishHand(tournament, hand);
    tournament = result.tournament;

    const chips = tournament.stacks.reduce((sum, n) => sum + n, 0);
    if (chips !== bank) throw new Error(`chip count drifted: ${chips} instead of ${bank}`);
  }

  totalHands += hands;
  longestTournament = Math.max(longestTournament, hands);
  if (tournament.winner === null) throw new Error('tournament ended without a winner');
  if (tournament.stacks[tournament.winner] !== bank) throw new Error('the winner does not hold every chip');
  if (aliveSeats(tournament).length !== 1) throw new Error('more than one player survived');
  const places = tournament.placements.filter((p) => p !== null).sort((a, b) => a - b);
  if (places.join(',') !== Array.from({ length: SEATS }, (_, i) => i + 1).join(',')) {
    throw new Error(`placements are not 1..${SEATS}: ${places.join(',')}`);
  }
  wins[tournament.winner] += 1;
}

console.log(`ok - ${TOURNAMENTS} tournaments (${SEATS} seats) completed`);
console.log(`     ${totalHands} hands total, longest tournament ${longestTournament} hands`);
console.log(`     most actions in one hand: ${biggestHand}`);
console.log(`     wins by seat (seats 2 and 4 are easy bots): ${wins.join(', ')}`);
