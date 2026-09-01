import { useState } from 'react';

const DIFFICULTY_LABELS = { easy: 'Easy', normal: 'Normal' };

/** The host settings that belong to whichever game the room is playing. */
function GameSettings({ room, actions }) {
  if (room.gameType === 'bigtwo') {
    const choices = room.options.roundOptions.includes(room.game.totalRounds)
      ? room.options.roundOptions
      : [...room.options.roundOptions, room.game.totalRounds].sort((a, b) => a - b);

    return (
      <label className="field row">
        <span>Rounds</span>
        <select
          value={room.game.totalRounds}
          onChange={(e) => actions.configure({ rounds: Number(e.target.value) })}
        >
          {choices.map((rounds) => (
            <option key={rounds} value={rounds}>
              {rounds} round{rounds === 1 ? '' : 's'}
              {rounds === 10 ? ' (default)' : ''}
            </option>
          ))}
        </select>
      </label>
    );
  }

  const { min, max } = room.seatRange;
  const seatChoices = Array.from({ length: max - min + 1 }, (_, i) => min + i);

  return (
    <>
      <label className="field row">
        <span>Seats</span>
        <select value={room.seatCount} onChange={(e) => actions.setSeats(Number(e.target.value))}>
          {seatChoices.map((seats) => (
            <option key={seats} value={seats}>
              {seats} players{seats === 2 ? ' (heads-up)' : ''}
            </option>
          ))}
        </select>
      </label>

      <label className="field row">
        <span>Starting chips</span>
        <select
          value={room.config.startingChips}
          onChange={(e) => actions.configure({ startingChips: Number(e.target.value) })}
        >
          {room.options.chipOptions.map((chips) => (
            <option key={chips} value={chips}>
              {chips.toLocaleString()} chips
            </option>
          ))}
        </select>
      </label>

      <label className="field row">
        <span>Blinds</span>
        <select
          value={room.config.speed}
          onChange={(e) => actions.configure({ speed: e.target.value })}
        >
          {room.options.speedOptions.map((speed) => (
            <option key={speed.id} value={speed.id}>
              {speed.label} — up every {speed.handsPerLevel} hands
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

/** One line describing what pressing Start will actually set up. */
function formatSetup(room) {
  if (room.gameType === 'bigtwo') {
    const rounds = room.game.totalRounds;
    return `${rounds} round${rounds === 1 ? '' : 's'}, lowest total wins.`;
  }
  return `${room.seatCount} seats, ${room.config.startingChips.toLocaleString()} chips each. Last player with chips wins.`;
}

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
        <p className="eyebrow">{room.gameName}</p>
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
          <GameSettings room={room} actions={actions} />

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
            <button
              className="primary big"
              onClick={() => actions.startGame({ botDifficulty: room.botDifficulty })}
            >
              {emptySeats > 0
                ? `Start with ${emptySeats} bot${emptySeats === 1 ? '' : 's'}`
                : 'Start game'}
            </button>
          </div>
          <p className="muted small">
            {formatSetup(room)} Any seat still empty when you start is filled by a computer player.
          </p>
        </div>
      ) : (
        <p className="waiting">
          Waiting for the host to start the game…
          <br />
          <span className="muted small">{formatSetup(room)}</span>
        </p>
      )}

      <button className="link" onClick={() => actions.leaveRoom()}>Leave game</button>
    </div>
  );
}
