# Shadowraiders rules — missions, modes, and symbology

## SH-MISSION-001 — Mission attachment and tags

- **Source:** `sh-en-rulebook` — pp. 14–18, “Mission Cards” and “Types of Mission Cards”.
- **Applies to:** Shadowraiders.
- **Maturity:** implemented.
- **Rule:** A mission attaches to a pawn's mission slot during the action phase.
  Mark, cargo, and counter tags define its progress; costs are returned on
  completion or discard, and a deleted carrier discards its mission without a
  reward.

A mission is an action card with a typed `mission` rule (ADR-0047). The active
tag is state on the attachment. An active cargo or counter tag gives the pawn
its class and attributes; a mark tag describes the mark, not the pawn.

## SH-MISSION-002 — Mission rewards

- **Source:** `sh-en-rulebook` — p. 19, “Reward”; p. 5, “Medals”.
- **Applies to:** Shadowraiders.
- **Maturity:** implemented.
- **Rule:** A completed mission is placed in front of its player with one control
  marker per medal, for the rest of the game. A pawn reward gives the pawn's
  control card and places the pawn on the space with its icon.

Interpretations:

- A player with fewer markers left than medals earned places all that remain,
  which wins.
- The reward pawn comes from wherever it is, including another player's control;
  its attached cards are then discarded. It enters its icon space, or the first
  open space of that block when the icon space is taken. If the block with its
  icon is not in the Cybernet, or the pawn is out of the game, only the medals
  are earned.

## SH-MISSION-003 — Location missions

- **Source:** `sh-en-rulebook` — p. 14, “Location-Based Missions”; pp. 15 and 17–18.
- **Applies to:** Shadowraiders.
- **Maturity:** implemented.
- **Rule:** A location mission can be attached anywhere. Its tag activates when
  the attached pawn moves to the named block. A cargo is delivered by ending a
  movement in Central Core. A mark is a threat in the pawn's block with no space
  of its own; it must be eliminated in the named block by the attached pawn.

Interpretations:

- The text says “move to the block”, so entering the block and ending the
  movement on any of its spaces is enough. The yellow space is not required, and
  a pawn already standing there must leave and return.
- The mark appears before the threats of the block wake, so a normal movement
  wakes it and a stealth movement does not.
- The mark follows its pawn. A mark that anything other than the attached pawn
  defeats, or that is defeated in another block, is gone, and the pawn must reach
  the location again.
- “All other threats” is met when the mark is gone and no surviving threat is in
  the block while the pawn is there.
- Snooper's location is any block with a Drone: a drone threat, or another pawn
  of that class. Know How's location is a block with a pawn another player
  controls.
- A bot mission completes when the attached pawn's Icebreaker gains the named
  block while the bot is active, before the block's under-control effect.

## SH-MISSION-004 — Counted, chosen and ongoing missions

- **Source:** `sh-en-rulebook` — p. 16, “Other Tags”; action cards 37–54 of the English sheets.
- **Applies to:** Shadowraiders.
- **Maturity:** implemented.
- **Rule:** Counter tags are active from the moment the card is attached.
  Terminator may be stopped after any elimination for its current reward and pays
  out by itself after the third.

Interpretations:

- Car Chase and Street Racing count the different blocks or spaces the pawn enters
  during one turn, over all of its movements. The starting block or space counts
  only if the pawn enters it again.
- The Running Man and Bodyguard advance at the beginning of the controller's turn
  and complete at the second one. If another player's attack eliminates the pawn,
  that player completes the mission instead.
- Bribery and the second way to complete Gangsta are actions in the named block.
- Hot Potato and Shipper may give up their active cargo at any time in the action
  phase. Shipper resolves the block's under-control effect for the pawn's
  controller, whoever controls the block.
- An elimination is credited to the pawns that rolled the attack. An attack made
  by sacrificing its own pawn is credited to the player only, and an attack made by
  a block to nobody.

## SH-MODE-001 — Mode contract

