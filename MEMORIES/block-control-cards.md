---
title: Block control cards follow the block and may carry hand size and beginning effects
type: decision
---
A block whose under-control effect is `gain-control-card` (Financial Sector, Google ex Machina) moves its one control card to each new controller. `ControlCard.handSize` feeds the hand-size profile as `controlCards`. `ControlCard.phaseEffects` resolve on the `control-card-phase` op surface: queued as pending effects with source `control-card` after native pawn effects, answered by `ResolveControlCardPhase`. See SR-BOARD-028/029.

**Why:** The printed cards are physical objects that change hands with the block, like pawn control cards, so state stays in `ControlCardState` instead of on the placed block.

**How to apply:** A new printed control-card effect adds an op bound to `control-card-phase` (or another surface) and a schema const; adding a surface also means updating `ops-catalog.schema.json`, `tools/ops-lib.ts` data collection and both mirrors' registry-surface test sets. A holder with another beginning effect still hits the unresolved-ordering refusal.
