# Speedrunners rules — pawns, abilities, and cards

## SR-PAWN-001 — Pawn state and control

- **Source:** `sp-en-rulebook` — pp. 4–8, “Pawns” and “Control cards”.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** A pawn combines a board piece and control-card attributes: defense,
  movement, abilities, classes, optional ICE, slots, and special text. Gaining
  an uncontrolled pawn takes its card; taking an enemy pawn discards its
  attachments. Rebooted pawns return at the Central Core.

## SR-ABILITY-001 — Ability activation

- **Source:** `sp-en-rulebook` — p.26, “Abilities”; cross-check `sp-es-rulebook`, p.26. Multiple free-badge stacking remains separately unresolved under SR-ABILITY-004.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** An ability is card-activated, once per turn, or unavailable. A
  once-per-turn ability records its use with a start-of-turn marker; card
  activation requires a matching action-card use.

## SR-ABILITY-002 — Search, Delete, Reboot, and Icebreaker

- **Source:** `sp-en-rulebook` — pp.27–29, Search, Delete, Icebreaker and Reboot; combat/control procedure pp.22–23. Source Search sequence is specified by SR-BOARD-005.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Search discards one card to place a block; Delete rolls one d6 per
  skull against unshielded defense, and multi-skull Delete may divide or
  concentrate those dice across co-located targets. Bomb-class area Delete
  applies that same roll to every pawn in the attacker's block, and typed block
  `area-attack` effects now dispatch on placement / control gain with the same
  shared-roll semantics. Reboot plays a matching card or discards four cards to return an eliminated
  pawn; and Icebreaker rolls against target ICE to gain control. A failed
  Black-ICE Icebreaker eliminates the attacker. Every printed block's and
  pawn's ICE faces are transcribed in its own module.

## SR-CARD-001 — One chosen action-card use

- **Source:** `sp-en-rulebook` — pp. 8–9, “Action cards”.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Each action card supplies one chosen use only: card movement,
  matching ability activation, attachment, Search discard, or participation in
  a four-card Reboot discard, or matching-card Reboot activation. All other
  uses of that physical card are void.

The live card-driven split Delete action pays one matching card and accepts an
ordered target assignment for each die, including repeated targets for
concentration. Card-activated granted movement also pays a movement card;
neither action bypasses active-player pawn ownership. Reboot input refers to
physical hand entries, so duplicate copies may be included in the four-card
cost. Illegal live plays restore the hand, board, counters, and RNG stream.

## SR-CARD-002 — Attachments and costs

- **Source:** `sp-en-rulebook` — pp. 8–9, “Attach”.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Cards may attach to a valid own pawn, enemy slot, or ICE-bearing
  block side. Slot and class restrictions apply; costs are paid with bonus
  counters placed on the card and returned to their owner when the attachment is
  discarded, lost, or its target changes control.

## SR-CARD-003 — Counters and open classes

- **Source:** `sp-en-rulebook` — pp. 4–9, counters and card symbology.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Control markers claim blocks and determine victory, bonus counters
  pay card costs, and start-of-turn markers track once-per-turn use. Pawn class
  symbols are data-driven open strings rather than an engine-closed enum.

The [asset review register](../../artifacts/asset-review.md) now preserves
all 54 printed action cards and 18 control cards individually, including
attachment restrictions, symbol-only costs, cancelled abilities and activation
timing. Symbol interpretation uses `sp-en-rulebook` PDF pp.37-38. Every
printed record was promoted with a bilingual check in its own module, which
completes T-SOURCE-REVIEW-002 for Speedrunners.

Live tabletop attacks use a public roll followed by explicit die assignment.
Printed attack-space modifiers and typed attachment `attackModifier` values
accumulate automatically; live callers cannot inject extra skulls. Legacy
preassigned Split Delete remains a regression/Test Lab utility.

## SR-PAWN-002 — Printed starting Speedrunners

- **Source:** `sp-en-control-cards` — page 1, cards 1, 2, 4 and 5; cross-checked against the same Spanish sheet positions. Symbol definitions: `sp-en-rulebook`, pp.21, 37-38.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Blue, Green, Pink and Orange starters have shielded defense faces 1-2 and unshielded faces 3-6. Movement, Search, Icebreaker and Reboot are card-activated; no innate Delete is printed. Their Icebreaker modifiers add face 1, 2, 4 and 5 respectively to an existing target ICE value. These modifiers are not the starter's own ICE. Their printed slots are add-on, gadget and armor.

Setup assigns the matching color and control card. Unselected starter pieces and control cards are removed from the match (SR-SETUP-004). This verifies the starter slice, not the remaining content or complete official-match readiness.

## SR-PAWN-003 — Reboot retains pawn control

- **Source:** `sp-en-rulebook` — p.23, “Eliminating a pawn”, and p.27, “Reboot”; Spanish cross-check `sp-es-rulebook`, same topics.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** An eliminated pawn with Reboot remains on its controller's control card in that player's control zone. Only that controller may Reboot it. A pawn without Reboot returns its piece to reserve and its control card to the common area.

The verified starter cards retain ownership and enforce Reboot authority. Source-mode elimination now also returns non-Reboot pieces to reserve and releases their physical control cards to the common area; typed placement consumes a reserve piece. Mirrored conservation tests cover synthetic records and the printed non-starter Drone Probe, whose eliminated piece returns to reserve while its control card is released to the common area. Elimination prevention is settled by ADR-0034, and T-RULES-009 is closed by ADR-0046.

## SR-CARD-004 — Octagon Dex and action strips

- **Source:** `sp-en-action-cards` — page 1, card 1 (Octagon Dex); cross-check `sp-es-action-cards`, page 1, card 2. Movement/activation symbols: `sp-en-rulebook`, pp.30, 37.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Attached Octagon Dex removes Search and lets its pawn ignore direction arrows. Its separate action strip provides one movement step or Icebreaker activation. Only the chosen card use applies. All nine page-one action strips provide one movement step and Icebreaker activation.

The Spanish sheet orders DJ, Octagon and Simstim differently from the English sheet; locators follow the printed card, not an assumed matching cell.

## SR-CARD-005 — Printed accelerator and E-Synapse attachments

- **Source:** `sp-en-action-cards` — page 1, cards 4-8; cross-check `sp-es-action-cards`, page 1, cards 4-8. Symbol definitions: `sp-en-rulebook`, p.37.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Transgenic Therapy, Hyper and Accela each cost one bonus counter and add one movement step. Biochip costs one and grants a separate free three-step move once per turn; Neural Interface costs two and grants a separate free five-step move once per turn. Step modifiers do not increase hex movement. Paid counters return when the attachment is discarded.

## SR-CARD-006 — Simstim movement and bonus lifetime

- **Source:** `sp-en-action-cards` — page 1, card 2; cross-check `sp-es-action-cards`, page 1, card 3. Counter costs: `sp-en-rulebook`, pp.18, 35.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Attached Simstim Record cancels movement, including movement paid with an action card and movement granted by another attachment. As long as a player controls the card, they hold one bonus counter.

**Interpretation — SIMSTIM-COUNTER-LIFETIME ([ADR-0036](../../adr/0036-simstim-counter-lifetime.md)):** the card is controlled by its pawn's controller. While controlled, the controller holds one counter from the physical reserve, taken when control starts or, with an empty reserve, as soon as one returns. When control ends (discard, cleanup with the pawn, or a change of the pawn's controller) the former holder returns one free counter; if every counter is spent nothing is returned and no paid cost is undone.

`attach.controlledBonus: 1` carries the effect. `ReconcileControlledBonus` / `reconcileControlledBonus` run after every accepted action, choice and phase, keep `controlledBonusGrants` in the snapshot and emit `bonus-awarded` / `bonus-withdrawn`. Mirrored Simstim tests cover the grant, control change, the spent counter and the empty reserve.


## SR-CARD-007 — Dummy elimination prevention

