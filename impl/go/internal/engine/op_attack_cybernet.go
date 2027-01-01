package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect op attack-cybernet (ADR-0027): discard the attachment carrying this phase effect, then roll `amount`
// skulls once and apply that one roll to every pawn in the Cybernet (Tsar Bomba, beginning of the turn,
// SR-CARD-023; area attacks, rulebook p.23). On a block it attacks every player-controlled pawn (Triad).
// One defeated pawn that may prevent its elimination gets its decision (ADR-0034).
// Catalog: spec/engine/ops.json (attack-cybernet). Mirror: impl/ts/src/engine/op-attack-cybernet.ts.
func init() {
	registerOp(OpDef{
		ID: "attack-cybernet", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"amount", "scope", "text"},
		Bindings: []OpBinding{{Surface: OpSurfaceAttachPhase, Kind: "attack-cybernet", Triggers: []string{"begin-turn"}}, {Surface: OpSurfaceBlock, Kind: "attack-cybernet", Triggers: []string{"inCybernet"}}},
		Eligible: boardEffectEligible,
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			if e.Block != nil {
				return &EffectResolution{Kind: "attack-cybernet"}, phaseAreaAttack(ctx, "", e.Block.Amount, nil, true, nil)
			}
			discardPhaseSource(ctx.State, ctx.Data, *e.Phase, ctx.Events)
			var classes []string
			if card := cardByID(ctx.Data, e.Phase.CardID); card != nil {
				classes = card.Class
			}
			return nil, withAttackCredit(ctx.State, ctx.Data, ctx.Actor, nil, func() error {
				return phaseAreaAttack(ctx, e.Phase.CardID, e.Phase.Amount, nil, false, classes)
			})
		},
	})
}

// phaseAreaAttack makes one area attack from an attach-phase effect (rulebook p.23): one seeded roll of skulls,
// a roll event for the actor and card, then every known pawn the roll defeats is eliminated in board order. The
// area is the whole Cybernet when coord is nil, else the pawns on that block; controlledOnly spares pawns
// without a controller, and a pawn that ignores one of the source's classes is unaffected. One defeated pawn that may prevent its
// elimination gets its decision; two or more stay refused (PREVENTION-SIMULTANEOUS, ADR-0034).
func phaseAreaAttack(ctx *OpContext, cardID string, skulls int, coord *domain.Coord, controlledOnly bool, classes []string) error {
	s, gd := ctx.State, ctx.Data
	roll := AttackRoll(s.RNG, skulls)
	event := EngineEvent{Type: EventRoll, PlayerID: ctx.Actor, CardID: cardID, Roll: append([]int{}, roll...)}
	if cardID == "" {
		event.Element, event.ElementID = "pawn", ctx.SourceID
		if ctx.Surface == OpSurfaceBlock {
			event.Element = "block"
		}
	}
	*ctx.Events = append(*ctx.Events, event)
	defeated, protected := []string{}, 0
	for _, pawn := range s.Cybernet.Pawns {
		if _, known := gd.PawnByID(pawn.PawnID); !known || controlledOnly && s.PlayerByID(pawn.OwnerID) == nil || coord != nil && pawn.Coord != *coord {
			continue
		}
		defense, err := DefenseProfile(s, gd, pawn)
		if err != nil {
			return err
		}
		if !ignoresAttack(gd, pawn, classes) && Defeats(roll, defense) {
			if len(PreventionCards(s, gd, pawn.PawnID)) > 0 {
				protected++
			}
			defeated = append(defeated, pawn.PawnID)
		}
	}
	// One protected casualty gets its prevention decision, which pauses the phase (ADR-0034). Two cannot arise
	// from official content (one Dummy); synthetic data that tries stays refused (PREVENTION-SIMULTANEOUS).
	if protected > 1 {
		return fmt.Errorf("simultaneous elimination-prevention ordering is unresolved; this combination remains provisional")
	}
	if !controlledOnly {
		areaHitsChaos(s, gd, roll, coord, ctx.Events)
	}
	for _, pawnID := range defeated {
		if _, err := attemptEliminatePawn(s, gd, pawnID, "attack", ctx.Events); err != nil {
			return err
		}
	}
	return nil
}
