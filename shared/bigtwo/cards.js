// Card encoding for Big Two.
//
// A card is a single integer 0..51 encoded as `rankIndex * 4 + suitIndex`.
// Rank order (low -> high): 3 4 5 6 7 8 9 10 J Q K A 2
// Suit order (low -> high): diamonds clubs hearts spades
//
// The whole point of this encoding is that plain numeric comparison of two
// card integers is exactly the Big Two ordering, so every other module can
// just use `<` and `Math.max` instead of a comparator.

export const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
export const SUITS = ['diamonds', 'clubs', 'hearts', 'spades'];
export const SUIT_SYMBOLS = ['♦', '♣', '♥', '♠'];

export const DECK_SIZE = 52;

/** Lowest card in the deck: the 3 of diamonds, which opens the first round. */
export const THREE_OF_DIAMONDS = 0;

export const rankOf = (card) => Math.floor(card / 4);
export const suitOf = (card) => card % 4;

/** `{ rank: '10', suit: 2 }` - what the card components render. */
export const cardFace = (card) => ({ rank: RANKS[rankOf(card)], suit: suitOf(card) });

/** Human readable label, e.g. `10♥`. */
export function cardLabel(card) {
  return `${RANKS[rankOf(card)]}${SUIT_SYMBOLS[suitOf(card)]}`;
}

/** A fresh ordered deck: [0, 1, ... 51]. */
export function makeDeck() {
  return Array.from({ length: DECK_SIZE }, (_, i) => i);
}

/**
 * Deterministic PRNG (mulberry32) so a seed reproduces an exact deal. Tests and
 * the soak simulation rely on this; live games seed from crypto randomness.
 */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates shuffle using the supplied RNG. Returns a new array. */
export function shuffle(cards, rng) {
  const out = cards.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Deal a shuffled deck into `players` sorted hands (13 cards each for 4 players).
 */
export function deal(seed, players = 4) {
  const rng = makeRng(seed);
  const deck = shuffle(makeDeck(), rng);
  const perPlayer = Math.floor(DECK_SIZE / players);
  const hands = [];
  for (let p = 0; p < players; p++) {
    hands.push(deck.slice(p * perPlayer, (p + 1) * perPlayer).sort((a, b) => a - b));
  }
  return hands;
}

/** Seat index of the player holding the 3 of diamonds. */
export function findOpeningSeat(hands) {
  return hands.findIndex((hand) => hand.includes(THREE_OF_DIAMONDS));
}

export const sortCards = (cards) => cards.slice().sort((a, b) => a - b);
