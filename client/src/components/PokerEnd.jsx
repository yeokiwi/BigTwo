import { Modal } from './Modal.jsx';

const PLACE_LABEL = ['', '1st', '2nd', '3rd', '4th', '5th', '6th'];
const chips = (amount) => (amount ?? 0).toLocaleString();

export function PokerEnd({ room, actions }) {
  const result = room.game.result;
  if (!result) return null;
  const youWon = room.you && result.winner === room.you.seat;

  return (
    <Modal
      title={youWon ? 'You win the tournament!' : `${result.winnerName} wins the tournament`}
      actions={
        <>
          {room.isHost && (
            <button className="primary" onClick={() => actions.playAgain()}>
              Play again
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
            <span className="pts">{entry.chips > 0 ? `${chips(entry.chips)} chips` : 'busted'}</span>
          </li>
        ))}
      </ol>
      <p className="muted small">
        {room.game.handNumber} hands played · blinds finished at {chips(room.game.blinds?.small)}/
        {chips(room.game.blinds?.big)}
      </p>
      {!room.isHost && <p className="muted small">Waiting for the host to start another game.</p>}
    </Modal>
  );
}
