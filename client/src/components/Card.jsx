// Card rendering is shared by both games, so it takes a plain
// `{ rank, suit }` face rather than either game's card encoding.

const SUIT_NAMES = ['diamonds', 'clubs', 'hearts', 'spades'];
const SUIT_SYMBOLS = ['♦', '♣', '♥', '♠'];

export function Card({ face, selected = false, disabled = false, onToggle = null, small = false, dim = false }) {
  const classes = [
    'card',
    SUIT_NAMES[face.suit],
    selected ? 'selected' : '',
    disabled ? 'disabled' : '',
    small ? 'small' : '',
    dim ? 'dim' : '',
    onToggle ? 'clickable' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const label = `${face.rank} of ${SUIT_NAMES[face.suit]}`;
  const content = (
    <>
      <span className="corner">{face.rank}</span>
      <span className="pip">{SUIT_SYMBOLS[face.suit]}</span>
    </>
  );

  if (!onToggle) {
    return (
      <div className={classes} aria-label={label} role="img">
        {content}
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
      onClick={onToggle}
    >
      {content}
    </button>
  );
}

/** Face-down cards, used for hands you are not allowed to see. */
export function CardBacks({ count, small = true, max = 13 }) {
  const shown = Math.min(count, max);
  return (
    <div className="card-backs">
      {Array.from({ length: shown }, (_, i) => (
        <div key={i} className={`card back${small ? ' small' : ''}`} />
      ))}
    </div>
  );
}
