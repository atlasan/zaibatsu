package engine

import "github.com/zaibatsu/zaibatsu-go/internal/domain"

// Effect op seed-event-spaces (ADR-0027): a threat token goes on every empty event space in the Cybernet (Edgezone).
// Catalog: spec/engine/ops.json (seed-event-spaces). Mirror: impl/ts/src/engine/op-seed-event-spaces.ts.
func init() {
	registerOp(OpDef{
		ID: "seed-event-spaces", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "seed-event-spaces", Triggers: []string{"inCybernet"}}},
		Eligible: boardEffectEligible,
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			coords := []domain.Coord{}
			for _, b := range ctx.State.Cybernet.Blocks {
				coords = append(coords, b.Coord)
			}
			placed, err := seedEventSpaces(ctx.State, ctx.Data, coords)
			if err != nil {
				return nil, err
			}
			if placed > 0 {
				*ctx.Events = append(*ctx.Events, EngineEvent{Type: "threats-placed", Amount: placed, Element: "block", ElementID: ctx.SourceID})
			}
			return &EffectResolution{Kind: "seed-event-spaces"}, nil
		},
	})
}