- **Source:** `sh-en-rulebook` — p. 3, “Game modes”; pp. 4–7, 26–42, individual modes.
- **Applies to:** Shadowraiders, Chaos, Outbreak, and Total War.
- **Maturity:** implemented.
- **Rule:** Each mode defines player range, components, setup recipe, and
  win/lose conditions over the shared core. Shadowraiders uses missions and
  threats; Chaos and Outbreak are solo modes; Total War combines both games.

A mode is a recipe in data (ADR-0048). All seven modes of this rulebook are
playable. A recipe that names an unknown step, or lacks a part another step
needs, is refused before play.

## SH-MODE-002 — Expansion-specific win and loss conditions

- **Source:** `sh-en-rulebook` — pp. 4, 26, 35 and 39, “Winning the Game”; p. 42, “Alternate Rule Sets”.
- **Applies to:** Shadowraiders modes.
- **Maturity:** implemented.
- **Rule:** The first player to assign all of their control markers to blocks,
  control cards and completed missions wins. In Chaos the rival wins the same way
  with its six markers. Outbreak is lost as soon as an Outbreak marker reaches
  Central Core 02.

## SH-MODE-003 — Components of the mixed modes

- **Source:** `sh-en-rulebook` — p. 35, components; pp. 39–41, Total War preparation.
- **Applies to:** Outbreak, Total War and its alternate rule sets.
- **Maturity:** implemented.
- **Rule:** Outbreak is played with the Speedrunners components, Central Core 02
  in place of the Central Core, the Black ICE tokens and the Outbreak markers.
  Total War shuffles the blocks and the action cards of both games together and
  uses both Cores, 8 control markers for two to four players and 6 for five to
  eight. Bonus counters and threat tokens are both in play.

Interpretations:

- A collected threat token serves as one bonus counter. When a player loses
  counters to a card, collected tokens return to the threat pile first.
- An effect that takes a bonus counter from the common supply uses a counter while
  one is left, then a threat token.
- The first player starts with 3 cards, the second with 4 and all others with 5,
  as printed for up to four players.
- “A new block may only be placed if there is space on the table” (p. 41) describes
  the physical table. The engine sets no limit.

## SH-MODE-004 — Starting layouts

- **Source:** `sh-en-rulebook` — p. 28, Chaos; p. 36, Outbreak; p. 41, Total War; p. 42, Total War - Chaos.
- **Applies to:** Chaos, Outbreak, Total War and its alternate rule sets.
- **Maturity:** implemented.
- **Rule:** Chaos places four opening blocks and then fills the Cybernet with
  face-down blocks. Outbreak lays face-down blocks from every side of Central Core
  02. Total War puts three face-down blocks in a row between the two Cores and
  places four opening blocks around Central Core 02; a face-down block in the way
  is turned up instead of drawing. Speedrunners start on Central Core and
  Shadowraiders on Central Core 02. Total War - Chaos adds the Chaos layout.

Interpretations:

- The diagrams on pp. 28 and 42 fill every cell within two blocks of Central Core
  02, and the diagram on p. 36 shows six arms of three blocks.
- An opening block goes where the direction die points, and its player chooses the
  rotation. If no rotation leaves an open side opposite the Core, any rotation that
  connects is allowed.
- Central Core 02 is the origin in every mode, because its direction dice orient
  the opening, Chaos and the Outbreak.

## SH-MODE-005 — Face-down blocks and the rival's turn

- **Source:** `sh-en-rulebook` — p. 29, “The Player's Turn in Chaos mode” and “Chaos' Turn”; pp. 30–31, Chaos abilities and recycling.
- **Applies to:** Chaos, Total War - Chaos; face-down blocks also in Outbreak and Total War.
- **Maturity:** implemented.
- **Rule:** No pawn enters a face-down block. Search either places a new block as
  usual or turns an adjacent face-down block up in any rotation; its event spaces
  and entry effect then resolve. After each player's turn Chaos acts five times:
  it moves one block in a random direction, then reveals a card and uses its
  ability. Delete attacks every controlled pawn in its block with four skulls.
  Icebreaker takes control of its block, face down too, but never of a Core. Reboot
  places new threat tokens and repeats the block's entry effect. Chaos then draws
  five cards and one Black ICE token leaves its megacard, A before B, C and D.

