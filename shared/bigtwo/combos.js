// Combination classification and comparison.

import { rankOf, suitOf, sortCards, RANKS } from './cards.js';

export const SINGLE = 'single';
export const PAIR = 'pair';
export const TRIPLE = 'triple';
export const STRAIGHT = 'straight';
export const FLUSH = 'flush';
export const FULL_HOUSE = 'fullHouse';
export const FOUR_OF_A_KIND = 'fourOfAKind';
export const STRAIGHT_FLUSH = 'straightFlush';

/** Relative strength of the five-card categories. */
export const CATEGORY_ORDER = {
  [STRAIGHT]: 1,
  [FLUSH]: 2,
  [FULL_HOUSE]: 3,
  [FOUR_OF_A_KIND]: 4,
  [STRAIGHT_FLUSH]: 5,
};

export const COMBO_LABELS = {
  [SINGLE]: 'Single',
  [PAIR]: 'Pair',
  [TRIPLE]: 'Triple',
  [STRAIGHT]: 'Straight',
  [FLUSH]: 'Flush',
  [FULL_HOUSE]: 'Full House',
  [FOUR_OF_A_KIND]: 'Four of a Kind',
  [STRAIGHT_FLUSH]: 'Straight Flush',
};

/** The highest rank index that may appear inside a straight (A). A `2` may not. */
const MAX_STRAIGHT_RANK = RANKS.indexOf('A');

function rankCounts(cards) {
  const counts = new Map();
  for (const card of cards) {
    const r = rankOf(card);
    counts.set(r, (counts.get(r) || 0) + 1);
  }
  return counts;
}

function isStraight(sorted) {
  const ranks = sorted.map(rankOf);
  for (let i = 0; i < ranks.length; i++) {
    if (ranks[i] > MAX_STRAIGHT_RANK) return false;
    if (i > 0 && ranks[i] !== ranks[i - 1] + 1) return false;
  }
  return true;
}

const isFlush = (sorted) => sorted.every((c) => suitOf(c) === suitOf(sorted[0]));

/**
 * Classify a set of cards into a playable Big Two combination.
 *
 * Returns `{ type, size, category, key, cards }` or `null` when the cards do
 * not form a legal combination. `category` is the five-card strength class
 * (0 for 1-3 card combos) and `key` orders two combos of the same category.
 */
export function classify(cards) {
  if (!Array.isArray(cards) || cards.length === 0) return null;
  const unique = new Set(cards);
  if (unique.size !== cards.length) return null;
  if (cards.some((c) => !Number.isInteger(c) || c < 0 || c > 51)) return null;

  const sorted = sortCards(cards);
  const high = sorted[sorted.length - 1];
  const counts = rankCounts(sorted);

  const make = (type, key) => ({
    type,
    size: sorted.length,
    category: CATEGORY_ORDER[type] || 0,
    key,
    cards: sorted,
  });

  switch (sorted.length) {
    case 1:
      // Singles compare by rank then suit, which is just the card value.
      return make(SINGLE, high);
    case 2:
      if (counts.size !== 1) return null;
      return make(PAIR, high);
    case 3:
      if (counts.size !== 1) return null;
      return make(TRIPLE, rankOf(high));
    case 5: {
      const straight = isStraight(sorted);
      const flush = isFlush(sorted);
      if (straight && flush) return make(STRAIGHT_FLUSH, high);
      if (straight) return make(STRAIGHT, high);
      if (flush) {
        // Flushes compare by suit first, then by the highest card's rank.
        return make(FLUSH, suitOf(high) * 13 + rankOf(high));
      }
      for (const [rank, count] of counts) {
        if (count === 4) return make(FOUR_OF_A_KIND, rank);
        if (count === 3 && counts.size === 2) return make(FULL_HOUSE, rank);
      }
      return null;
    }
    default:
      return null;
  }
}

/**
 * Does combo `a` beat combo `b`? Combinations must be the same size; within
 * five-card plays a stronger category always wins.
 */
export function beats(a, b) {
  if (!a) return false;
  if (!b) return true;
  if (a.size !== b.size) return false;
  if (a.category !== b.category) return a.category > b.category;
  return a.key > b.key;
}

/** Convenience wrapper used by the UI to describe a selection. */
export function describe(combo) {
  return combo ? COMBO_LABELS[combo.type] : null;
}
