// No-limit Texas Hold'em: dealing, betting rounds, side pots and showdown.
//
// Pure and deterministic - given a seed and a sequence of actions it always
// produces the same hand. The server owns the state and re-validates every
// action; `viewHand` is what a single player is allowed to see.

import { shuffledDeck } from './cards.js';
import { evaluate } from './evaluate.js';

export const PREFLOP = 'preflop';
export const FLOP = 'flop';
export const TURN = 'turn';
export const RIVER = 'river';
export const COMPLETE = 'complete';

export const STREETS = [PREFLOP, FLOP, TURN, RIVER];
const COMMUNITY_COUNT = { [FLOP]: 3, [TURN]: 1, [RIVER]: 1 };

export const FOLD = 'fold';
export const CHECK = 'check';
export const CALL = 'call';
export const RAISE = 'raise';
export const ALL_IN = 'allIn';

export class HandError extends Error {}

const clone = (state) => ({
  ...state,
  players: state.players.map((p) => ({ ...p, hole: p.hole.slice() })),
  community: state.community.slice(),
  deck: state.deck.slice(),
  log: state.log.slice(),
  pots: state.pots ? state.pots.map((pot) => ({ ...pot, eligible: pot.eligible.slice() })) : null,
});

/** Seats still holding cards (not folded), whether or not they can still bet. */
const liveSeats = (state) =>
  state.players.map((p, i) => (p.inHand && !p.folded ? i : -1)).filter((i) => i >= 0);

/** Seats that can still put chips in: in the hand, not folded, not all-in. */
const actableSeats = (state) =>
  state.players.map((p, i) => (p.inHand && !p.folded && !p.allIn ? i : -1)).filter((i) => i >= 0);

function nextSeatFrom(state, from, predicate) {
  for (let step = 1; step <= state.seats; step++) {
    const seat = (from + step) % state.seats;
    if (predicate(state.players[seat], seat)) return seat;
  }
  return -1;
}

const canAct = (player) => player.inHand && !player.folded && !player.allIn;

/** Move chips from a player's stack into the pot for this street. */
function commit(player, amount) {
  const paid = Math.min(amount, player.stack);
  player.stack -= paid;
  player.bet += paid;
  player.committed += paid;
  if (player.stack === 0) player.allIn = true;
  return paid;
}

/**
 * Start a hand.
 *
 * `stacks` is one chip count per seat; a seat with no chips sits the hand out.
 * `button` is the dealer seat - it does not have to hold chips, the blinds are
 * found by walking left from it.
 */
export function createHand({ seed, stacks, button, smallBlind, bigBlind }) {
  const seats = stacks.length;
  const players = stacks.map((stack) => ({
    stack,
    bet: 0,
    committed: 0,
    folded: false,
    allIn: false,
    inHand: stack > 0,
    hasActed: false,
    hole: [],
  }));

  const state = {
    seats,
    button,
    smallBlind,
    bigBlind,
    players,
    community: [],
    deck: shuffledDeck(seed),
    street: PREFLOP,
    turn: null,
    currentBet: 0,
    minRaise: bigBlind,
    lastAggressor: null,
    pots: null,
    payouts: null,
    showdown: null,
    winners: [],
    complete: false,
    log: [],
  };

  const contenders = players.filter((p) => p.inHand).length;
  if (contenders < 2) throw new HandError('A hand needs at least two players with chips.');

  const heads = contenders === 2;
  // Heads-up: the button posts the small blind and acts first before the flop.
  const smallSeat = heads
    ? nextSeatFrom(state, button - 1, (p) => p.inHand)
    : nextSeatFrom(state, button, (p) => p.inHand);
  const bigSeat = nextSeatFrom(state, smallSeat, (p) => p.inHand);

  commit(players[smallSeat], smallBlind);
  commit(players[bigSeat], bigBlind);
  state.currentBet = Math.max(players[smallSeat].bet, players[bigSeat].bet);
  state.blinds = { small: smallSeat, big: bigSeat };
  state.log.push({ type: 'blinds', small: smallSeat, big: bigSeat, smallBlind, bigBlind });

  for (const seat of liveSeats(state)) {
    players[seat].hole = [state.deck.pop(), state.deck.pop()];
  }

  // Action starts to the left of the big blind - which heads-up is the button.
  state.turn = bigSeat;
  return advance(state).state;
}