Interpretations:

- A card that prints several abilities uses one of them at random. The rulebook says
  to activate one ability and names no chooser.
- A card without a Delete, Icebreaker or Reboot symbol only moves Chaos.
- Moving outside the Cybernet returns Chaos to Central Core 02.
- A Reboot on a face-down block does nothing. An entry effect that cannot happen
  again, such as a pawn that is already in play, also does nothing.
- Chaos taking a block removes the owner's markers from it. Its under-control
  effect is not used.
- A player's elimination prevention may interrupt Chaos; its turn continues after
  the answer.

## SH-MODE-006 — Fighting and capturing Chaos

- **Source:** `sh-en-rulebook` — pp. 32–34, Chaos megacard, attacking and gaining control; `sh-en-chaos-card`.
- **Applies to:** Chaos and Total War - Chaos.
- **Maturity:** implemented.
- **Rule:** Each of the four defense sections is a separate target. A defeated
  section draws a random Black ICE token, which disables the attribute of that
  section (attack die A, attack die B, Delete, movement) and opens its value as ICE.
  A pawn in Chaos' block may then try to Icebreak it; failure eliminates the pawn as
  Black ICE does. Capturing Chaos places its megacard with six control markers for
  the six medals. An area attack strikes every section.

Interpretations:

- Chaos' two attack dice wake and strike back by the threat rules (SH-THREAT-001,
  SH-THREAT-003). A section without an attack die never does.
- A captured Chaos leaves the Cybernet and takes no more turns. In the solitaire
  mode the six medals win at once.
- The blocks Chaos controlled keep its markers after a capture until a player takes
  them.

## SH-MODE-007 — Alternate rule sets

- **Source:** `sh-en-rulebook` — p. 42, “Alternate Rule Sets”.
- **Applies to:** Strategic Alliance, Cyber-Revolution, Total War - Chaos.
- **Maturity:** implemented.
- **Rule:** In Strategic Alliance two to four players each start with a Speedrunner
  and a Shadowraider and 8 control markers. In Cyber-Revolution two, four, six or
  eight players form two equal teams, one with only Speedrunners and one with only
  Shadowraiders, with 8 control markers per team. In Total War - Chaos one to eight
  players play Total War and Chaos takes a turn after every player.

Interpretations:

- Strategic Alliance is not a team mode. Both pawns belong to one player, who has
  one hand and one turn.
- Teams sit alternately. A team shares its supply of markers and wins together when
  the last one is assigned. Each member keeps their own hand, counters and pawns;
  teammates' pawns and blocks still count as another player's. Taking a teammate's
  block or completed mission moves its markers within the team, so the team's count
  does not grow (T-RULES-085).
- One player in Total War - Chaos uses 8 markers, as for two to four players.

## SH-MODE-008 — The Outbreak

- **Source:** `sh-en-rulebook` — pp. 35–38, Outbreak mode.
- **Applies to:** Outbreak.
- **Maturity:** implemented.
- **Rule:** Six Outbreak markers start on Black ICE tokens at the ends of the arms.
  After the player's turn the Outbreak reveals its five cards and rolls one die per
  Icebreaker card. Each die moves the marker of that direction one block toward the
  Core. A marker that enters a player's block removes that player's markers from it.
  Gaining control of a block with an Outbreak marker sends the marker back to its
  start.

The markers are not pawns, ignore spaces and move over face-down blocks. A card
counts one die however many symbols it prints. The player wins by assigning all six
control markers first.

## SH-SYMBOL-001 — Added symbology

- **Source:** `sh-en-rulebook` — p. 43, symbology.
- **Applies to:** Shadowraiders.
- **Maturity:** implemented.
- **Rule:** Attack dice, defense and double-ICE modifiers, direction dice,
  event spaces, pawn Black ICE, stealth, medal rewards, and Deviser control
  symbols are expansion data interpreted by their owning rule modules.

The [asset review register](../../artifacts/asset-review.md) preserves all
54 expansion action cards. The Chaos card's sector defense rows and fixed-attack
glyphs are the four Chaos sections of `threats.json` (SH-MODE-006).
