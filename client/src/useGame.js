import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { getPlayerId, getPlayerName, setPlayerName } from './identity.js';

/**
 * Owns the socket connection and the room state that flows over it.
 * Every action returns a promise that resolves with the server's ack so the
 * UI can react to failures (bad room code, game already started, ...).
 */
export function useGame() {
  const socketRef = useRef(null);
  const [connected, setConnected] = useState(false);
  const [room, setRoom] = useState(null);
  const [catalogue, setCatalogue] = useState([]);
  const [error, setError] = useState(null);
  const [name, setName] = useState(getPlayerName());

  useEffect(() => {
    const socket = io({
      auth: { playerId: getPlayerId(), name: getPlayerName() },
      transports: ['websocket', 'polling'],
    });
    socketRef.current = socket;

    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on('room:state', (state) => setRoom(state));
    socket.on('catalogue', (games) => setCatalogue(games));
    socket.on('errorMsg', (message) => setError(message));
    socket.on('connect_error', () => setError('Cannot reach the game server.'));

    return () => socket.close();
  }, []);

  const emit = useCallback(
    (event, payload = {}) =>
      new Promise((resolve) => {
        const socket = socketRef.current;
        if (!socket) return resolve({ ok: false, error: 'Not connected yet.' });
        socket.emit(event, payload, (ack) => resolve(ack || { ok: true }));
      }),
    [],
  );

  const rememberName = useCallback((value) => {
    setName(value);
    setPlayerName(value);
  }, []);

  const actions = useMemo(
    () => ({
      createRoom: (playerName, gameType) => emit('room:create', { name: playerName, gameType }),
      joinRoom: (code, playerName) => emit('room:join', { code, name: playerName }),
      addBot: (difficulty) => emit('room:addBot', { difficulty }),
      removeSeat: (seat) => emit('room:removeSeat', { seat }),
      setDifficulty: (difficulty) => emit('room:difficulty', { difficulty }),
      configure: (patch) => emit('room:config', patch),
      setSeats: (seats) => emit('room:seats', { seats }),
      startGame: (settings) => emit('game:start', settings),
      // One channel for every in-game move; the server's rules decide.
      act: (action) => emit('game:action', action),
      playCards: (cards) => emit('game:action', { type: 'play', cards }),
      passTurn: () => emit('game:action', { type: 'pass' }),
      nextRound: () => emit('game:nextRound'),
      playAgain: () => emit('game:playAgain'),
      leaveRoom: () => emit('room:leave').then((ack) => { setRoom(null); return ack; }),
    }),
    [emit],
  );

  return {
    connected,
    room,
    catalogue,
    error,
    clearError: () => setError(null),
    name,
    rememberName,
    actions,
  };
}
