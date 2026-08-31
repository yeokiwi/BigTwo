import { rankOf, suitOf, RANKS, SUITS, SUIT_SYMBOLS } from '@shared/bigtwo/cards.js';

/** A single playing card. `onToggle` makes it selectable. */
export function Card({ card, selected = false, disabled = false, onToggle = null, small = false }) {
  const rank = RANKS[rankOf(card)];
  const suit = suitOf(card);
  const classes = [
    'card',
    SUITS[suit],
    selected ? 'selected' : '',
    disabled ? 'disabled' : '',
    small ? 'small' : '',
    onToggle ? 'clickable' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const label = `${rank} of ${SUITS[suit]}`;

  if (!onToggle) {
    return (
      <div className={classes} aria-label={label} role="img">
        <span className="corner">{rank}</span>
        <span className="pip">{SUIT_SYMBOLS[suit]}</span>
      </div>
    );
  }

  return (
    <button
      type="button"
      className={classes}
      aria-label={label}
      aria-pressed={selected}
      disabled={disabled}
      onClick={() => onToggle(card)}
    >
      <span className="corner">{rank}</span>
      <span className="pip">{SUIT_SYMBOLS[suit]}</span>
    </button>
  );
}

/** Face-down cards, used for opponents' hands. */
export function CardBacks({ count, small = true }) {
  const shown = Math.min(count, 13);
  return (
    <div className="card-backs">
      {Array.from({ length: shown }, (_, i) => (
        <div key={i} className={`card back${small ? ' small' : ''}`} />
      ))}
    </div>
  );
}
