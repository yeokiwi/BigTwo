// Room lifecycle: seats, lobby actions, and driving a match to its end.
//
// This module owns all mutable game state for the process. It knows nothing
// about sockets: it calls `notify(room)` whenever something changed and the
// socket layer turns that into per-player messages.

import { randomInt } from 'node:crypto';
import { play, pass, viewRound, requiredCardFor } from '../shared/bigtwo/engine.js';
import { chooseMove, DIFFICULTIES, DEFAULT_DIFFICULTY } from '../shared/bigtwo/bot.js';
import { legalMoves } from '../shared/bigtwo/rules.js';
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
} from '../shared/bigtwo/match.js';

export const PHASE = {
  LOBBY: 'lobby',
  PLAYING: 'playing',
  ROUND_END: 'roundEnd',
  MATCH_END: 'matchEnd',
};

export const SEAT_COUNT = 4;
export const TURN_MS = 45_000;          // how long a human has to act
export const DISCONNECT_GRACE_MS = 5_000; // before a bot covers a dropped player
export const ROUND_BREAK_MS = 8_000;    // pause on the round summary
export const BOT_MIN_MS = 600;          // bots "think" for a beat so play is readable
export const BOT_MAX_MS = 1_400;
export const ROOM_TTL_MS = 2 * 60 * 60 * 1000;
export const EMPTY_ROOM_TTL_MS = 15 * 60 * 1000;

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no look-alike characters
const CODE_LENGTH = 4;
const MAX_NAME = 16;
const BOT_NAMES = ['Robo Ace', 'Chip', 'Domino', 'Pixel', 'Deuce', 'Nova', 'Bolt', 'Echo'];

export class GameError extends Error {}

const now = () => Date.now();

