import { Modal } from './Modal.jsx';
import { Scoreboard } from './Scoreboard.jsx';

const PLACE_LABEL = ['', '1st', '2nd', '3rd', '4th'];

export function MatchEnd({ room, actions }) {
  const result = room.game.result;
  if (!result) return null;
  const winnerNames = result.winners.map((seat) => room.seats[seat]?.name).join(' & ');
  const youWon = room.you && result.winners.includes(room.you.seat);

  return (
    <Modal
      title={youWon ? 'You win the match!' : `${winnerNames} wins the match`}
      actions={
        <>
          {room.isHost && (
            <button className="primary" onClick={() => actions.playAgain()}>
              Play another {room.game.totalRounds} round{room.game.totalRounds === 1 ? '' : 's'}
            </button>
          )}
          <button className="secondary" onClick={() => actions.leaveRoom()}>
            Leave game
          </button>
        </>
      }
    >
      <ol className="standings">
        {result.standings.map((entry) => (
          <li key={entry.seat} className={entry.place === 1 ? 'first' : ''}>
            <span className="place">{PLACE_LABEL[entry.place] || `${entry.place}th`}</span>
            <span className="who">{room.seats[entry.seat]?.name}</span>
            <span className="pts">{entry.points} pts</span>
            <span className="muted small">{entry.wins} round{entry.wins === 1 ? '' : 's'} won</span>
          </li>
        ))}
      </ol>
      <Scoreboard room={room} />
      {!room.isHost && <p className="muted small">Waiting for the host to start another match.</p>}
    </Modal>
  );
}
