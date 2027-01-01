# Remaining work to complete Zaibatsu

Updated 2026-12-31, after the [completion plan](completion-plan.md). The ordered live list is [tasks/BACKLOG.md](../tasks/BACKLOG.md). Rules belong to the [rule modules](rules/README.md) and mirror evidence to [parity](parity.md).

## Current boundary

**The base rules are complete.** Speedrunners, Shadowraiders, Total War, Strategic Alliance, Cyber-Revolution, Chaos, Outbreak and Total War–Chaos are all accepted. Each plays the printed components from the printed setup to its printed end conditions, with identical Go and TypeScript streams.

| Evidence | Where |
|---|---|
| Every printed rule and component: 342 implemented, 26 print-only, none open | [coverage checklist](../spec/knowledge/coverage.json) |
| Matches to a winner in every mode, both mirrors | `engines` group of `.github/localonly_workflows/verify.yml` |
| Win and loss outcomes that random play rarely reaches | `golden/shadowraiders-modes.json` |
| Missions, threats, mercenaries and block effects | `golden/shadowraiders-missions.json`, `golden/board-effects.json` |
| Playable in the browser | `/play/`, [operator guide](../tools/block-editor/README.md) |

Where the printed rules leave a point open, the chosen reading is recorded as an interpretation in the rule module. A publisher ruling would replace it there.

## Limits to know

- **Random play almost never beats the automated rivals.** Chaos and Outbreak win every sampled random match. The player's wins are proven by scripted scenarios, not by sampled matches.
- **Four printed marks are not read by the vector reader:** space arrows, hand-size values, event icons and skull counts. Those fields rest on two visual reads.
- The four-marker quick match is a separate, experimental profile (ADR-0005).

## What is left

None of this blocks a complete game.

| Kind | Work |
|---|---|
| Tools | Effect-choice renderer for homebrew cards (T-DATA-027), pack-scoped layouts (T-DATA-045), transcript profiles (T-DATA-046), folding `mode.json` (T-DATA-047), homebrew entries in the knowledge catalogue (T-DATA-049) |
| Packs | `override` and `remove` patches (T-DATA-043), deferred until a pack needs them |
| Targets | Headless host and simulation, bots and balance analysis, native clients, network play, polished visuals |
| Decision | A licence for the engine code; the game stays CC BY-NC 2.5 MX |
