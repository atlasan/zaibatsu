# ADR-0030: Readings for four open Speedrunners card gates

- Status: accepted
- Date: 2026-12-24
- Related: [turn rules](../rules/speedrunners/turns-and-actions.md), [card rules](../rules/speedrunners/pawns-abilities-and-cards.md), [ADR-0029](0029-player-ordered-phase-effects.md), [backlog](../../tasks/BACKLOG.md)

## Context

Four printed cards were fully implemented but kept `provisional` because their text leaves one question open. The consulted sources do not answer these questions, and no ruling is available. Holding them back keeps ordinary decks from playing official games. Each question has one reading that follows the printed words most closely.

## Decision

- **FORCED-DISCARD-SHORTFALL (Insider Trading, T-RULES-007).** A mandatory discard of N cards from a hand holding fewer than N discards every card in hand. An empty hand discards nothing and the effect still resolves. The pawn is not eliminated and the effect is not skipped. Both mirrors cap the `discard-cards` choice amount at the hand size when the choice opens, so an earlier effect that changed the hand is counted.
- **JETPACK-THREAT-ACTIVATION (Jetpack, T-RULES-008).** The English card is the primary source and says "move". The relocation is ordinary movement: canonical data sets `threatMode: normal-movement`. Movement restrictions apply, threats at the destination wake and fight, and the beginning phase resumes afterwards. An effect with no threat mode stays gated for other data.
- **Black Cube markers (T-RULES-065).** Skipping the beginning phase skips all of it, including start-of-turn marker removal (p.8 places that removal inside the phase).
- **Kamikaze timing (T-RULES-067).** The colon form is an activated cost and effect with no battery. It is a free action in its controller's action phase, limited to one use by its sacrifice cost.

## Consequences

Insider Trading, Jetpack, Black Cube and Kamikaze drop `provisional`. Their rule modules and claims record these readings. Kamikaze still refuses a defeated pawn with an elimination-prevention attachment under PREVENTION-SIMULTANEOUS, which this ADR does not settle. A later primary source or erratum supersedes any of these readings through a new ADR.

## Alternatives considered

Rejecting an underfilled discard leaves the beginning phase unplayable; eliminating the pawn adds a penalty no text prints. Reading Jetpack as placement follows the Spanish wording over the English primary card. Removing markers under Black Cube adds an exception the card does not print. Treating Kamikaze as a battery ability adds a marker the card does not show.
