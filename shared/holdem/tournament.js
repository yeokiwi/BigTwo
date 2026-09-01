// Tournament bookkeeping: one table, rising blinds, play until one player has
// all the chips. The hand itself is dealt and played by engine.js.

import { createHand } from './engine.js';

export const DEFAULT_STARTING_CHIPS = 1000;
export const CHIP_OPTIONS = [500, 1000, 2000, 5000];

export const MIN_SEATS = 2;
export const MAX_SEATS = 6;
export const DEFAULT_SEATS = 4;

/**
 * Blind ladder, expressed as multiples of one thousandth of the starting
 * stack, so a 500-chip and a 5000-chip tournament play the same shape of game.
 */
const BLIND_LADDER = [
  [10, 20], [15, 30], [25, 50], [50, 100], [75, 150],
  [100, 200], [150, 300], [250, 500], [400, 800], [600, 1200],
  [1000, 2000], [1500, 3000], [2500, 5000], [4000, 8000], [6000, 12000],
];

export const SPEEDS = {
  turbo: { label: 'Turbo', handsPerLevel: 3 },
  normal: { label: 'Normal', handsPerLevel: 6 },
  slow: { label: 'Slow', handsPerLevel: 10 },
};
export const DEFAULT_SPEED = 'normal';

export function createTournament({
  seats = DEFAULT_SEATS,
  startingChips = DEFAULT_STARTING_CHIPS,
  speed = DEFAULT_SPEED,
  button = 0,
} = {}) {
  const handsPerLevel = (SPEEDS[speed] || SPEEDS[DEFAULT_SPEED]).handsPerLevel;
  return {
    seats,
    startingChips,
    speed: SPEEDS[speed] ? speed : DEFAULT_SPEED,
    handsPerLevel,
    stacks: new Array(seats).fill(startingChips),
    button,
    handNumber: 0,
    level: 0,
    // seat -> finishing place, filled in as players bust out
    placements: new Array(seats).fill(null),
    bustOrder: [],
    finished: false,
    winner: null,
  };
}

export const aliveSeats = (tournament) =>
  tournament.stacks.map((chips, seat) => (chips > 0 ? seat : -1)).filter((seat) => seat >= 0);

/** Blinds for the current level, scaled to the starting stack. */
export function blindsFor(tournament) {
  const index = Math.min(tournament.level, BLIND_LADDER.length - 1);
  const [small, big] = BLIND_LADDER[index];
  const scale = tournament.startingChips / DEFAULT_STARTING_CHIPS;
  return {
    small: Math.max(1, Math.round(small * scale)),
    big: Math.max(2, Math.round(big * scale)),
    level: index + 1,
    isLast: index === BLIND_LADDER.length - 1,
  };
}

/** Hands remaining before the blinds go up. */
export const handsUntilRaise = (tournament) =>
  tournament.handsPerLevel - (tournament.handNumber % tournament.handsPerLevel);

function nextButton(tournament) {
  const alive = aliveSeats(tournament);
  if (alive.length === 0) return tournament.button;
  for (let step = 1; step <= tournament.seats; step++) {
    const seat = (tournament.button + step) % tournament.seats;
    if (tournament.stacks[seat] > 0) return seat;
  }
  return alive[0];
}

/** Deal the next hand. Returns the updated tournament and the hand state. */
export function beginHand(tournament, seed) {
  if (tournament.finished) throw new Error('the tournament is already over');
  const alive = aliveSeats(tournament);
  if (alive.length < 2) throw new Error('a hand needs at least two players with chips');

  const button = tournament.handNumber === 0 ? tournament.button : nextButton(tournament);
  const blinds = blindsFor({ ...tournament, button });
  const hand = createHand({
    seed,
    stacks: tournament.stacks.slice(),
    button,
    smallBlind: blinds.small,
    bigBlind: blinds.big,
  });

  return {
    tournament: { ...tournament, button, handNumber: tournament.handNumber + 1 },
    hand,
    blinds,
  };
}

/**
 * Fold a finished hand back into the tournament: bank the new stacks, work out
 * who busted and in what order, and put the blinds up when the level is done.
 */
export function finishHand(tournament, hand) {
  const before = tournament.stacks.slice();
  const stacks = hand.players.map((player) => player.stack);
  const aliveBefore = before.filter((chips) => chips > 0).length;

  const busted = stacks
    .map((chips, seat) => (chips <= 0 && before[seat] > 0 ? seat : -1))
    .filter((seat) => seat >= 0)
    // Whoever brought more chips to the hand outlasts the shorter stack.
    .sort((a, b) => before[b] - before[a]);

  const placements = tournament.placements.slice();
  const bustOrder = tournament.bustOrder.slice();
  let place = aliveBefore - busted.length + 1;
  for (const seat of busted) {
    placements[seat] = place;
    bustOrder.push(seat);
    place += 1;
  }

  const remaining = stacks.map((chips, seat) => (chips > 0 ? seat : -1)).filter((s) => s >= 0);
  const finished = remaining.length <= 1;
  const winner = finished ? remaining[0] ?? null : null;
  if (finished && winner !== null) placements[winner] = 1;

  const levelDone = tournament.handNumber % tournament.handsPerLevel === 0;

  return {
    tournament: {
      ...tournament,
      stacks,
      placements,
      bustOrder,
      finished,
      winner,
      level: levelDone ? tournament.level + 1 : tournament.level,
    },
    busted,
    finished,
    winner,
  };
}

/** Final table order: chip leader first while the game is running. */
export function standings(tournament) {
  return tournament.stacks
    .map((chips, seat) => ({ seat, chips, place: tournament.placements[seat] }))
    .sort((a, b) => {
      if (a.place && b.place) return a.place - b.place;
      if (a.place) return 1;   // busted players sit below anyone still in
      if (b.place) return -1;
      return b.chips - a.chips;
    })
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}
