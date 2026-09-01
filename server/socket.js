// Socket.IO wiring. Every handler is a thin shell: validate, call into the
// RoomStore, and let the store's notify callback push fresh per-player views.

import { RoomStore, GameError, sanitizeName } from './rooms.js';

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

    socket.on('room:create', handle(({ name }) => {
      socket.data.name = sanitizeName(name, socket.data.name);
      const room = store.createRoom({ playerId, name: socket.data.name });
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

    socket.on('room:rounds', handle(({ rounds }) => {
      store.setRounds(currentRoom(), playerId, rounds);
    }));

    socket.on('game:start', handle(({ botDifficulty, rounds }) => {
      store.startGame(currentRoom(), playerId, { botDifficulty, rounds });
    }));

    socket.on('game:play', handle(({ cards }) => {
      if (!Array.isArray(cards)) throw new GameError('Select some cards first.');
      store.playCards(currentRoom(), playerId, cards.slice(0, 5).map(Number));
    }));

    socket.on('game:pass', handle(() => {
      store.passTurn(currentRoom(), playerId);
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
