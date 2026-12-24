package engine

import "fmt"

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
			s, gd := ctx.State, ctx.Data
			discardPhaseSource(s, gd, *e.Phase, ctx.Events)
			roll := AttackRoll(s.RNG, e.Phase.Amount)
			*ctx.Events = append(*ctx.Events, EngineEvent{Type: EventRoll, PlayerID: ctx.Actor, CardID: e.Phase.CardID, Roll: append([]int{}, roll...)})
			defeated := []string{}
			for _, pawn := range s.Cybernet.Pawns {
				if _, known := gd.PawnByID(pawn.PawnID); !known {
					continue
				}
				defense, err := DefenseProfile(s, gd, pawn)
				if err != nil {
					return nil, err
				}
				if Defeats(roll, defense) {
					if len(PreventionCards(s, gd, pawn.PawnID)) > 0 {
						return nil, fmt.Errorf("a Cybernet-wide attack against a pawn that may prevent its elimination is unresolved; this combination remains provisional")
					}
					defeated = append(defeated, pawn.PawnID)
				}
			}
			for _, pawnID := range defeated {
				if _, err := attemptEliminatePawn(s, gd, pawnID, "attack", ctx.Events); err != nil {
					return nil, err
				}
			}
			return nil, nil
		},
	})
}
