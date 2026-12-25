# Remaining work to complete Zaibatsu

Updated 2026-12-25 after the official Speedrunners mode (ADR-0044). This is a completion-gap snapshot, not a new rules authority. The ordered live list remains [tasks/BACKLOG.md](../tasks/BACKLOG.md); source interpretations belong to the [rule modules](rules/README.md), and mirrored delivery evidence belongs to [parity](parity.md).

## Current boundary

**Speedrunners is the first accepted official mode** ([ADR-0044](adr/0044-official-speedrunners-mode.md)). It plays the printed inventory with the printed setup and runs seeded random-legal matches to a winner, with identical Go and TS streams, in the verify recipe. The other seven official modes are not accepted yet. Keep the original target: Speedrunners → Shadowraiders → Total War → Strategic Alliance → Cyber-Revolution → Chaos → Outbreak → Total War–Chaos.

The current checks pass: 683 Bun engine tests, 328 tool tests, all Go packages, TypeScript checking and the documentation/spec/artifact checks over 55 local source originals and 22 unchanged frozen regression files. The coverage checklist has 354 rows, of which 183 are both source-verified and implemented; rows include components and rules, so this is not a count of complete components. Every printed component is implemented.

The local verification recipe in `.github/localonly_workflows/verify.yml` runs without ignored primary PDFs, generated page renders or local OCR caches. GitHub Actions does not run it. Exact transcript page-render links are optional local evidence; ordinary missing documents and anchors still fail. A local source audit can require originals with `bun tools/verify-artifacts.ts --require-originals`. Frozen regression JSON is explicitly tracked and its original bytes remain protected.

The core now has explicit authorized choices, committed movement rolls, public combat assignment, physical pawn/control-card zones, many attachment and phase handlers, hidden-information views, pure available-action queries, physical use markers, controller-owned played cards, and held block Bonus counters. These contracts can support later UI, bots, networking and native clients. They still need the missing content, decisions and mode recipes below.

## Speedrunners: remaining source-to-runtime acceptance

Physical targets from [inventory](../spec/inventory.json): 24 blocks including Core, 16 pawns, 18 control cards and 54 action cards. The [coverage checklist](../spec/knowledge/coverage.json) separately tracks primary evidence, runtime, mirrored tests, sandbox support and gaps.

| Printed English sheet entries | Implemented | Partial | Planned |
|---|---:|---:|---:|
| Blocks: 24 | 24 | 0 | 0 |
| Control cards: 18 | 18 | 0 | 0 |
| Action-card cells/copies: 54 | 54 | 0 | 0 |

These are printed asset rows, not counts of unique executable definitions. The shared mixed corpus currently has 28 block definitions, 17 pawn definitions, 18 control-card definitions and 60 action-card definitions representing 76 declared copies. Provisional pilots and legacy aliases remain in the pack for the quick match and fixtures. The official bundle (ADR-0044) leaves them out and is exactly the printed inventory: 24 blocks, 54 action cards, 16 pawns and 18 control cards.

### Blocks still partial or planned

| Printed title | Primary English locator | Coverage |
|---|---|---|
| Freeside | sp-en-blocks-a4-p08-c01 | implemented (T-RULES-053) |
| Google ex Machina | sp-en-blocks-a4-p08-c02 | implemented (T-RULES-055) |
| Financial Sector | sp-en-blocks-a4-p08-c03 | implemented (T-RULES-054) |

Cleaner (A), Cleaner (B), Cleaner (C), Cleaner (D), Armament Research, Freeside, Google ex Machina and Financial Sector are implemented, completing the printed block sheets. Copyleft and Arms Industry are implemented under ADR-0042 (reserve exhaustion) and Antro under ADR-0043.

### Pawn/control-card work

Every printed pawn and control card is implemented: the four starters, the drones, the four Cleaners, Idoru, Gynoid, Cracker, Automata and the block control cards. The Merc Cyberninja pilot pawn cites no printed asset and stays out of official play.

### Action deck and shared mechanics

Finish the remaining printed cells in sheet order within their mechanic families. Each needs printed movement/ability strips, slots, class eligibility, costs, restrictions, timing, copies and complete typed effects; no executable prose parsing. Keep [frozen provisional data](../spec/fixtures/provisional-v1/) separate from replacement source data.

The main unresolved rule gates are:

| Gap | Required resolution / implementation |
|---|---|
| T-RULES-009 | Full lifecycle exceptions beyond the Dummy readings settled by ADR-0034. |
| T-RULES-012 | Remaining attachment exceptions, voluntary discard, non-move budgets and source class-bearing content; Gentleman Loser and ChatsuBo execute under ADR-0035. |

An ambiguous interpretation needs its evidence, proposed reading, rationale, affected behavior and dependency recorded in the owning rule module. Do not silently implement a convenient ruling or clear provisional flags to bypass a strict gate. Continue independent components while a ruling is open.

