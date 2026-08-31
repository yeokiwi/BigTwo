// Move legality: which combinations a hand may play against the current trick.

import { classify, beats } from './combos.js';
import { THREE_OF_DIAMONDS } from './cards.js';

/** Every k-sized subset of `arr`, as arrays. */
export function* combinations(arr, k) {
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

const PLAYABLE_SIZES = [1, 2, 3, 5];

/**
 * Every legal combination that can be formed from `hand`.
 * When `size` is given only combinations of that size are enumerated, which is
 * what we want when answering a trick.
 */
export function allCombos(hand, size = null) {
  const sizes = size ? [size] : PLAYABLE_SIZES;
  const out = [];
  for (const k of sizes) {
    for (const subset of combinations(hand, k)) {
      const combo = classify(subset);
      if (combo) out.push(combo);
    }
  }
  return out;
}

/**
 * All combinations from `hand` that may legally be played right now.
 *
 * `trick` is the combination to beat, or null when leading.
 * `mustInclude` is a card the play is required to contain (the 3 of diamonds
 * on the very first play of a round).
 */
export function legalMoves(hand, trick, mustInclude = null) {
  let moves = allCombos(hand, trick ? trick.size : null);
  if (trick) moves = moves.filter((combo) => beats(combo, trick));
  if (mustInclude !== null && mustInclude !== undefined) {
    moves = moves.filter((combo) => combo.cards.includes(mustInclude));
  }
  return moves;
}

/** True when the hand has at least one legal answer to the trick. */
export function hasLegalMove(hand, trick, mustInclude = null) {
  return legalMoves(hand, trick, mustInclude).length > 0;
}

/**
 * Validate a proposed play. Returns `{ ok, combo, error }` so both the server
 * (authoritative) and the client (button state, error text) can use it.
 */
export function validatePlay(hand, cards, trick, mustInclude = null) {
  if (!Array.isArray(cards) || cards.length === 0) {
    return { ok: false, error: 'Select at least one card.' };
  }
  const handSet = new Set(hand);
  if (!cards.every((c) => handSet.has(c))) {
    return { ok: false, error: 'You do not hold those cards.' };
  }
  const combo = classify(cards);
  if (!combo) {
    return { ok: false, error: 'That is not a valid combination.' };
  }
  if (mustInclude !== null && mustInclude !== undefined && !combo.cards.includes(mustInclude)) {
    return { ok: false, error: 'The opening play must include the 3 of diamonds.' };
  }
  if (trick) {
    if (combo.size !== trick.size) {
      return { ok: false, error: `You must play ${trick.size} card${trick.size > 1 ? 's' : ''}.` };
    }
    if (!beats(combo, trick)) {
      return { ok: false, error: 'That does not beat the current play.' };
    }
  }
  return { ok: true, combo };
}

export { THREE_OF_DIAMONDS };