export function sanitizeName(name, fallback = 'Player') {
  const cleaned = String(name ?? '')
    .replace(/[^\p{L}\p{N} _'-]/gu, '')
    .trim()
    .slice(0, MAX_NAME);
  return cleaned || fallback;
}

export class RoomStore {
  /**
   * @param {object} options
   * @param {(room) => void} options.notify called after any state change
   * @param {object} [options.timers] injectable setTimeout/clearTimeout for tests
   */
  constructor({ notify = () => {}, timers = { setTimeout, clearTimeout }, botDelay = null } = {}) {
    this.rooms = new Map();
    this.notify = notify;
    this.timers = timers;
    this.botDelay = botDelay;
  }

  // ---------------------------------------------------------------- lifecycle

  newCode() {
    for (let attempt = 0; attempt < 200; attempt++) {
      let code = '';
      for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
      if (!this.rooms.has(code)) return code;
    }
    throw new GameError('The server is full of games right now. Try again in a moment.');
  }

  get(code) {
    const room = this.rooms.get(String(code || '').toUpperCase().trim());
    if (!room) throw new GameError('No game found with that code.');
    return room;
  }

  createRoom({ playerId, name }) {
    const code = this.newCode();
    const room = {
      code,
      createdAt: now(),
      updatedAt: now(),
      hostPlayerId: playerId,
      botDifficulty: DEFAULT_DIFFICULTY,
      totalRounds: DEFAULT_ROUNDS,
      seats: new Array(SEAT_COUNT).fill(null),
      phase: PHASE.LOBBY,
      match: createMatch({ rounds: DEFAULT_ROUNDS }),
      round: null,
      lastRound: null,
      turnDeadline: null,
      version: 0,
      events: [],
      eventId: 0,
      timer: null,
    };
    room.seats[0] = {
      playerId,
      name: sanitizeName(name),
      isBot: false,
      difficulty: null,
      connected: true,
    };
    this.rooms.set(code, room);
    return room;
  }

  /** Join a room, or reclaim the seat a returning player already owns. */
  joinRoom(code, { playerId, name }) {
    const room = this.get(code);
    const existing = this.seatOf(room, playerId);
    if (existing >= 0) {
      room.seats[existing].connected = true;
      if (name) room.seats[existing].name = sanitizeName(name, room.seats[existing].name);
      this.touch(room);
      return { room, seat: existing, rejoined: true };
    }
    if (room.phase !== PHASE.LOBBY) {
      throw new GameError('That game has already started.');
    }
    const seat = room.seats.findIndex((s) => s === null);
    if (seat < 0) throw new GameError('That game is full.');
    room.seats[seat] = {
      playerId,
      name: sanitizeName(name, `Player ${seat + 1}`),
      isBot: false,
      difficulty: null,
      connected: true,
    };
    this.touch(room);
    return { room, seat, rejoined: false };
  }

  seatOf(room, playerId) {
    return room.seats.findIndex((s) => s && !s.isBot && s.playerId === playerId);
  }

  requireHost(room, playerId) {
    if (room.hostPlayerId !== playerId) throw new GameError('Only the host can do that.');
  }

  requireSeat(room, playerId) {
    const seat = this.seatOf(room, playerId);
    if (seat < 0) throw new GameError('You are not seated in this game.');
    return seat;
  }

  touch(room) {
    room.updatedAt = now();
    room.version += 1;
    this.notify(room);
  }

  pushEvent(room, event) {
    room.eventId += 1;
    room.events.push({ id: room.eventId, at: now(), ...event });
    if (room.events.length > 16) room.events.splice(0, room.events.length - 16);
  }

  // ------------------------------------------------------------ lobby actions

  setDifficulty(room, playerId, difficulty) {
    this.requireHost(room, playerId);
    if (!DIFFICULTIES.includes(difficulty)) throw new GameError('Unknown difficulty.');
    room.botDifficulty = difficulty;
    for (const seat of room.seats) {
      if (seat && seat.isBot) seat.difficulty = difficulty;
    }
    this.touch(room);
  }

  /** How many rounds this match runs. Host only, and only before it starts. */
  setRounds(room, playerId, rounds) {
    this.requireHost(room, playerId);
    if (room.phase !== PHASE.LOBBY) throw new GameError('The game has already started.');
    const total = normalizeRounds(rounds);
    if (total === null) {
      throw new GameError(`Pick between ${MIN_ROUNDS} and ${MAX_ROUNDS} rounds.`);
    }
    room.totalRounds = total;
    room.match = createMatch({ rounds: total });
    this.touch(room);
    return total;
  }

  addBot(room, playerId, difficulty = null) {
    this.requireHost(room, playerId);
    if (room.phase !== PHASE.LOBBY) throw new GameError('The game has already started.');
    const seat = room.seats.findIndex((s) => s === null);
    if (seat < 0) throw new GameError('Every seat is taken.');
    room.seats[seat] = {
      playerId: `bot:${room.code}:${seat}`,
      name: this.freeBotName(room),
      isBot: true,
      difficulty: DIFFICULTIES.includes(difficulty) ? difficulty : room.botDifficulty,
      connected: true,
    };
    this.touch(room);
    return seat;
  }

  freeBotName(room) {
    const taken = new Set(room.seats.filter(Boolean).map((s) => s.name));
    return BOT_NAMES.find((n) => !taken.has(n)) || `Bot ${randomInt(100)}`;
  }

  removeSeat(room, playerId, seatIndex) {
    this.requireHost(room, playerId);
    if (room.phase !== PHASE.LOBBY) throw new GameError('The game has already started.');
    const seat = room.seats[seatIndex];
    if (!seat) throw new GameError('That seat is already empty.');
    if (seat.playerId === room.hostPlayerId) throw new GameError('The host cannot leave their own seat.');
    room.seats[seatIndex] = null;
    this.touch(room);
  }

  /** Start the match, filling any empty seats with computer players. */
  startGame(room, playerId, { botDifficulty = null, rounds = null } = {}) {
    this.requireHost(room, playerId);
    if (room.phase !== PHASE.LOBBY) throw new GameError('The game has already started.');
    if (DIFFICULTIES.includes(botDifficulty)) room.botDifficulty = botDifficulty;
    if (rounds !== null && rounds !== undefined) this.setRounds(room, playerId, rounds);

    for (let i = 0; i < SEAT_COUNT; i++) {
      if (!room.seats[i]) {
        room.seats[i] = {
          playerId: `bot:${room.code}:${i}`,
          name: this.freeBotName(room),
          isBot: true,
          difficulty: room.botDifficulty,
          connected: true,
        };
      }
    }

    room.match = createMatch({ rounds: room.totalRounds });
    room.lastRound = null;
    room.events = [];
    this.openRound(room);
  }

  openRound(room) {
    const seed = randomInt(2 ** 31 - 1);
    const begun = beginRound(room.match, seed);
    room.match = begun.match;
    room.round = begun.round;
    room.phase = PHASE.PLAYING;
    this.pushEvent(room, { type: 'roundStart', round: room.match.roundNumber });
    this.touch(room);
    this.scheduleTurn(room);
  }

  // ------------------------------------------------------------- game actions

  playCards(room, playerId, cards) {
    const seat = this.requireSeat(room, playerId);
    this.applyAction(room, seat, { action: 'play', cards });
  }

  passTurn(room, playerId) {
    const seat = this.requireSeat(room, playerId);
    this.applyAction(room, seat, { action: 'pass' });
  }

  applyAction(room, seat, move) {
    if (room.phase !== PHASE.PLAYING || !room.round) throw new GameError('No round is in progress.');
    if (room.round.turn !== seat) throw new GameError('It is not your turn.');

    const result = move.action === 'pass'
      ? pass(room.round, seat)
      : play(room.round, seat, (move.cards || []).map(Number));

    room.round = result.state;
    for (const event of result.events) this.pushEvent(room, event);

    const ended = result.events.find((e) => e.type === 'roundEnd');
    if (ended) {
      this.closeRound(room);
    } else {
      this.touch(room);
      this.scheduleTurn(room);
    }
  }

  closeRound(room) {
    this.clearTimer(room);
    const { match, scores, cardsLeft } = finishRound(room.match, room.round);
    room.match = match;
    room.lastRound = {
      number: match.roundScores.length,
      winner: room.round.winner,
      winnerName: room.seats[room.round.winner]?.name ?? null,
      scores,
      cardsLeft,
    };
    room.turnDeadline = null;

    if (match.complete) {
      room.phase = PHASE.MATCH_END;
      const result = matchResult(match);
      this.pushEvent(room, {
        type: 'matchEnd',
        winners: result.winners,
        winnerNames: result.winners.map((s) => room.seats[s]?.name ?? `Seat ${s + 1}`),
      });
      this.touch(room);
      return;
    }

    room.phase = PHASE.ROUND_END;
    this.touch(room);
    // Give everyone a moment with the summary, then deal the next round.
    this.setTimer(room, ROUND_BREAK_MS, () => {
      if (room.phase === PHASE.ROUND_END) this.openRound(room);
    });
  }

  /** Host shortcut past the round summary. */
  nextRound(room, playerId) {
    this.requireHost(room, playerId);
    if (room.phase !== PHASE.ROUND_END) throw new GameError('There is no round waiting to start.');
    this.clearTimer(room);
    this.openRound(room);
  }

  /** Host restarts a finished match with the same players. */
  playAgain(room, playerId) {
    this.requireHost(room, playerId);
    if (room.phase !== PHASE.MATCH_END) throw new GameError('The match is still running.');
    this.clearTimer(room);
    room.match = createMatch({ rounds: room.totalRounds });
    room.lastRound = null;
    room.events = [];
    this.openRound(room);
  }

  // ----------------------------------------------------------------- turn loop

  clearTimer(room) {
    if (room.timer) {
      this.timers.clearTimeout(room.timer);
      room.timer = null;
    }
  }

  setTimer(room, ms, fn) {
    this.clearTimer(room);
    room.timer = this.timers.setTimeout(() => {
      room.timer = null;
      try {
        fn();
      } catch (err) {
        // A timer must never take the process down; the room simply stalls
        // until the next player action.
        console.error(`[room ${room.code}] timer failed:`, err);
      }
    }, ms);
  }

  /**
   * Decide who acts next: a bot moves after a short delay, a disconnected
   * player is covered by a bot, and a connected human gets a countdown before
   * the server acts for them.
   */
  scheduleTurn(room) {
    this.clearTimer(room);
    if (room.phase !== PHASE.PLAYING || !room.round || room.round.finished) return;

    const seat = room.round.turn;
    const occupant = room.seats[seat];
    if (!occupant) return;

    if (occupant.isBot) {
      room.turnDeadline = null;
      const delay = this.botDelay ?? BOT_MIN_MS + randomInt(BOT_MAX_MS - BOT_MIN_MS);
      this.setTimer(room, delay, () => this.autoMove(room, seat, occupant.difficulty));
      return;
    }

    if (!occupant.connected) {
      room.turnDeadline = null;
      this.setTimer(room, DISCONNECT_GRACE_MS, () => this.autoMove(room, seat, room.botDifficulty));
      return;
    }

    room.turnDeadline = now() + TURN_MS;
    this.setTimer(room, TURN_MS, () => {
      this.pushEvent(room, { type: 'timeout', seat });
      this.autoMove(room, seat, 'easy');
    });
  }

  /** Play on behalf of a seat (bot, dropped player, or a timed-out human). */
  autoMove(room, seat, difficulty) {
    if (room.phase !== PHASE.PLAYING || !room.round || room.round.turn !== seat) return;
    const move = chooseMove(room.round, seat, difficulty || DEFAULT_DIFFICULTY);
    try {
      this.applyAction(room, seat, move);
    } catch (err) {
      // Should not happen, but never leave the table frozen: fall back to the
      // first legal move, or a pass.
      console.error(`[room ${room.code}] auto move failed:`, err);
      const fallback = legalMoves(
        room.round.hands[seat],
        room.round.trick,
        requiredCardFor(room.round, seat),
      );
      if (fallback.length > 0) this.applyAction(room, seat, { action: 'play', cards: fallback[0].cards });
      else if (room.round.trick) this.applyAction(room, seat, { action: 'pass' });
    }
  }

  // -------------------------------------------------------- presence and views

  setConnected(room, playerId, connected) {
    const seat = this.seatOf(room, playerId);
    if (seat < 0) return;
    room.seats[seat].connected = connected;
    this.touch(room);
    if (room.phase === PHASE.PLAYING && room.round && room.round.turn === seat) {
      this.scheduleTurn(room);
    }
  }

  /** Leave for good. In the lobby the seat frees up; mid-match a bot takes over. */
  leaveRoom(room, playerId) {
    const seat = this.seatOf(room, playerId);
    if (seat < 0) return;

    if (room.phase === PHASE.LOBBY) {
      room.seats[seat] = null;
    } else {
      room.seats[seat] = {
        ...room.seats[seat],
        isBot: true,
        connected: true,
        difficulty: room.botDifficulty,
        name: `${room.seats[seat].name} (bot)`,
      };
    }

    if (room.hostPlayerId === playerId) {
      const heir = room.seats.find((s) => s && !s.isBot);
      if (heir) room.hostPlayerId = heir.playerId;
    }

    const humans = room.seats.filter((s) => s && !s.isBot);
    if (humans.length === 0) {
      this.clearTimer(room);
      this.rooms.delete(room.code);
      return;
    }

    this.touch(room);
    if (room.phase === PHASE.PLAYING && room.round && room.round.turn === seat) {
      this.scheduleTurn(room);
    }
  }

  /**
   * The state a single player is allowed to see. Only their own hand is ever
   * included; everyone else is reduced to a card count.
   */
  viewFor(room, playerId) {
    const seat = this.seatOf(room, playerId);
    const round = room.round ? viewRound(room.round, seat >= 0 ? seat : null) : null;
    const complete = room.match.complete;

    return {
      code: room.code,
      phase: room.phase,
      version: room.version,
      isHost: room.hostPlayerId === playerId,
      you: seat >= 0 ? { seat, name: room.seats[seat].name } : null,
      botDifficulty: room.botDifficulty,
      seats: room.seats.map((s, i) =>
        s
          ? {
              seat: i,
              name: s.name,
              isBot: s.isBot,
              difficulty: s.isBot ? s.difficulty : null,
              connected: s.connected,
              isHost: s.playerId === room.hostPlayerId,
              isYou: !s.isBot && s.playerId === playerId,
            }
          : { seat: i, empty: true },
      ),
      round,
      roundNumber: room.match.roundNumber,
      totalRounds: room.match.totalRounds,
      roundOptions: ROUND_OPTIONS,
      scoreboard: {
        rounds: room.match.roundScores,
        totals: matchTotals(room.match),
        winners: room.match.roundWinners,
      },
      lastRound: room.lastRound,
      result: complete ? matchResult(room.match) : null,
      turnDeadline: room.turnDeadline,
      turnMs: TURN_MS,
      events: room.events,
    };
  }

  /** Drop rooms nobody is coming back to. */
  sweep() {
    const cutoff = now();
    for (const [code, room] of this.rooms) {
      const idle = cutoff - room.updatedAt;
      const noHumansOnline = !room.seats.some((s) => s && !s.isBot && s.connected);
      if (idle > ROOM_TTL_MS || (noHumansOnline && idle > EMPTY_ROOM_TTL_MS)) {
        this.clearTimer(room);
        this.rooms.delete(code);
      }
    }
  }
}
