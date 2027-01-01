# ADR-0047: Missions are typed action cards

- Status: accepted
- Date: 2026-12-31
- Related: [ADR-0002](0002-data-driven-game-rules.md), [ADR-0028](0028-content-packs.md), [SH-MISSION-001](../rules/shadowraiders/missions-modes-and-symbology.md#sh-mission-001-mission-attachment-and-tags), [backlog](../../tasks/BACKLOG.md) (T-DATA-053, T-RULES-078 to T-RULES-080)

## Context

The Shadowraiders deck has 54 action cards, and 32 of them are missions. They are drawn, discarded and paid with like any other action card, and they attach to a pawn's mission slot. The first data model reserved a separate `missions` collection for them. Used that way, one physical card would need two records, and the deck, hand and discard code would need a second kind of card.

## Decision

1. A mission is a record of the `cards` collection with a typed `mission` object: location, tag, objective, reward and what an active tag gives the pawn. It attaches through the existing attachment path.
2. The state of the tag lives on the attachment. A completed mission leaves the pawn and stands in `GameState.completedMissions` with its control markers.
3. A mark is a threat placed by a mission. It has no space and follows its pawn.
4. The Shadowraiders pack no longer declares `missions.json`. The loader still accepts a `missions` collection because the frozen regression corpus declares one, but the engine never reads it. New content must not use it.
5. Rules that need a long arranged position are tested as shared scenarios. One JSON file holds the position, the actions, the expected facts and the recorded result, and both mirrors play it.

## Alternatives considered

- **Keep missions in their own collection.** Rejected: it duplicates physical cards and needs a second deck path.
- **One op per mission.** Rejected: nine objective kinds cover all 32 cards, so the card stays data.
- **Remove the `missions` collection from the loader.** Rejected for now: the frozen corpus of ADR-0006 must keep loading unchanged.

## Consequences

- Adding a mission needs data only when its objective kind exists.
- Snapshots carry completed missions and attachment tags; they are absent in games without missions, so older goldens do not change.
