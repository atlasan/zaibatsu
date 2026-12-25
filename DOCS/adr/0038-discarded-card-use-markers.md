# ADR-0038: A use marker leaves play with its discarded card

- Status: accepted
- Date: 2026-12-25
- Related: [ADR-0012](0012-physical-ability-use-markers.md), [SR-MOVE-005](../rules/speedrunners/board-and-movement.md#sr-move-005-physical-ability-marker-identity-and-discard-lifetime), [backlog](../../tasks/BACKLOG.md) (T-RULES-021, T-RULES-019)

## Context

Both rulebooks p.18 put a start-of-turn marker on the ability a player uses and remove markers from the cards under the beginning player's control. Pages 22–23 and 33 discard attached cards on takeover, elimination or lost slots. Neither language says what happens to a marker on a card that is discarded. ADR-0012 kept the marker as `unresolvedUseCards` evidence, rejected reattaching any copy of that definition, and refused strict official bundles with limited-use cards, because deck and hand cards are definition ids and cannot tell copies apart.

## Decision

1. A use marker sits on a card in play. When the card is discarded, the marker leaves play with it and goes back to the supply. A card in the discard pile holds no marker.
2. A redrawn copy attaches as a fresh card with a new instance and no marker, so copy identity through the deck and hand is not needed.
3. Markers on cards that stay in play keep ADR-0012's rules: they follow control, survive unrelated removals and clear only at their controller's beginning phase.

Discards no longer write `unresolvedUseCards`; the field stays in the state layout, always empty for new play. The reattachment rejection and the strict official gate on limited-use cards are removed. `ability-use-cleared` reports the marker leaving with the card.

## Consequences

Limited-use attachments run in official construction. A card discarded and redrawn within one turn could be used again, which is what the physical game allows: the marker has nothing left to sit on. SR-MOVE-005 is implemented.

## Alternatives considered

Keeping the marker on a discarded card needs a physical place for it that the game does not have, plus copy tracking through shuffles. Refusing reattachment blocks legal plays. Treating the discard as a same-turn lock invents a rule neither language prints.
