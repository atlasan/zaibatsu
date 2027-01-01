# ADR-0048: Mode recipes and automated rivals

- Status: accepted
- Date: 2026-12-31
- Related: [ADR-0028](0028-content-packs.md), [ADR-0044](0044-official-speedrunners-mode.md), [ADR-0047](0047-missions-as-typed-action-cards.md), [SH-MODE-001](../rules/shadowraiders/missions-modes-and-symbology.md#sh-mode-001-mode-contract), [backlog](../../tasks/BACKLOG.md) (T-PLAY-004 to T-PLAY-012, T-DATA-044)

## Context

The Shadowraiders rulebook adds seven modes to Speedrunners. They differ in the components they take from each box, the starting layout, the number of Cores, who starts with what, how markers are shared, and whether an automated rival plays. Before this decision the engine refused every setup step and every loss condition.

## Decision

1. **A mode is a recipe in data.** Setup steps, win conditions and loss conditions are names with a handler in the engine. An unknown name, or a combination whose parts are missing, is refused before play.
2. **Components are lent per pack.** `components` lists what a pack gives to a mode. A pack without an entry gives everything. Outbreak takes one block from Shadowraiders this way.
3. **A face-down block is board state, not a placed block.** `Cybernet.faceDown` keeps its id and place. Nothing on it is in play, a player view shows only its place, and Search turns it up through a normal pending choice.
4. **The rival is state, not a player.** `GameState.rival` holds its hand, markers and tokens. It acts after each player's end phase. When it causes a decision, such as an elimination prevention, its turn pauses with `acting` set and resumes with the answer. It wins by setting `winnerId` to its kind.
5. **Chaos' four defense sections are threats without a space.** Attack assignment, area attacks and retaliation then work without special cases. A defeated section draws a Black ICE token.
6. **A team shares one marker supply.** Each member's total is what the teammates left, so the existing win check still holds.
7. **Threat tokens and bonus counters mix.** With `mixedCounters` a collected token adds one counter to the supply, and a loss takes the tokens out first.
8. **The differential harness has an opt-in `--goal` policy.** It prefers moves that take control or finish a mission, so official matches reach a winner in fewer steps. Without the flag, play is random as before.

## Alternatives considered

- **Model the rival as a player.** Rejected: it has no pawn slots, pays nothing, answers no decisions and its hand is never chosen from. Every player loop would need an exception.
- **Give each mode its own setup function.** Rejected: the modes reuse the same few steps.
- **Mark placed blocks as hidden.** Rejected: every rule that reads the board would have to remember to skip them.

## Consequences

- A new mode that reuses existing steps needs data only.
- Snapshots gain `faceDown`, `rival`, `mixedCounters` and a player's `team`. All are absent in other modes, so older goldens do not change.
- The bilingual rulebook leaves some points open. The readings are recorded in SH-MODE-003 to SH-MODE-008.
