// Big Two as a room game: the adapter between the generic room host in
// rooms.js and the rules engine in shared/bigtwo.

import { randomInt } from 'node:crypto';
import { GameError } from '../errors.js';
import { play, pass, viewRound } from '../../shared/bigtwo/engine.js';
import { chooseMove } from '../../shared/bigtwo/bot.js';
import {
  createMatch,
  beginRound,
  finishRound,
  matchTotals,
  matchResult,
  normalizeRounds,
  ROUND_OPTIONS,
  DEFAULT_ROUNDS,
  MIN_ROUNDS,
  MAX_ROUNDS,
} from '../../shared/bigtwo/match.js';

export const meta = {
  id: 'bigtwo',
  name: 'Big Two',
  tagline: 'Shed all thirteen cards before anyone else.',
  minSeats: 4,
  maxSeats: 4,
  defaultSeats: 4,
  // What the break between rounds is called in the UI.
  roundNoun: 'round',
  turnMs: 45_000,
  breakMs: 8_000,
};

export const defaultConfig = () => ({ rounds: DEFAULT_ROUNDS });

export const configOptions = () => ({ roundOptions: ROUND_OPTIONS });

/** Validate and apply host settings. Anything not in `patch` is left alone. */
export function configure(room, patch) {
  if (patch.rounds === undefined || patch.rounds === null) return;
  const rounds = normalizeRounds(patch.rounds);
  if (rounds === null) throw new GameError(`Pick between ${MIN_ROUNDS} and ${MAX_ROUNDS} rounds.`);
  room.config.rounds = rounds;
}

function openRound(room) {
  const begun = beginRound(room.game.match, randomInt(2 ** 31 - 1));
  room.game.match = begun.match;
  room.game.round = begun.round;
  return [{ type: 'roundStart', round: room.game.match.roundNumber }];
}

export function begin(room) {
  room.game = {
    match: createMatch({ rounds: room.config.rounds }),
    round: null,
    lastRound: null,
  };
  return openRound(room);
}

export const nextRound = (room) => openRound(room);

export const reset = (room) => begin(room);

export const turnSeat = (room) => {
  const round = room.game?.round;
  return round && !round.finished ? round.turn : null;
};

/** Fold a finished round into the match and build the summary players see. */
function closeRound(room) {
  const { match, scores, cardsLeft } = finishRound(room.game.match, room.game.round);
  room.game.match = match;
  room.game.lastRound = {
    number: match.roundScores.length,
    winner: room.game.round.winner,
    winnerName: room.seats[room.game.round.winner]?.name ?? null,
    scores,
    cardsLeft,
  };

  if (!match.complete) return [];
  const result = matchResult(match);
  return [{
    type: 'matchEnd',
    winners: result.winners,
    winnerNames: result.winners.map((seat) => room.seats[seat]?.name ?? `Seat ${seat + 1}`),
  }];
}

export function act(room, seat, action) {
  const round = room.game?.round;
  if (!round) throw new GameError('No round is in progress.');
  if (round.turn !== seat) throw new GameError('It is not your turn.');

  const result = action.type === 'pass'
    ? pass(round, seat)
    : play(round, seat, (action.cards || []).map(Number));
  room.game.round = result.state;

  if (!result.events.some((event) => event.type === 'roundEnd')) {
    return { events: result.events, ended: null };
  }
  const closing = closeRound(room);
  return {
    events: [...result.events, ...closing],
    ended: room.game.match.complete ? 'match' : 'round',
  };
}

export function autoAction(room, seat, difficulty) {
  const move = chooseMove(room.game.round, seat, difficulty);
  return move.action === 'pass' ? { type: 'pass' } : { type: 'play', cards: move.cards };
}

export function view(room, seat) {
  const match = room.game?.match;
  return {
    round: room.game?.round ? viewRound(room.game.round, seat) : null,
    roundNumber: match?.roundNumber ?? 0,
    totalRounds: match?.totalRounds ?? room.config.rounds,
    scoreboard: {
      rounds: match?.roundScores ?? [],
      totals: match ? matchTotals(match) : new Array(room.seatCount).fill(0),
      winners: match?.roundWinners ?? [],
    },
    lastRound: room.game?.lastRound ?? null,
    result: match?.complete ? matchResult(match) : null,
  };
}
