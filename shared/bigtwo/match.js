// A match is 10 rounds. This module owns only the round-to-round bookkeeping;
// the per-round card play lives in engine.js.

import { startRound, SEAT_COUNT } from './engine.js';
import { roundScores, totals, matchStandings, TOTAL_ROUNDS } from './scoring.js';

export function createMatch({ rounds = TOTAL_ROUNDS, seats = SEAT_COUNT } = {}) {
  return {
    seats,
    totalRounds: rounds,
    roundNumber: 0,
    roundScores: [],
    roundWinners: [],
    complete: false,
  };
}

/** Seed the next round and return `{ match, round }`. */
export function beginRound(match, seed) {
  const leadSeat = match.roundNumber === 0 ? null : match.roundWinners[match.roundWinners.length - 1];
  const round = startRound({ seed, leadSeat, seats: match.seats });
  return {
    match: { ...match, roundNumber: match.roundNumber + 1 },
    round,
  };
}

/** Record a finished round's result onto the match. */
export function finishRound(match, roundState) {
  const cardsLeft = roundState.hands.map((h) => h.length);
  const scores = roundScores(cardsLeft);
  const next = {
    ...match,
    roundScores: [...match.roundScores, scores],
    roundWinners: [...match.roundWinners, roundState.winner],
  };
  next.complete = next.roundScores.length >= next.totalRounds;
  return { match: next, scores, cardsLeft };
}

export function matchTotals(match) {
  return totals(match.roundScores, match.seats);
}

export function matchResult(match) {
  return matchStandings(match.roundScores, match.seats);
}

export { TOTAL_ROUNDS };
