// No-limit Texas Hold'em as a room game: a single-table tournament that runs
// until one player has all the chips.

import { randomInt } from 'node:crypto';
import { GameError } from '../errors.js';
import { act as actOnHand, viewHand, HandError } from '../../shared/holdem/engine.js';
import { chooseAction } from '../../shared/holdem/bot.js';
import {
  createTournament,
  beginHand,
  finishHand,
  blindsFor,
  handsUntilRaise,
  standings,
  CHIP_OPTIONS,
  SPEEDS,
  DEFAULT_STARTING_CHIPS,
  DEFAULT_SPEED,
  MIN_SEATS,
  MAX_SEATS,
  DEFAULT_SEATS,
} from '../../shared/holdem/tournament.js';

export const meta = {
  id: 'holdem',
  name: "Texas Hold'em",
  tagline: 'No-limit poker. Last player with chips takes it.',
  minSeats: MIN_SEATS,
  maxSeats: MAX_SEATS,
  defaultSeats: DEFAULT_SEATS,
  roundNoun: 'hand',
  turnMs: 30_000,
  breakMs: 7_000,
};

/** A hand nobody called is over quickly; a showdown deserves a longer look. */
export const breakMsFor = (room) => (room.game?.lastHand?.uncontested ? 3_500 : meta.breakMs);

export const defaultConfig = () => ({
  startingChips: DEFAULT_STARTING_CHIPS,
  speed: DEFAULT_SPEED,
});

export const configOptions = () => ({
  chipOptions: CHIP_OPTIONS,
  speedOptions: Object.entries(SPEEDS).map(([id, { label, handsPerLevel }]) => ({
    id,
    label,
    handsPerLevel,
  })),
});

export function configure(room, patch) {
  if (patch.startingChips !== undefined && patch.startingChips !== null) {
    const chips = Math.floor(Number(patch.startingChips));
    if (!CHIP_OPTIONS.includes(chips)) {
      throw new GameError(`Starting chips must be one of ${CHIP_OPTIONS.join(', ')}.`);
    }
    room.config.startingChips = chips;
  }
  if (patch.speed !== undefined && patch.speed !== null) {
    if (!SPEEDS[patch.speed]) throw new GameError('Unknown blind speed.');
    room.config.speed = patch.speed;
  }
}

function dealHand(room) {
  const begun = beginHand(room.game.tournament, randomInt(2 ** 31 - 1));
  room.game.tournament = begun.tournament;
  room.game.hand = begun.hand;
  room.game.blinds = begun.blinds;

  const events = [{
    type: 'handStart',
    hand: begun.tournament.handNumber,
    blinds: begun.blinds,
    button: begun.hand.button,
  }];
  // The blinds alone can put everyone all-in, which settles the hand at once.
  if (begun.hand.complete) events.push(...closeHand(room));
  return events;
}

export function begin(room) {
  room.game = {
    tournament: createTournament({
      seats: room.seatCount,
      startingChips: room.config.startingChips,
      speed: room.config.speed,
      button: randomInt(room.seatCount),
    }),
    hand: null,
    blinds: null,
    lastHand: null,
  };
  return dealHand(room);
}

export const nextRound = (room) => dealHand(room);

export const reset = (room) => begin(room);

export const turnSeat = (room) => {
  const hand = room.game?.hand;
  return hand && !hand.complete ? hand.turn : null;
};

/** Bank the finished hand into the tournament and build the summary. */
function closeHand(room) {
  const hand = room.game.hand;
  const result = finishHand(room.game.tournament, hand);
  room.game.tournament = result.tournament;
  room.game.lastHand = {
    number: result.tournament.handNumber,
    winners: hand.winners,
    winnerNames: hand.winners.map((seat) => room.seats[seat]?.name ?? `Seat ${seat + 1}`),
    payouts: hand.payouts,
    pot: hand.payouts.reduce((sum, n) => sum + n, 0),
    showdown: hand.showdown,
    community: hand.community.slice(),
    uncontested: hand.showdown === null,
    busted: result.busted,
    bustedNames: result.busted.map((seat) => room.seats[seat]?.name ?? `Seat ${seat + 1}`),
  };

  const events = [{
    type: 'handEnd',
    winners: hand.winners,
    payouts: hand.payouts,
    busted: result.busted,
  }];
  if (result.finished) {
    events.push({
      type: 'matchEnd',
      winners: [result.winner],
      winnerNames: [room.seats[result.winner]?.name ?? `Seat ${result.winner + 1}`],
    });
  }
  return events;
}

export function act(room, seat, action) {
  const hand = room.game?.hand;
  if (!hand || hand.complete) throw new GameError('No hand is in progress.');
  if (hand.turn !== seat) throw new GameError('It is not your turn.');

  let result;
  try {
    result = actOnHand(hand, seat, action);
  } catch (err) {
    // Hand rules produce player-facing messages; anything else is a real bug.
    if (err instanceof HandError) throw new GameError(err.message);
    throw err;
  }
  room.game.hand = result.state;

  if (!result.state.complete) return { events: result.events, ended: null };
  const closing = closeHand(room);
  return {
    events: [...result.events, ...closing],
    ended: room.game.tournament.finished ? 'match' : 'round',
  };
}

export const autoAction = (room, seat, difficulty) => chooseAction(room.game.hand, seat, difficulty);

export function view(room, seat) {
  const tournament = room.game?.tournament;
  const hand = room.game?.hand;
  const seated = seat === null || seat === undefined ? null : seat;

  // Mid-hand the truth is the hand's own stacks: the tournament only banks
  // them once the pot is pushed, so using it would show pre-hand chip counts.
  const stacks = hand
    ? hand.players.map((player) => player.stack)
    : tournament?.stacks ?? new Array(room.seatCount).fill(room.config.startingChips);
  const live = tournament ? { ...tournament, stacks } : null;

  return {
    hand: hand ? viewHand(hand, seated) : null,
    handNumber: tournament?.handNumber ?? 0,
    blinds: room.game?.blinds ?? null,
    handsUntilRaise: tournament ? handsUntilRaise(tournament) : null,
    nextBlinds: tournament ? blindsFor({ ...tournament, level: tournament.level + 1 }) : null,
    startingChips: room.config.startingChips,
    speed: room.config.speed,
    stacks,
    placements: tournament?.placements ?? new Array(room.seatCount).fill(null),
    standings: live ? standings(live) : [],
    lastHand: room.game?.lastHand ?? null,
    result: tournament?.finished
      ? {
          winner: tournament.winner,
          winnerName: room.seats[tournament.winner]?.name ?? null,
          standings: standings(tournament),
        }
      : null,
  };
}
