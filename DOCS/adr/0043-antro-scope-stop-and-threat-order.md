# ADR-0043: Antro's target scope, stop boundary and threat order

- Status: accepted
- Date: 2026-12-25
- Related: [ADR-0017](0017-optional-space-effects-and-acting-icebreaker.md), [ADR-0029](0029-player-ordered-phase-effects.md), [ADR-0030](0030-speedrunners-card-gate-readings.md), [SR-SPACE-001](../rules/speedrunners/board-and-movement.md#sr-space-001-optional-attachment-discard-on-stopping), [SR-BOARD-010](../rules/speedrunners/board-and-movement.md#sr-board-010-antro-printed-spaces-and-optional-discard-effects), [backlog](../../tasks/BACKLOG.md) (T-RULES-027)

## Context

Antro's side spaces let the stopping pawn's controller discard one attached Add-on (left) or Gadget (right). ADR-0017 built the decision but left three readings experimental: which attachments it may target, what counts as stopping, and what happens when a threat on the same block wakes on that stop. Until now a stop on an effect space with a live threat on the block was rejected outright, so a legal move became illegal, and strict official construction refused Antro.

## Decision

1. **Scope.** The printed text names no owner or range, so the controller may discard a matching card attached to any pawn in the Cybernet, including another player's or a neutral pawn. The card is the target; no pawn ability is activated.
2. **Stopping.** Only a movement of at least one step that ends on the space is a stop: card, rolled, fixed, whole-block (hex) movement and relocation that counts as normal movement (canonical Jetpack, ADR-0030). Passing through, a zero-step activation, placement and Reboot are not stops. A move that returns to its starting space is a new stop.
3. **Threats.** A threat on the block does not block the stop. The optional space choice resolves first, because it belongs to the pawn's own stop; the threat combat that the same stop awakened then continues from its response stage. If the space choice removes something the pawn needed, that is the controller's choice. A stop while a public attack roll is still unassigned stays illegal.

An unauthored relocation threat mode is not printed content; it keeps its existing gate.

## Consequences

`SpaceStopError` / `spaceStopError` no longer reject threat overlap. `ValidateSpaceEffects` / `validateSpaceEffects` accept typed effect spaces in strict official content and reject only an untyped one. Antro is no longer provisional, and SR-SPACE-001 and SR-BOARD-010 are implemented.

## Alternatives considered

Limiting the scope to the stopping pawn or its block adds a restriction the card does not print. Resolving the threat first would let a threat eliminate the pawn before its controller uses a stop they already earned, and needs a deferred-effect record the engine does not otherwise keep. Letting the active player order the two (ADR-0029) adds a choice for two effects that cannot interact except through the pawn's own attachments.
