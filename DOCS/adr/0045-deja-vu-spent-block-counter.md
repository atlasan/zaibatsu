# ADR-0045: Deja Vu on a block whose single counter was already placed

- Status: accepted
- Date: 2026-12-25
- Related: [ADR-0042](0042-bonus-reserve-shortfall.md), [ADR-0044](0044-official-speedrunners-mode.md), [SR-CARD-031](../rules/speedrunners/pawns-abilities-and-cards.md#sr-card-031-deja-vu-block-re-activation), [SR-BOARD-021](../rules/speedrunners/board-and-movement.md#sr-board-021-arms-industry-and-its-physical-block-counter)

## Context

Deja Vu is mandatory: at the beginning of its controller's turn it is discarded and activates the in-Cybernet effect of the block its pawn occupies. Arms Industry's in-Cybernet effect puts that tile's one physical Bonus counter on it. SR-BOARD-021 keeps a single counter per tile: a collected receipt never creates another, and a duplicated placement is rejected.

When a pawn carrying Deja Vu began a turn on Arms Industry after its counter was placed, the re-activation was rejected. The beginning phase could neither resolve nor advance, so the match stopped. The first official random-legal sweeps (ADR-0044) hit this.

## Decision

On a block that places a physical block counter, Deja Vu's re-activation places it only if the tile has never held its counter. It can still be placed if, for example, an empty reserve left the tile without one (ADR-0042). If the counter was already placed, whether it still sits there or was collected, the activation does nothing more. Deja Vu is still discarded and the phase continues. `BlockBonusPlaced` / `blockBonusPlaced` decide this, and `activate-block-effect` checks it before activating. A direct duplicate placement still rejects.

## Consequences

- No mandatory beginning effect can stall a match on Arms Industry.
- The tile keeps one counter for the whole match, as SR-BOARD-021 requires.
- Mirrored tests cover both readings: a spent counter adds nothing, and an unplaced counter is placed now.

## Alternatives considered

- **Place another counter from the reserve.** Rejected: the tile has one counter position (H1). The engine models one counter per tile, and a second would make control transfer two counters, which the printed tile never shows.
- **Let the player skip Deja Vu.** Rejected: the card is mandatory, like the Hazard cards (SR-CARD-031).
