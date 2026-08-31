// Computer players.
//
// `easy`   - always plays the smallest legal move it can find, otherwise passes.
// `normal` - a heuristic player: it plays the cheapest move that wins the
//            trick, avoids orphaning cards out of its pairs/triples, hangs on
//            to 2s and aces while the table is still full of cards, dumps its
//            biggest combinations when it leads, and stops holding back once
//            somebody is close to going out.

import { rankOf, RANKS } from './cards.js';
import { movesFor, canPass } from './engine.js';

export const DIFFICULTIES = ['easy', 'normal'];
export const DEFAULT_DIFFICULTY = 'normal';

const RANK_TWO = RANKS.indexOf('2');
const RANK_ACE = RANKS.indexOf('A');

/** Highest rank index contained in a combination. */
const topRank = (combo) => rankOf(combo.cards[combo.cards.length - 1]);

function countsByRank(hand) {
  const counts = new Map();
  for (const card of hand) {
    const r = rankOf(card);
    counts.set(r, (counts.get(r) || 0) + 1);
  }
  return counts;
}

/**
 * How much structure a move destroys: leaving a single card behind from a pair
 * or a triple is wasteful, and breaking a four-of-a-kind is worse.
 */
function breakPenalty(combo, hand) {
  const inHand = countsByRank(hand);
  const used = new Map();
  for (const card of combo.cards) {
    const r = rankOf(card);
    used.set(r, (used.get(r) || 0) + 1);
  }
  let penalty = 0;
  for (const [rank, count] of used) {
    const held = inHand.get(rank) || 0;
    const left = held - count;
    if (held >= 2 && left === 1) penalty += 1;
    if (held === 4 && count < 4) penalty += 2;
  }
  return penalty;
}

/**
 * Cost of spending control cards. A 2 is the strongest card in the game, so
 * burning one is expensive even inside a five-card hand - without this the bot
 * happily opens with a full house of 2s just because it sheds five cards.
 */
function controlPenalty(combo) {
  let penalty = 0;
  for (const card of combo.cards) {
    const rank = rankOf(card);
    if (rank === RANK_TWO) penalty += combo.size <= 3 ? 8 : 4;
    else if (rank === RANK_ACE && combo.size === 1) penalty += 4;
  }
  return penalty;
}

const answerCost = (combo, hand) =>
  breakPenalty(combo, hand) * 6 + controlPenalty(combo) + topRank(combo) * 0.5 + combo.category * 0.3;

const leadCost = (combo, hand) => answerCost(combo, hand) - combo.size * 2.5;

const strengthOf = (combo) => combo.category * 1000 + combo.key;

function pickEasy(moves) {
  return moves.reduce((best, combo) => {
    if (!best) return combo;
    if (combo.size !== best.size) return combo.size < best.size ? combo : best;
    return strengthOf(combo) < strengthOf(best) ? combo : best;
  }, null);
}

function minBy(items, score) {
  let best = null;
  let bestScore = Infinity;
  for (const item of items) {
    const value = score(item);
    if (value < bestScore) {
      best = item;
      bestScore = value;
    }
  }
  return { best, bestScore };
}

/**
 * Decide what a bot in `seat` should do given the authoritative round state.
 * Always returns a legal action: `{ action: 'play', cards }` or `{ action: 'pass' }`.
 */
export function chooseMove(state, seat, difficulty = DEFAULT_DIFFICULTY) {
  const moves = movesFor(state, seat);
  if (moves.length === 0) return { action: 'pass' };

  const hand = state.hands[seat];

  // Going out now always wins the round: never think twice about it.
  const finisher = moves.find((combo) => combo.size === hand.length);
  if (finisher) return { action: 'play', cards: finisher.cards };

  if (difficulty === 'easy') {
    const combo = pickEasy(moves);
    return { action: 'play', cards: combo.cards };
  }

  const opponentCards = state.hands
    .map((h, i) => (i === seat ? Infinity : h.length))
    .filter((n) => Number.isFinite(n));
  const closestOpponent = Math.min(...opponentCards);
  const urgent = closestOpponent <= 3 || hand.length <= 5;

  if (state.trick === null) {
    // Leading. When an opponent is one or two cards from home, lead something
    // they are unlikely to beat; otherwise shed as many low cards as possible.
    if (closestOpponent <= 2) {
      const strongest = moves.reduce((best, combo) => {
        if (!best) return combo;
        const diff = strengthOf(combo) - strengthOf(best);
        if (diff !== 0) return diff > 0 ? combo : best;
        return combo.size > best.size ? combo : best;
      }, null);
      return { action: 'play', cards: strongest.cards };
    }
    const { best } = minBy(moves, (combo) => leadCost(combo, hand));
    return { action: 'play', cards: best.cards };
  }

  // Answering a trick.
  const { best, bestScore } = minBy(moves, (combo) => answerCost(combo, hand));
  if (!urgent && bestScore >= 8 && canPass(state, seat)) {
    return { action: 'pass' };
  }
  return { action: 'play', cards: best.cards };
}
