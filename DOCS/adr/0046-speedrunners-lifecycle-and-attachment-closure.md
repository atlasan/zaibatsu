# ADR-0046: Closing the Speedrunners lifecycle and attachment gates

- Status: accepted
- Date: 2026-12-25
- Related: [ADR-0034](0034-elimination-prevention-readings.md), [ADR-0044](0044-official-speedrunners-mode.md), [SR-CARD-002](../rules/speedrunners/pawns-abilities-and-cards.md#sr-card-002-attachments-and-costs), [SR-CARD-007](../rules/speedrunners/pawns-abilities-and-cards.md#sr-card-007-dummy-elimination-prevention), [backlog](../../tasks/BACKLOG.md) (T-RULES-009, T-RULES-012, T-SOURCE-REVIEW-002)

## Context

T-RULES-009 (source lifecycle and elimination prevention) and T-RULES-012 (attachment class and slot lifecycle) were opened as umbrella tasks before the printed corpus was transcribed. Their specific parts have since been delivered card by card:
- pools and unused starters;
- Dummy (ADR-0034);
- own-class grants and target restrictions;
- provider-dependent slots;
- Virus, Lima Flag, Spammer and every other printed attachment.

The tasks still listed vague remainders: "exceptions", voluntary discards, generic non-move budgets and broader reactions. They also kept eleven overview rules partial. The coverage checklist further listed language-neutral print sheets (backs, bases, alternate colours) as planned forever, because a runtime claim needs English and Spanish sources and tests.

With every printed component implemented and the official mode accepted (ADR-0044), each remainder was checked against the rulebook and the printed corpus.

## Decision

1. **No voluntary attachment discard exists.** Rulebook p.35: "Attached cards cannot be discarded or moved from one pawn to another". An attachment leaves play only when:
   - the pawn loses the required slot;
   - the pawn changes controller;
   - the pawn is eliminated;
   - a printed card says so.

   All four are implemented, so the engine correctly offers no discard by choice.
2. **An unpayable attachment cost cannot arise in printed content.** Rulebook p.35 discards an attachment whose cost can no longer be paid. Costs are paid once, by counters placed on the card, and no printed Speedrunners effect removes those counters or raises a cost. A future effect that does must implement the discard with its op.
3. **Simultaneous elimination prevention is unreachable in official play.** Dummy is the only prevention card and has one copy, so an area attack can never have two protected casualties. The guard that refuses that combination (ADR-0034) stays fail-closed for homebrew content.
4. **Budgets and reactions are per card.** Every printed non-move budget is executed by the card or pawn that prints it: Delete skulls and dice, Icebreaker dice, Search and Reboot costs. The only off-turn actors are Dummy's response and Drone Turret's any-player-turn abilities, both implemented. No generic framework is required.
5. **Overview rules are implemented through their specific rules.** SR-BOARD-001/002/003, SR-MOVE-001/002, SR-PAWN-001, SR-ABILITY-002, SR-CARD-001/002/003 and SR-TURN-002 are promoted. Their coverage claims cite the mirrored tests of the rules that execute them.
6. **Print material is informational.** Card and tile backs, pawn and marker bases, alternate-colour and acetate sheets and the bonus-counter sheet carry no rule. A coverage claim may mark such an asset `runtime: "informational"`: it cites its source, with no records, tests or gaps. The coverage tool refuses that runtime for rules, modes or any claim with tests. The bilingual marker and pawn sheets are promoted as implemented against the setup and pawn tests.
7. **Pilots are not verification work.** Once a pack's official mode is accepted, the work queue gives no verify-record item to a provisional record that cites no printed asset, nor to a provisional selectable mode. They are pilot content and experimental profiles (ADR-0044, ADR-0005), with no source to verify against.

T-RULES-009 and T-RULES-012 are closed. T-SOURCE-REVIEW-002 is complete for Speedrunners; its Shadowraiders part stays open.

## Consequences

- Every Speedrunners rule, component and mode row in the coverage checklist is implemented or informational, with nothing planned or partial.
- The fail-closed guards remain, so homebrew content that reaches an unsettled combination still refuses instead of guessing.
- Shadowraiders keeps its own open rows and tasks.

## Alternatives considered

- **Add a voluntary-discard action.** Rejected: p.35 forbids it.
- **Leave print sheets planned.** Rejected: they would stay open forever and hide real gaps in the work queue.
- **Count print sheets as implemented.** Rejected: nothing executes them, and "implemented" must keep meaning tested runtime behaviour.
