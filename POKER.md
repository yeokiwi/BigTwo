# Texas Hold'em — the rules this app implements

No-limit Hold'em, played as a single-table tournament. The engine in
`shared/holdem/` enforces every rule below; the same code runs on the server
(which is the only authority) and in the browser.

## The table

Two to six seats — the host picks the size in the lobby, and any seat still
empty when the game starts is filled by a computer player. Everyone begins with
the same stack (500, 1,000, 2,000 or 5,000 chips, host's choice).

## A hand

1. The dealer button moves one seat to the left of the previous hand, skipping
   anyone who has busted.
2. The player to the button's left posts the **small blind**, the next the **big
   blind**. Heads-up, the button *is* the small blind and acts first before the
   flop; after the flop the big blind acts first.
3. Everyone is dealt **two hole cards**, face down and private.
4. Four betting rounds, with community cards dealt between them:

   | Round | Board |
   | --- | --- |
   | Pre-flop | none |
   | Flop | three cards |
   | Turn | a fourth card |
   | River | a fifth card |

5. Anyone still in at the end shows their cards, and the best five-card hand
   from their two plus the five on the table wins the pot. If everyone else
   folds, the last player takes the pot without showing anything.

## Betting

On your turn you may:

- **Fold** — give up the hand.
- **Check** — pass, only when there is no bet to you.
- **Call** — match the current bet. If it is more than you have left, you call
  all-in for what you have.
- **Bet / raise** — any amount up to your whole stack (no limit). A raise must
  be at least as big as the last raise, unless you are moving all-in for less.

A raise re-opens the betting: everyone still in has to answer it. An all-in for
*less* than a full raise does not — players who already acted can only call it
or fold, which is the standard rule.

Pre-flop, the big blind gets the **option**: if nobody raised, they can still
check to see a flop or raise it up.

## Side pots

When a short stack is all-in, they can only win the part of the pot they paid
for. The chips are split into a main pot and side pots by how much each player
put in; players who folded still leave their chips behind but cannot win them.

A split pot is divided evenly, and any odd chip goes to the first winner to the
left of the button — as at a real table.

## Hand rankings

From weakest to strongest:

```
High card < Pair < Two pair < Three of a kind < Straight
          < Flush < Full house < Four of a kind < Straight flush
```

Aces are high, and suits never break a tie — two identical hands split the pot.
The one exception to "aces are high" is the **wheel**, A-2-3-4-5, which is a
five-high straight (the lowest one). An ace-high straight flush is a royal
flush.

## The tournament

Blinds start at 10/20 for a 1,000-chip stack and scale with whatever starting
stack was chosen, then climb a fixed ladder. How fast is up to the host:

| Speed | Blinds go up |
| --- | --- |
| Turbo | every 3 hands |
| Normal | every 6 hands |
| Slow | every 10 hands |

Lose all your chips and you are out, and your finishing place is recorded — if
two players bust in the same hand, whoever started that hand with more chips
finishes higher. The last player with chips wins.

## Timing

A player has 30 seconds to act. When the clock runs out the server acts for
them — checking if it is free, folding otherwise. A player who disconnects is
covered by a bot until they come back; their seat and their chips are held.
