# Shadowraiders and modes plan

Engine and content work from the first Shadowraiders record to the last mode, as planned on 2026-12-31. Part of the [master completion plan](completion-plan.md). Page numbers refer to `sh-en-rulebook`. Rules here are summaries for planning; the [rule modules](rules/shadowraiders.md) own them.

## Result

All slices, records and modes below are delivered. The build differs from the plan in these points:

- **Runner A to D** are mission-slot equipment, not missions.
- **Gangsta** has a second way to complete it: discarding an attached Accelerator. **Emulator** turns its beaten mark into a cargo to deliver to the Core.
- **Cerberus** also grants a Weapon slot.
- **Components** use one shape: a pack with no entry lends everything ([ADR-0048](adr/0048-mode-recipes-and-automated-rivals.md)). The Cores come from the starting layout, so `centralCores` was not added.
- **Pirate Radio** is a typed space field, `countsAsCore`, instead of an op.
- **Win and loss names** are those of `modes.json`.

The questions at the end are settled. Each reading is recorded with its rule:

| Question | Where |
|---|---|
| Yellow spaces and mission locations | SH-MISSION-003 |
| Threat tokens under "Bonus" effects | SH-BOARD-003, SH-MODE-003 |
| Lost mercenary payment | SH-PAWN-002 |
| Hot-Zone and prevention cards | SH-BOARD-003 |
| NORAD and too few markers | SH-BOARD-003, SH-MISSION-002 |
| Alliance and team details | SH-MODE-007 |

## Design rules

1. **Reuse before adding.** Try existing data fields, then a parameter on an existing op, then a new op. A card or block id never appears in engine code.
2. **One system, one file per mirror,** reached through a registry or a named turn step.
3. **Every choice is a pending decision** with a named responder, so sandbox, bots and replay work without extra code.
4. **State that players can see is state in the snapshot:** medals, mission progress, mercenary payments, rival hand size, face-down blocks.

## Engine slices

T-PLAY-004 comes first. After it, slices without a listed dependency can run in parallel, one agent each.

| Slice | Task | Scope | Source | Needs |
|---|---|---|---|---|
| S0 | T-PLAY-004 | Setup-step, turn-step and end-condition registries; per-pack component selection | pp. 3–7, 26–42 | – |
| S1 | T-RULES-073 | Central Core 02, direction die, opening placement of four blocks | pp. 7–9 | S0 |
| S2 | T-RULES-074 | Threat-token pile, event-space seeding, tokens spent as bonus counters | pp. 5–6, 9, 21 | S0 |
| S3 | T-RULES-075 | Stealth: stealth cards, free 3-step, 1d6 and 2d6 moves, step modifier, cannot-stealth, mixed movement | pp. 12–13 | – |
| S4 | T-RULES-076 | Mercenary hire, outbid at current price plus one, refund to the previous payer, release when payment is lost | p. 11 | – |
| S5 | T-RULES-077 | Conditional attack (+skull against a class or drone), ranged Delete, area-attack immunity, discard for skulls, double ICE | pp. 11, 20–24 | – |
| S6 | T-RULES-078 | Mission attachment, tag state, objective progress, cost refund, discard on elimination | pp. 14–18 | T-DATA-053 |
| S7 | T-RULES-079 | Marks as threats in a block without a space; "Mark and all other threats" | p. 17 | S6 |
| S8 | T-RULES-080 | Medals, pawn rewards, markers on completed missions, assigned-marker victory | pp. 4–5, 19 | S0, S6 |
| S9 | T-RULES-081 | Drone spaces for the five printed drones; start-of-turn marker removal for all threats | pp. 5, 20–21 | S2 |
| Accept | T-PLAY-005 | Official 2, 3 and 4 player matches to victory | pp. 4–25 | S1–S9 and all records |

Existing base to build on: threat activation, assigned dice, joint attacks, retaliation, recovery and token collection already run in both mirrors (SH-THREAT-003 is implemented). Attached movement already carries a stealth flag, and the `does-not-activate-threats` pawn trait exists.

## Mode recipe (T-PLAY-004)

A mode becomes a typed recipe. Unknown steps still fail at load.