- **Source:** `sp-en-action-cards` — page 3, card 1; cross-check `sp-es-action-cards`, page 3, card 1. Cleanup: `sp-en-rulebook` and `sp-es-rulebook`, p.23; attachment rules: English pp.33–34.
- **Applies to:** Speedrunners, including settled attack/Black ICE paths in the shared core.
- **Maturity:** implemented.
- **Rule:** Dummy is one add-on card costing one bonus counter. Its separate action strip offers two movement steps or Delete activation. When its attached pawn would be eliminated, the controller may detach and discard Dummy to prevent that elimination. Spending it returns its paid counter; other attachments and their continuous benefits stay attached. Declining follows the ordinary elimination cleanup. A later attack is a new elimination attempt and cannot reuse the discarded card.

The specific prevention text defines a replacement decision at elimination, including a defending controller outside the active player's turn. This permission only answers that decision; it does not permit ordinary out-of-turn actions. The public attack roll and its assignments remain paid/resolved once before the defender responds. Cleanup is held until the decision; there is no premature piece removal, card release or refund of other attachments. The same typed handler serves ordinary attacks, area effects, fixed threat attacks and failed Black ICE. Basic abilities' action-phase limits are unchanged.

**Interpretation — PREVENTION-SACRIFICE ([ADR-0034](../../adr/0034-elimination-prevention-readings.md)):** a sacrifice is a cost the controller chooses, not an elimination the pawn suffers. Dummy is not offered for it; the ordinary cleanup discards Dummy with the pawn's other attachments and the dependent effect follows. EMP lists protected pawns as ordinary sacrifice candidates.

**Interpretation — PREVENTION-SIMULTANEOUS (ADR-0034):** when an area attack defeats exactly one protected pawn, its controller gets the ordinary decision and a beginning-phase effect pauses until it is answered. Official content holds one Dummy, so two protected casualties cannot arise; such a batch stays refused before any change, as a guard for synthetic or future data.

Dummy is no longer provisional. Slot providers, grants and loss-of-slot cascades execute under SR-CARD-008 and SR-CARD-011, target eligibility under SR-CARD-010, and T-RULES-012 is closed by ADR-0046.


## SR-CARD-008 — Printed attachment classes are gained by the pawn

- **Source:** `sp-en-rulebook` — p.34, “Attached card class-type”; cross-check `sp-es-rulebook`, p.34, “Clase de carta anexa”. Component checks: EN/ES action cards page 1, cards 4–8 and page 3, cards 4–5.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** While an attachment has its own printed class, its pawn also has that class. Retain native classes and deduplicate identical grants. Removing the attachment removes that grant without changing the pawn definition. Transgenic Therapy, Hyper and Accela grant Accelerator; Biochip and Neural Interface grant E-Synapse; Selective Disclosure and Insider Trading grant Trade Secret. Their card action strips remain separate uses.

Shared data now records these printed names/classes. Both mirrors fold `ActionCard.class` into effective pawn classes, and takeover/ordinary attachment loss removes the benefit. Shared query evidence is `golden/attachment-classes.json`; sandbox inspector classes come from the engine helper. This entry covers own-class grants; SR-CARD-010 now covers target-class eligibility. Provider-dependent slot cleanup now executes under SR-CARD-011; no further component exception exists (ADR-0046). Only explicit frozen-regression data retains placeholder `attach.class` grants.

## SR-CARD-009 — Gentleman Loser belongs to the attachment use

- **Source:** `sp-en-action-cards` — page 1, card 9; cross-check `sp-es-action-cards`, page 1, card 9. Block attachment rules: English rulebook p.32.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** The printed card is Gentleman Loser, a Block attachment. Its instruction places Cracker in that block under the controller's control when resolving the attachment. Its separate action strip supplies one movement step or Icebreaker activation; playing that strip does not activate the attachment's placement text.

The canonical record retains historical id `cracker` as an alias, its printed title and type, and encodes placement as `on-attach`. The earlier successful-Icebreaker placement interpretation stays revoked.

**Interpretation ([ADR-0035](../../adr/0035-block-attachment-geometry.md)):** the attaching player chooses a side whose block edge has a connecting space and faces an empty cell (the p.15 test). The card covers that cell, so no block or other card may use it, and adds one normal space for one pawn, adjacent only to the block's spaces on that edge. Cracker is placed on that space under the attaching player's control; if Cracker is unavailable, nothing is placed. The engines offer one `attach-block` action per legal side (`dir`), record it as the attachment's `side`, and read movement, capacity and placement through the block's extended spaces. The Cracker pawn record itself stays provisional. Mirrored tests cover the offered side, the covered cell, the added space's adjacency and capacity, Cracker's placement and control, and the refusal on a block with no free side.

## SR-CARD-010 — Malware target exclusions and continuous penalties

- **Source:** `sp-en-action-cards` — page 2, cells 3 (Worm), 6 (Under Clocker), 9 (Hijacker); cross-check `sp-es-action-cards` page 2, cells 2, 3, 1 respectively. Slot and gained-class rules: both rulebooks p.34; takeover cleanup p.33.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** These three one-copy Malware cards attach to an enemy pawn's empty Add-on slot and cannot attach to an Operative. No bonus-counter cost is printed. Worm reduces its controller's maximum hand size by one. Under Clocker cancels Delete. Hijacker cancels movement, including movement paid with an action card or granted by another attachment. Each separate action strip supplies one movement step or Icebreaker activation. Ordinary takeover discards the card and removes its class and continuous penalty.

Eligibility uses the target's effective classes before adding the candidate card, including classes gained from existing attachments. A required-class list accepts any existing matching class; a forbidden class always excludes the target. A target restriction does not grant a class. The distinct printed own class remains `ActionCard.class`; source data uses `attach.class` for required targets and `attach.forbiddenClasses` for exclusions. Only the explicit frozen-regression loader retains historical `attach.class` grants. The source corpus's three synthetic class-bearing placeholders have been migrated to top-level own classes without promoting their printed identities.

The Spanish sheet reorders the cards: do not reuse English cell numbers as bilingual evidence. This entry covers the three settled continuous cards, with shared full-state snapshots and ordered events in `golden/attachment-restrictions.json`, rejected-command/RNG tests and sandbox target filtering. Virus takeover and Lima Flag entry restrictions now execute under SR-CARD-014/015. Spammer's discard/ban and Trojan's reveal remain independent dependencies; this entry does not certify them. Provider-dependent slots and cascades now execute under SR-CARD-011; remaining component exceptions stay T-RULES-012.

## SR-CARD-011 — Physical slots and dependent attachment cleanup

- **Source:** `sp-en-rulebook` — pp.33–34, attachment discard/move restrictions, additional slots and Gunhed/AK-12kM illustration; cross-check `sp-es-rulebook`, pp.33–34.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Each native or attachment-supplied physical slot holds one card. An attachment's additional slot is distinct from a native slot of the same type. Attach only into an available corresponding slot. An attached card cannot be moved between slots. If its provider disappears, discard the cards in the provider's slots, including nested dependents, and refund their paid counters once. Removing a whole pawn or taking it over still discards all its attachments.

The p.34 diagram shows Gunhed occupying the native Add-on slot while exposing its own Add-on slot and a separate occupied Weapon slot. The p.33 prohibition on moving attached cards means another free slot does not rescue a card whose provider is removed. Both engines represent this using explicit rooted slot locations, distinguish repeated physical copies, require a player choice when several matching slots are free, and reject stale/occupied/unreachable references before payment. Grants must connect to a native slot; disconnected or self-supporting providers cannot create usable slots.

Phase self-discard and the prevention handler share dependent cleanup. This grants no general voluntary discard permission and defines no new simultaneous triggered-effect order. The structural cleanup sequence is parent before descendant, then attachment order at equal depth (ADR-0008); broader phase order remains T-RULES-005. Shared snapshots/events, card/counter conservation and synthetic sandbox controls prove the generic slot rule. Gunhed and AK-12kM now have their own accepted component evidence under SR-CARD-012. Servocanon remains partial under SR-CARD-013/T-RULES-014; the generic slot fixtures alone do not promote it.

## SR-ABILITY-003 — Printed Delete strength and separate activations

