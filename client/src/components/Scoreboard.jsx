/** Round-by-round penalty points with running totals. Lowest total wins. */
export function Scoreboard({ room, compact = false }) {
  const { scoreboard, totalRounds, roundNumber } = room.game;
  const { seats } = room;
  const rounds = scoreboard.rounds;
  const best = Math.min(...scoreboard.totals);

  return (
    <div className={`scoreboard${compact ? ' compact' : ''}`}>
      <table>
        <thead>
          <tr>
            <th className="round-col">Round</th>
            {seats.map((seat) => (
              <th key={seat.seat} className={seat.isYou ? 'you' : ''}>
                {seat.empty ? '—' : seat.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rounds.map((row, index) => (
            <tr key={index}>
              <td className="round-col">{index + 1}</td>
              {row.map((points, seat) => (
                <td key={seat} className={points === 0 ? 'winner-cell' : ''}>
                  {points === 0 ? '—' : points}
                </td>
              ))}
            </tr>
          ))}
          {rounds.length === 0 && (
            <tr>
              <td className="round-col">1</td>
              {seats.map((seat) => (
                <td key={seat.seat} className="muted">·</td>
              ))}
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr>
            <th className="round-col">Total</th>
            {scoreboard.totals.map((total, seat) => (
              <td key={seat} className={total === best ? 'leading' : ''}>
                {total}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
      <p className="muted small">
        Round {Math.min(roundNumber, totalRounds)} of {totalRounds} · lowest total wins
      </p>
    </div>
  );
}
