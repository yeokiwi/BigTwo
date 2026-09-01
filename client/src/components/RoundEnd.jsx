import { useEffect, useState } from 'react';
import { Modal } from './Modal.jsx';
import { Scoreboard } from './Scoreboard.jsx';

/** Summary between rounds. The next round deals itself after a short pause. */
export function RoundEnd({ room, actions }) {
  const last = room.game.lastRound;
  const [seconds, setSeconds] = useState(8);

  useEffect(() => {
    setSeconds(8);
    const id = setInterval(() => setSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [last?.number]);

  if (!last) return null;

  return (
    <Modal
      title={`Round ${last.number}: ${last.winnerName} went out`}
      actions={
        room.isHost ? (
          <button className="primary" onClick={() => actions.nextRound()}>
            Deal round {last.number + 1} now
          </button>
        ) : null
      }
    >
      <ul className="round-summary">
        {room.seats.map((seat) => (
          <li key={seat.seat}>
            <span>{seat.name}</span>
            <span className="muted">
              {last.cardsLeft[seat.seat]} left
              {last.cardsLeft[seat.seat] >= 10 && ' (multiplied)'}
            </span>
            <strong>{last.scores[seat.seat] === 0 ? 'won the round' : `+${last.scores[seat.seat]}`}</strong>
          </li>
        ))}
      </ul>
      <Scoreboard room={room} />
      <p className="muted small">Next round deals in {seconds}s…</p>
    </Modal>
  );
}
