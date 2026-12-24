---
title: Freeside's extra control marker lives on the placed block
type: decision
---
Freeside's "Place an additional control marker on this block" is the under-control op `place-additional-control-marker` (amount 1). The count is `PlacedBlock.extraMarkers`; it counts toward victory and public marker allocations and returns with the ordinary marker on takeover. The moon disc (h1/h6) is read as a large special space; h5 title and h7 banner are not spaces, so entrances are E1, E2, E4 and E6. See SR-BOARD-027.

**Why:** The instruction repeats on each new controller (p.12), and storing the extra markers on the block keeps conservation and takeover refunds physical, like ordinary block markers.

**How to apply:** Any future effect that removes Cybernet markers (Hacktivism, T-RULES-025) must decide whether it may take an extra marker without removing control. Adding any block reshuffles seeded block piles: refresh goldens with `REFRESH_GOLDENS=1 bun test --preload ../../tools/refresh-source-goldens.ts` in impl/ts, then diff them to confirm only piles and post-setup rolls moved.
