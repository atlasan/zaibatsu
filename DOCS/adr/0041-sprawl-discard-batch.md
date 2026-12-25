# ADR-0041: Sprawl's discard commitments and short hands

- Status: accepted
- Date: 2026-12-25
- Related: [ADR-0016](0016-internal-arrows-and-global-discard-decisions.md), [ADR-0039](0039-hacktivism-marker-sacrifice.md), [ADR-0040](0040-emp-sacrifice-batch.md), [SR-BOARD-009](../rules/speedrunners/board-and-movement.md#sr-board-009-sprawl-printed-topology-and-global-discard), [backlog](../../tasks/BACKLOG.md) (T-RULES-026)

## Context

Sprawl reads that on placement every player discards one hand card for each pawn they control. ADR-0016 built the decision as private commitments applied together but left it experimental: the sources give no order across players, and they do not say what a player does with fewer cards than the count. Until now a short hand rejected the placement, leaving a paid Search with no legal continuation.

## Decision

1. Each affected player commits their own cards privately, in any order. Hand cards are hidden, so commitments stay hidden until everyone has chosen; then every discard is revealed and applied together in seat and hand order. This matches the public batches of ADR-0039 and ADR-0040, with privacy because the chosen objects are secret.
2. The count is fixed when the tile is placed: one card per controlled pawn, retained pawns included.
3. A player with fewer cards than the count discards every card they hold. A player with an empty hand has nothing to discard and is skipped. Nobody can decline.

## Consequences

Sprawl placement always completes. `BeginBlockDiscards` / `beginBlockDiscards` cap each amount at the hand size; the batch, privacy and events are unchanged. The tile is no longer provisional and SR-BOARD-009 is implemented.

## Alternatives considered

Rejecting the placement stalls the game. Making a short player discard other things (attachments, counters) invents a substitute cost. Public sequential commitments would reveal hidden cards early.
