# ADR-0042: A short bonus reserve gives what it holds

- Status: accepted
- Date: 2026-12-25
- Related: [ADR-0019](0019-physical-bonus-counter-reserve.md), [ADR-0026](0026-physical-bonus-counters-on-blocks.md), [SR-BONUS-001](../rules/speedrunners/setup-and-victory.md#sr-bonus-001-finite-physical-bonus-counters), [SR-BONUS-002](../rules/speedrunners/setup-and-victory.md#sr-bonus-002-bonus-counters-held-on-information-blocks), [SR-BOARD-012](../rules/speedrunners/board-and-movement.md#sr-board-012-copyleft-and-the-global-bonus-award), [SR-BOARD-021](../rules/speedrunners/board-and-movement.md#sr-board-021-arms-industry-and-its-physical-block-counter), [backlog](../../tasks/BACKLOG.md) (T-RULES-030, T-RULES-031, T-RULES-047)

## Context

The base game has 24 physical bonus counters (SR-BONUS-001). New bonus icons, Copyleft's all-player award, Arms Industry's block counter, card awards and threat-token rewards all take counters from the reserve. Neither rulebook says what happens when the reserve cannot cover an award. Until now the engines rejected any underfunded allocation: an accepted Search reveal could then not be placed in those orientations, and strict official construction refused Copyleft and Arms Industry.

## Decision

1. Counters are physical and finite. An award or allocation takes what the reserve holds, never more, and a shortage is never an error. Nothing substitutes for a missing counter.
2. On placement, newly completed bonus icons take counters first, in creation order. An icon the reserve cannot fund has no counter to hold and is not created. The placement effect then takes what is left.
3. A multi-recipient award (Copyleft) runs from the active player in turn order; each player takes the full amount while counters last.
4. Arms Industry's block counter is placed only if the reserve holds one. A tile placed without one has nothing to collect later.
5. A single award (a card's gain-bonus, a threat-token reward, a for-each iteration) takes `min(amount, reserve)`. A for-each pays its iterations in order.
6. Simstim's counters (ADR-0036) and collection of counters already on the board are unchanged: collection moves an existing piece and works at an empty reserve.

## Consequences

`AvailableBonusCounters` / `availableBonusCounters` replaces the reserve check; `GrantBonusCounters` / `grantBonusCounters` returns the amount given. Placement previews no longer withhold orientations for shortage, and a for-each no longer pre-sums demand. The strict official gates for Copyleft and Arms Industry are removed, both tiles lose their provisional flags, and SR-BONUS-001/002 and SR-BOARD-012/021 are implemented.

## Alternatives considered

Rejecting the placement stalls a paid Search and cannot be resolved by any player. Splitting a short award evenly needs a rounding rule the sources do not give. Printing extra counters contradicts the fixed 24-counter inventory. Funding the placement effect before icons contradicts the printed order (rulebooks p.15 steps 4/5).