```json
{
  "id": "outbreak",
  "components": {
    "speedrunners":  { "blocks": "all-except-core", "cards": "all", "pawns": "all", "controlCards": "all" },
    "shadowraiders": { "blocks": ["central-core-02"] }
  },
  "centralCores": ["central-core-02"],
  "setup": [ { "step": "deal-starters", "pool": ["speedrunner"], "perPlayer": 1 } ],
  "turnSteps": [ { "step": "automated-rival", "rival": "outbreak", "after": "each-player" } ],
  "win":  [ { "condition": "all-markers-assigned", "scope": "player" } ],
  "lose": [ { "condition": "rival-reaches-core" } ]
}
```

`components` is needed because `expansions` is all or nothing. Outbreak lists both packs, but the rulebook (p. 35) uses only the Core, Black ICE tokens and Outbreak markers from Shadowraiders. Loading the pack as declared today would put its 54 action cards into the deck. This absorbs T-DATA-044.

## Mission model (T-DATA-053)

Missions are action cards: they share the 54-card deck, hand and discard pile. Proposed: keep them in the `cards` collection with `type: "mission"` and a typed `mission` object, and retire the empty `missions` collection through an ADR.

```json
{
  "type": "mission",
  "mission": {
    "location": "senso-red",
    "tag": { "kind": "cargo", "class": ["lovedoll"], "grants": { "movementModifier": -1 } },
    "objective": { "kind": "deliver", "to": "central-core" },
    "reward": { "medals": 1 }
  }
}
```

Nine objective kinds cover all 32 missions:

| Objective | Cards | Count |
|---|---|---:|
| `deliver` cargo to the Core | Know How, Hot Potato, Babysitter, Glitch, Brain Drain, Show Busineess, Shipper, Prison Break, Escort | 9 |
| `eliminate-mark`, some with all threats | Extraction, Commission, Fragged, Gangsta, Emulator, Strafing, Wetwork, Snooper, Luddism | 9 |
| `control-block` using a bot cargo | Adquisition, Crud, Blackmail, Beat the Dealer, Simstim Tech | 5 |
| `traverse` blocks or spaces in one turn | Car Chase, Street Racing | 2 |
| `eliminate-count`, optionally stop early | Terminator, Can Opener | 2 |
| `survive` full turns | The Running Man, Bodyguard | 2 |
| `clear-threats` in a block | Red Riding Hood | 1 |
| `pay-at-location` | Bribery | 1 |
| `ongoing`, no reward | Lacuna Inc | 1 |

Extra behavior is composed from ops: Hot Potato and Shipper sacrifice their cargo, Luddism attacks after completion, Emulator adds a return trip.

## Component-to-effect matrix

### Blocks: 24, including Central Core 02

| Route | Blocks | Count |
|---|---|---:|
| Existing ops | Landfill, Mercenary A to D, Kanematsu Ltd, Beauty Claire, Arkadia, Maas Biolabs | 9 |
| Existing op, new parameter | Formatting (every pawn), Zion Cluster (armor, weapon), Memory Maker (mission), Shooter (mission count), Triad (player-controlled only) | 5 |
| New op | Reset, Akasen, Senso-Red, Edgezone, SRONA Corp, Pirate Radio, Synthetic Sunrise, Hot-Zone, NORAD | 9 |
| No effect | Central Core 02 | 1 |

New block ops to catalogue as `planned` (T-DATA-052):

| Op | Block | Behavior |
|---|---|---|
| `draw-cards` | Akasen, Senso-Red | Draw a fixed number, or one per controlled pawn. The kind is already reserved. |
| `lose-bonus` | Reset | Every player loses one counter |
| `seed-event-spaces` | Edgezone | Token on every empty event space; Chaos Reboot reuses it for one block |
| `relocate-pawns` | SRONA Corp | Move all pawns of a class to this block |
| `release-pawns` | Synthetic Sunrise | Free pawns that match a condition |
| `eliminate-pawns` | Hot-Zone | Eliminate pawns that match a condition |
| `take-completed-mission` | NORAD | Take a mission and replace its markers |
| `space-counts-as-core` | Pirate Radio | One space acts as a Central Core |

