import { useEffect, useRef, useState } from 'react';
import { useGame } from './useGame.js';
import { Home } from './components/Home.jsx';
import { Lobby } from './components/Lobby.jsx';
import { GameTable } from './components/GameTable.jsx';
import { RoundEnd } from './components/RoundEnd.jsx';
import { MatchEnd } from './components/MatchEnd.jsx';

const codeFromHash = () => {
  const match = window.location.hash.match(/^#\/r\/([A-Za-z0-9]{1,8})/);
  return match ? match[1].toUpperCase() : '';
};

export default function App() {
  const { connected, room, error, clearError, name, rememberName, actions } = useGame();
  const [hashCode, setHashCode] = useState(codeFromHash);
  const autoJoined = useRef(false);

  useEffect(() => {
    const onHash = () => setHashCode(codeFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // A shared link drops the player straight into the room when we already know
  // their name; otherwise the home screen asks for one first.
  useEffect(() => {
    if (!connected || room || autoJoined.current) return;
    if (hashCode && name.trim()) {
      autoJoined.current = true;
      actions.joinRoom(hashCode, name.trim()).then((ack) => {
        if (!ack?.ok) autoJoined.current = false;
      });
    }
  }, [connected, room, hashCode, name, actions]);

  // Keep the address bar in step with the room, but never clear the hash on a
  // fresh load: a reload has to keep `#/r/CODE` so the seat can be reclaimed.
  const previousCode = useRef(null);
  useEffect(() => {
    if (room?.code) {
      if (window.location.hash !== `#/r/${room.code}`) window.location.hash = `#/r/${room.code}`;
    } else if (previousCode.current) {
      window.location.hash = '';
      autoJoined.current = false;
    }
    previousCode.current = room?.code ?? null;
  }, [room?.code]);

  useEffect(() => {
    if (!error) return undefined;
    const id = setTimeout(clearError, 4000);
    return () => clearTimeout(id);
  }, [error, clearError]);

  return (
    <div className="app">
      {!connected && room && <div className="banner">Reconnecting…</div>}
      {error && <div className="banner error-banner">{error}</div>}

      {!room && (
        <Home
          connected={connected}
          actions={actions}
          name={name}
          rememberName={rememberName}
          initialCode={hashCode}
        />
      )}

      {room && room.phase === 'lobby' && <Lobby room={room} actions={actions} />}

      {room && room.phase !== 'lobby' && (
        <>
          <GameTable room={room} actions={actions} />
          {room.phase === 'roundEnd' && <RoundEnd room={room} actions={actions} />}
          {room.phase === 'matchEnd' && <MatchEnd room={room} actions={actions} />}
        </>
      )}
    </div>
  );
}