- **Source:** `sp-en-rulebook` — pp.22, 26–27, 34, attack skulls and cumulative attributes; cross-check `sp-es-rulebook`, same pages. Component symbols: both action sheets p.3, cells 6–8.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Roll one die per printed skull in the attack. Add skulls from the pawn and its attachments once each. Strength and activation badges are separate: a skull without an activation adds strength but does not allow the pawn to initiate Delete. Matching-card and single once-per-turn activation badges can coexist. Choose the activation through payment: a matching hand card pays only the card route; an unpaid attack requires the free badge and spends its marker. Spending the free activation leaves card-paid attacks available. Cancellation suppresses every activation type.

`Attach.delete` stores the printed skull contribution and optional activation. It never invents a second base die when granting Delete to a pawn lacking it. Generic historical grants without printed strength retain a compatibility one-die fallback. `deleteProfile` / `PawnDeleteProfile` describes strength and badges; `deleteActivationOptions` / `DeleteActivationOptions` lists supported routes. Direct, split, area and public-roll handlers select the same route. Public dice are paid and rolled before assignments, and rejected commands preserve state and RNG. The normal beginning reset restores the free activation. Full physical marker transfer accounting remains T-RULES-011.

This entry covers the shared single-free/card cases; multiple free badges are specifically excluded by SR-ABILITY-004. Frozen regression loading retains the prior single-priority behavior and original golden/checksum evidence.

## SR-ABILITY-004 — Conflicting once-per-turn activation stacking

- **Source:** `sp-en-rulebook` — p.26, last sentence under once-per-turn abilities; cross-check `sp-es-rulebook`, p.26, corresponding sentence. Both p.34 ability-attribute descriptions are also relevant; both p.25 movement sections agree that movement types accumulate.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Multiple once-per-turn Delete activation badges are cumulative, following English p.26 ([ADR-0031](../../adr/0031-cumulative-free-activation-badges.md)); Spanish p.26 says they are not.

**Settled (T-RULES-014, [ADR-0031](../../adr/0031-cumulative-free-activation-badges.md)):** Each badge gives its own free activation per turn. Free sources are the native control card first, then attached badge cards in attachment order; a free activation spends the first unspent source and keeps its own physical marker. The free option stays offered while any source is unspent. A printed matching-card route remains usable, with all skull contributions, without consuming a free marker. Cancellation still blocks everything. Both mirrors test two badges: the first free roll spends the native marker and the second spends the attached card.

## SR-CARD-012 — Gunhed and AK-12kM

- **Source:** `sp-en-action-cards` — p.3, cells 6 (Gunhed) and 7 (AK-12kM); cross-check `sp-es-action-cards`, p.3, same cells. Slot illustration and attributes: both rulebooks p.34; attack skulls: p.22.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Gunhed is one Brainchip Add-on card costing two bonus counters. It supplies an additional Add-on slot and a Weapon slot, one skull and matching-card Delete activation. AK-12kM is one Weapon card costing one counter; it supplies one skull without an activation badge. Together on an otherwise non-attacking starter they produce two dice with card-paid Delete. Each separate action strip supplies two movement steps or Delete activation. Normal slot/ownership rules, attachment class grants and paid-counter refunds apply.

The Gunhed alias `weapon-gunhed` remains stable, but the previous two-copy Weapon placeholder was replaced with these printed facts. It is not a second physical Gunhed definition. Both records are bilingual-verified. Source fixtures/goldens now use the corrected live deck; frozen historical data is unchanged.

## SR-CARD-013 — Servocanon

- **Source:** `sp-en-action-cards` — p.3, cell 8; cross-check `sp-es-action-cards`, p.3, cell 8. Activation and marker rules: both rulebooks p.26; printed contributions p.34.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Servocanon is one Module card costing one bonus counter. It supplies one skull and one once-per-turn free Delete activation. Its separate strip supplies two movement steps or Delete activation. A single free badge can coexist with a matching-card badge; the paid route does not consume the free use.

Single-free behavior, combined skulls, costs, cancellation, turn reset, takeover cleanup and sandbox controls execute in both mirrors. Combining free badges is cumulative under SR-ABILITY-004 (ADR-0031). The source data records the verified printed attributes without promoting the unresolved component to full runtime completion.

## SR-CARD-014 — Virus attachment-time control

- **Source:** `sp-en-action-cards` — page 2, cell 1; cross-check `sp-es-action-cards`, page 2, cell 4. Enemy attachment eligibility: both rulebooks p.32. Taking an opposing pawn: both rulebooks p.22; attachment cleanup p.33.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Virus is one Malware Add-on, with no bonus cost. Attach it to an opposing player's Cleaner pawn using a controlled co-located pawn and an empty Add-on slot. Once attached, immediately gain control of the target. Discard every attached card, including Virus itself, return paid counters to the previous controller, then move the physical control card to the new controller. This does not spend Icebreaker or a control marker, require target ICE, or make an attack roll. Its separate strip supplies one movement step or Icebreaker activation.

Cleaner eligibility uses existing effective classes before attaching Virus, including grants from other attachments. The resulting takeover removes those grants. Neutral pawns are not Enemy targets under p.32; source attachment reducers now reject a target without another registered controlling player. The common takeover instruction on p.22 applies after the attachment exists, so Virus is included in the discarded cards; do not retain it as a persistent control attachment. The typed `gain-target-control` operation runs only at `on-attach`, and its event journal preserves discards before transfer. Movement/ability-strip use never runs it.

Both mirrors assert physical-card conservation, costs/refunds, legal gained classes and illegal class/owner/neutral/range/slot cases, replay and ordered events. Sandbox target classes remain explicitly synthetic until the Cleaner pawn corpus is independently promoted. This rule does not promote that pawn definition or certify a complete ordinary match.

## SR-CARD-015 — Lima Flag movement entry restriction

- **Source:** `sp-en-action-cards` — page 2, cell 4; cross-check `sp-es-action-cards`, page 2, cell 5. General movement: both rulebooks pp.24–25; Enemy attachment rules p.32.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Lima Flag is one no-cost Malware Add-on attached to an opposing player's pawn. That pawn cannot move onto Central Core. The restriction applies to each entered block in a step path, card movement, rolled movement, granted movement and whole-block movement. It does not prevent an already-present pawn from moving within or leaving the Core. Its separate strip supplies one movement step or Icebreaker activation, without imposing the attachment restriction.

Entry restrictions are typed categories (`forbiddenDestinations: [central-core]`), not prose or hardcoded block ids. Engine target/path/hex queries and execution share the same check. Capacity/occupancy and explicit placement remain separate. Relocation with an explicit normal-movement policy observes the restriction; explicit placement bypasses it. If the source has not settled move versus placement (Jetpack, T-RULES-008), a restricted Core destination is withheld and rejects as an unresolved interpretation. Evaluate restrictions after a relocation's required attachment discard, including dependent cleanup, before deciding whether its subsequent move is legal. Query previews use independent copies and preserve live state/RNG.

## SR-CARD-016 — Spammer discard and continuing ban

- **Source:** `sp-en-action-cards` — page 2, cell 7; cross-check `sp-es-action-cards`, page 2, cell 6. Attachment lifecycle: both rulebooks pp.33–34.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Spammer instructs the pawn to discard all attached cards and says it can no longer attach Add-on cards.

**Settled (T-RULES-015, [ADR-0032](../../adr/0032-spammer-add-on-ban.md)):** Both languages say all attached cards without excluding Spammer, and the ban has no stated end. Attaching Spammer discards every attachment of the target pawn, Spammer included, refunding paid counters, through the card-attach op `ban-target-add-ons`. The pawn then cannot attach Add-on cards, whoever controls it, until it leaves the board; a pawn that re-enters starts without the ban. Other attachment types stay allowed. Both mirrors test the discard, the refund, the refused Add-on and an allowed non-Add-on.

## SR-CARD-017 — Trojan controller hand reveal

