# ADR-0031: Free activation badges are cumulative

- Status: accepted
- Date: 2026-12-24
- Related: [SR-ABILITY-004](../rules/speedrunners/pawns-abilities-and-cards.md#sr-ability-004-conflicting-once-per-turn-activation-stacking), [SR-CARD-013](../rules/speedrunners/pawns-abilities-and-cards.md#sr-card-013-servocanon), [backlog](../../tasks/BACKLOG.md)

## Context

English p.26 says once-per-turn activation symbols are cumulative. Spanish p.26 says they are not. The engines refused any pawn with two or more free Delete badges (T-RULES-014), so Servocanon on a pawn with a native free Delete could not be played. The English rulebook is the primary source for this repository.

## Decision

Follow the English text. Each once-per-turn badge for an ability gives one free activation per turn. A pawn's free sources are its native control card first, then each attached card with a badge, in attachment order. A free activation spends the first source not yet spent this turn; the free option stays offered while any source is unspent. Each source keeps its own physical marker, cleared by the usual beginning-phase removal. Skulls still combine into one attack profile per activation. The same rule applies to free Icebreaker badges.

## Consequences

Servocanon drops `provisional`. Single-badge pawns behave exactly as before, because the first unspent source is their only one. A later Spanish-only mode could restore one-activation behaviour by a mode flag and a new ADR.

## Alternatives considered

Following Spanish (one free activation however many badges) would make a printed Servocanon badge worthless on a pawn with a native free Delete. Keeping the refusal blocks a common combination.
