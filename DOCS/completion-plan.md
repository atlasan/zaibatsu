# Master completion plan

Written 2026-12-31 against commit `d190376`. It planned the work to finish the game: the order, and what could run at the same time. It does not settle rules. [BACKLOG](../tasks/BACKLOG.md) stays the ordered live list and [the queue](work-queue.md) the mechanical one.

Detail lives in two workstream plans:

- [Shadowraiders and modes plan](shadowraiders-plan.md): engine slices, component-to-effect matrix, mode recipes.
- [Source reading plan](vision-plan.md): measured detector quality and the vector method that replaces it.

## Result

**The plan is implemented (2026-12-31).** All eight official modes play from the printed setup to their printed win and loss conditions, identically in Go and TypeScript, and all eight are playable in the sandbox.

| Area | State |
|---|---|
| Coverage | 368 rows: 342 implemented, 26 print-only. No planned or partial row, no recorded gap. |
| Generated queue | Empty. |
| Shadowraiders | 24 blocks, 54 action cards, 16 pawns, 18 control cards and 13 kinds of threat accepted. |
| Modes | 8 of 8 accepted ([ADR-0048](adr/0048-mode-recipes-and-automated-rivals.md)). |
| Source reading | Vector reader with a scorecard in the verify recipe. It found four errors in accepted Speedrunners data (T-RULES-083). |

What is left is outside this plan: small tool items, hosting, bots and visuals. See [remaining work](remaining-work.md).

