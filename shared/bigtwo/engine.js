// Round state machine. Pure: every function returns a new state plus the list
// of events that happened, and never touches sockets, timers or randomness
// beyond the seed it is given.

import { deal, findOpeningSeat, THREE_OF_DIAMONDS } from './cards.js';
import { validatePlay, legalMoves } from './rules.js';
import { roundScores } from './scoring.js';

export const SEAT_COUNT = 4;

const clone = (state) => ({
  ...state,
  hands: state.hands.map((h) => h.slice()),
  passed: state.passed.slice(),
  trick: state.trick ? { ...state.trick, cards: state.trick.cards.slice() } : null,
  history: state.history.slice(),
});

/**
 * Deal a new round.
 *
 * With no `leadSeat` (the first round of a match) the holder of the 3 of
 * diamonds leads and their opening play must contain it. Later rounds are led
 * freely by the previous round's winner.
 */
export function startRound({ seed, leadSeat = null, seats = SEAT_COUNT }) {
  const hands = deal(seed, seats);
  const opener = leadSeat === null ? findOpeningSeat(hands) : leadSeat;
  return {
    seats,
    hands,
    turn: opener,
    leadSeat: opener,
    trick: null,
    trickOwner: null,
    passed: new Array(seats).fill(false),
    requiredCard: leadSeat === null ? THREE_OF_DIAMONDS : null,
    finished: false,
    winner: null,
    history: [],
    playCount: 0,
  };
}

/** The card the player on turn is obliged to include, if any. */
export function requiredCardFor(state, seat) {
  return state.requiredCard !== null && state.turn === seat && state.playCount === 0
    ? state.requiredCard
    : null;
}

export function movesFor(state, seat) {
  if (state.finished || state.turn !== seat) return [];
  return legalMoves(state.hands[seat], state.trick, requiredCardFor(state, seat));
}

/** A player may only pass when they are not the one leading a fresh trick. */
export function canPass(state, seat) {
  return !state.finished && state.turn === seat && state.trick !== null;
}

function nextActiveSeat(state, from) {
  for (let step = 1; step <= state.seats; step++) {
    const seat = (from + step) % state.seats;
    if (!state.passed[seat]) return seat;
  }
  return from;
}

const activeCount = (state) => state.passed.filter((p) => !p).length;

/** Apply a play. Throws `Error` with a user-facing message when illegal. */
export function play(state, seat, cards) {
  if (state.finished) throw new Error('The round is already over.');
  if (state.turn !== seat) throw new Error('It is not your turn.');

  const required = requiredCardFor(state, seat);
  const check = validatePlay(state.hands[seat], cards, state.trick, required);
  if (!check.ok) throw new Error(check.error);

  const next = clone(state);
  const played = check.combo.cards;
  const playedSet = new Set(played);
  next.hands[seat] = next.hands[seat].filter((c) => !playedSet.has(c));
  next.trick = check.combo;
  next.trickOwner = seat;
  next.playCount += 1;
  next.requiredCard = null;
  next.history.push({ seat, type: 'play', cards: played, combo: check.combo.type });

  const events = [{ type: 'play', seat, cards: played, combo: check.combo.type, cardsLeft: next.hands[seat].length }];

  if (next.hands[seat].length === 0) {
    next.finished = true;
    next.winner = seat;
    next.turn = null;
    events.push({
      type: 'roundEnd',
      winner: seat,
      cardsLeft: next.hands.map((h) => h.length),
      scores: roundScores(next.hands.map((h) => h.length)),
    });
    return { state: next, events };
  }

  next.turn = nextActiveSeat(next, seat);
  return { state: next, events };
}

/** Apply a pass. Throws when the player is leading and therefore must play. */
export function pass(state, seat) {
  if (state.finished) throw new Error('The round is already over.');
  if (state.turn !== seat) throw new Error('It is not your turn.');
  if (state.trick === null) throw new Error('You are leading and must play.');

  const next = clone(state);
  next.passed[seat] = true;
  next.history.push({ seat, type: 'pass' });
  const events = [{ type: 'pass', seat }];

  if (activeCount(next) <= 1) {
    // Everyone else folded: the trick clears and its owner leads again.
    const owner = next.trickOwner;
    next.trick = null;
    next.trickOwner = null;
    next.passed = new Array(next.seats).fill(false);
    next.turn = owner;
    events.push({ type: 'trickClear', seat: owner });
  } else {
    next.turn = nextActiveSeat(next, seat);
  }

  return { state: next, events };
}

/** Player-facing view of the round: own hand in full, others as counts only. */
export function viewRound(state, seat) {
  if (!state) return null;
  return {
    turn: state.turn,
    leadSeat: state.leadSeat,
    trick: state.trick
      ? { cards: state.trick.cards, type: state.trick.type, size: state.trick.size }
      : null,
    trickOwner: state.trickOwner,
    passed: state.passed,
    finished: state.finished,
    winner: state.winner,
    requiredCard: state.playCount === 0 ? state.requiredCard : null,
    counts: state.hands.map((h) => h.length),
    hand: seat === null || seat === undefined ? [] : state.hands[seat].slice(),
    lastPlays: state.history.slice(-8),
  };
}
