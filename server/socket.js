// Socket.IO wiring. Every handler is a thin shell: validate, call into the
// RoomStore, and let the store's notify callback push fresh per-player views.

import { RoomStore, sanitizeName, gameCatalogue } from './rooms.js';
import { GameError } from './errors.js';

const MAX_ACTIONS_PER_WINDOW = 40;
const RATE_WINDOW_MS = 5_000;

/** Broadcast a redacted view of the room to each connected member. */
async function broadcast(io, store, room) {
  const sockets = await io.in(room.code).fetchSockets();
  for (const socket of sockets) {
    socket.emit('room:state', store.viewFor(room, socket.data.playerId));
  }
}

function allowed(socket) {
  const nowMs = Date.now();
  const bucket = socket.data.bucket;
  if (nowMs - bucket.start > RATE_WINDOW_MS) {
    bucket.start = nowMs;
    bucket.count = 0;
  }
  bucket.count += 1;
  return bucket.count <= MAX_ACTIONS_PER_WINDOW;
}

export function attachSockets(io) {
  const pending = new Set();
  const store = new RoomStore({
    notify: (room) => {
      // Coalesce the bursts a single action can produce (play -> round end ->
      // next round) into one broadcast per tick.
      if (pending.has(room.code)) return;
      pending.add(room.code);
      queueMicrotask(() => {
        pending.delete(room.code);
        broadcast(io, store, room).catch((err) => console.error('broadcast failed:', err));
      });
    },
  });

  io.on('connection', (socket) => {
    const playerId = String(socket.handshake.auth?.playerId || '').slice(0, 64);
    if (!playerId) {
      socket.emit('errorMsg', 'Missing player id. Please reload the page.');
      socket.disconnect(true);
      return;
    }
    socket.data.playerId = playerId;
    socket.data.name = sanitizeName(socket.handshake.auth?.name);
    socket.data.code = null;
    socket.data.bucket = { start: Date.now(), count: 0 };

    /** Run a handler, translating GameError into a message the player sees. */
    const handle = (fn) => (payload, ack) => {
      try {
        if (!allowed(socket)) throw new GameError('Slow down a moment.');
        const result = fn(payload || {}) || {};
        if (typeof ack === 'function') ack({ ok: true, ...result });
      } catch (err) {
        const message = err instanceof GameError ? err.message : 'Something went wrong.';
        if (!(err instanceof GameError)) console.error('socket handler failed:', err);
        if (typeof ack === 'function') ack({ ok: false, error: message });
        socket.emit('errorMsg', message);
      }
    };

    const enter = (room) => {
      socket.data.code = room.code;
      socket.join(room.code);
      socket.emit('room:state', store.viewFor(room, playerId));
    };

    const currentRoom = () => {
      if (!socket.data.code) throw new GameError('You are not in a game.');
      return store.get(socket.data.code);
    };

    // The home screen renders whatever the server says it can host.
    socket.emit('catalogue', gameCatalogue());

    socket.on('room:create', handle(({ name, gameType }) => {
      socket.data.name = sanitizeName(name, socket.data.name);
      const room = store.createRoom({ playerId, name: socket.data.name, gameType });
      enter(room);
      return { code: room.code };
    }));

    socket.on('room:join', handle(({ code, name }) => {
      socket.data.name = sanitizeName(name, socket.data.name);
      const { room, seat, rejoined } = store.joinRoom(code, { playerId, name: socket.data.name });
      enter(room);
      store.notify(room);
      return { code: room.code, seat, rejoined };
    }));

    socket.on('room:addBot', handle(({ difficulty }) => {
      store.addBot(currentRoom(), playerId, difficulty);
    }));

    socket.on('room:removeSeat', handle(({ seat }) => {
      store.removeSeat(currentRoom(), playerId, Number(seat));
    }));

    socket.on('room:difficulty', handle(({ difficulty }) => {
      store.setDifficulty(currentRoom(), playerId, difficulty);
    }));

    socket.on('room:config', handle((patch) => {
      store.configure(currentRoom(), playerId, patch);
    }));

    socket.on('room:seats', handle(({ seats }) => {
      store.setSeatCount(currentRoom(), playerId, seats);
    }));

    socket.on('game:start', handle((settings) => {
      store.startGame(currentRoom(), playerId, settings);
    }));

    /**
     * One entry point for every in-game move: Big Two sends play/pass, poker
     * sends fold/check/call/raise. The room hands it to the game's own rules,
     * which are the only thing that decides whether it is legal.
     */
    socket.on('game:action', handle(({ type, cards, amount }) => {
      if (typeof type !== 'string' || !type) throw new GameError('Unknown action.');
      const action = { type };
      if (Array.isArray(cards)) action.cards = cards.slice(0, 5).map(Number);
      if (amount !== undefined && amount !== null) action.amount = Number(amount);
      store.playerAction(currentRoom(), playerId, action);
    }));

    socket.on('game:nextRound', handle(() => {
      store.nextRound(currentRoom(), playerId);
    }));

    socket.on('game:playAgain', handle(() => {
      store.playAgain(currentRoom(), playerId);
    }));

    socket.on('room:leave', handle(() => {
      const room = currentRoom();
      socket.leave(room.code);
      socket.data.code = null;
      store.leaveRoom(room, playerId);
    }));

    socket.on('disconnect', () => {
      if (!socket.data.code) return;
      try {
        store.setConnected(store.get(socket.data.code), playerId, false);
      } catch {
        // The room is already gone; nothing to update.
      }
    });
  });

  return store;
}