The rest of this page is the plan as written, kept for its rationale. Where the build differs, the [Shadowraiders plan](shadowraiders-plan.md#result) says so.

## Where the project stood at the start

| Area | State on 2026-12-31, before the work |
|---|---|
| Speedrunners | 207 of 215 coverage rows implemented, the other 8 informational. |
| Shadowraiders | 1 of 131 rows implemented; no blocks, cards or pawns imported. |
| Modes | 1 of 8 accepted. |
| To do | 96 component records, 16 pawns, 11 rules, 7 modes, 18 sheet reviews: 134 queue items. |

## Methodology assessment

**Keep.** Rules as data, one effect op per file per mirror, content packs, seeded determinism, shared goldens, fail-closed validation and the generated queue. These are sound and are why most Shadowraiders equipment needs data only.

**Change.** Five things slow the rest down or let errors through:

1. **Source pictures are read from pixels, but the PDFs are vector art.** The current detector finds the full space layout on 1 of 24 verified blocks. A prototype that reads the PDF paths finds 20 of 20 on clear Shadowraiders tiles. See [the source reading plan](vision-plan.md).
2. **Derivable facts are typed by hand.** On all 24 blocks, `edges`, `boundarySpaces`, `nonPlayableZoneIds` and space `neighbors` follow from the space layout. Derive them once and check them everywhere (T-DATA-051).
3. **One `engine` lane serialises 18 queue items.** Cataloguing new effects as `planned` ops gives each its own `op:<id>` lane, using machinery that already exists (T-DATA-052).
4. **Modes are strings the engine rejects.** `newGame` refuses every setup step and every loss condition, and accepts one win id, `all-control-markers-placed`. The Shadowraiders data says `all-control-markers-assigned`. Setup steps and end conditions need registries like the effect ops (T-PLAY-004).
5. **Reviewed notes are treated as settled.** A spot check found errors in the saved Shadowraiders notes (T-SRC-002), so each record needs a second, independent read.

## G0: Speedrunners topology (done)

Settled 2026-12-31 by T-RULES-072. Three accepted blocks were missing spaces and are corrected:

| Block | Added normal single spaces | New entrances |
|---|---|---|
| Military Development | h3, h5 | E1, E3 |
| Google ex Machina | h6 | E4 |
| Financial Sector | h7 | E5 |

Each is a complete framed disc that a banner or title only overlaps, in both the English and Spanish printings. Before the correction the Speedrunners blocks recorded 24 closed edges: 20 have a printed black wall, and the four without one were exactly these. The rationale is in SR-BOARD-020, 028 and 029. The same reading rule governs the 24 Shadowraiders blocks.

## Order of work

```text
G0 topology (done) ───┐
                      ├─ Wave 1 foundations ─ Wave 2 parallel build ─ G2 Shadowraiders accepted ─┬─ Total War ─┬─ Strategic Alliance
T-CI-006, T-SRC-002 ──┘                                                                        │             └─ Cyber-Revolution
                                                                                               └─ Face-down blocks + automated rival ─┬─ Chaos
                                                                                                                                     └─ Outbreak
                                                                                    Total War and Chaos both done ─ Total War–Chaos
```

The accepted delivery order (Shadowraiders, Total War, Strategic Alliance, Cyber-Revolution, Chaos, Outbreak, Total War–Chaos) still decides acceptance order. The two branches after G2 can be built at the same time.

### Wave 1: foundations

Small, and everything else depends on them.

| Task | Lane | Produces |
|---|---|---|
| T-CI-006 | browser tests | A green baseline |
| T-SRC-002 | review notes | Corrected Shadowraiders notes |
| T-VISION-001, T-VISION-002 | `tools/hexvision` | Scorecard and vector reader |
| T-DATA-050 | pack and recipe files | 96 imports unblocked |
| T-DATA-051 | validators | Derived topology checks |
| T-DATA-052 | `spec/engine/ops.json` | Parallel op lanes |
| T-DATA-053 | schema and ADR | Mission cards as typed action cards |
| T-PLAY-004 | engine | Mode recipe registries and turn-step seam |

T-PLAY-004 is the only engine-core item here. It must land before the engine slices, because it moves setup, beginning-of-turn and end conditions out of `engine/index.ts` (870 lines in TypeScript), where the slices would otherwise collide.

### Wave 2: independent lanes

| Lane | Work | Owns | Waits for |
|---|---|---|---|
| A. Core systems | Slices S1 to S9 | `impl/*/engine` system files | T-PLAY-004 |
| B. Effect ops | One op per agent | its own `op_<id>` files | T-DATA-052 |
| C. Block records | 24 blocks | `blocks.json` | T-DATA-050, 051, T-VISION-002, G0 |
| D. Card records | 54 action cards | `action-cards.json` | T-DATA-050, 053 |
| E. Pawns and control cards | 16 pawns, 18 control cards | `pawns.json`, `control-cards.json` | T-DATA-050 |
| F. Sheet reviews | 18 reviews | `spec/knowledge/implementation.json` | nothing |
| G. Sandbox | Controls for each new decision | `tools/block-editor/public/play` | the matching slice |

Lanes B to F can be prepared fully in parallel. Records land as `provisional: true`; a record whose effect has no op waits for that op and never drops the effect silently.

### Rules for working in parallel

1. One agent per lane, each in its own git worktree. Take work with `bun tools/work-queue.ts next --busy <lanes>`.
2. Both mirrors land together. Do not split Go and TypeScript of one slice between agents.
3. Regenerate `queue.json`, `coverage.json`, `catalog.json` and `relations.json` on conflict; never merge them by hand.
4. Edit only your own lines in BACKLOG, parity and the matrix. One integrator merges lanes in this order: foundations, core, ops, records, sandbox.
5. Finish with `bun tools/check-task.ts <id>`; the integrator runs the full `bun tools/verify.ts`.

## Acceptance gates

| Gate | Passes when |
|---|---|
| G0 (done) | The four spaces are accepted with a recorded rationale, and official matches pass again. |
| G1 (done) | Wave 1 is merged and the full recipe is green. |
| G2 (done) | Every Shadowraiders record is non-provisional, and seeded 2, 3 and 4 player official matches reach victory with identical Go and TS streams. |
| G3 (done) | Each further mode passes the same test for every sourced win and loss outcome. |
| Done (reached) | Coverage has no `planned` or `partial` row, no open interpretation gate, and every decision is usable in the sandbox. |

## Risks

- **Goldens.** T-PLAY-004 touches shared state. Land it alone, and explain every golden change.
- **Trace compatibility.** Do T-DATA-026 and T-DATA-048 as one format change before missions add new choices.
- **Unread rulings.** Open Shadowraiders questions are listed in [its plan](shadowraiders-plan.md#result). Work that does not depend on them continues.
