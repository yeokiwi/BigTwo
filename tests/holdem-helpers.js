import { RANKS } from '../shared/holdem/cards.js';

const SUIT_CODES = ['d', 'c', 'h', 's'];

/** `pcard('As')`, `pcard('10h')` - a poker card from a short code. */
export function pcard(code) {
  const suit = SUIT_CODES.indexOf(code.slice(-1));
  const rank = RANKS.indexOf(code.slice(0, -1));
  if (suit < 0 || rank < 0) throw new Error(`bad card code: ${code}`);
  return rank * 4 + suit;
}

export const phand = (codes) => codes.split(/\s+/).filter(Boolean).map(pcard);

/** Total chips on the table: stacks plus everything already in the pot. */
export const chipsInPlay = (state) =>
  state.players.reduce((sum, p) => sum + p.stack + (state.complete ? 0 : p.committed), 0);

/**
 * Force a specific showdown: give named players known hole cards and stack the
 * deck so the rest of the board comes out as `board` (all five cards, however
 * many have already been dealt). Betting state is left alone.
 */
export function rigCards(state, holeBySeat, board) {
  const used = [];
  for (const [seat, codes] of Object.entries(holeBySeat)) {
    const hole = phand(codes);
    state.players[Number(seat)].hole = hole;
    used.push(...hole);
  }

  if (board) {
    const cards = phand(board);
    used.push(...cards);
    const alreadyDealt = state.community.length;
    state.community = cards.slice(0, alreadyDealt);
    // The engine draws with deck.pop(), so the next card must sit last.
    const toCome = cards.slice(alreadyDealt).reverse();
    state.deck = [...state.deck.filter((c) => !used.includes(c)), ...toCome];
  } else {
    state.deck = state.deck.filter((c) => !used.includes(c));
  }
  return state;
}