- **Source:** `sp-en-action-cards` — page 2, cell 8; cross-check `sp-es-action-cards`, page 2, cell 7. Hidden hand/pile baseline: both rulebooks p.10. Enemy attachment: both rulebooks p.32; lifecycle pp.22–23, 33–34.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Trojan is one no-cost Malware Add-on with an Enemy attachment and a one-step/Icebreaker strip. While attached, the pawn's current controller plays with their entire current hand face up to the other players. It reveals the target controller's hand, not the attaching player's hand, and does not grant opponents permission to act for that controller.

The typed continuous attribute `controllerHand: face-up` is evaluated in player views, including new draws. There is no target-class exclusion printed on Trojan. Its movement/ability strip does not attach it or reveal a hand. Removal, dependent-slot cleanup, takeover and elimination end its contribution immediately. Another remaining reveal attachment continues to reveal the hand. Taking a pawn normally discards its attachments before control changes, so Trojan does not transfer a reveal to the capturing player.

Both mirrors test those lifecycles, legal and illegal attachment/strip uses, zero cost, physical-card conservation, authorized views/options and unchanged state/RNG. Shared `golden/player-view.json` records concealed, revealed and concealed-again views plus ordered attachment/discard events. Current reveal does not retroactively expose the private identities/order of historical draws; journal projection conservatively redacts those for opponents. Trusted operator snapshots/replays remain a distinct local debugging surface under ADR-0009. The sandbox has a Trojan fixture and read-only per-player/spectator preview; this does not declare the wider Search decision or authenticated network contract complete.


## SR-DEFENSE-001 — Printed space dice change face shielding

- **Source:** `sp-en-rulebook` — pp.13/21, defense spaces and illustrated before/after profiles; p.38, square defense versus rhombus pawn ICE symbols; p.36, armor replaces normal defense. Cross-check `sp-es-rulebook`, the same pages.
- **Applies to:** Speedrunners and inherited combat against pawns.
- **Maturity:** implemented.
- **Rule:** A black or white flat square die printed in a space sets shielding of that numbered defense face for a pawn occupying the space. A black3 space shields face3; a white1/white2 space makes faces1/2 unshielded. Other faces retain their pawn/armor state. Recompute from the pawn's current space, so leaving removes the space contribution. These symbols are defense changes, not ICE values or counts.

Shared `modifier.dice: [{value,shielded}]` data encodes the printed faces. Apply it after the existing pawn/armor profile. It cannot mutate printed definitions or cached armor state, and it uses no RNG. The bilingual p.21 examples yield shielded faces [1,2], then [1,2,3] on black3, or none on white1/white2. Targeted, split, area, public assigned and fixed threat attacks all use the same `DefenseProfile` / `defenseProfile` query. The existing two-argument effective-defense helper remains compatible for the pawn/armor-only summary.

Duplicate/out-of-range faces, dice on another modifier kind, and unresolved numeric defense placeholders reject. Strict official construction rejects unsupported numeric defense spaces; experimental combat does too when that profile is needed, preserving full state/RNG or the already committed public roll. Frozen regression retains its old behavior explicitly. Exact numeric count-based ICE experiments are not reinterpreted as defense and remain separate provisional data. Shared profiles, rejection tests and browser inspector/authoring controls cover this rule; complete armor and printed pawn content remain their own acceptance work.

## SR-PAWN-004 — Idoru attributes and counted control-card marker

- **Source:** `sp-en-control-cards` — p.2, card 2 (Idoru); `sp-es-control-cards` — p.2, third card in the top row. Both rulebooks pp.18 (markers), 20–23 (attributes, control and elimination), 24–25 (movement), 36 (Armor), 38 (symbols).
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Idoru has no printed class badge, defense1 shielded and defense2–6 unshielded, card-activated movement, no Search/Delete/Reboot/Icebreaker ability, ICE faces1 and6, and Add-on/Armor slots. There is one physical pawn and one control card. The six-dot ICE rhombus was misread as five in the earlier observation; it is not a three-dimensional block die or an acting Icebreaker modifier. The instruction places one control marker on this card and counts it as being in Cybernet.

The normal acquisition path immediately places one of the new controller's available markers on the physical card. It can win immediately. Taking a card bearing another player's marker returns that marker to its owner before the new marker is placed (p.18). Gaining pawn control through Icebreaker or an attachment uses the same typed operation. Merely controlling Toyeku, moving Idoru, synchronizing a card zone or refreshing a turn does not repeat that instruction. No printed class is represented by `class: []`; the old Lovedoll/Search/free-step pilot is revoked. Printed facts are verified, and the pawn and card are no longer provisional.

**Interpretation — IDORU-MARKER-LIFECYCLE ([ADR-0037](../../adr/0037-idoru-marker-lifecycle.md)):** the instruction resolves only when a player gains control of Idoru. Another player's marker returns first; a card that still bears the new controller's own marker keeps it and gets no second one. A card released to the common area keeps its marker, counting for its owner, until another player gains control. The marker counts as a Cybernet marker for removal effects such as Hacktivism's sacrifice, and a removed marker is not replaced while the same player keeps control. Mirrored tests cover acquisition, takeover, immediate victory, retention in common and same-owner reacquisition.

## SR-CARD-018 — Phase-Loop acting Icebreaker benefits

- **Source:** `sp-en-action-cards` — page 4, cell 1; cross-check `sp-es-action-cards`, page 4, cell 1. Both rulebooks pp.29 (extra acting dice), 32–33 (attachment/cost/cleanup), 37 (Gadgets), 38 (symbols).
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** One Cyberdeck Gadget, attached to a controlled pawn for one bonus counter. Its controller's hand limit decreases by two. The attached pawn rolls one additional Icebreaker die and is unaffected by Black ICE. Its separate action strip provides two movement steps or Icebreaker activation. Attaching it grants no new activation.

The typed `attach.icebreakerModifier` combines with the acting pawn's printed modifier. It is distinct from target ICE: it neither changes an equipped target's ICE nor creates ICE on Central Core or another ICE-less target. Both block and pawn Icebreaker use it. Discarding, takeover, elimination and provider cleanup remove the benefits and hand penalty and return the paid counter through existing attachment cleanup. Tests in both mirrors exercise the printed attributes, both acting routes, Black ICE failure before/after removal, target ICE absence, and Antro's optional Gadget removal. Antro's scope is settled by ADR-0043; Phase-Loop's printed attributes do not depend on it.

## SR-CARD-019 — Bot and Cyberdeck Icebreaker gadgets

- **Source:** `sp-en-action-cards` — page 4, cells 2, 3, 5, 6, 7, 8, 9; cross-check `sp-es-action-cards`, page 4, the same cells. Both rulebooks pp.29 (Icebreaker modifiers), 32–33 (attachment, cost, cleanup), 37 (Gadgets) and 38 (symbols).
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Seven one-copy Gadgets attach to a controlled pawn's gadget slot. Each prints an action strip with two movement steps or Icebreaker activation, and hand size −1 for its controller. Page 29 defines their dice: a white die showing a face is an ICE value modifier (that face also succeeds), a die with a plus adds a six-sided die to the Icebreaker roll, and a black die also adds Black ICE to the target. The four Bots cost nothing: Eriela face 5, Durendin face 2, Gaspar face 4, Ad-Zarat face 3. The Cyberdecks cost bonus counters: Cyberspace-VII three (two black plus dice), Hyperdeck-6 two (one white plus die) and 7G Ma-Mi one (one black plus die).

They use the typed `attach.icebreakerModifier` of SR-CARD-018 (`faces`, `rollDice`, `black`) and `attach.handModifier`; no new engine behaviour. A Black ICE modifier makes a failed attempt eliminate the acting pawn, as Black ICE does (p.28), unless something grants immunity. Discarding, takeover, elimination and cleanup remove the benefits, the hand penalty and return paid counters through the existing attachment path.

Navi (page 4, cell 4) is not part of this rule: its printed permission to Icebreak adjacent blocks is a new targeting rule (SR-CARD-029).

Tests in both mirrors check each printed record, the hand penalty while attached, and a seeded Icebreak per card: Bot faces succeed on their face, plus dice roll extra dice, and a failed black attempt eliminates the attacker.

## SR-CARD-020 — Cyborg rolled-movement add-ons

