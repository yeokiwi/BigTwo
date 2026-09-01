// Card encoding for Texas Hold'em.
//
// A card is an integer 0..51 encoded as `rankIndex * 4 + suitIndex`, the same
// shape as the Big Two deck but with poker's ordering: 2 is the lowest card and
// A the highest, and suits carry no rank at all (they only matter for flushes).
// The two games therefore keep separate card modules on purpose - sharing one
// would mean one of them silently using the wrong order.

export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const SUITS = ['diamonds', 'clubs', 'hearts', 'spades'];

export const DECK_SIZE = 52;

export const rankOf = (card) => Math.floor(card / 4);
export const suitOf = (card) => card % 4;

/** `{ rank: '10', suit: 2 }` - what the card components render. */
export const cardFace = (card) => ({ rank: RANKS[rankOf(card)], suit: suitOf(card) });


export const makeDeck = () => Array.from({ length: DECK_SIZE }, (_, i) => i);

/** Deterministic PRNG (mulberry32) so a seed reproduces an exact deal. */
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

export function shuffle(cards, rng) {
  const out = cards.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** A shuffled deck you draw from with `deck.pop()`. */
export const shuffledDeck = (seed) => shuffle(makeDeck(), makeRng(seed));
