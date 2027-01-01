# Shadowraiders rules — pawns, threats, and combat

## SH-PAWN-001 — Stealth and pawn modifiers

- **Source:** `sh-en-rulebook` — pp. 10–13, “New Pawn Attributes” and “Stealth Movement Ability”; p. 20, threat activation.
- **Applies to:** Shadowraiders.
- **Maturity:** implemented.
- **Rule:** Stealth movement uses normal step budgets but does not wake threats;
  a cannot-stealth symbol forbids it. Normal movement into a threat block wakes
  threats and stops the movement for a combat response window.

A card with stealth steps is a stealth movement only for a pawn with the
card-activated stealth badge; any other pawn moves normally with it (p.12). A
cannot-stealth symbol makes a free stealth ability unusable and turns stealth
cards into normal movement. Stealth modifiers add steps to stealth movement only.
Defense modifiers change the shield of the printed faces after armor, then the
space modifier applies.

## SH-PAWN-002 — Mercenaries

- **Source:** `sh-en-rulebook` — p. 11, “Pawn with a bonus counters cost”.
- **Applies to:** Shadowraiders.
- **Maturity:** implemented.
- **Rule:** With a controlled pawn in the same block, a player may pay a free
  mercenary's cost, or one counter more than its control card holds, to take
  control of it. The counters stay on the card and return to their owner when
  control is lost. Control gained another way costs nothing.

Interpretations: hiring is an action-phase action without a limit per turn. A
change of controller discards the mercenary's attached cards, as for any takeover.
No printed effect removes counters from the card itself, so the “counters are
lost” clause never arises; counters lost to an effect come from the player's own
supply.

## SH-PAWN-003 — Special pawn and attachment rules

- **Source:** `sh-en-control-cards` — pages 1–2, printed text; `sh-en-action-cards` — pages 1–6, printed text.
- **Applies to:** Shadowraiders.
- **Maturity:** implemented.
- **Rule:** The printed text of each card is a typed field of its record.

Interpretations:

- Skulls against a class (P.K.D. III, Merc A, Ballerina) are extra dice that may
  only be assigned to a target of that class, and are rolled only while one is in
  reach of the attack.
- Sara Jane's discards are declared with the Delete, before the roll.
- A Cybernet-wide Delete (Merc D, Valkyrie) picks one pawn in another block. It
  cannot answer a threat, and still wakes the threats of the attacker's own block,
  which strike back at once. Valkyrie's limit of one skull does not apply when the
  pawn has an unlimited range of its own.
- Deviser D prints a Delete badge without a skull: it attacks only with skulls
  from other cards or spaces.
- Hardsuits ignore area attacks whose source is Explosive: Bot-Bombs, the Mule and
  the Tupilaq.
- Deviser B's two counters come from the token pile when threat tokens are used. If
  control is lost, up to two unspent counters go back.
- Runner B makes Brainchip cards free on the controller's own pawns.
- Runners A, C and D may be discarded during their controller's action phase.

## SH-THREAT-001 — Threat activation and attack dice

- **Source:** `sh-en-rulebook` — pp. 20–25, “Threats” and attack allocation.
- **Applies to:** Shadowraiders.
- **Maturity:** implemented.
- **Rule:** Normal movement into or within a block, or activating Delete there,
  wakes its surviving threats. Its fixed attack die defeats a pawn when it matches an
  unshielded defense die.

## SH-THREAT-002 — Delete against threats and recovery

- **Source:** `sh-en-rulebook` — pp. 21–24, threat recovery, collection and combat.
- **Applies to:** Shadowraiders.
- **Maturity:** implemented.
- **Rule:** Delete dice may be assigned across threats; unshielded matches
  deactivate a target before it attacks, while shielded matches fail and permit
  its strike. Defeated threats recover after the specified marker-clearing step;
  an eliminated token may become a bonus counter during the action phase
  when every other threat in its block has been defeated.

Both mirrors now implement a response window, public rolls before assignments,
concentrated dice, joint attacks, fixed retaliation, priority to controlled
pawns and then attackers, beginning-of-every-turn recovery, and defeated-token
collection. Mission marks fight as threats with the dice on their tag
(SH-MISSION-003). Chaos remains open (T-PLAY-010).

Interpretation: “no other threats” for collection excludes other temporarily
eliminated threats; it requires every surviving threat in the block to be cleared.
Assignments resolve simultaneously from pre-elimination defenses. Dice targeting
other players are allowed only after every eligible own pawn receives a die.

## SH-THREAT-003 — Joint attacks activate one initiator

- **Source:** `sh-en-rulebook` — p.24, joint-attack illustration; cross-check `sh-es-rulebook`, p.24.
- **Applies to:** Shadowraiders.
- **Maturity:** implemented.
- **Rule:** In a block with threats, activate Delete on one controlled pawn to initiate the joint attack. Controlled pawns in that block contribute their printed skulls to the single roll, including strength-only contributors. Payment and a free-use marker belong only to the initiator's selected activation. Then assign the public die faces as in ordinary threat combat.

Source-mode joint attack queries now account for typed attachment contributions. A participating pawn need not acquire an activation merely to contribute skulls: it is not independently initiating Delete. Cancelling an initiator's ability prevents initiation, without erasing printed skull values on other contributors. This implements the p.24 instruction to activate one pawn, rather than paying or marking every participant. Frozen fixtures retain their old execution explicitly.
