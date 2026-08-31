// Classic Big Two penalty scoring.
//
// Each player who did not go out scores penalty points equal to the number of
// cards left in their hand, doubled when 10-12 cards remain and tripled when
// all 13 remain. Lowest total after the final round wins.

export const TOTAL_ROUNDS = 10;

export function multiplierFor(cardsLeft) {
  if (cardsLeft >= 13) return 3;
  if (cardsLeft >= 10) return 2;
  return 1;
}

/** Penalty points for a single player's leftover cards. */
export function penaltyFor(cardsLeft) {
  return cardsLeft * multiplierFor(cardsLeft);
}

/**
 * Score one round. `cardsLeft` is an array of leftover card counts per seat;
 * the seat with zero cards is the round winner and scores nothing.
 */
export function roundScores(cardsLeft) {
  return cardsLeft.map((n) => penaltyFor(n));
}

/** Column-wise totals across every completed round. */
export function totals(rounds, seats = 4) {
  const sums = new Array(seats).fill(0);
  for (const round of rounds) {
    round.forEach((points, seat) => {
      sums[seat] += points;
    });
  }
  return sums;
}

/**
 * Final standings. Lowest total wins; ties are broken by the number of rounds
 * won, and players still level after that share the position.
 */
export function matchStandings(rounds, seats = 4) {
  const totalPoints = totals(rounds, seats);
  const wins = new Array(seats).fill(0);
  for (const round of rounds) {
    round.forEach((points, seat) => {
      if (points === 0) wins[seat] += 1;
    });
  }

  const entries = totalPoints.map((points, seat) => ({ seat, points, wins: wins[seat] }));
  entries.sort((a, b) => a.points - b.points || b.wins - a.wins);

  let place = 0;
  let previous = null;
  entries.forEach((entry, index) => {
    if (!previous || entry.points !== previous.points || entry.wins !== previous.wins) {
      place = index + 1;
    }
    entry.place = place;
    previous = entry;
  });

  const winners = entries.filter((e) => e.place === 1).map((e) => e.seat);
  return { standings: entries, winners, totals: totalPoints, wins };
}
