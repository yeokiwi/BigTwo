import { useEffect, useMemo, useRef, useState } from 'react';
import { Card, CardBacks } from './Card.jsx';
import { cardFace } from '@shared/holdem/cards.js';

const STREET_LABELS = {
  preflop: 'Pre-flop',
  flop: 'Flop',
  turn: 'Turn',
  river: 'River',
  complete: 'Showdown',
};

const chips = (amount) => (amount ?? 0).toLocaleString();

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

function seatRole(hand, seat) {
  if (!hand) return null;
  if (hand.button === seat) return 'D';
  if (hand.blinds?.small === seat) return 'SB';
  if (hand.blinds?.big === seat) return 'BB';
  return null;
}

function SeatPanel({ seat, player, hand, poker, isTurn, isYou }) {
  const out = poker.placements[seat.seat] !== null && poker.placements[seat.seat] !== undefined;
  const role = seatRole(hand, seat.seat);
  const classes = [
    'poker-seat',
    isTurn ? 'active' : '',
    player?.folded ? 'folded' : '',
    out ? 'out' : '',
    isYou ? 'you' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes}>
      <div className="poker-seat-head">
        <span className="seat-name">{seat.empty ? 'Empty' : seat.name}</span>
        {role && <span className={`chip-badge role-${role}`}>{role}</span>}
      </div>

      <div className="poker-seat-cards">
        {player?.hole ? (
          player.hole.map((card) => <Card key={card} face={cardFace(card)} small />)
        ) : (
          <CardBacks count={player && player.inHand && !player.folded ? 2 : 0} max={2} />
        )}
      </div>

      <div className="poker-seat-meta">
        {out ? (
          <span className="tag warn">out · {ordinal(poker.placements[seat.seat])}</span>
        ) : (
          <span className="stack">{chips(poker.stacks[seat.seat])}</span>
        )}
        {seat.isBot && <span className="tag bot">bot</span>}
        {!seat.isBot && !seat.connected && <span className="tag warn">away</span>}
        {player?.allIn && <span className="tag all-in">all in</span>}
        {player?.folded && <span className="tag">folded</span>}
        {isTurn && <span className="tag turn">to act</span>}
      </div>

      {player?.hand && <div className="poker-seat-hand">{player.hand}</div>}
      {player?.bet > 0 && <div className="poker-bet">{chips(player.bet)}</div>}
    </div>
  );
}

function ordinal(place) {
  if (!place) return '';
  const suffix = ['th', 'st', 'nd', 'rd'][place % 100 > 10 && place % 100 < 14 ? 0 : Math.min(place % 10, 4) % 4] || 'th';
  return `${place}${suffix}`;
}

