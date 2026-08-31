import { RANKS } from '../shared/bigtwo/cards.js';

const SUIT_CODES = ['d', 'c', 'h', 's'];

/** Build a card from a short code like `3d`, `10h`, `2s`. */
export function card(code) {
  const suit = SUIT_CODES.indexOf(code.slice(-1));
  const rank = RANKS.indexOf(code.slice(0, -1));
  if (suit < 0 || rank < 0) throw new Error(`bad card code: ${code}`);
  return rank * 4 + suit;
}

/** Build a hand from a space separated string: `hand('3d 4c 5h')`. */
export const hand = (codes) => codes.split(/\s+/).filter(Boolean).map(card);