## Shadowraiders

All 24 block, 18 control-card and 54 action-card asset rows remain planned for source-to-runtime acceptance. Primary-source review/catalog entries are available, but are not promoted executable content. The current shared control-card and mission files are empty shells; a reviewed Guard combat profile and generic threat combat tests cover only a small slice.

Required work includes:

- Complete the 16 pawns, 24 threat tokens, drones, mercenaries, action cards and mission records with exact copies, attributes and source locators.
- Implement Central Core02, standard starter/setup composition and direction rolls.
- Finish threat/drone activation, retaliation, stealth prohibitions and out-of-turn/joint-attack composition, including Turret permissions.
- Implement mercenary acquisition, all defense/ICE modifiers and expansion-specific costs/rewards.
- Add mission progress, legal mission actions and targets, tags/marks, cargo, counters, medals and special pawn/reward acquisition.
- Provide source-defined player reveals, hidden mission information and sandbox controls for every required decision.
- Prove a standard ordinary-setup match to the printed victory condition with shared snapshots, ordered events, conservation and replay.

See the [Shadowraiders rule modules](rules/shadowraiders.md) and [source inventory](../spec/inventory.json). A schema shell or mode metadata is not an executing system.

## Every official mode still needs acceptance

| Mode, in delivery order | Remaining completion gate |
|---|---|
| Speedrunners | Accepted (ADR-0044): printed inventory, official setup, and official matches to victory in both mirrors. Open lifecycle and attachment readings T-RULES-009 and T-RULES-012 stay fail-closed. |
| Shadowraiders | Complete expansion components, Core02/threat/mission/medal systems, standard setup and victory. |
| Total War | Validated combined component recipe, prescribed Core composition, player/setup diagrams and all sourced end conditions. |
| Strategic Alliance | Team membership, shared team resources/ownership rules, setup composition and team victory/loss behavior. |
| Cyber-Revolution | Exact combined-component/setup recipe, special mode behavior and every end condition. |
| Chaos | Source-prescribed solo opponent state/actions, direction/activation behavior, setup and all solo victory/loss paths. |
| Outbreak | Its own sourced solo-opponent behavior, required pieces/setup and complete victory/loss paths. |
| Total War–Chaos | Exact combined mode recipe, multiple-Core/team/solo composition where prescribed, and all relevant win/loss outcomes. |

The eight modes are registered in inventory/metadata. Existing mode-profile loaders are not the planned validated mode-bundle composition/setup/end-condition executor. Finish matching Go/TS mode-bundle loading, registered setup/end handlers and requirement validation. Do not ignore unsupported mechanics or substitute a generic control-marker race for a mode's printed end condition.

## Remaining engine and sandbox integration

- Add explicit mission progress, team/shared-resource state and solo-opponent state as their sourced systems arrive; include them in cloning, snapshots, views and replay.
- Extend typed Action and AvailableActions/availableActions for missions, reactions, teams and solo turns. Preserve the authorized responder on every pending decision and leave state/RNG unchanged during previews.
- Extend sandbox controls for those actions, source-defined reveals and each mode's setup/end loop. Verify hotseat privacy, recovery, replay and Undo for new decision windows.
- Keep expansion content additive through shared definitions, typed handlers and validated mode recipes. Retain compatible entry points where practical; version incompatible source semantics/checksums clearly.
- Complete physical card/piece/counter/marker conservation across all official recipes, depleted piles, occupied destinations, duplicate costs and elimination/cleanup interactions.

Network hosting, native clients, polished visuals and audio/device integration remain later. Physical/social instructions should be explicit informational effects; choosing music does not require an audio integration.

## Evidence needed to close the full goal

For every component/rule: primary evidence → rule module → schema/data → both engines → equivalent legal/rejection/timing/cost/cleanup tests → accessible sandbox decisions → coverage update. Keep backlog, parity, compatibility matrix, provenance and generated knowledge aligned.

For every mode: an ordinary sourced setup to victory, plus applicable loss/team outcomes, shared golden snapshots and ordered events through intermediate choices/combat, physical conservation, preview/RNG invariance and browser replay/recovery evidence. The local verification recipe already runs the repeatable engine/type/docs/spec/source/frozen/browser checks; add the missing official-mode traces and assertions to those checks. Passing existing fixtures does not close an unimplemented rule.

The goal can be called complete only when every official record/rule has verified evidence and tested execution, every registered mode reaches its own sourced end conditions, and every required decision is accessible through the engine and sandbox. Any unresolved provisional gate prevents a full-completion claim.

## Open rule-task index at this checkpoint

The exact live descriptions and current status remain in [BACKLOG](../tasks/BACKLOG.md):

- T-RULES-009: source lifecycle and elimination prevention.
- T-RULES-012: attachment class/slot lifecycle.
