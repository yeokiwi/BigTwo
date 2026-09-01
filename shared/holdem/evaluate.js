// Poker hand evaluation: the best five-card hand out of five, six or seven.

import { rankOf, suitOf, RANKS } from './cards.js';

export const HIGH_CARD = 0;
export const PAIR = 1;
export const TWO_PAIR = 2;
export const THREE_OF_A_KIND = 3;
export const STRAIGHT = 4;
export const FLUSH = 5;
export const FULL_HOUSE = 6;
export const FOUR_OF_A_KIND = 7;
export const STRAIGHT_FLUSH = 8;

export const CATEGORY_NAMES = [
  'High Card',
  'Pair',
  'Two Pair',
  'Three of a Kind',
  'Straight',
  'Flush',
  'Full House',
  'Four of a Kind',
  'Straight Flush',
];

const RANK_FIVE = RANKS.indexOf('5');
const RANK_ACE = RANKS.indexOf('A');

/**
 * Pack a category and its five tie-break ranks into one comparable integer.
 * Every category always contributes exactly five values, so a plain numeric
 * comparison decides any two hands.
 */
function pack(category, ranks) {
  let score = category;
  for (let i = 0; i < 5; i++) score = score * 13 + (ranks[i] ?? 0);
  return score;
}

/** Straight high card for a set of distinct ranks, or -1 when there is none. */
function straightHigh(distinctDesc) {
  for (let i = 0; i + 4 < distinctDesc.length; i++) {
    if (distinctDesc[i] - distinctDesc[i + 4] === 4) return distinctDesc[i];
  }
  // The wheel: A-2-3-4-5, where the ace plays low and the straight is 5-high.
  const wheel = [RANK_ACE, 3, 2, 1, 0];
  if (wheel.every((rank) => distinctDesc.includes(rank))) return RANK_FIVE;
  return -1;
}

/** Evaluate exactly five cards. */
export function evaluateFive(cards) {
  const ranks = cards.map(rankOf).sort((a, b) => b - a);
  const flush = cards.every((c) => suitOf(c) === suitOf(cards[0]));
  const distinct = [...new Set(ranks)];
  const high = straightHigh(distinct);

  if (flush && high >= 0) return { category: STRAIGHT_FLUSH, ranks: [high], score: pack(STRAIGHT_FLUSH, [high]) };

  // Group ranks by how many times they appear: count first, then rank.
  const counts = new Map();
  for (const rank of ranks) counts.set(rank, (counts.get(rank) || 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const shape = groups.map(([, count]) => count).join('');
  const byGroup = groups.map(([rank]) => rank);

  let category;
  let tiebreak;
  if (shape.startsWith('4')) {
    category = FOUR_OF_A_KIND;
    tiebreak = byGroup;
  } else if (shape === '32') {
    category = FULL_HOUSE;
    tiebreak = byGroup;
  } else if (flush) {
    category = FLUSH;
    tiebreak = ranks;
  } else if (high >= 0) {
    category = STRAIGHT;
    tiebreak = [high];
  } else if (shape.startsWith('3')) {
    category = THREE_OF_A_KIND;
    tiebreak = byGroup;
  } else if (shape.startsWith('22')) {
    category = TWO_PAIR;
    tiebreak = byGroup;
  } else if (shape.startsWith('2')) {
    category = PAIR;
    tiebreak = byGroup;
  } else {
    category = HIGH_CARD;
    tiebreak = ranks;
  }

  return { category, ranks: tiebreak, score: pack(category, tiebreak) };
}

/** All k-sized subsets of `arr`. */
function* combinations(arr, k) {
  const n = arr.length;
  if (k > n || k <= 0) return;
  const idx = Array.from({ length: k }, (_, i) => i);
  while (true) {
    yield idx.map((i) => arr[i]);
    let i = k - 1;
    while (i >= 0 && idx[i] === n - k + i) i--;
    if (i < 0) return;
    idx[i]++;
    for (let j = i + 1; j < k; j++) idx[j] = idx[j - 1] + 1;
  }
}

/**
 * The best five-card hand available from `cards` (typically two hole cards plus
 * up to five community cards). Returns the score, the category, the five cards
 * that make the hand, and a readable description.
 */
export function evaluate(cards) {
  if (cards.length < 5) throw new Error('need at least five cards to evaluate');
  let best = null;
  for (const five of combinations(cards, 5)) {
    const result = evaluateFive(five);
    if (!best || result.score > best.score) best = { ...result, cards: five };
  }
  return { ...best, name: describe(best) };
}

const PLURAL_NAMES = [
  'Twos', 'Threes', 'Fours', 'Fives', 'Sixes', 'Sevens', 'Eights', 'Nines',
  'Tens', 'Jacks', 'Queens', 'Kings', 'Aces',
];

const label = (rank) => RANKS[rank];
const plural = (rank) => PLURAL_NAMES[rank];

export function describe(result) {
  const [a, b] = result.ranks;
  switch (result.category) {
    case STRAIGHT_FLUSH:
      return a === RANK_ACE ? 'Royal Flush' : `Straight Flush, ${label(a)} high`;
    case FOUR_OF_A_KIND:
      return `Four ${plural(a)}`;
    case FULL_HOUSE:
      return `Full House, ${plural(a)} over ${plural(b)}`;
    case FLUSH:
      return `Flush, ${label(a)} high`;
    case STRAIGHT:
      return `Straight, ${label(a)} high`;
    case THREE_OF_A_KIND:
      return `Three ${plural(a)}`;
    case TWO_PAIR:
      return `Two Pair, ${plural(a)} and ${plural(b)}`;
    case PAIR:
      return `Pair of ${plural(a)}`;
    default:
      return `${label(a)} High`;
  }
}