- **Source:** `sp-en-action-cards` — page 5, cells 5 and 6; cross-check `sp-es-action-cards`, page 5, the same cells. Both rulebooks pp.19–20 (pawn movement and the once-per-turn battery symbol), 32–33 (attachment and cost) and 36–38 (Add-ons and symbols).
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Bionic Implant and Cyber Brain are one-copy Cyborg Add-ons attached to a controlled pawn's add-on slot. Each prints the battery-and-walker symbol E-Synapse uses: once per turn, as a free action, the pawn may move the rolled steps without assigning an action card. Bionic Implant rolls 1d6 and costs two bonus counters; Cyber Brain rolls 2d6 and costs three. Their action strips give three movement steps or Delete activation.

They use the existing `attach.grantsMovement` (`d6` / `2d6`) with a once-per-turn `abilityUses` move entry, so the rolled-movement choice and use marker of SR-MOVE-001 apply unchanged. Tests in both mirrors check the printed records and paid counters, the granted option, the seeded roll and budget without spending a card, and that a second roll in the same turn is rejected without changing state.

## SR-CARD-021 — Printed Armor defense rows

- **Source:** `sp-en-action-cards` — page 6, cells 1, 2, 3, 6, 7 and 9; cross-check `sp-es-action-cards`, page 6, the same cells. Both rulebooks pp.19–21 (slots, defense dice and the once-per-turn symbol), 32–33 (attachment and cost) and 36–38 (Armor and symbols).
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Each Armor card is one copy, attaches to a controlled pawn's armor slot for three bonus counters, and prints a full six-die defense row that replaces the pawn's own while it stays attached. Black dice are shielded and white dice unshielded (p.21). Its action strip gives three movement steps or Reboot activation.
  - Military Exo-Skeleton, Battle Suit and Combat Armour: faces 1–5 shielded, 6 unshielded. The three print identical values and differ only in art.
  - Full-Body Prosthesis (Cyborg): faces 1–4 shielded; once per turn, free 1d6 movement without a card.
  - Walker M-75: faces 1–4 shielded; once per turn, free movement of one whole block (HEX).
  - Coffin: all six faces shielded; its two cross-marked badges cancel the pawn's Icebreaker and Delete.

They use the existing `attach.defenseOverride`, `grantsMovement` with a once-per-turn `abilityUses` move entry, and `removes`; no new engine behaviour. Tests in both mirrors check every record, the paid counters, the replaced defense row, the granted movement options with a seeded Prosthesis roll and its once-per-turn rejection, and Coffin's cancellation of Icebreaker and Delete.

The rest of page 6 needed new rules: Cardboard Box is SR-CARD-025, Berserker is SR-CARD-026 and Ghost in the Machine is SR-CARD-027.

## SR-CARD-022 — Hazard add-ons that clear hands and attachments

- **Source:** `sp-en-action-cards` — page 5, cells 1 and 2; cross-check `sp-es-action-cards`, page 5, the same cells. Both rulebooks pp.8–10 (beginning-of-turn phase), 32–33 (attachment, cost and discards) and 36–38 (Add-ons and symbols).
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Financial Crisis and Zero-Day Attack are one-copy Hazard Add-ons attached to a controlled pawn. Their action strips give three movement steps or Delete activation.
  - Financial Crisis (no cost): at the beginning of its controller's turn, discard this card; all players discard their hands.
  - Zero-Day Attack (one bonus counter): at the beginning of its controller's turn, discard this card; all pawns discard all attached cards.

The attach-phase kinds `discard-all-hands` and `discard-all-attachments` bind to ops of the same names. Financial Crisis discards itself first (refunding any paid counter), then every hand in seat order. Zero-Day Attack discards every pawn's attachments in board order, its own card included; paid counters return to each pawn's controller as in any attachment discard. Both are mandatory and need no choice.

Tests in both mirrors cover the printed records, the beginning-of-turn resolution with discard order, hands, refunded counters and resumed action phase, and shared golden evidence.

## SR-CARD-023 — Tsar Bomba Cybernet-wide attack

- **Source:** `sp-en-action-cards` — page 5, cell 9; cross-check `sp-es-action-cards`, page 5, cell 9. Both rulebooks pp.8–10 (beginning-of-turn phase), 23 (area attacks), 32–33 (attachment and cost) and 36–38 (Add-ons and symbols).
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Tsar Bomba is a one-copy Explosive Add-on attached to a controlled pawn for three bonus counters. Its action strip gives three movement steps or Delete activation. At the beginning of its controller's turn, discard it, then attack every pawn in the Cybernet with three skulls.

Page 23 makes this an area attack: the activating player makes one attack roll, and each die of that roll applies to every pawn in the area. Here the area is the whole Cybernet, so the controller's own pawns are attacked too. The attach-phase kind `attack-cybernet` (with `amount` 3) binds to op `attack-cybernet`. It discards the source and refunds its counters, rolls once through the seeded RNG and emits a `roll` event. It then eliminates every defeated pawn in board order with the usual cleanup and `elimination` events.

**Prevention ([ADR-0034](../../adr/0034-elimination-prevention-readings.md)):** a defeated pawn carrying Dummy gets its controller's prevention decision, and the beginning phase pauses until it is answered. Two protected casualties cannot arise from official content and stay refused before any change.

Tests in both mirrors cover the printed record, a seeded resolution with roll, eliminations, refunds and the resumed action phase, the protected casualty's decision, and shared golden evidence.

## SR-CARD-024 — Rods from God chosen-block attack

- **Source:** `sp-en-action-cards` — page 5, cell 8; cross-check `sp-es-action-cards`, page 5, cell 8. Both rulebooks pp.8–10 (beginning-of-turn phase), 23 (area attacks), 32–33 (attachment and cost) and 36–38 (Add-ons and symbols).
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Rods from God is a one-copy Explosive Add-on attached to a controlled pawn for two bonus counters. Its action strip gives three movement steps or Delete activation. At the beginning of its controller's turn, discard it, then attack each pawn in any one block with one skull.

The attach-phase kind `attack-chosen-block` (with `amount` 1) binds to op `attack-chosen-block`. It opens an `attack-block` choice for the controller with one `attack` response per placed block, Central Core included, in board order. The choice is mandatory. The answer discards the source, refunding its counters, then makes the same p.23 area attack as SR-CARD-023, limited to the pawns on the chosen block. An empty block is a legal choice: the roll is still made.

**Prevention (ADR-0034):** as with Tsar Bomba, a defeated pawn carrying Dummy gets its decision before the phase resumes.

Tests in both mirrors cover the printed record, the offered responses, rejection of malformed and stale answers, a seeded attack with eliminations and the resumed action phase, and shared golden evidence.

## SR-CARD-025 — Cardboard Box Delete immunity

- **Source:** `sp-en-action-cards` — page 6, cell 4; cross-check `sp-es-action-cards`, page 6, cell 4. Both rulebooks pp.8–10 (beginning-of-turn phase), 21–23 (defense dice, attacks and area attacks), 27 (Delete targets), 32–33 (attachment and cost) and 36–38 (Armor and symbols).
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Cardboard Box is a one-copy Armor card attached to a controlled pawn for one bonus counter. Its printed defense row is all six faces unshielded. "This pawn cannot be targeted by Delete abilities." At the beginning of its controller's turn, the card is discarded. Its action strip gives three movement steps or Reboot activation.

The typed `attach.deleteImmune` rejects the box's pawn as the target of a Delete ability, single or split across several targets, without changing state. Area attacks (p.23) and block effects do not target a pawn and still apply to it, now against the all-unshielded row. The existing `discard-self` phase effect discards the box and refunds its counter when its controller's turn begins, so the protection lasts until then.

Tests in both mirrors check the printed record, the replaced defense row, the rejection of single and multi-target Delete, and the beginning-of-turn discard that lifts the immunity.

## SR-CARD-026 — Berserker free Delete and beginning sacrifice

