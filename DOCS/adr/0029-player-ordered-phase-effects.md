# ADR-0029: The active player orders simultaneous phase effects

- Status: accepted
- Date: 2026-12-24
- Related: [turn rules](../rules/speedrunners/turns-and-actions.md#sr-turn-006-typed-phase-obligations-and-player-decisions), [domain model](../domain-model.md), [parity](../parity.md), [backlog](../../tasks/BACKLOG.md)

## Context

The bilingual p.8 beginning phase resolves every beginning effect before marker removal. It does not say in which order two effects due at the same time resolve, and the end of the action phase says no more. The scheduler refused any phase with two or more due effects (PHASE-EFFECT-ORDER). Many printed attachments have beginning effects: Hazards, Cardboard Box, Berserker, Rods from God, Tsar Bomba, Electric Sheep, Jetpack and Insider Trading. Ordinary games hit the refusal and could not continue.

## Decision

When two or more effects of the current player's phase are still due and their sources are still in play, the engine opens a `phase-order` choice for the active player. Each response names one due effect (`optionId` is its pending-effect id). The chosen effect moves to the front, is marked `chosen`, and resolves, including any choice of its own. The engine then asks again while two or more remain. A single remaining effect resolves without a choice. An effect whose source left play is dropped, as before.

The active player chooses because every collected effect belongs to their own pawns and control cards, and the rulebook gives that player the decisions of their own turn (p.8). Asking one at a time keeps each later choice informed by the earlier results.

## Consequences

Games with several beginning or end-of-action effects can continue. PHASE-EFFECT-ORDER is settled. Cards that were provisional only for this reason can be promoted under their own tasks. The choice id is `<turn>:<phase>:order:<remaining>`, the same in both mirrors. The separate native official gate for pawn effects (Gynoid) and the simultaneous elimination-prevention order (PREVENTION-SIMULTANEOUS) are not covered by this decision.

## Alternatives considered

A fixed order (board order, attachment order) is simpler, but no printed rule supports any fixed order, and it would make physical seating decide outcomes. Choosing the whole order up front hides information the player gains as effects resolve. Keeping the refusal leaves ordinary games unplayable.
