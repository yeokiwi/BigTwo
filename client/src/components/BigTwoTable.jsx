import { useEffect, useMemo, useRef, useState } from 'react';
import { Card, CardBacks } from './Card.jsx';
import { Scoreboard } from './Scoreboard.jsx';
import { classify, describe } from '@shared/bigtwo/combos.js';
import { validatePlay, legalMoves } from '@shared/bigtwo/rules.js';
import { chooseMove } from '@shared/bigtwo/bot.js';
import { cardLabel, cardFace } from '@shared/bigtwo/cards.js';

/**
 * Rebuild just enough round state for the shared bot to advise on this hand.
 * Only our own cards are real; the other seats are placeholders of the right
 * length, which is all the bot reads from them.
 */
function adviceState(round, mySeat) {
  return {
    seats: 4,
    hands: round.counts.map((count, seat) =>
      seat === mySeat ? round.hand.slice() : new Array(count).fill(-1),
    ),
    turn: round.turn,
    trick: round.trick ? classify(round.trick.cards) : null,
    trickOwner: round.trickOwner,
    passed: round.passed,
    requiredCard: round.requiredCard,
    finished: round.finished,
    playCount: round.requiredCard === null ? 1 : 0,
  };
}

function useCountdown(deadline) {
  const [remaining, setRemaining] = useState(null);
  useEffect(() => {
    if (!deadline) {
      setRemaining(null);
      return undefined;
    }
    const tick = () => setRemaining(Math.max(0, deadline - Date.now()));
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [deadline]);
  return remaining;
}

function SeatPanel({ seat, round, position, lastPlay }) {
  const isTurn = round && round.turn === seat.seat;
  const passed = round && round.passed[seat.seat];
  const count = round ? round.counts[seat.seat] : 0;

  return (
    <div className={`seat-panel ${position}${isTurn ? ' active' : ''}${passed ? ' passed' : ''}`}>
      <div className="seat-head">
        <span className="seat-name">{seat.empty ? 'Empty' : seat.name}</span>
        {seat.isBot && <span className="tag bot">bot</span>}
        {!seat.isBot && !seat.connected && <span className="tag warn">away</span>}
      </div>
      <CardBacks count={count} />
      <div className="seat-meta">
        <span className="count">{count} card{count === 1 ? '' : 's'}</span>
        {passed && <span className="tag">passed</span>}
        {isTurn && <span className="tag turn">thinking…</span>}
      </div>
      {lastPlay && <div className="seat-last">{lastPlay}</div>}
    </div>
  );
}

export function BigTwoTable({ room, actions }) {
  const bigtwo = room.game;
  const round = bigtwo.round;
  const mySeat = room.you?.seat ?? null;
  const [selected, setSelected] = useState([]);
  const [notice, setNotice] = useState(null);
  const lastTrickKey = useRef(null);

  const isMyTurn = round && !round.finished && round.turn === mySeat && room.phase === 'playing';
  const remaining = useCountdown(isMyTurn ? room.turnDeadline : null);

  // Clear the selection whenever the table state moves on.
  const trickKey = round ? `${round.trick?.cards.join(',') ?? 'lead'}|${round.turn}` : '';
  useEffect(() => {
    if (lastTrickKey.current !== trickKey) {
      lastTrickKey.current = trickKey;
      setSelected([]);
      setNotice(null);
    }
  }, [trickKey]);

  const trickCombo = useMemo(
    () => (round?.trick ? classify(round.trick.cards) : null),
    [round?.trick?.cards?.join(',')],
  );

  const check = useMemo(() => {
    if (!round || selected.length === 0) return null;
    return validatePlay(round.hand, selected, trickCombo, round.requiredCard);
  }, [round, selected, trickCombo]);

  const stuck = useMemo(() => {
    if (!round || !isMyTurn) return false;
    return legalMoves(round.hand, trickCombo, round.requiredCard).length === 0;
  }, [round, isMyTurn, trickCombo]);

  if (!round || mySeat === null) {
    return <p className="waiting">Waiting for the table…</p>;
  }

  const toggle = (card) => {
    setNotice(null);
    setSelected((current) =>
      current.includes(card) ? current.filter((c) => c !== card) : [...current, card],
    );
  };

  const submitPlay = async () => {
    const ack = await actions.playCards(selected);
    if (ack?.ok) setSelected([]);
    else setNotice(ack?.error || 'That play was rejected.');
  };

  const hint = () => {
    const move = chooseMove(adviceState(round, mySeat), mySeat, 'normal');
    if (move.action === 'pass') {
      setSelected([]);
      setNotice('Nothing here beats that — passing is the play.');
    } else {
      setSelected(move.cards);
      setNotice(null);
    }
  };

  const seatOrder = [1, 2, 3].map((offset) => (mySeat + offset) % 4);
  const positions = ['left', 'top', 'right'];
  const lastPlayBySeat = {};
  for (const entry of round.lastPlays) {
    lastPlayBySeat[entry.seat] =
      entry.type === 'pass' ? 'passed' : `played ${entry.cards.map(cardLabel).join(' ')}`;
  }

  const timerPercent =
    remaining === null ? null : Math.max(0, Math.min(100, (remaining / room.turnMs) * 100));

  return (
    <div className="game">
      <div className="table-grid">
        {seatOrder.map((seatIndex, i) => (
          <SeatPanel
            key={seatIndex}
            seat={room.seats[seatIndex]}
            round={round}
            position={positions[i]}
            lastPlay={lastPlayBySeat[seatIndex]}
          />
        ))}

        <div className="table-center">
          <div className="trick">
            {round.trick ? (
              <>
                <div className="trick-cards">
                  {round.trick.cards.map((card) => (
                    <Card key={card} face={cardFace(card)} />
                  ))}
                </div>
                <p className="trick-label">
                  {describe(trickCombo)} from {room.seats[round.trickOwner]?.name ?? 'the table'}
                </p>
              </>
            ) : (
              <p className="trick-label empty-trick">
                {round.turn === mySeat ? 'Your lead — play anything.' : 'Table is clear.'}
              </p>
            )}
          </div>
          {round.requiredCard !== null && (
            <p className="hint-line">The opening play must contain the 3♦.</p>
          )}
        </div>
      </div>

      <div className="my-area">
        <div className="my-head">
          <span className="my-name">
            {room.you.name} · {round.hand.length} card{round.hand.length === 1 ? '' : 's'}
          </span>
          {isMyTurn ? (
            <span className="turn-flag">Your turn</span>
          ) : (
            <span className="muted">Waiting for {room.seats[round.turn]?.name ?? 'the next player'}…</span>
          )}
        </div>

        {timerPercent !== null && (
          <div className="timer" aria-hidden="true">
            <div className="timer-fill" style={{ width: `${timerPercent}%` }} />
          </div>
        )}

        <div className="hand">
          {round.hand.map((card) => (
            <Card
              key={card}
              face={cardFace(card)}
              selected={selected.includes(card)}
              onToggle={() => toggle(card)}
              disabled={!isMyTurn}
            />
          ))}
        </div>

        <div className="controls">
          <button
            className="primary"
            disabled={!isMyTurn || !check?.ok}
            onClick={submitPlay}
          >
            Play{check?.ok ? ` ${describe(check.combo)}` : ''}
          </button>
          <button
            className="secondary"
            disabled={!isMyTurn || !round.trick}
            onClick={() => actions.passTurn()}
          >
            Pass
          </button>
          <button className="secondary" disabled={!isMyTurn} onClick={hint}>
            Hint
          </button>
          <button className="link" disabled={selected.length === 0} onClick={() => setSelected([])}>
            Clear
          </button>
        </div>

        <p className="feedback">
          {notice
            || (selected.length > 0 && !check?.ok && check?.error)
            || (isMyTurn && stuck && 'No legal play from this hand — you have to pass.')
            || ''}
        </p>
      </div>

      <Scoreboard room={room} compact />
    </div>
  );
}
