import { useState } from 'react';

export function Home({ connected, actions, name, rememberName, initialCode = '' }) {
  const [playerName, setPlayerName] = useState(name);
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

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

  return (
    <div className="home">
      <header className="home-header">
        <h1>Big Two</h1>
        <p className="tagline">
          Four seats, thirteen cards each, ten rounds. Play with friends, fill the empty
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

        <button
          className="primary big"
          disabled={disabled}
          onClick={() => submit(() => actions.createRoom(playerName.trim()))}
        >
          Create a game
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

      <details className="rules-summary">
        <summary>How to play</summary>
        <ul>
          <li>Card order is 3 4 5 6 7 8 9 10 J Q K A 2, and suits break ties: ♦ &lt; ♣ &lt; ♥ &lt; ♠.</li>
          <li>Whoever holds the 3♦ opens the first round and must include it.</li>
          <li>Beat the last play with the same number of cards, or pass. Three passes clear the table.</li>
          <li>Five-card hands rank straight &lt; flush &lt; full house &lt; four of a kind &lt; straight flush.</li>
          <li>Empty your hand first to score nothing. Everyone else scores their leftover cards — doubled at 10 cards, tripled at 13.</li>
          <li>Lowest total at the end of the match wins. The host picks the length — ten rounds by default.</li>
        </ul>
      </details>
    </div>
  );
}
