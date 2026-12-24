# ADR-0034: Elimination prevention against sacrifices and area attacks

- Status: accepted
- Date: 2026-12-24
- Related: [SR-CARD-007](../rules/speedrunners/pawns-abilities-and-cards.md#sr-card-007-dummy-elimination-prevention), SR-CARD-023 (Tsar Bomba), SR-CARD-024 (Rods from God), SR-CARD-030 (Kamikaze), [backlog](../../tasks/BACKLOG.md)

## Context

Dummy lets its controller detach and discard it to prevent its pawn's elimination. Two readings were open (T-RULES-010). PREVENTION-SACRIFICE: page 23 tells players to follow the elimination rules for a sacrifice, so it was unclear whether Dummy could stop a sacrifice, and whether a stopped sacrifice still paid for a dependent effect. PREVENTION-SIMULTANEOUS: an area attack that defeats more than one protected pawn needs an order for their decisions. The engines refused every such combination, which blocked Kamikaze, Tsar Bomba, Rods from God, EMP's sacrifices and sacrifice-and-draw whenever a Dummy was in play.

## Decision

1. A sacrifice is a cost the controller chooses to pay, not an elimination the pawn suffers. Dummy is not offered for a sacrifice. The pawn leaves play through the ordinary elimination cleanup, which discards Dummy with the pawn's other attachments, and the dependent effect follows. A controller who wants to keep a protected pawn simply does not choose it.
2. When an area attack defeats exactly one protected pawn, that pawn's controller gets the ordinary prevention decision, and a beginning-phase effect pauses until it is answered. Other casualties of the same roll are eliminated in board order.
3. Official content has one copy of Dummy, so two protected casualties cannot arise. A batch with two or more stays refused before any change, as a guard for synthetic or future data; a later protection card must settle its own ordering.

## Consequences

Dummy, Kamikaze, Tsar Bomba and Rods from God lose their prevention gaps, and Dummy is no longer provisional. EMP's sacrifice candidates include protected pawns. The guard for several protected casualties remains in `phaseAreaAttack`, and in the single pending-elimination window of the prevention op.

## Alternatives considered

Letting Dummy stop a sacrifice would let a player pay Kamikaze's cost and keep the pawn, which defeats the cost. Requiring the sacrifice to occur while also offering prevention gives a decision with only one legal answer. Ordering several decisions by seat or board order invents a rule no printed component needs.
