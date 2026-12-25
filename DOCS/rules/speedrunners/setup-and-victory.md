# Speedrunners rules — setup and victory

## SR-SETUP-001 — Player identity and victory

- **Source:** `sp-en-rulebook` — pp. 3–4, “Objective” and “Setup”.
- **Applies to:** Speedrunners, 2–4 players.
- **Maturity:** implemented.
- **Rule:** Each player controls a Zaibatsu and wins immediately by placing all
  of that player's control markers in the Cybernet.

## SR-SETUP-002 — Components and control-marker count

- **Source:** `sp-en-rulebook` — pp. 2–4, “Components” and “Setup”.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** The base game uses the Central Core, information blocks, action and
  control cards, pawns, control/bonus/start-of-turn markers, and dice. Each
  player receives 10 markers at two players, 8 at three, and 6 at four.

`mode.json` carries the per-count allotment and the 24-counter bonus supply; `NewGame` / `newGame` give each seated player exactly that allotment, and no other colour enters the match. Mirrored official-setup tests check the allotment for two, three and four players.

## SR-SETUP-003 — Setup and opening hand

- **Source:** `sp-en-rulebook` — pp.5–7, “Game Setup” and opening-hand table.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Randomly assign Speedrunner control cards and matching pawns, place
  the Central Core, seed every active pawn there, shuffle the action deck and
  block pile through the seeded RNG, choose a starting player, then play left.
  The one-time opening hand is 3/4/5/5 cards for players one through four;
  later recycle draws use the normal maximum hand size.

With `Config.RollStartingPlayer` / `rollStartingPlayer`, `NewGame` runs the starting roll (SR-SETUP-005) with the game RNG before any other setup draw. The given names are the table seats in left-passing order; the winner becomes `p1` and receives the three-card opening hand, and the state records the roll as `startingRoll`. The sandbox's official modes set the flag; regression fixtures and existing seeded games keep their given seat order. Mirrored official-setup tests check markers, seat-ordered opening hands, starters on the Core, unused-starter exclusion and complete deck accounting for every player count (T-RULES-011).

## SR-SETUP-005 — Starting-player roll

- **Source:** `sp-en-rulebook` — p.5 (each player rolls a die); cross-check `sp-es-rulebook`, p.5 (highest roll starts, play passes left).
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Every player rolls one die. The highest roll starts and play passes left. Players tied for the highest roll reroll among themselves until one is highest ([ADR-0033](../../adr/0033-starting-player-roll-ties.md)).

`RollStartingPlayer` / `rollStartingPlayer` run the procedure with the seeded RNG and record each round (0 for a seat that did not roll). `StartingSeatOrder` / `startingSeatOrder` rotate player names into the starting-seat order `NewGame` expects. Mirrored tests pin a single-round start for seed 42 and a three-round tie sequence for seed 1. `NewGame` runs it when `RollStartingPlayer` is set and records it in the snapshot (SR-SETUP-003).

## Official match

The official mode `speedrunners` plays the printed inventory ([ADR-0044](../../adr/0044-official-speedrunners-mode.md)). `OfficialBundle` / `officialBundle` leave out the pilot records that cite no printed asset, and refuse a printed record that is still provisional. The match has 24 blocks, 54 action cards, 16 pawns and 18 control cards. Mirrored tests check that inventory for two, three and four players. `bun tools/mirror-diff.ts --official --expect-winner` plays seeded random-legal official matches to a winner, with identical Go and TS streams; the verify recipe runs a fixed set for two, three and four players. The sandbox offers the official mode beside the quick match.

## Local experimental profile

The `/play/` quick match uses four markers and the current seven-block corpus,
as adopted in [ADR-0005](../../adr/0005-local-quick-match.md). This is a
provisional local delivery profile, not a replacement for `SR-SETUP-002`.
Both mirrors load the same profile from `spec/data/speedrunners/modes.json`.
The official mode above does not use these pilot records.


## SR-SETUP-004 — Unused starters leave the match

