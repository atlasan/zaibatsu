# ADR-0033: Starting-player roll and tied highs

- Status: accepted
- Date: 2026-12-24
- Related: [SR-SETUP-005](../rules/speedrunners/setup-and-victory.md#sr-setup-005-starting-player-roll), [SR-SETUP-003](../rules/speedrunners/setup-and-victory.md#sr-setup-003-setup-and-opening-hand), [backlog](../../tasks/BACKLOG.md)

## Context

English p.5 asks each player to roll a die; Spanish p.5 says the highest roll starts and play passes left. Neither says what happens when two or more players tie for the highest roll (T-RULES-022). The engine took names in starting-seat order and never rolled.

## Decision

Every player rolls one die with the match's seeded RNG. If one player rolled highest, that player starts. Otherwise only the players tied for the highest roll roll again, and this repeats until one of them is highest. Play then passes left from the starting player. The engines expose the roll as `RollStartingPlayer` / `rollStartingPlayer`, which records every round, and `StartingSeatOrder` / `startingSeatOrder`, which rotates names into the starting-seat order `NewGame` expects.

## Consequences

Hosts can run the printed procedure deterministically from a seed and replay it. `NewGame` keeps its contract (names arrive in starting-seat order), so existing seeded games and goldens are unchanged. `Config.RollStartingPlayer` opts a game into the roll; the sandbox's official modes set it (T-RULES-011).

## Alternatives considered

Rerolling every player on a tie discards results that already lost. Choosing among tied players by seat order invents a tiebreak. Running the roll inside `NewGame` would change the RNG stream of every existing seeded game.
