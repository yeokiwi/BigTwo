// Room lifecycle: seats, lobby actions, and driving a game to its end.
//
// This module owns all mutable state for the process and knows nothing about
// the games themselves: each game is an adapter in server/games that it calls
// to start, take actions, and produce a per-player view. It also knows nothing
// about sockets - it calls `notify(room)` whenever something changed and the
// socket layer turns that into per-player messages.

import { randomInt } from 'node:crypto';
import { GameError } from './errors.js';
import { gameModule, gameCatalogue, DEFAULT_GAME, GAME_IDS } from './games/index.js';
import { DIFFICULTIES, DEFAULT_DIFFICULTY } from '../shared/bigtwo/bot.js';

export { GameError };

export const PHASE = {
  LOBBY: 'lobby',
  PLAYING: 'playing',
  ROUND_END: 'roundEnd',
  MATCH_END: 'matchEnd',
};

export const DISCONNECT_GRACE_MS = 5_000; // before a bot covers a dropped player
export const BOT_MIN_MS = 700;            // bots "think" for a beat so play is readable
export const BOT_MAX_MS = 1_600;
export const ROOM_TTL_MS = 2 * 60 * 60 * 1000;
export const EMPTY_ROOM_TTL_MS = 15 * 60 * 1000;

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no look-alike characters
const CODE_LENGTH = 4;
const MAX_NAME = 16;
const BOT_NAMES = ['Robo Ace', 'Chip', 'Domino', 'Pixel', 'Deuce', 'Nova', 'Bolt', 'Echo'];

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
   * @param {number} [options.botDelay] fixed bot delay, for deterministic tests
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

  /** The rules module for whatever game this room is playing. */
  gameOf(room) {
    return gameModule(room.gameType);
  }

  createRoom({ playerId, name, gameType = DEFAULT_GAME }) {
    if (!GAME_IDS.includes(gameType)) throw new GameError('That game is not available.');
    const game = gameModule(gameType);
    const code = this.newCode();

    const room = {
      code,
      gameType,
      createdAt: now(),
      updatedAt: now(),
      hostPlayerId: playerId,
      botDifficulty: DEFAULT_DIFFICULTY,
      seatCount: game.meta.defaultSeats,
      config: game.defaultConfig(),
      seats: new Array(game.meta.defaultSeats).fill(null),
      phase: PHASE.LOBBY,
      game: null,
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

  requireLobby(room) {
    if (room.phase !== PHASE.LOBBY) throw new GameError('The game has already started.');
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

  /** Game-specific host settings (rounds, starting chips, blind speed...). */
  configure(room, playerId, patch = {}) {
    this.requireHost(room, playerId);
    this.requireLobby(room);
    this.gameOf(room).configure(room, patch);
    this.touch(room);
    return room.config;
  }

  /** How many seats the table has. Some games only support one size. */
  setSeatCount(room, playerId, count) {
    this.requireHost(room, playerId);
    this.requireLobby(room);
    const { minSeats, maxSeats } = this.gameOf(room).meta;
    const seats = Math.floor(Number(count));
    if (!Number.isFinite(seats) || seats < minSeats || seats > maxSeats) {
      throw new GameError(`This game seats ${minSeats} to ${maxSeats} players.`);
    }
    const occupied = room.seats.reduce((last, seat, i) => (seat ? i : last), -1);
    if (seats <= occupied) {
      throw new GameError('Remove a player from the seats you want to drop first.');
    }

    const next = new Array(seats).fill(null);
    for (let i = 0; i < Math.min(seats, room.seats.length); i++) next[i] = room.seats[i];
    room.seats = next;
    room.seatCount = seats;
    this.touch(room);
    return seats;
  }

  addBot(room, playerId, difficulty = null) {
    this.requireHost(room, playerId);
    this.requireLobby(room);
    const seat = room.seats.findIndex((s) => s === null);
    if (seat < 0) throw new GameError('Every seat is taken.');
    room.seats[seat] = this.makeBot(room, seat, difficulty);
    this.touch(room);
    return seat;
  }

  makeBot(room, seat, difficulty = null) {
    return {
      playerId: `bot:${room.code}:${seat}`,
      name: this.freeBotName(room),
      isBot: true,
      difficulty: DIFFICULTIES.includes(difficulty) ? difficulty : room.botDifficulty,
      connected: true,
    };
  }

  freeBotName(room) {
    const taken = new Set(room.seats.filter(Boolean).map((s) => s.name));
    return BOT_NAMES.find((n) => !taken.has(n)) || `Bot ${randomInt(100)}`;
  }

  removeSeat(room, playerId, seatIndex) {
    this.requireHost(room, playerId);
    this.requireLobby(room);
    const seat = room.seats[seatIndex];
    if (!seat) throw new GameError('That seat is already empty.');
    if (seat.playerId === room.hostPlayerId) throw new GameError('The host cannot leave their own seat.');
    room.seats[seatIndex] = null;
    this.touch(room);
  }

  /** Start the game, filling any empty seats with computer players. */
  startGame(room, playerId, { botDifficulty = null, seats = null, ...config } = {}) {
    this.requireHost(room, playerId);
    this.requireLobby(room);
    if (DIFFICULTIES.includes(botDifficulty)) room.botDifficulty = botDifficulty;
    if (seats !== null && seats !== undefined) this.setSeatCount(room, playerId, seats);
    // Validate settings before anything is dealt: a bad value must not leave
    // the room half-started.
    this.gameOf(room).configure(room, config);

    for (let i = 0; i < room.seatCount; i++) {
      if (!room.seats[i]) room.seats[i] = this.makeBot(room, i);
    }

    room.events = [];
    this.openRound(room, (game) => game.begin(room));
  }

  /** Deal the next round or hand, whichever this game calls it. */
  openRound(room, starter = (game) => game.nextRound(room)) {
    const game = this.gameOf(room);
    const events = starter(game) || [];
    room.phase = PHASE.PLAYING;
    for (const event of events) this.pushEvent(room, event);

    // A game can finish the moment it starts (everyone all-in on the blinds).
    if (events.some((event) => event.type === 'matchEnd')) {
      this.endMatch(room);
      return;
    }
    if (game.turnSeat(room) === null) {
      this.closeRound(room);
      return;
    }
    this.touch(room);
    this.scheduleTurn(room);
  }

  // ------------------------------------------------------------- game actions

  /** Take an action on behalf of a seated player. */
  playerAction(room, playerId, action) {
    const seat = this.requireSeat(room, playerId);
    this.applyAction(room, seat, action);
  }

  applyAction(room, seat, action) {
    if (room.phase !== PHASE.PLAYING || !room.game) throw new GameError('No round is in progress.');
    const result = this.gameOf(room).act(room, seat, action);
    for (const event of result.events) this.pushEvent(room, event);

    if (result.ended === 'match') this.endMatch(room);
    else if (result.ended === 'round') this.closeRound(room);
    else {
      this.touch(room);
      this.scheduleTurn(room);
    }
  }

  endMatch(room) {
    this.clearTimer(room);
    room.phase = PHASE.MATCH_END;
    room.turnDeadline = null;
    this.touch(room);
  }

  closeRound(room) {
    this.clearTimer(room);
    room.phase = PHASE.ROUND_END;
    room.turnDeadline = null;
    this.touch(room);

    const game = this.gameOf(room);
    const pause = game.breakMsFor ? game.breakMsFor(room) : game.meta.breakMs;
    // Give everyone a moment with the summary, then deal again.
    this.setTimer(room, pause, () => {
      if (room.phase === PHASE.ROUND_END) this.openRound(room);
    });
  }

  /** Host shortcut past the summary between rounds. */
  nextRound(room, playerId) {
    this.requireHost(room, playerId);
    if (room.phase !== PHASE.ROUND_END) throw new GameError('There is nothing waiting to start.');
    this.clearTimer(room);
    this.openRound(room);
  }

  /** Host restarts a finished game with the same players. */
  playAgain(room, playerId) {
    this.requireHost(room, playerId);
    if (room.phase !== PHASE.MATCH_END) throw new GameError('The game is still running.');
    this.clearTimer(room);
    room.events = [];
    this.openRound(room, (game) => game.reset(room));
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
    if (room.phase !== PHASE.PLAYING || !room.game) return;

    const seat = this.gameOf(room).turnSeat(room);
    if (seat === null || seat === undefined) return;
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

    const turnMs = this.gameOf(room).meta.turnMs;
    room.turnDeadline = now() + turnMs;
    this.setTimer(room, turnMs, () => {
      this.pushEvent(room, { type: 'timeout', seat });
      this.autoMove(room, seat, 'easy');
    });
  }

  /** Play on behalf of a seat (bot, dropped player, or a timed-out human). */
  autoMove(room, seat, difficulty) {
    const game = this.gameOf(room);
    if (room.phase !== PHASE.PLAYING || game.turnSeat(room) !== seat) return;
    try {
      this.applyAction(room, seat, game.autoAction(room, seat, difficulty || DEFAULT_DIFFICULTY));
    } catch (err) {
      // Should not happen, but never leave the table frozen.
      console.error(`[room ${room.code}] auto move failed:`, err);
      this.touch(room);
    }
  }

  // -------------------------------------------------------- presence and views

  setConnected(room, playerId, connected) {
    const seat = this.seatOf(room, playerId);
    if (seat < 0) return;
    room.seats[seat].connected = connected;
    this.touch(room);
    if (room.phase === PHASE.PLAYING && this.gameOf(room).turnSeat(room) === seat) {
      this.scheduleTurn(room);
    }
  }

  /** Leave for good. In the lobby the seat frees up; mid-game a bot takes over. */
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
    if (room.phase === PHASE.PLAYING && this.gameOf(room).turnSeat(room) === seat) {
      this.scheduleTurn(room);
    }
  }

  /**
   * The state a single player is allowed to see. The game adapter decides what
   * goes in `game`, and every adapter redacts the other players' cards.
   */
  viewFor(room, playerId) {
    const game = this.gameOf(room);
    const seat = this.seatOf(room, playerId);
    const mySeat = seat >= 0 ? seat : null;

    return {
      code: room.code,
      gameType: room.gameType,
      gameName: game.meta.name,
      roundNoun: game.meta.roundNoun,
      phase: room.phase,
      version: room.version,
      isHost: room.hostPlayerId === playerId,
      you: mySeat === null ? null : { seat: mySeat, name: room.seats[mySeat].name },
      botDifficulty: room.botDifficulty,
      seatCount: room.seatCount,
      seatRange: { min: game.meta.minSeats, max: game.meta.maxSeats },
      config: { ...room.config },
      options: game.configOptions(),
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
      turnDeadline: room.turnDeadline,
      turnMs: game.meta.turnMs,
      events: room.events,
      // Adapters fall back to the configured settings before a game starts, so
      // the lobby and the table read the same shape.
      game: game.view(room, mySeat),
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

export { gameCatalogue };
