package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect op attack-cybernet (ADR-0027): discard the attachment carrying this phase effect, then roll `amount`
// skulls once and apply that one roll to every pawn in the Cybernet (Tsar Bomba, beginning of the turn,
// SR-CARD-023; area attacks, rulebook p.23). Attach-phase kind attack-cybernet.
// A defeated pawn that could prevent its elimination is refused: the simultaneous prevention order is unresolved.
// Catalog: spec/engine/ops.json (attack-cybernet). Mirror: impl/ts/src/engine/op-attack-cybernet.ts.
func init() {
	registerOp(OpDef{
		ID: "attack-cybernet", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"amount"},
		Bindings: []OpBinding{{Surface: OpSurfaceAttachPhase, Kind: "attack-cybernet", Triggers: []string{"begin-turn"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			discardPhaseSource(ctx.State, ctx.Data, *e.Phase, ctx.Events)
			return nil, phaseAreaAttack(ctx, e.Phase.CardID, e.Phase.Amount, nil)
		},
	})
}

// phaseAreaAttack makes one area attack from an attach-phase effect (rulebook p.23): one seeded roll of skulls,
// a roll event for the actor and card, then every known pawn the roll defeats is eliminated in board order. The
// area is the whole Cybernet when coord is nil, else the pawns on that block. A defeated pawn that could prevent
// its elimination is refused: the simultaneous prevention order is unresolved (PREVENTION-SIMULTANEOUS).
func phaseAreaAttack(ctx *OpContext, cardID string, skulls int, coord *domain.Coord) error {
	s, gd := ctx.State, ctx.Data
	roll := AttackRoll(s.RNG, skulls)
	*ctx.Events = append(*ctx.Events, EngineEvent{Type: EventRoll, PlayerID: ctx.Actor, CardID: cardID, Roll: append([]int{}, roll...)})
	defeated := []string{}
	for _, pawn := range s.Cybernet.Pawns {
		if _, known := gd.PawnByID(pawn.PawnID); !known || coord != nil && pawn.Coord != *coord {
			continue
		}
		defense, err := DefenseProfile(s, gd, pawn)
		if err != nil {
			return err
		}
		if Defeats(roll, defense) {
			if len(PreventionCards(s, gd, pawn.PawnID)) > 0 {
				return fmt.Errorf("an area attack from a beginning-of-turn effect against a pawn that may prevent its elimination is unresolved; this combination remains provisional")
			}
			defeated = append(defeated, pawn.PawnID)
		}
	}
	for _, pawnID := range defeated {
		if _, err := attemptEliminatePawn(s, gd, pawnID, "attack", ctx.Events); err != nil {
			return err
		}
	}
	return nil
}