/** What the player on turn may legally do right now. */
export function legalActions(state, seat) {
  const player = state.players[seat];
  if (state.complete || state.turn !== seat || !player || !canAct(player)) {
    return { canFold: false, canCheck: false, canCall: false, canRaise: false };
  }
  const toCall = Math.max(0, state.currentBet - player.bet);
  const maxRaiseTo = player.bet + player.stack;
  // A raise has to reach the last full raise, unless the player is going all-in
  // for whatever they have left.
  const minRaiseTo = Math.min(maxRaiseTo, Math.max(state.currentBet + state.minRaise, state.bigBlind));

  return {
    canFold: true,
    canCheck: toCall === 0,
    canCall: toCall > 0,
    callAmount: Math.min(toCall, player.stack),
    isCallAllIn: toCall >= player.stack,
    canRaise: maxRaiseTo > state.currentBet,
    minRaiseTo,
    maxRaiseTo,
    toCall,
    stack: player.stack,
    pot: totalPot(state),
  };
}

export const totalPot = (state) => state.players.reduce((sum, p) => sum + p.committed, 0);

/** Apply one action. Throws `HandError` with a player-facing message. */
export function act(state, seat, action) {
  if (state.complete) throw new HandError('The hand is already over.');
  if (state.turn !== seat) throw new HandError('It is not your turn.');

  const next = clone(state);
  const player = next.players[seat];
  const legal = legalActions(state, seat);
  const events = [];
  const type = action?.type;

  if (type === FOLD) {
    player.folded = true;
    player.hasActed = true;
    events.push({ type: 'action', seat, action: FOLD });
  } else if (type === CHECK) {
    if (!legal.canCheck) throw new HandError('You cannot check - there is a bet to you.');
    player.hasActed = true;
    events.push({ type: 'action', seat, action: CHECK });
  } else if (type === CALL) {
    if (!legal.canCall) throw new HandError('There is nothing to call.');
    const paid = commit(player, legal.toCall);
    player.hasActed = true;
    events.push({ type: 'action', seat, action: CALL, amount: paid, allIn: player.allIn });
  } else if (type === RAISE || type === ALL_IN) {
    const target = type === ALL_IN ? legal.maxRaiseTo : Math.floor(Number(action.amount));
    if (!Number.isFinite(target)) throw new HandError('That is not a valid amount.');
    if (!legal.canRaise) throw new HandError('You do not have enough chips to raise.');
    if (target > legal.maxRaiseTo) throw new HandError('You cannot bet more than your stack.');
    const isAllIn = target === legal.maxRaiseTo;
    if (target < legal.minRaiseTo && !isAllIn) {
      throw new HandError(`A raise has to be at least ${legal.minRaiseTo}.`);
    }
    if (target <= state.currentBet && !isAllIn) throw new HandError('A raise has to beat the current bet.');

    const raiseSize = target - next.currentBet;
    commit(player, target - player.bet);
    player.hasActed = true;

    // A short all-in bumps the bet but does not reopen betting for players who
    // have already acted; a full raise puts everyone back in.
    if (raiseSize >= next.minRaise) {
      next.minRaise = raiseSize;
      for (const other of next.players) {
        if (other !== player && canAct(other)) other.hasActed = false;
      }
      next.lastAggressor = seat;
    }
    next.currentBet = Math.max(next.currentBet, player.bet);
    events.push({
      type: 'action',
      seat,
      action: player.allIn ? ALL_IN : RAISE,
      amount: player.bet,
      allIn: player.allIn,
    });
  } else {
    throw new HandError('Unknown action.');
  }

  next.log.push(...events);
  const advanced = advance(next);
  return { state: advanced.state, events: [...events, ...advanced.events] };
}

/**
 * A player still owes an action when they have not acted on this street, or
 * when a later bet has left them short of the current bet.
 */
const needsToAct = (state, player) => !player.hasActed || player.bet !== state.currentBet;

/**
 * Move the hand along: hand the turn to whoever still owes an action, deal the
 * next street, or settle.
 *
 * Betting only happens while it can change anything: with a single player left
 * who can still bet, they act only if they are short of the current bet
 * (someone moved all-in on them). Otherwise the board simply runs out.
 */
function advance(state) {
  const events = [];
  const next = state;

  for (;;) {
    if (liveSeats(next).length === 1) return { state: settle(next, events), events };

    const contested = actableSeats(next).length >= 2;
    const from = next.turn === null ? next.button : next.turn;
    const seat = nextSeatFrom(
      next,
      from,
      (player) => canAct(player) && needsToAct(next, player) && (contested || player.bet < next.currentBet),
    );

    if (seat >= 0) {
      next.turn = seat;
      return { state: next, events };
    }

    // Betting for this street is finished.
    if (next.street === RIVER) return { state: settle(next, events), events };

    for (const player of next.players) {
      player.bet = 0;
      player.hasActed = false;
    }
    next.currentBet = 0;
    next.minRaise = next.bigBlind;

    const street = STREETS[STREETS.indexOf(next.street) + 1];
    next.street = street;
    const dealt = [];
    for (let i = 0; i < COMMUNITY_COUNT[street]; i++) dealt.push(next.deck.pop());
    next.community.push(...dealt);
    events.push({ type: 'street', street, cards: dealt });

    // Postflop the first player left of the button acts first.
    next.turn = next.button;
  }
}

