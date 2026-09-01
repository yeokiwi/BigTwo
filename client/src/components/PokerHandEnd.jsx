import { useEffect, useState } from 'react';
import { Modal } from './Modal.jsx';
import { Card } from './Card.jsx';
import { cardFace } from '@shared/holdem/cards.js';

const chips = (amount) => (amount ?? 0).toLocaleString();

/** The pause between hands: who won, with what, and who busted out. */
export function PokerHandEnd({ room, actions }) {
  const last = room.game.lastHand;
  const [seconds, setSeconds] = useState(7);

  useEffect(() => {
    setSeconds(last?.uncontested ? 3 : 7);
    const id = setInterval(() => setSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [last?.number, last?.uncontested]);

  if (!last) return null;
  const title = last.winners.length > 1
    ? `Split pot: ${last.winnerNames.join(' & ')}`
    : `${last.winnerNames[0]} wins ${chips(last.pot)}`;

  return (
    <Modal
      title={title}
      actions={
        room.isHost ? (
          <button className="primary" onClick={() => actions.nextRound()}>
            Deal hand {last.number + 1} now
          </button>
        ) : null
      }
    >
      {last.uncontested ? (
        <p className="muted">Everyone folded, so no cards were shown.</p>
      ) : (
        <>
          {last.community.length > 0 && (
            <div className="community small-board">
              {last.community.map((card) => (
                <Card key={card} face={cardFace(card)} small />
              ))}
            </div>
          )}
          <ul className="showdown-list">
            {last.showdown.map((entry) => (
              <li key={entry.seat} className={last.winners.includes(entry.seat) ? 'won' : ''}>
                <span className="who">{room.seats[entry.seat]?.name}</span>
                <span className="cards">
                  {entry.hole.map((card) => (
                    <Card key={card} face={cardFace(card)} small />
                  ))}
                </span>
                <span className="hand-name">{entry.hand}</span>
                <strong>{last.payouts[entry.seat] > 0 ? `+${chips(last.payouts[entry.seat])}` : ''}</strong>
              </li>
            ))}
          </ul>
        </>
      )}

      {last.busted.length > 0 && (
        <p className="busted-line">
          {last.bustedNames.join(' and ')} {last.busted.length === 1 ? 'is' : 'are'} out.
        </p>
      )}

      <p className="muted small">Next hand deals in {seconds}s…</p>
    </Modal>
  );
}