/** Fold / check / call / raise, with a slider for the no-limit bet size. */
function ActionBar({ room, actions, legal, hand, isMyTurn }) {
  const [raiseTo, setRaiseTo] = useState(legal?.minRaiseTo ?? 0);
  const [showRaise, setShowRaise] = useState(false);
  const [notice, setNotice] = useState(null);
  const key = `${hand?.street}|${hand?.currentBet}|${isMyTurn}`;
  const lastKey = useRef(null);

  useEffect(() => {
    if (lastKey.current === key) return;
    lastKey.current = key;
    setShowRaise(false);
    setNotice(null);
    if (legal?.minRaiseTo) setRaiseTo(legal.minRaiseTo);
  }, [key, legal?.minRaiseTo]);

  if (!isMyTurn || !legal) {
    return (
      <div className="poker-actions waiting-actions">
        <span className="muted">
          {hand?.complete ? 'Hand over.' : `Waiting for ${room.seats[hand?.turn]?.name ?? 'the next player'}…`}
        </span>
      </div>
    );
  }

  const send = async (action) => {
    const ack = await actions.act(action);
    if (!ack?.ok) setNotice(ack?.error || 'That action was rejected.');
  };

  const pot = legal.pot ?? 0;
  const clampRaise = (value) => Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, Math.round(value)));
  const isBet = hand.currentBet === 0;
  const shortcuts = [
    { label: 'Min', value: legal.minRaiseTo },
    { label: '½ pot', value: clampRaise(hand.currentBet + pot / 2) },
    { label: 'Pot', value: clampRaise(hand.currentBet + pot) },
  ];

  return (
    <div className="poker-actions">
      <div className="button-row">
        <button className="secondary danger-outline" onClick={() => send({ type: 'fold' })}>
          Fold
        </button>
        {legal.canCheck ? (
          <button className="secondary" onClick={() => send({ type: 'check' })}>
            Check
          </button>
        ) : (
          <button className="secondary" onClick={() => send({ type: 'call' })}>
            {legal.isCallAllIn ? `Call all in ${chips(legal.callAmount)}` : `Call ${chips(legal.callAmount)}`}
          </button>
        )}
        {legal.canRaise && (
          <button className="primary" onClick={() => (showRaise ? send({ type: 'raise', amount: raiseTo }) : setShowRaise(true))}>
            {showRaise
              ? `${isBet ? 'Bet' : 'Raise to'} ${chips(raiseTo)}`
              : isBet ? 'Bet…' : 'Raise…'}
          </button>
        )}
      </div>

      {showRaise && legal.canRaise && (
        <div className="raise-panel">
          <input
            type="range"
            min={legal.minRaiseTo}
            max={legal.maxRaiseTo}
            step={1}
            value={raiseTo}
            aria-label="Amount to raise to"
            onChange={(e) => setRaiseTo(clampRaise(Number(e.target.value)))}
          />
          <div className="raise-shortcuts">
            {shortcuts
              .filter((s) => s.value < legal.maxRaiseTo)
              .map((shortcut) => (
                <button key={shortcut.label} className="link" onClick={() => setRaiseTo(shortcut.value)}>
                  {shortcut.label}
                </button>
              ))}
            <button className="link" onClick={() => setRaiseTo(legal.maxRaiseTo)}>
              All in {chips(legal.maxRaiseTo)}
            </button>
            <button className="link" onClick={() => setShowRaise(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {notice && <p className="feedback">{notice}</p>}
    </div>
  );
}

export function PokerTable({ room, actions }) {
  const poker = room.game;
  const hand = poker.hand;
  const mySeat = room.you?.seat ?? null;
  const isMyTurn = Boolean(hand) && !hand.complete && hand.turn === mySeat && room.phase === 'playing';
  const remaining = useCountdown(isMyTurn ? room.turnDeadline : null);

  const seatOrder = useMemo(() => {
    const order = [];
    const base = mySeat ?? -1;
    for (let step = 1; step <= room.seatCount; step++) {
      const seat = (base + step) % room.seatCount;
      if (seat !== mySeat) order.push(seat);
    }
    return order;
  }, [mySeat, room.seatCount]);

  if (!hand) return <p className="waiting">Shuffling up…</p>;

  const me = mySeat === null ? null : hand.players[mySeat];
  const myRole = mySeat === null ? null : seatRole(hand, mySeat);
  const legal = mySeat === null ? null : hand.legal;
  const timerPercent = remaining === null ? null : Math.max(0, Math.min(100, (remaining / room.turnMs) * 100));

  return (
    <div className="poker">
      <div className="poker-bar">
        <span>Hand {poker.handNumber}</span>
        <span>
          Blinds {chips(poker.blinds?.small)}/{chips(poker.blinds?.big)}
          {poker.blinds?.isLast ? '' : ` · up in ${poker.handsUntilRaise}`}
        </span>
        <span>{STREET_LABELS[hand.street] ?? hand.street}</span>
      </div>

      <div className="poker-opponents">
        {seatOrder.map((seat) => (
          <SeatPanel
            key={seat}
            seat={room.seats[seat]}
            player={hand.players[seat]}
            hand={hand}
            poker={poker}
            isTurn={hand.turn === seat && !hand.complete}
            isYou={false}
          />
        ))}
      </div>

      <div className="poker-center">
        <div className="community">
          {hand.community.map((card) => (
            <Card key={card} face={cardFace(card)} />
          ))}
          {Array.from({ length: 5 - hand.community.length }, (_, i) => (
            <div key={`slot-${i}`} className="card slot" />
          ))}
        </div>
        <div className="pot">
          Pot <strong>{chips(hand.pot)}</strong>
          {hand.pots && hand.pots.length > 1 && (
            <span className="muted small"> · {hand.pots.length} pots</span>
          )}
        </div>
      </div>

      <div className="poker-me">
        <div className="my-head">
          <span className="my-name">
            {room.you ? room.you.name : 'Watching'}
            {me && ` · ${chips(poker.stacks[mySeat])} chips`}
            {myRole && <span className={`chip-badge role-${myRole}`}>{myRole}</span>}
          </span>
          {isMyTurn ? (
            <span className="turn-flag">Your turn</span>
          ) : (
            me?.folded && <span className="muted">You folded this hand</span>
          )}
        </div>

        {timerPercent !== null && (
          <div className="timer" aria-hidden="true">
            <div className="timer-fill" style={{ width: `${timerPercent}%` }} />
          </div>
        )}

        <div className="my-hole">
          {hand.hole.length > 0 ? (
            hand.hole.map((card) => <Card key={card} face={cardFace(card)} dim={me?.folded} />)
          ) : (
            <span className="muted small">
              {mySeat === null ? 'You are watching this table.' : 'You are out of the tournament.'}
            </span>
          )}
          {me?.bet > 0 && <span className="my-bet">in front: {chips(me.bet)}</span>}
        </div>

        <ActionBar room={room} actions={actions} legal={legal} hand={hand} isMyTurn={isMyTurn} />
      </div>

      <ChipStandings room={room} />
    </div>
  );
}

/** Chip counts for the whole table, biggest stack first. */
export function ChipStandings({ room }) {
  const poker = room.game;
  return (
    <div className="scoreboard compact">
      <table>
        <thead>
          <tr>
            <th className="round-col">#</th>
            <th>Player</th>
            <th>Chips</th>
          </tr>
        </thead>
        <tbody>
          {poker.standings.map((row) => (
            <tr key={row.seat} className={row.place ? 'muted' : ''}>
              <td className="round-col">{row.place ? ordinal(row.place) : row.rank}</td>
              <td className={room.seats[row.seat]?.isYou ? 'you' : ''}>{room.seats[row.seat]?.name}</td>
              <td>{row.chips > 0 ? chips(row.chips) : 'out'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">
        {poker.startingChips.toLocaleString()} chips each to start · last player standing wins
      </p>
    </div>
  );
}
