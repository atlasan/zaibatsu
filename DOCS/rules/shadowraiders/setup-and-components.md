# Shadowraiders rules — setup and components

## SH-SETUP-001 — Expansion relationship

- **Source:** `sh-en-rulebook` — p. 3, “How to Use This Manual”; p. 6, “Shadowraiders mode Game Setup”.
- **Applies to:** Shadowraiders.
- **Maturity:** implemented.
- **Rule:** Shadowraiders extends Speedrunners. Base-game rules apply unless a
  Shadowraiders rule explicitly replaces them.

## SH-SETUP-002 — Added components

- **Source:** `sh-en-rulebook` — p. 4, components; p. 5, “Threat Tokens”.
- **Applies to:** Shadowraiders.
- **Maturity:** implemented.
- **Rule:** The expansion adds its own blocks, action/control cards, pawns,
  threat tokens, markers, Central Core 02, mission cards, medals, and dice.
  Threat tokens replace bonus counters in Shadowraiders and are interchangeable
  with them in Total War.

A collected token is its player's bonus counter. A counter taken by an effect
returns one collected token to the pile, which is shuffled; a counter paid for a
card or mercenary stays in play. The bonus corners printed on the blocks are not
used in this mode (p. 8). The unmarked token silhouettes have no rule.

## SH-SETUP-003 — Added board and pawn primitives

- **Source:** `sh-en-rulebook` — pp. 7–12, setup, “Information Blocks” and “New Pawn Attributes”.
- **Applies to:** Shadowraiders.
- **Maturity:** implemented.
- **Rule:** Event spaces and drone-threat spaces introduce threats; Central Core
  02 uses a direction die. Pawns may expose a mission slot, hand-size or defense
  modifiers, Black ICE, mercenary cost, and stealth movement.

## SH-SETUP-004 — Opening blocks

- **Source:** `sh-en-rulebook` — p. 7, “Cybernet Preparation”; p. 9, “Direction dice”.
- **Applies to:** Shadowraiders, Chaos, Total War.
- **Maturity:** implemented.
- **Rule:** From player one, players alternately place the first four blocks. A die
  picks the side of Central Core 02; the drawn block goes at the edge of the
  Cybernet in that direction. Its near side and its far side must both have a
  space. In-Cybernet effects activate.

Interpretations: the block goes to the first empty location in a straight line
from the Core. The placing player chooses among the legal rotations and counts as
the active player for the block's effect. Hands are dealt before this step.

## SH-BOARD-003 — Whole-board block effects

- **Source:** `sh-en-blocks-a4` — pages 1–8, printed effects; `sh-en-rulebook` — pp. 5, 9 and 19.
- **Applies to:** Shadowraiders.
- **Maturity:** implemented.
- **Rule:** The in-Cybernet and under-control effects printed on the expansion's
  blocks apply to every matching player, pawn or space at once.

Interpretations:

- Reset takes one unspent counter from each player; players without one lose
  nothing. A collected token goes back to the pile.
- Edgezone fills every empty event space, including those whose token was
  collected. When the pile runs out, the remaining spaces stay empty.
- SRONA Corp places the Operatives on its unlimited space; that is a placement, so
  no threat wakes and no mission activates.
- Synthetic Sunrise discards the freed pawns' attached cards. A control marker on a
  freed pawn's control card stays there until someone else gains the pawn
  (ADR-0037).
- Hot-Zone eliminates all matching pawns together. Two pawns that could both
  prevent it are refused, as for area attacks (ADR-0034); the expansion has no
  prevention card.
- “Mission cards in front of them” (Shooter) means completed missions.
- NORAD moves a completed mission and replaces its markers. A new owner with fewer
  free markers places all that remain, which wins.
- Pirate Radio's marked space counts as Central Core for Reboot, for every player.

## SH-BOARD-004 — Maas Biolabs card

- **Source:** `sh-en-control-cards` — page 2, card 7, printed text.
- **Applies to:** Shadowraiders.
- **Maturity:** implemented.
- **Rule:** At the beginning of their turn the holder may discard one hand card to
  Reboot an eliminated pawn. The pawn must be one they control, as for any Reboot.

## SH-BOARD-005 — Arkadia card

- **Source:** `sh-en-control-cards` — page 1, card 7, printed text.
- **Applies to:** Shadowraiders.
- **Maturity:** implemented.
- **Rule:** Once per turn the holder may repeat one dice roll. The whole roll is
  repeated and the new result stands.

Interpretation: it covers the holder's own Delete rolls before the dice are
assigned, movement rolls before the path is chosen, and a failed Icebreaker
attempt before Black ICE resolves.

The [asset review register](../../artifacts/asset-review.md) saves the
24 expansion block and 18 control-card observations, individual pawn/marker
pieces, six Outbreak standees, Chaos and the shared Threat/drone print sheets.
Supporting assembly variants are indexed separately from primary gameplay
evidence. The bilingual comparison remains T-SOURCE-REVIEW-002.
