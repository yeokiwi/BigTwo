# Big Two — the rules this app implements

(For poker, see [POKER.md](POKER.md).)

Big Two goes by many house rules. These are the ones the engine in
`shared/bigtwo/` enforces; the same code validates every play on the server and
previews it in the browser.

## Card order

Ranks, low to high:

```
3  4  5  6  7  8  9  10  J  Q  K  A  2
```

Suits break ties, low to high:

```
♦ (diamonds)  <  ♣ (clubs)  <  ♥ (hearts)  <  ♠ (spades)
```

So `4♦` beats `3♠`, and `4♠` beats `4♥`.

## Dealing and the opening play

Four seats, 13 cards each. In the first round of a match the player holding the
**3♦** leads, and their opening play must contain it. Every later round is led
by whoever won the previous one, with no restriction on what they play.

## Combinations

You may play one, two, three or five cards:

| Play | Notes | Compared by |
| --- | --- | --- |
| Single | any card | rank, then suit |
| Pair | two of a rank | the higher card |
| Triple | three of a rank | the rank |
| Straight | five consecutive ranks | the highest card |
| Flush | five of one suit | suit first, then the highest card |
| Full house | three of a rank plus a pair | the rank of the triple |
| Four of a kind | four of a rank plus any fifth card | the rank of the four |
| Straight flush | five consecutive ranks in one suit | the highest card |

Four cards on their own is not a play — a four of a kind must be played as five
cards with a kicker.

Five-card hands rank against each other in this order:

```
straight  <  flush  <  full house  <  four of a kind  <  straight flush
```

**Straights** run from `3-4-5-6-7` up to `10-J-Q-K-A`. A `2` is the highest
single card in the game but may not sit inside a straight, so `J-Q-K-A-2` and
`2-3-4-5-6` are not legal plays.

## Playing a trick

The player in the lead may play any legal combination. Everyone else, in turn,
must either beat it with **the same number of cards** or pass.

Passing puts you out for the rest of that trick. Once every other player has
passed, the trick is cleared and whoever played last leads a new one — with any
combination they like.

The round ends the instant a player runs out of cards.

## Scoring

The player who goes out scores nothing. Everyone else scores penalty points for
the cards still in their hand:

| Cards left | Penalty |
| --- | --- |
| 1–9 | 1 point per card |
| 10–12 | 2 points per card |
| 13 (never played a card) | 3 points per card |

So 4 cards left is 4 points, 10 cards left is 20, and a whole untouched hand of
13 is 39.

A match is **10 rounds** by default. The host chooses the length in the lobby —
anything from 1 to 20 rounds — before the game starts.

The lowest total wins. If two players finish level, the one who won more rounds
places higher; players level on both share the place.

## Timing

A player has 45 seconds to act. When the clock runs out the server plays the
lowest legal move on their behalf, or passes. A player who disconnects is
covered by a bot until they come back — their seat is held for them.