/**
 * Split the chips into a main pot and any side pots. Folded players' chips
 * still count towards the pots; they are simply not eligible to win them.
 */
export function buildPots(state) {
  const levels = [...new Set(state.players.filter((p) => p.committed > 0).map((p) => p.committed))]
    .sort((a, b) => a - b);

  const pots = [];
  let previous = 0;
  for (const level of levels) {
    const contributors = state.players.filter((p) => p.committed >= level);
    const amount = (level - previous) * contributors.length;
    const eligible = state.players
      .map((p, i) => (p.committed >= level && !p.folded && p.inHand ? i : -1))
      .filter((i) => i >= 0);
    previous = level;
    if (amount === 0) continue;

    const last = pots[pots.length - 1];
    if (last && last.eligible.length === eligible.length && last.eligible.every((s, i) => s === eligible[i])) {
      last.amount += amount; // same contenders as the previous layer: one pot
    } else {
      pots.push({ amount, eligible });
    }
  }
  return pots;
}

/** Award the pots and finish the hand. */
function settle(state, events) {
  const next = state;
  next.street = COMPLETE;
  next.turn = null;
  next.complete = true;

  const live = liveSeats(next);
  const pots = buildPots(next);
  const payouts = new Array(next.seats).fill(0);

  // Only one player left standing: they take everything, cards face down.
  if (live.length === 1) {
    const winner = live[0];
    for (const pot of pots) payouts[winner] += pot.amount;
    next.players[winner].stack += payouts[winner];
    next.pots = pots;
    next.payouts = payouts;
    next.showdown = null;
    next.winners = [winner];
    events.push({ type: 'handEnd', winners: [winner], payouts, uncontested: true });
    return next;
  }

  const evaluations = new Map();
  for (const seat of live) {
    evaluations.set(seat, evaluate([...next.players[seat].hole, ...next.community]));
  }

  const winners = new Set();
  for (const pot of pots) {
    const contenders = pot.eligible.filter((seat) => evaluations.has(seat));
    if (contenders.length === 0) continue;
    const best = Math.max(...contenders.map((seat) => evaluations.get(seat).score));
    const takers = contenders.filter((seat) => evaluations.get(seat).score === best);

    const share = Math.floor(pot.amount / takers.length);
    let remainder = pot.amount - share * takers.length;
    // Odd chips go to the first winner left of the button, as at a real table.
    const ordered = [...takers].sort(
      (a, b) => ((a - next.button + next.seats) % next.seats) - ((b - next.button + next.seats) % next.seats),
    );
    for (const seat of ordered) {
      payouts[seat] += share;
      if (remainder > 0) {
        payouts[seat] += 1;
        remainder -= 1;
      }
      winners.add(seat);
    }
  }

  for (let seat = 0; seat < next.seats; seat++) next.players[seat].stack += payouts[seat];

  next.pots = pots;
  next.payouts = payouts;
  next.winners = [...winners].sort((a, b) => a - b);
  next.showdown = live.map((seat) => ({
    seat,
    hole: next.players[seat].hole.slice(),
    hand: evaluations.get(seat).name,
    cards: evaluations.get(seat).cards,
    score: evaluations.get(seat).score,
  }));
  events.push({ type: 'showdown', hands: next.showdown });
  events.push({ type: 'handEnd', winners: next.winners, payouts, uncontested: false });
  return next;
}

/**
 * What one player may see. Hole cards belong to their owner until showdown;
 * the deck is never exposed.
 */
export function viewHand(state, seat) {
  if (!state) return null;
  const revealed = new Map((state.showdown || []).map((entry) => [entry.seat, entry]));

  return {
    street: state.street,
    community: state.community.slice(),
    turn: state.turn,
    button: state.button,
    blinds: state.blinds,
    smallBlind: state.smallBlind,
    bigBlind: state.bigBlind,
    currentBet: state.currentBet,
    minRaise: state.minRaise,
    pot: totalPot(state),
    pots: state.pots,
    complete: state.complete,
    winners: state.winners,
    payouts: state.payouts,
    showdown: state.showdown,
    hole: seat === null || seat === undefined ? [] : state.players[seat]?.hole.slice() ?? [],
    players: state.players.map((player, index) => ({
      seat: index,
      stack: player.stack,
      bet: player.bet,
      committed: player.committed,
      folded: player.folded,
      allIn: player.allIn,
      inHand: player.inHand,
      cards: player.inHand ? 2 : 0,
      hole: revealed.has(index) ? revealed.get(index).hole : null,
      hand: revealed.has(index) ? revealed.get(index).hand : null,
    })),
    legal: seat === null || seat === undefined ? null : legalActions(state, seat),
  };
}
