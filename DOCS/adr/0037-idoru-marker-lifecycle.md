# ADR-0037: Idoru control-card marker lifecycle

- Status: accepted
- Date: 2026-12-25
- Related: [SR-PAWN-004](../rules/speedrunners/pawns-abilities-and-cards.md#sr-pawn-004-idoru-attributes-and-counted-control-card-marker), [SR-BOARD-008](../rules/speedrunners/board-and-movement.md#sr-board-008-hacktivism-printed-topology-and-marker-effect-gap), [backlog](../../tasks/BACKLOG.md) (T-RULES-025, T-RULES-023)

## Context

Idoru's control card (EN control cards p.2 card 2; ES p.2) prints "Place a Control marker on this card. This marker counts as being in the Cybernet." The instruction is untagged. English p.18 returns another player's markers when you take control of an element; the Spanish text omits "another". Page 23 returns a non-Reboot pawn's card to the common area without saying what happens to markers on it. Hacktivism (SR-BOARD-008) makes each player sacrifice one Cybernet marker. The engines placed the marker on ordinary acquisition, returned another player's marker on takeover, kept the marker on a card released to the common area, and refused a player regaining a common card that still bore their own marker.

## Decision

1. The instruction resolves when a player gains control of Idoru: through acquisition, Icebreaker or an attachment. Zone synchronization, Reboot re-entry and turn refreshes are not gaining control and never repeat it.
2. If the card bears another player's marker, that marker returns to its owner first (p.18). Then the new controller places one marker, which can win at once.
3. If the card already bears the new controller's marker, that marker stays and keeps counting; no second marker is placed.
4. A card released to the common area keeps its marker, which keeps counting for its owner until another player gains control (p.23 gives no removal; p.18 handles the takeover).
5. The card marker counts as a Cybernet marker for effects that remove one, such as Hacktivism's sacrifice. Once removed it is not replaced while the same player keeps control; only a later gain of control places a marker again.

## Consequences

The same-owner case no longer rejects. The Idoru pawn and its control card are no longer provisional. Hacktivism's per-player sacrifice can now be built on point 5; its multi-player decision batch is still unimplemented (SR-BOARD-008).

## Alternatives considered

Clearing the marker when the card goes to the common area reads a removal into p.23 that it does not print. Re-placing a marker whenever control is "refreshed" would let a player gain markers without gaining anything. Rejecting the same-owner case leaves a legal board position the engine cannot continue from.
