---
title: Canonical game data mixes printed records and unsourced pilots
type: constraint
---
`spec/data/speedrunners/` holds every printed Speedrunners record, all accepted, plus provisional pilot records that cite no printed asset: Move 1/2/3, Accelerator, Brainchip, Malware, four pilot blocks and Merc Cyberninja. The quick match and fixtures use the pilots. The official mode composes its bundle without them ([ADR-0044](../DOCS/adr/0044-official-speedrunners-mode.md)); a printed record left provisional refuses the official mode instead of vanishing from it.

**How to apply:** to accept a printed record, verify the English primary evidence and Spanish cross-check, then remove its `provisional` flag. Never add `assetRefs` to a pilot to sneak it into official play. Record-level source evidence and tested execution stay distinct: consult `spec/knowledge/coverage.json`, the parity contract and the backlog. Historical fixtures follow [the regression-corpus decision](regression-corpus.md).
