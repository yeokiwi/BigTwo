// Computer players for Hold'em.
//
// `easy`   - a calling station with a limit: it checks when it can, calls small
//            bets with anything playable, and folds to real pressure.
// `normal` - sizes up its hand against the board and the price it is being
//            offered: it value-bets strong hands, calls when the pot odds
//            justify it, folds when they do not, and bluffs occasionally at a
//            checked-round pot.

import { evaluate } from './evaluate.js';
import { rankOf, suitOf } from './cards.js';
import { legalActions, totalPot, FOLD, CHECK, CALL, RAISE, ALL_IN, PREFLOP } from './engine.js';

export const DIFFICULTIES = ['easy', 'normal'];
export const DEFAULT_DIFFICULTY = 'normal';

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

/** Rough 0..1 strength of two hole cards before any community cards. */
export function preflopStrength(hole) {
  const [high, low] = hole.map(rankOf).sort((a, b) => b - a);
  const suited = suitOf(hole[0]) === suitOf(hole[1]);
  if (high === low) return clamp(0.52 + (high / 12) * 0.46, 0.52, 0.98);

  let strength = high * 0.035 + low * 0.018;
  const gap = high - low - 1;
  strength += gap === 0 ? 0.1 : gap === 1 ? 0.05 : gap === 2 ? 0.02 : 0;
  if (suited) strength += 0.08;
  return clamp(strength, 0.05, 0.85);
}

/** How good a made hand each category is, before considering the board. */
const CATEGORY_STRENGTH = [0.14, 0.32, 0.56, 0.72, 0.8, 0.86, 0.93, 0.97, 0.99];

function drawBonus(cards, community) {
  if (community.length < 3 || community.length > 4) return 0;
  const suits = [0, 0, 0, 0];
  for (const card of cards) suits[suitOf(card)] += 1;
  const flushDraw = suits.some((count) => count === 4);

  const ranks = [...new Set(cards.map(rankOf))].sort((a, b) => a - b);
  let straightDraw = false;
  for (let i = 0; i + 3 < ranks.length; i++) {
    if (ranks[i + 3] - ranks[i] <= 4) straightDraw = true;
  }
  if (flushDraw && straightDraw) return 0.2;
  return flushDraw || straightDraw ? 0.12 : 0;
}

/** 0..1 estimate of how good this hand is right now. */
export function handStrength(hole, community) {
  if (community.length === 0) return preflopStrength(hole);

  const cards = [...hole, ...community];
  const made = cards.length >= 5 ? evaluate(cards) : null;
  let strength = made ? CATEGORY_STRENGTH[made.category] : preflopStrength(hole);

  // On the river, a hand that is only as good as the board is worth nothing.
  if (made && community.length === 5) {
    const board = evaluate(community);
    if (board.score === made.score) strength = Math.min(strength, 0.2);
  }

  return clamp(strength + drawBonus(cards, community), 0.05, 0.99);
}

/**
 * A repeatable 0..1 value derived from the table state, so a bot's occasional
 * bluff is unpredictable to players but reproducible in tests.
 */
function jitter(state, seat) {
  let hash = 2166136261 ^ seat;
  for (const value of [...state.community, state.street.length, totalPot(state), state.players[seat].committed]) {
    hash = Math.imul(hash ^ (value | 0), 16777619);
  }
  return ((hash >>> 0) % 1000) / 1000;
}

/** Clamp a desired raise into what the rules actually allow. */
function raiseTo(legal, target) {
  const amount = Math.round(clamp(target, legal.minRaiseTo, legal.maxRaiseTo));
  return amount >= legal.maxRaiseTo ? { type: ALL_IN } : { type: RAISE, amount };
}

function easyAction(state, seat, legal, strength) {
  if (legal.canCheck) return { type: CHECK };
  const player = state.players[seat];
  const price = legal.callAmount / Math.max(1, player.stack + legal.callAmount);
  if (strength >= 0.75) return legal.canCall ? { type: CALL } : { type: CHECK };
  if (strength >= 0.3 && price <= 0.2) return { type: CALL };
  if (price <= 0.05) return { type: CALL };
  return { type: FOLD };
}

function normalAction(state, seat, legal, strength) {
  const pot = totalPot(state);
  const player = state.players[seat];
  const toCall = legal.callAmount ?? 0;
  // The share of the pot we would have to put up to keep playing.
  const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;
  const luck = jitter(state, seat);

  if (legal.canCheck) {
    if (strength >= 0.82 && legal.canRaise) return raiseTo(legal, pot * 0.7);
    if (strength >= 0.6 && legal.canRaise && luck > 0.4) return raiseTo(legal, pot * 0.5);
    // A cheap stab at a pot nobody wants.
    if (strength < 0.35 && legal.canRaise && luck > 0.88 && state.street !== PREFLOP) {
      return raiseTo(legal, pot * 0.5);
    }
    return { type: CHECK };
  }

  // Facing a bet.
  const committed = player.committed / Math.max(1, player.committed + player.stack);
  if (strength >= 0.9 && legal.canRaise) return raiseTo(legal, Math.max(pot * 0.8, toCall * 2.5));
  if (strength >= 0.75 && legal.canRaise && luck > 0.55) return raiseTo(legal, Math.max(pot * 0.6, toCall * 2));
  if (strength >= 0.55) return { type: CALL };
  // Pot odds: call when the price is better than our share of the equity.
  if (strength > potOdds + 0.08) return { type: CALL };
  // Already deep in the pot with a marginal hand: pay the last small bet off.
  if (committed > 0.45 && potOdds < 0.25 && strength > 0.3) return { type: CALL };
  return { type: FOLD };
}

/**
 * Decide what a bot in `seat` does. Always returns an action that is legal in
 * the given state.
 */
export function chooseAction(state, seat, difficulty = DEFAULT_DIFFICULTY) {
  const legal = legalActions(state, seat);
  if (!legal.canFold && !legal.canCheck && !legal.canCall) return { type: CHECK };

  const player = state.players[seat];
  const strength = handStrength(player.hole, state.community);
  const action = difficulty === 'easy'
    ? easyAction(state, seat, legal, strength)
    : normalAction(state, seat, legal, strength);

  // Never fold when checking is free, and never try an impossible raise.
  if (action.type === FOLD && legal.canCheck) return { type: CHECK };
  if ((action.type === RAISE || action.type === ALL_IN) && !legal.canRaise) {
    return legal.canCall ? { type: CALL } : { type: CHECK };
  }
  if (action.type === CALL && !legal.canCall) return { type: CHECK };
  return action;
}
