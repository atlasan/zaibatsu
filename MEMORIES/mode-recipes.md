---
title: Official modes are data recipes, checked by matches to a winner
type: decision
---
All eight official modes are accepted. A mode names setup steps and win and loss conditions that the engine has handlers for; the automated rivals (Chaos, Outbreak) are state, not players ([ADR-0048](../DOCS/adr/0048-mode-recipes-and-automated-rivals.md)).

**Why:** a new mode that reuses existing steps needs data only, and an unknown step is refused before play.

**How to apply:** the verify recipe plays each mode to a winner with fixed seeds. A correct data change can make a seed miss its step limit; search for a new seed as described in "Differential parity harness" in [parity](../DOCS/parity.md), and never raise the limit to hide a `stuck` record. Stuck always means a bug.
