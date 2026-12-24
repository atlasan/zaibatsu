# ADR-0032: Spammer discards itself and bans Add-ons while the pawn stays on the board

- Status: accepted
- Date: 2026-12-24
- Related: [SR-CARD-016](../rules/speedrunners/pawns-abilities-and-cards.md#sr-card-016-spammer-discard-and-continuing-ban), [backlog](../../tasks/BACKLOG.md)

## Context

Spammer prints: "This pawn discards all attached cards. This pawn can no longer attach Add-On cards." Both languages name all attached cards without excluding Spammer, and the ban states no end (T-RULES-015). The card stayed out of the deck.

## Decision

Attaching Spammer discards every card attached to the target pawn, Spammer included, with the usual refunds of paid counters. The pawn then carries a pawn-level ban: it cannot attach cards of type Add-on, whoever controls it. The ban follows the pawn through takeover and ends when the pawn leaves the board (elimination or a return to reserve); a pawn that re-enters starts without it. Other attachment types (Modules, Weapons and so on) stay allowed.

## Consequences

Spammer joins the deck as the card-attach op `ban-target-add-ons`. Pawns gain an `addOnsBanned` flag in state and snapshots, omitted when false. T-RULES-015 closes.

## Alternatives considered

Keeping Spammer attached to carry the ban contradicts "all attached cards". Discarding Spammer and forgetting the ban drops half the printed text. A ban that survives elimination would attach a rule to a pawn that has left play, which the rulebook does not do for any other effect.
