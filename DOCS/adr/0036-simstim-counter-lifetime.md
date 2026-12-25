# ADR-0036: Simstim counter lifetime

- Status: accepted
- Date: 2026-12-25
- Related: [SR-CARD-006](../rules/speedrunners/pawns-abilities-and-cards.md#sr-card-006-simstim-movement-and-bonus-lifetime), [backlog](../../tasks/BACKLOG.md) (T-RULES-004)

## Context

Simstim Record (EN action cards p.1 card 2; ES p.1 card 3) prints "As long as you control this card, gain a one Bonus counter." Neither language says when the counter is taken, what happens when control ends, or what happens when the counter has already been spent, for example on another attachment's cost (EN pp.18, 35). Bonus counters are physical: the configured supply is shared by the reserve, players' free counters, attachment investments and counters on the board (SR-ECON). The card stayed provisional and the engines executed only its movement cancellation.

## Decision

1. An attached card is controlled by the controller of the pawn or block it is attached to. While a player controls Simstim Record they hold one bonus counter taken from the reserve. The engines record each held counter as a grant on the physical attachment.
2. Control starts when the card is attached under a player's control or when a player gains control of the pawn holding it. The counter is taken at once if the reserve has one. With an empty reserve the grant waits and is taken as soon as a counter returns to the reserve.
3. Control ends when the card leaves play (discarded, or cleaned up with its pawn) or when another player, or no player, takes control of its pawn. The former holder then returns one free bonus counter to the reserve. If they have no free counter, the counter has been spent: nothing is returned, no paid cost is undone and no attachment is discarded.
4. A grant is reconciled after every accepted action, choice and phase, so every path that moves the card or its pawn is covered by one rule.

The data field is `attach.controlledBonus: 1`. `ReconcileControlledBonus` / `reconcileControlledBonus` keep `GameState.controlledBonusGrants` in step and emit `bonus-awarded` and `bonus-withdrawn`.

## Consequences

Simstim Record is no longer provisional. A player can spend the counter like any other, so losing the card never cascades through other attachments. A player who has spent every free counter keeps the benefit of the spent one. That is the price of not inventing a debt mechanic the card does not print.

## Alternatives considered

Debiting the counter even when spent (a negative balance or a forced discard of a paid attachment) invents a cascade the card does not print. A once-only gain on attaching ignores "as long as". A virtual counter that never leaves the supply would break physical conservation and could not be spent.
