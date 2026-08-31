import { useState } from 'react';

const DIFFICULTY_LABELS = { easy: 'Easy', normal: 'Normal' };

export function Lobby({ room, actions }) {
  const [copied, setCopied] = useState(false);
  const joinUrl = `${window.location.origin}/#/r/${room.code}`;
  const humans = room.seats.filter((s) => !s.empty && !s.isBot).length;
  const emptySeats = room.seats.filter((s) => s.empty).length;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy this link:', joinUrl);
    }
  };

  return (
    <div className="lobby">
      <header className="lobby-header">
        <h1>Game {room.code}</h1>
        <p className="muted">
          {humans} {humans === 1 ? 'player' : 'players'} in the room
          {emptySeats > 0 && ` · ${emptySeats} seat${emptySeats === 1 ? '' : 's'} still open`}
        </p>
      </header>

      <div className="panel">
        <div className="share">
          <code className="room-code">{room.code}</code>
          <button className="secondary" onClick={copyLink}>
            {copied ? 'Link copied' : 'Copy invite link'}
          </button>
        </div>
        <p className="muted small">Share the code or the link. Anyone with it can take a seat.</p>
      </div>

      <ul className="seat-list">
        {room.seats.map((seat) => (
          <li key={seat.seat} className={`seat-row${seat.empty ? ' empty' : ''}`}>
            <span className="seat-index">{seat.seat + 1}</span>
            {seat.empty ? (
              <span className="seat-name muted">Empty seat</span>
            ) : (
              <>
                <span className="seat-name">
                  {seat.name}
                  {seat.isYou && <span className="tag">you</span>}
                  {seat.isHost && <span className="tag host">host</span>}
                  {seat.isBot && <span className="tag bot">{DIFFICULTY_LABELS[seat.difficulty] || 'Bot'} bot</span>}
                </span>
                {room.isHost && !seat.isHost && (
                  <button className="link danger" onClick={() => actions.removeSeat(seat.seat)}>
                    Remove
                  </button>
                )}
              </>
            )}
          </li>
        ))}
      </ul>

      {room.isHost ? (
        <div className="panel host-controls">
          <label className="field row">
            <span>Bot difficulty</span>
            <select
              value={room.botDifficulty}
              onChange={(e) => actions.setDifficulty(e.target.value)}
            >
              <option value="easy">Easy</option>
              <option value="normal">Normal</option>
            </select>
          </label>

          <div className="button-row">
            <button className="secondary" disabled={emptySeats === 0} onClick={() => actions.addBot()}>
              Add a bot
            </button>
            <button className="primary big" onClick={() => actions.startGame(room.botDifficulty)}>
              {emptySeats > 0
                ? `Start with ${emptySeats} bot${emptySeats === 1 ? '' : 's'}`
                : 'Start game'}
            </button>
          </div>
          <p className="muted small">
            Ten rounds. Any seat still empty when you start is filled by a computer player.
          </p>
        </div>
      ) : (
        <p className="waiting">Waiting for the host to start the game…</p>
      )}

      <button className="link" onClick={() => actions.leaveRoom()}>Leave game</button>
    </div>
  );
}
