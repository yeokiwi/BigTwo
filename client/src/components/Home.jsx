import { useEffect, useState } from 'react';

const HOW_TO_PLAY = {
  bigtwo: [
    'Card order is 3 4 5 6 7 8 9 10 J Q K A 2, and suits break ties: ♦ < ♣ < ♥ < ♠.',
    'Whoever holds the 3♦ opens the first round and must include it.',
    'Beat the last play with the same number of cards, or pass. Three passes clear the table.',
    'Five-card hands rank straight < flush < full house < four of a kind < straight flush.',
    'Empty your hand first to score nothing. Everyone else scores their leftover cards — doubled at 10 cards, tripled at 13.',
    'Lowest total at the end of the match wins. The host picks the length — ten rounds by default.',
  ],
  holdem: [
    'Two cards each, then five community cards dealt as a flop, a turn and a river.',
    'Four betting rounds: check, bet, call, raise or fold. No limit — you can push your whole stack in.',
    'The best five cards out of your two and the five on the table win the pot.',
    'Hands rank high card < pair < two pair < trips < straight < flush < full house < quads < straight flush.',
    'Blinds go up as the game runs, so the table cannot stall.',
    'Lose your chips and you are out. The last player with chips wins the tournament.',
  ],
};

export function Home({ connected, actions, name, rememberName, catalogue, initialCode = '' }) {
  const [playerName, setPlayerName] = useState(name);
  const [code, setCode] = useState(initialCode);
  const [gameType, setGameType] = useState(catalogue[0]?.id ?? 'bigtwo');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    if (catalogue.length && !catalogue.some((game) => game.id === gameType)) {
      setGameType(catalogue[0].id);
    }
  }, [catalogue, gameType]);

  const submit = async (fn) => {
    setBusy(true);
    setMessage(null);
    rememberName(playerName.trim());
    const ack = await fn();
    setBusy(false);
    if (!ack?.ok) setMessage(ack?.error || 'That did not work.');
    else if (ack.code) window.location.hash = `#/r/${ack.code}`;
  };

  const disabled = busy || !connected || !playerName.trim();
  const chosen = catalogue.find((game) => game.id === gameType);

  return (
    <div className="home">
      <header className="home-header">
        <h1>Card Table</h1>
        <p className="tagline">
          Big Two and Texas Hold&rsquo;em in the browser. Play with friends, fill the empty
          chairs with bots.
        </p>
      </header>

      <div className="panel">
        <label className="field">
          <span>Your name</span>
          <input
            value={playerName}
            maxLength={16}
            placeholder="e.g. Alex"
            onChange={(e) => setPlayerName(e.target.value)}
          />
        </label>

        <fieldset className="game-picker">
          <legend>Pick a game</legend>
          {catalogue.map((game) => (
            <button
              key={game.id}
              type="button"
              className={`game-option${game.id === gameType ? ' chosen' : ''}`}
              aria-pressed={game.id === gameType}
              onClick={() => setGameType(game.id)}
            >
              <span className="game-name">{game.name}</span>
              <span className="game-tagline">{game.tagline}</span>
              <span className="game-seats muted small">
                {game.minSeats === game.maxSeats
                  ? `${game.maxSeats} players`
                  : `${game.minSeats}–${game.maxSeats} players`}
              </span>
            </button>
          ))}
        </fieldset>

        <button
          className="primary big"
          disabled={disabled || !chosen}
          onClick={() => submit(() => actions.createRoom(playerName.trim(), gameType))}
        >
          {chosen ? `Create a ${chosen.name} game` : 'Create a game'}
        </button>

        <div className="divider"><span>or join one</span></div>

        <form
          className="join-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (!disabled && code.trim()) submit(() => actions.joinRoom(code.trim(), playerName.trim()));
          }}
        >
          <input
            className="code-input"
            value={code}
            maxLength={4}
            placeholder="CODE"
            autoCapitalize="characters"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
          />
          <button className="secondary" disabled={disabled || code.trim().length < 4} type="submit">
            Join
          </button>
        </form>

        {message && <p className="error">{message}</p>}
        {!connected && <p className="muted">Connecting to the server…</p>}
      </div>

      {chosen && (
        <details className="rules-summary">
          <summary>How to play {chosen.name}</summary>
          <ul>
            {(HOW_TO_PLAY[chosen.id] || []).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
