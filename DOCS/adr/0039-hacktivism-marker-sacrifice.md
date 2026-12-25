# ADR-0039: Hacktivism's per-player control-marker sacrifice

- Status: accepted
- Date: 2026-12-25
- Related: [ADR-0037](0037-idoru-marker-lifecycle.md), [ADR-0034](0034-elimination-prevention-readings.md), [SR-BOARD-008](../rules/speedrunners/board-and-movement.md#sr-board-008-hacktivism-printed-topology-and-marker-sacrifice), [backlog](../../tasks/BACKLOG.md) (T-RULES-006)

## Context

Hacktivism's placement badge reads "Each player sacrifices one Control marker from the Cybernet." Control markers sit in two places: on a controlled block (Freeside adds a second one) and, since ADR-0037, on Idoru's control card. The sources do not say who picks the marker, in what order players decide, or what a block becomes when its marker leaves.

## Decision

1. The instruction resolves once, when the tile is placed in the Cybernet. Block control never replays it.
2. Every player with at least one placed marker sacrifices exactly one. A player with none is skipped; nobody can decline.
3. Each player picks the marker: any block they control or any control card bearing their marker (ADR-0037 point 5).
4. Choices form one public batch, like EMP's pawn sacrifice. Players may answer in any order, nothing moves until everyone has chosen, then all selections are checked again and applied together. Each player only removes their own marker, so no choice can affect another.
5. A sacrificed marker goes back to its owner's supply. A block keeps its controller while an additional marker remains, so Freeside loses its extra marker first. The last marker leaves the block uncontrolled until someone takes it with Icebreaker. A control card's marker leaves pawn control unchanged and is not replaced (ADR-0037).
6. Threats on the new tile deploy after the batch, as for Sprawl and EMP.

## Consequences

`return-control-marker` is implemented in both mirrors on the existing `pendingBlockSacrifices` batch with `kind: "marker"`, per-decision `candidateMarkerIds` and `markerId`, and a `marker-sacrifice-selected` event. Old pawn-sacrifice snapshots are unchanged. Hacktivism is no longer provisional and was the last printed block placement effect the strict official gate refused. SR-BOARD-008 is implemented.

## Alternatives considered

Letting the active player choose for everyone invents an authority the card does not give. Resolving players in seat order with each choice applied at once lets later players react to earlier removals, which simultaneous public commitments avoid. Removing a block's whole stack treats one marker as several. Excluding Idoru's card marker contradicts ADR-0037.