- **Source:** `sp-en-rulebook` — p.5, “Starting components for each player”; cross-check `sp-es-rulebook`, p.5.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Shuffle the four starting Speedrunner control cards and assign one to each active player. The matching pieces enter play. Unselected starting cards and pieces are removed from the match; they are not common-area cards or reserve pawns.

The engine tracks excluded pawn ids in `outOfGame` and excluded control cards with `zone: out-of-game`. Tests cover two, three and four players, distinguish reserve from excluded starters, and retain the full definition catalog for physical accounting. This corrects the earlier source-foundation explanation that placed unused starting cards in the common area. Historical frozen scenarios retain their original experimental setup.

The same printed setup also removes unused physical control markers: only seated players receive an allotment (SR-SETUP-002).

## SR-ZONE-001 — Public zones and hidden hands and piles

- **Source:** `sp-en-rulebook` — p.10, Cybernet, control/common/reserve zones, hand, block pile, action deck and discard pile; cross-check `sp-es-rulebook`, p.10.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Cybernet elements and control/common/reserve zones are public. A player sees their own hand; other players do not, except when a sourced reveal effect applies. Block and action piles are face down and draw from the top; public visibility of the physical pile does not expose its identities or order. Discarded and played cards are public.

Mirrored player-view queries expose public board/resources, per-hand counts and authorized identities, with counts only for hidden piles. Spectators see no private hands; Trojan adds its explicit exception. Trusted full snapshots and seeded traces are operator/test artifacts. Search declaration views omit hidden-tile placement previews; after declaration, SR-BOARD-005 exposes the drawn block and authorized placement responses. The current query contract is a foundation for future mode visibility, not evidence that those modes or authenticated hosting are complete.

## SR-BONUS-001 — Finite physical bonus counters

- **Source:** `sp-en-rulebook` — p.4 (24 counters), p.6 (reserve setup), p.15 steps4/5 and p.16 (one counter per completed icon), pp.17–18 (collection), p.35 (attachment investment/refunds). Cross-check `sp-es-rulebook`, the same pages.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** The base game has 24 physical bonus counters. They are either free in a player's control area, invested on an attachment, placed on an uncollected bonus icon, or in reserve. Creating an icon takes one reserve counter before block placement effects. Controlling all three incident blocks transfers that existing board counter to its controller once; it does not create another. Paying and refunding attachments transfers counters between free and invested allocations without changing reserve. Direct awards take reserve counters. A short reserve gives what it holds (ADR-0042): new icons take counters first in creation order, an icon the reserve cannot fund is not created, then placement effects and awards take what is left; a shortage is never an error.

Shared mode data supplies the total. Source state retains the supply and each icon's physical-counter placement. A pure mirrored pool query derives reserve from current allocations; unresolved discarded use metadata is not a second physical attachment allocation. Randomness is unchanged. Allocations never exceed the reserve and never reject for shortage, so an accepted Search or combat window always completes. Frozen historical fixtures retain their explicit old unlimited semantics; those tests cannot certify this sourced resource rule.

## SR-BONUS-002 — Bonus counters held on information blocks

- **Source:** `sp-en-blocks-a4` — p.6 tile1, placement and under-control instructions; cross-check `sp-es-blocks-a4` p.6 tile1; bilingual rulebooks pp.6, 16–18, 35 (physical reserve, placement, collection and invested costs).
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** A sourced placement effect can allocate one physical reserve counter to a block. That allocation is public and remains distinct from an uncollected three-block icon. Collection moves the existing counter into the controlling player's free counters exactly once, retaining a public collected-by receipt. Do not mint or draw a new counter on capture, repeat capture or elimination. Reserve+free+invested+all uncollected board counters remains the configured supply. New icon allocation is funded before the block counter; with the reserve empty the block holds no counter.

PlacedBlock bonusCounter metadata represents the allocation: presence without collectedBy means the physical counter is held; collectedBy records its first recipient after transfer. Snapshots, clones, pure options and player views preserve that public state. Rejections preserve state and RNG. Collection at empty reserve is legal because it transfers a board piece. Placement at empty reserve places no counter, so there is nothing to collect later (ADR-0042). No replacement counter is ever created.
