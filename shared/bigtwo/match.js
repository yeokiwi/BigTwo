// A match is a fixed number of rounds - ten by default, but the host picks the
// length before the game starts. This module owns only the round-to-round
// bookkeeping; the per-round card play lives in engine.js.

import { startRound, SEAT_COUNT } from './engine.js';
import { roundScores, totals, matchStandings } from './scoring.js';

export const DEFAULT_ROUNDS = 10;
export const MIN_ROUNDS = 1;
export const MAX_ROUNDS = 20;

/** The lengths offered in the lobby. Any value in range is still accepted. */
export const ROUND_OPTIONS = [3, 5, 10, 15, 20];

/**
 * Coerce a requested match length into a whole number of rounds inside the
 * supported range, or null when it is not a usable number at all.
 */
export function normalizeRounds(value) {
  const rounds = Math.floor(Number(value));
  if (!Number.isFinite(rounds)) return null;
  if (rounds < MIN_ROUNDS || rounds > MAX_ROUNDS) return null;
  return rounds;
}

export function createMatch({ rounds = DEFAULT_ROUNDS, seats = SEAT_COUNT } = {}) {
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