- **Source:** `sp-en-action-cards` — page 6, cell 8; cross-check `sp-es-action-cards`, page 6, cell 8. Both rulebooks pp.8–10 (beginning-of-turn phase), 21–23 (defense, sacrifice and elimination), 26–27 (Delete), 32–33 (attachment and cost) and 36–38 (Armor and symbols).
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Berserker is a one-copy Armor card attached to a controlled pawn for three bonus counters. Its defense row is 1–4 shielded and 5–6 unshielded. It prints a battery-marked Delete badge with three skulls: once per turn, as a free action, the pawn may Delete with three skulls without an action card. Its text reads "Sacrifice this pawn at the beginning of your turn". Its action strip gives three movement steps or Reboot activation.

The free Delete is the typed `attach.delete` (`skulls` 3, `activation` `once-per-turn`) already used by Servocanon, so the Delete profile and its use marker apply unchanged. The sacrifice is the attach-phase kind `sacrifice-self`, bound to op `sacrifice-attached-pawn`. It runs the ordinary phase sacrifice, so elimination cleanup discards the pawn's attachments (Berserker included) and returns their counters. Sacrifice versus an elimination-prevention attachment stays refused, as for Toxin (PREVENTION-SACRIFICE).

Tests in both mirrors check the printed record and defense row, the free three-skull Delete and its once-per-turn rejection, and the beginning-of-turn sacrifice with shared golden evidence.

## SR-CARD-027 — Ghost in the Machine free Icebreaker and Module slot

- **Source:** `sp-en-action-cards` — page 6, cell 5; cross-check `sp-es-action-cards`, page 6, cell 5. Both rulebooks pp.18–21 (Icebreaker and defense), 29 (ICE and Icebreaker symbols), 32–33 (attachment, slots and cost) and 36–38 (Armor, classes and symbols).
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Ghost in the Machine is a one-copy Drone Armor card attached to a controlled pawn for three bonus counters. Its defense row is 1–3 shielded and 4–6 unshielded. A Module tab supplies one extra Module slot. A battery-marked Icebreaker badge lets the pawn Icebreak once per turn as a free action, without an action card. Its action strip gives three movement steps or Reboot activation.

The record carries the printed class `drone` (the pawn counts as a Drone while it is attached), `grantsSlot: ["module"]`, and `abilityUses` with a once-per-turn `icebreaker`. The free activation sits beside the pawn's own card-activated Icebreaker: options list every Icebreaker card in hand and the free `icebreak-block` / `icebreak-pawn` actions. A free activation spends the attachment's use marker. A card play does not spend it, and after the free use the pawn can still Icebreak with a card. An attachment that removes Icebreaker (Coffin) and a printed once-per-turn Icebreaker both override the free source.

Tests in both mirrors check the printed record, the Drone class and Module slot, and the free activation offered beside the card play. They also check that the free activation is refused once spent while the card play is still offered.

## SR-CARD-028 — Black Cube skips the beginning phase

- **Source:** `sp-en-action-cards` — page 5, cell 4; cross-check `sp-es-action-cards`, page 5, cell 4. Both rulebooks pp.8–10 (turn phases and the beginning-of-turn phase), 18 (start-of-turn markers), 32–33 (attachment) and 36–38 (Add-ons and symbols).
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Black Cube is a one-copy Add-on attached to a controlled pawn for one bonus counter. "As long as you control this card, skip the beginning of your turn phase". Its action strip gives three movement steps or Delete activation.

The typed `attach.skipsBeginningPhase` makes the controller's beginning phase advance straight to the action phase. No begin-turn effects resolve, so Hazards, Cardboard Box's discard and Berserker's sacrifice wait, and no threat reset happens.

**Interpretation (T-RULES-065):** p.8 places start-of-turn marker removal inside the beginning phase, and the card skips the phase without exception. The engine therefore also keeps start-of-turn markers in place: once-per-turn abilities used on an earlier turn stay spent while the cube is controlled. The alternative reading, which skips only the phase's effects and still removes markers, has no printed support. [ADR-0030](../../adr/0030-speedrunners-card-gate-readings.md) accepts the literal reading, and the record is no longer provisional.

Tests in both mirrors check the printed record, the skipped begin-turn effect, the kept markers, and the normal beginning once the cube is gone.

## SR-CARD-029 — Navi Icebreaks adjacent blocks

- **Source:** `sp-en-action-cards` — page 4, cell 4; cross-check `sp-es-action-cards`, page 4, cell 4. Both rulebooks pp.18–20 (Icebreaker and control), 29 (Icebreaker modifier symbols), 32–33 (attachment, Gadgets and cost) and 36–38 (hand size and symbols).
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Navi is a one-copy Cyberdeck Gadget attached to a controlled pawn for two bonus counters. Its plus die adds one Icebreaker roll die and its hand icon lowers its controller's hand size by two. "This pawn may attempt to Icebreak adjacent blocks." Its action strip gives two movement steps or Icebreaker activation.

The typed `attach.icebreakAdjacent` widens block targeting: the pawn may attempt Icebreaker, free or card-activated as its own activation allows, against its own block or any placed block sharing an edge with it. Pawn targets stay co-located. Direction arrows, walls and threats do not limit this reach, because the card names adjacency, not movement. Against an adjacent block the pawn stands on none of its spaces, so no space ICE modifier applies. The block's own and attached ICE, Black ICE and its under-control effect apply as usual, and a failed Black ICE attempt eliminates the attacker.

Tests in both mirrors check the printed record, the adjacent option and its card play, a successful adjacent attempt, and the rejections for a pawn without Navi and for a block two steps away.

## SR-CARD-030 — Kamikaze sacrifice attack

- **Source:** `sp-en-action-cards` — page 5, cell 7; cross-check `sp-es-action-cards`, page 5, cell 7. Both rulebooks pp.10 (action phase), 21–23 (attacks, area attacks, sacrifice and elimination), 32–33 (attachment) and 36–38 (Add-ons, classes and symbols).
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Kamikaze is a one-copy Explosive Add-on attached to a controlled pawn for one bonus counter. "Sacrifice this pawn: Attack each pawn in this block with" two skulls. Its action strip gives three movement steps or Delete activation.

The typed `attach.sacrificeAttack` (`skulls` 2) is offered as the `activate-attachment` action. The pawn is sacrificed first as the cost, and elimination cleanup discards Kamikaze and the pawn's other attachments. Then one seeded two-skull roll applies to every pawn left in that block as a p.23 area attack, eliminating each pawn it defeats in board order. The sacrificed pawn is not offered prevention; a defeated pawn carrying Dummy gets its decision ([ADR-0034](../../adr/0034-elimination-prevention-readings.md)).

**Interpretation (T-RULES-067):** the card prints no battery and no timing word. The colon form reads as an activated cost and effect, so the engine offers it during its controller's action phase as a free action, needing no action card and no once-per-turn marker; the sacrifice cost limits it to one use. [ADR-0030](../../adr/0030-speedrunners-card-gate-readings.md) accepts this timing, and the record is no longer provisional.

Tests in both mirrors check the printed record, the offered activation, the pinned seeded sacrifice and attack, and the refusals for a pawn without the card and for another player's pawn.

## SR-CARD-031 — Deja Vu block re-activation

- **Source:** `sp-en-action-cards` — page 5, cell 3; cross-check `sp-es-action-cards`, page 5 (Deja Vu). Both rulebooks pp.8–10 (beginning of turn), 14–15 (block effects) and 32–33, 36–38 (attachment and Add-ons).
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Deja Vu is a one-copy Add-on with no printed class, attached to a controlled pawn for one bonus counter. "Discard this card at the beginning of your turn: Activate this block's" in-Cybernet effect. Spanish names the block "where this pawn is located". Its action strip gives three movement steps or Delete activation.

The begin-turn phase effect `activate-block-effect` discards Deja Vu, then activates the in-Cybernet effect of the block its pawn occupies, as if the block had just been placed. A block with no in-Cybernet effect does nothing more. Like the Hazard cards, the effect is mandatory. An effect that needs decisions (Chiba City discards, the EMP sacrifices) pauses the beginning phase; answering the last decision resumes it. Simultaneous phase effects follow ADR-0029. On a block whose single physical counter was already placed (Arms Industry), the re-activation adds nothing more: Deja Vu is still discarded and the phase continues ([ADR-0045](../../adr/0045-deja-vu-spent-block-counter.md)). For the same reason a block that places its printed pawn adds nothing when that one pawn is not in the reserve or its space is taken.

