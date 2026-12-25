# ADR-0040: Electromagnetic Pulse sacrifice order and retained pawns

- Status: accepted
- Date: 2026-12-25
- Related: [ADR-0034](0034-elimination-prevention-readings.md), [ADR-0039](0039-hacktivism-marker-sacrifice.md), [SR-BOARD-011](../rules/speedrunners/board-and-movement.md#sr-board-011-electromagnetic-pulse-and-required-pawn-sacrifice), [backlog](../../tasks/BACKLOG.md) (T-RULES-029)

## Context

Electromagnetic Pulse reads that each player controlling more than one pawn sacrifices one of them. The sources do not say in what order players decide, or what happens when a player's controlled pawns are all retained Reboot cards that are already out of the Cybernet. ADR-0034 already settles that a sacrifice is a cost, so Dummy is not offered for it.

## Decision

1. Choices form one public batch, as for Hacktivism (ADR-0039). Players may answer in any order, nothing is removed until everyone has chosen, and all selections are checked again and applied together in seat order. Each player only sacrifices their own pawn, so no choice can change another's options.
2. The threshold still counts every controlled pawn, retained ones included, because control of a retained pawn's card is control (p.23).
3. Only a pawn in the Cybernet can be sacrificed. A retained pawn is already eliminated, so it cannot be eliminated again. A player whose controlled pawns are all retained has nothing to sacrifice and is skipped.
4. Strict official construction accepts the effect, and the tile is no longer provisional.

## Consequences

The placement never stalls on a retained-only controller; Search completes and the other affected players decide. The batch, events and snapshots are unchanged. SR-BOARD-011 is implemented.

## Alternatives considered

Rejecting the placement leaves a paid Search with no legal continuation. Letting a retained pawn be "sacrificed" by discarding its control card invents a release the card never mentions. Resolving players one at a time in seat order adds no information, since no choice affects another.
