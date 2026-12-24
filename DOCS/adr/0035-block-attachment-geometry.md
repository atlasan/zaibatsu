# ADR-0035: Block attachment geometry

- Status: accepted
- Date: 2026-12-24
- Related: [SR-CARD-009](../rules/speedrunners/pawns-abilities-and-cards.md#sr-card-009-gentleman-loser-belongs-to-the-attachment-use), [backlog](../../tasks/BACKLOG.md) (T-RULES-013)

## Context

English p.32 lets a controlled pawn attach a Block card to the block it occupies "to add spaces and effects". The block needs an ICE value and "a valid location (p.15) to attach the card"; the card goes on "any side you choose" and then "is considered a part of the block". The page's figure shows Gentleman Loser laid against one edge of a hexagonal block, outside it, with its round panel as a new space. Page 15 defines a valid location for a new block: an empty cell next to the reference block, reached through an edge with a space. Gentleman Loser and ChatsuBo print "Place the Cracker/Automata in this block under your control." The engines refused every block attachment with an on-attach effect.

## Decision

1. The attaching player chooses a side: a grid direction whose block edge has a connecting space and whose neighbouring cell is empty, the p.15 test applied to the card. A block with no such side takes no card.
2. The card covers that neighbouring cell. No block may be placed there and no other card may attach facing it.
3. The card adds one normal space for one pawn: its round panel. That space is adjacent to the block's spaces on the chosen edge and to nothing else.
4. "Place the <pawn> in this block under your control" puts that pawn on the added space under the attaching player's control. If the pawn is unavailable (already in play or out of the game) nothing is placed and the card stays attached.

The engines expose `BlockAttachmentSides` / `blockAttachmentSides` and `BlockAttachmentSpaceID` / `blockAttachmentSpaceId`. The attachment records its `side`. Movement, capacity and placement read the block's spaces through `placedBlockDef`. The regression fixture keeps its sideless attachments.

## Consequences

Gentleman Loser executes and is no longer provisional. The Cracker pawn record stays provisional on its own data. ChatsuBo can reuse the mechanism once it and the Automata pawn are imported. Block attachments are never removed today, so no rule is needed yet for pawns left on a removed card.

## Alternatives considered

Placing the pawn on the first open space of the original block ignores the card's printed panel and the "add spaces" text. Joining the new space to every space of the block invents adjacency the figure does not show. Letting the card overlap an existing neighbour contradicts the p.15 reference.