Give `relocate-pawns`, `release-pawns` and `eliminate-pawns` one shared pawn filter (class, controlled, has ICE, has attachments) instead of three private ones. `discard-pawn-attachments` and the Triad attack can use it too.

### Action cards: 54

| Route | Cards | Count |
|---|---|---:|
| Existing attachment fields | Invisible Serum, Stealth Camo, Cyber Wings, Ghost N812, Flatline, Alpha Wolf, Viper, Juggernaut, Stryker, Cerberus, Jack the Ripper | 11 |
| New typed field | three Hardsuits, Sara Jane, P.K.D. III, Masamune, Valkyrie, Runner A to D | 11 |
| Mission model | see above | 32 |

### Pawns and control cards

| Need | Pieces |
|---|---|
| Existing fields plus stealth | four Shadowraiders, Merc C |
| Mercenary price (S4) | Merc A to D |
| Conditional or ranged attack (S5) | Merc A, Merc D, Ballerina |
| Does not wake threats (exists) | Merc B, Cyberninja |
| Sacrifice area attack | Bot-Bomb A and B |
| Controller-wide bonus | Deviser A (shield), Deviser B (two counters), Deviser D (hand +1) |
| Two markers on the card (op allows one today) | Deviser C |
| Block control cards | Arkadia (reroll once per turn), Maas Biolabs (discard to Reboot) |

"Existing" is based on field and op definitions plus reviewed card text. Each import must still prove it with a test.

## Modes after Shadowraiders

| Mode | Task | New work | Source |
|---|---|---|---|
| Total War | T-PLAY-006 | Two Cores with starters split by type, merged decks, tokens and counters interchangeable, 8 or 6 markers by player count, face-down opening blocks | pp. 39–41 |
| Strategic Alliance | T-PLAY-007 | Each player starts with a Speedrunner **and** a Shadowraider. Not a team mode | p. 42 |
| Cyber-Revolution | T-PLAY-008 | Two equal teams with 8 markers per team; team ownership and victory | p. 42 |
| Automated rival | T-PLAY-009 | Face-down blocks, flip by Search, rival hand, rival markers, turn step after the player | pp. 28–31, 36–38 |
| Chaos | T-PLAY-010 | Random movement, four defense sections, Black ICE tokens, abilities, six-medal capture | pp. 26–34 |
| Outbreak | T-PLAY-011 | Six markers advancing on the Core, push back by control | pp. 35–38 |
| Total War–Chaos | T-PLAY-012 | Total War plus a Chaos turn after every player | p. 42 |

Chaos and Outbreak share T-PLAY-009; only their turn scripts differ.

## Corrections found in current records

- **Strategic Alliance** was described as a team mode. The rulebook makes only Cyber-Revolution a team mode. Corrected in [remaining work](remaining-work.md).
- **Rule locators** in the Shadowraiders modules pointed at wrong pages, for example missions at pp. 8–10 instead of pp. 14–19. Corrected.
- **Flat square dice** on Reset, Edgezone, Mercenary D, Memory Maker and Maas Biolabs are noted as ICE modifiers. The settled reading is defense dice (T-SRC-002).
- **Names:** the block noted as "Geo.Framating" reads "Formatting", and drone "TK-253" reads "TK-352" on NORAD (T-SRC-002).

## Questions to settle (settled, see Result)

Record each as an interpretation in its rule module before the dependent work is accepted.

1. **Yellow spaces.** The 12 blocks with a yellow space are the same 12 blocks named by missions. The rulebook text says to move to the *block* (pp. 14, 17–18). Must the pawn reach the yellow space? Affects S6.
2. **Threat tokens under "Bonus" effects.** Does Reset remove a collected token? Affects S2.
3. **Lost mercenary payment.** Which effects can take counters off a mercenary's card? Affects S4.
4. **Hot-Zone.** When many pawns are eliminated together, in what order do prevention cards respond?
5. **Taking a mission (NORAD).** What happens if the new owner has fewer free markers than the mission holds? Affects S8.
6. **Alliance and team details.** Shared hands, eliminated starters and turn order are not covered on p. 42.