Tests in both mirrors check the printed record, an immediate effect (every player gains a bonus counter), an effect whose discards pause and then resume the phase, a spent versus an unplaced block counter, and a block whose pawn is already in play.

## SR-PAWN-005 — Gynoid beginning-of-turn theft

- **Source:** `sp-en-control-cards` — p.2 cell3; `sp-es-control-cards` p.2 cell2; bilingual rulebooks pp.8, 10, 20–25, 38.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Gynoid is Lovedoll, has card-activated movement, no printed core abilities, Add-on/Armor slots, shielded defense1 and unshielded2–6, and exact ICE2/3/4/5. At the beginning of her controller's turn, that player may target another pawn and steal one random physical card from its controller's hand. The card enters the thief's hand; this is not a draw from the action deck or a discard.

The typed native pawn effect offers decline or another live controlled pawn whose controller has a nonempty hand. It excludes Gynoid herself and neutral pieces. The bilingual text says another pawn rather than enemy or same-block pawn; no range qualifier is printed, so the data uses Cybernet scope and allows another friendly pawn. The same-block requirements on pp.16/17/27/28 apply to the named Search/attack/Icebreaker rules, not this unqualified special text. A friendly target transfers a randomly selected card within the same physical hand, preserving multiplicity. Empty hands offer no executable theft; decline is always available.

Only an accepted target advances seeded RNG, once, over physical hand positions; duplicates retain their physical weight. Target/skip previews do not advance RNG or reveal identities. The trusted event identifies the transferred card; the thief and losing controller can see it, while other player histories mask it. An existing source-defined face-up hand (Trojan) records public card visibility on the transfer event itself, so later attachment removal or reveal cannot rewrite that history. Current hand projections continue to follow present attachments. The phase waits for the decision, then performs beginning-marker cleanup. No action-phase or out-of-turn theft is granted. ADR-0029 orders the theft with other due beginning effects by the active player's choice, so Gynoid is no longer provisional and official construction accepts her.

## SR-PAWN-006 — Drone MK-2 native movement, Delete and Module slot

- **Source:** `sp-en-control-cards` — p.2 cell4; cross-check `sp-es-control-cards` p.2 cell4; `sp-en-pawns` p.2 folded unit2. Bilingual rulebooks pp.18, 20–26, 30, 33, 35, 38.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Drone class, one Module slot, shielded defense1/2/3 and vulnerable4/5/6, exact pawn ICE2/6, native once-per-turn five-step movement and one-skull card-activated Delete. No Search, Icebreaker, Reboot or out-of-turn exception is printed. Opposed standee panels and alternate language/paper formats represent the same one pawn and one control card.

The free movement permits up to five steps, including zero; unused steps are lost. Occupied spaces may be traversed but finite occupied destinations cannot be stopped on. Mark the physical native ability after use. P.25 separately permits action-card movement in addition to native movement; paying a movement card does not spend/refresh that native free source. Normal arrows, destinations and modifiers remain enforced.

Delete requires a matching played card and contributes one die before target assignment. The paid card/accepted public roll survive invalid assignments; no reroll occurs during assignment. The Module slot uses normal eligibility and costs. A single attached Servocanon free activator coexists with native paid Delete and adds its skull; its broader multiple-free and discarded-card reuse issues remain under T-RULES-014/021, not promoted by this pawn.

The native movement marker follows the physical control card during takeover or common-area release; relocation, reacquisition and old-controller turns do not refresh it. P.18 removes markers from cards currently controlled at that controller's beginning. No-Reboot elimination returns the pawn to reserve and its card to common, discards/refunds modules, and preserves that native card marker until a controlled beginning clears it. Immediate final-marker victory on Engineering War precedes placement, leaving the pawn/card in reserve/common. Mirrored source-sequence tests cover costs, rejection/RNG, cleanup, current ownership and marker timing.

## SR-PAWN-007 — Drone Probe free Search and movement

- **Source:** `sp-en-control-cards` — p.2 cell7; cross-check `sp-es-control-cards` p.2 cell7; `sp-en-pawns` p.2 folded unit3. Bilingual rulebooks pp.15, 18, 20–27, 30, 33, 35, 38.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** One Drone pawn/card, Module-only slot, shielded defense1/2 and vulnerable3/4/5/6, exact rhombus ICE1/3/6, native once-per-turn five-step movement and native once-per-turn free Search. No native Delete/Icebreaker/Reboot, stealth or out-of-turn exception is printed; the skull motif in the pawn artwork is not a Delete attribute.

Free Search uses no hand card and commits its own native Search marker when it reveals a tile. Placement is a later authorized decision; invalid placements preserve that reveal/use. Public eligibility/options cannot expose hidden tile identity/topology. The pawn need not occupy a boundary space to Search; its block must have an open unoccupied connecting side. No hand is required, and there is no extra paid-Search fallback without a printed card activation. Empty pile or sealed reference rejects before spending a use.

The native movement marker is independent of Search. Up to five free steps, including zero, and additional paid card movement follow p.24/25 without refreshing Search. Physical native markers follow their card through takeover/common release and clear at its current controller's beginning, not on relocation/reacquisition or the old controller's turn. Modules use ordinary eligibility/cost/cleanup; a single Servocanon may grant free Delete but does not invent paid Delete activation. Its wider T-RULES-014/021 gaps remain separate. Thirteen equivalent tests in each mirror and shared byte snapshots/events/options verify these native records, physical costs/cleanup, rejection/RNG and timing. Sandbox/editor replay, undo, recovery and save/load integrate the existing engine options under T-RULES-043/044. Full corpus and modes remain unaccepted.

## SR-PAWN-008 — Drone Turret and permitted turns

- **Source:** `sp-en-control-cards` — p.2 cell8; cross-check `sp-es-control-cards` p.2 cell8; bilingual rulebooks pp.18, 20, 24, 26, 28, 30, 33, 35, 38; EN pawn p2 separate folded unit8.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** One Drone pawn/control card, one Module slot, shielded defense1–4 and vulnerable5/6, exact pawn ICE1/4, one-skull card-activated Delete and crossed-out movement. It may activate abilities during any player's turn. This changes ability timing, not controller, costs, range, activation sources or other pawns' permissions. Crossed-out movement prohibits every movement activation, including cards and granted movement; an explicit effect relocation is distinct.

**Timing interpretation:** The special permission applies during a turn's phases, overriding the ordinary action-phase/controller-turn limit for this pawn's abilities. The controller explicitly submits the action and pays from their hand. Public Delete rolls belong to that controller through assignment, without switching the active player or phase. The permission does not say to interrupt an ability already resolving. Pending movement paths, Search placements, combat dice assignments, replacement decisions and phase effects therefore remain indivisible until resolved; p.24 expressly forbids actions between movement steps. Multiple table declarations are accepted one complete declaration at a time, with no invented simultaneous-priority rule. Ordinary costs, targets, cleanup, marker reset and victory remain unchanged. Shadowraiders joint threat responses need their own source composition; this Speedrunners permission does not transfer an active threat window.

Thirteen equivalent tests in each mirror and golden/drone-turret.json assert source sequence, snapshots, ordered events, public/private options, physical accounting, rejection/RNG and cleanup. Sandbox handoff/public assignment/replay/recovery/undo/reset and editor source-target save/load cover T-RULES-045/046; full corpus/setup and modes remain open.

## SR-PAWN-009 — Cleaner B pawn and control card

- **Source:** `sp-en-control-cards` — p.1 cell6; cross-check `sp-es-control-cards` p.1 cell6; `sp-en-pawns` p.1 folded unit3. Bilingual rulebooks pp.18, 20, 24, 26, 30, 33, 35, 38.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** One physical Cleaner B pawn and one matching control card. No class is printed. No ICE rhombi are printed. Slots are Add-on, Weapon and Armor. Delete is card-activated and one skull. Movement is card-activated steps with no printed step count, so a movement card supplies the distance. Defense is shielded on 1–4 and unshielded on 5–6. A defense space that names faces 1 and 2 overrides those faces to unshielded while the pawn stands there. No native Search, Icebreaker, Reboot, free movement or any-player-turn permission is printed. The folded standee is the same one piece; its artwork does not add abilities.

Eight equivalent tests in each mirror and golden/cleaner-b.json cover the printed pawn facts, card movement, one-skull Delete payment, absent native abilities, Weapon attachment versus a rejected module, takeover refund and same-controller retention. Sandbox and editor paths use the existing engine options under SR-BOARD-022 and T-RULES-048. Full corpus and modes remain unaccepted.

## SR-PAWN-010 — Cleaner A pawn and control card

- **Source:** `sp-en-control-cards` — p.1 cell3; cross-check `sp-es-control-cards` p.1 cell3; `sp-en-pawns` p.1 folded unit4. Bilingual rulebooks pp.18, 20, 24, 26, 30, 33, 35, 38.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** One physical Cleaner A pawn and one matching control card. No class is printed. No ICE rhombi are printed. Slots are Add-on, Weapon and Armor. Delete is card-activated and two skulls. Movement is card-activated steps with no printed step count, so a movement card supplies the distance. Defense is shielded on 1–3 and unshielded on 4–6. The English and Spanish cards agree. A defense space that names face 1 or face 2 overrides that face to unshielded while the pawn stands there. No native Search, Icebreaker, Reboot, free movement or any-player-turn permission is printed. The folded standee is the same one piece; its artwork does not add abilities.

Eight equivalent tests in each mirror and golden/cleaner-a.json cover the printed pawn facts, card movement, two-skull Delete payment, absent native abilities, Weapon attachment versus a rejected module, takeover refund and same-controller retention. Sandbox and editor paths use the existing engine options under SR-BOARD-023 and T-RULES-049. Full corpus and modes remain unaccepted.

## SR-PAWN-011 — Drone Hulk pawn and control card

- **Source:** `sp-en-control-cards` — p.2 cell5; cross-check `sp-es-control-cards` p.2 center card (Drone Hulk); `sp-en-pawns` p.2 folded unit1. Bilingual rulebooks pp.18, 20–26, 30, 33, 35, 38.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** One physical Drone Hulk pawn and one matching control card. Class is Drone. The slot is one Module. ICE is the exact face 5. Delete is card-activated and four skulls. Native movement is one hex, once per turn: the pawn moves onto one adjacent block and lands on that block’s first open space, ignoring the internal spaces of the block it leaves. A movement card is still offered after that native use and does not refresh the native marker. Defense is shielded on 1–5 and unshielded on 6. The English card, the Spanish center card and the folded standee agree. No native Search, Icebreaker, Reboot or any-player-turn permission is printed.

Eight equivalent tests in each mirror and golden/armament-research.json cover the printed pawn facts, the once-per-turn hex separate from paid card steps, four-skull Delete payment, a rejected module-incompatible weapon, Module refund on takeover and retention for the same controller. Sandbox and editor paths use the existing engine options under SR-BOARD-024 and T-RULES-050. Full corpus and modes remain unaccepted.

## SR-PAWN-012 — Cleaner C pawn and control card

- **Source:** `sp-en-control-cards` — p.1 cell9; cross-check `sp-es-control-cards` p.1 cell9; `sp-en-pawns` p.1 folded unit2. Bilingual rulebooks pp.18, 20, 24, 26, 30, 33, 35, 38.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** One physical Cleaner C pawn and one matching control card. No class is printed. No ICE rhombi are printed. Slots are Add-on, Weapon and Armor. Delete is card-activated and two skulls. Movement is card-activated steps with no printed step count, so a movement card supplies the distance. Defense is shielded on 1–2 and unshielded on 3–6. The English and Spanish cards agree. The defense space that names face 2 overrides that face to unshielded while the pawn stands there. No native Search, Icebreaker, Reboot, free movement or any-player-turn permission is printed.

Eight equivalent tests in each mirror and golden/cleaner-c.json cover the printed pawn facts, card movement, two-skull Delete payment, absent native abilities, Weapon attachment versus a rejected module, takeover refund and same-controller retention. The Test Lab path uses the existing engine options under SR-BOARD-025 and T-RULES-051. Full corpus and modes remain unaccepted.

## SR-PAWN-013 — Cleaner D pawn and control card

- **Source:** `sp-en-control-cards` — p.1 cell8; cross-check `sp-es-control-cards` p.1 cell8; `sp-en-pawns` p.1 folded unit1. Bilingual rulebooks pp.18, 20, 24, 26, 30, 33, 35, 38.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** One physical Cleaner D pawn and one matching control card. No class is printed. No ICE rhombi are printed. Slots are Add-on, Weapon and Armor. Delete is card-activated and one skull. Movement is card-activated steps with no printed step count, so a movement card supplies the distance. Defense is shielded on 1–3 and unshielded on 4–6. The English and Spanish cards agree. The defense space that names face 1 overrides that face to unshielded while the pawn stands there. Standing on the skull space adds one skull to that Delete roll. No native Search, Icebreaker, Reboot, free movement or any-player-turn permission is printed.

Eight equivalent tests in each mirror and golden/cleaner-d.json cover the printed pawn facts, card movement, one-skull Delete payment, the skull-space extra die, absent native abilities, Weapon attachment versus a rejected module, takeover refund and same-controller retention. The Test Lab path uses the existing engine options under SR-BOARD-026 and T-RULES-052. Full corpus and modes remain unaccepted.

## SR-CARD-032 — ChatsuBo places Automata

- **Source:** `sp-en-action-cards` — page 3, card 9; cross-check `sp-es-action-cards`, page 3 (Chatsubo). Rulebooks pp.15, 30 and 32.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** ChatsuBo is a one-copy Block card with no printed cost. Attached to the block its controlled pawn occupies, it places Automata in that block under the attaching player's control; the Spanish card adds that the player takes Automata's control card. Its separate action strip gives two movement steps or Delete activation.

The attachment follows [ADR-0035](../../adr/0035-block-attachment-geometry.md): a chosen free side with a connecting space, a covered cell and one added space, where Automata is placed. Mirrored tests check the printed record and the placement, control and control card.

## SR-PAWN-014 — Automata pawn and control card

- **Source:** `sp-en-control-cards` — page 2, card 6; cross-check `sp-es-control-cards`, page 2; `sp-en-pawns` page 2, folded unit 4. Bilingual rulebooks pp.18, 20–26, 33, 35, 38.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Automata is a Cyborg with Add-on, Weapon and Armor slots and exact ICE faces 1 and 6. Its defense row is shielded on 1–4 and vulnerable on 5–6. It has a card-activated one-skull Delete and once-per-turn free 1d6 movement. It starts in the reserve and enters play through ChatsuBo.

The printed defense row shows four black and two white faces; an earlier visual note that read three black faces was corrected against the card image. Mirrored tests check the record.

## SR-PAWN-015 — Cracker pawn and control card

- **Source:** `sp-en-control-cards` — page 2, card 1; cross-check `sp-es-control-cards`, page 2. Bilingual rulebooks pp.18, 20–26, 33, 35, 38.
- **Applies to:** Speedrunners.
- **Maturity:** implemented.
- **Rule:** Cracker prints no class. It has Add-on, Gadget and Armor slots, no ICE faces, defense shielded on 1–2 and vulnerable on 3–6, card-activated movement and card-activated Icebreaker with a printed face-6 modifier. It gains one extra Icebreaker die against blocks controlled by other players. It starts in the reserve and enters play through Gentleman Loser.

`icebreakerModifier.opponentBlockRollDice` adds its dice only when the target block has another controller. The earlier provisional record (Cracker/Cyborg classes, a two-face defense and once-per-turn movement) was corrected against the card image. Mirrored tests check the record and the one-die versus two-die rolls.

