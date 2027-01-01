package engine

// Effect op lose-bonus (ADR-0027): every player loses `amount` free counters; a collected threat token returns to its pile (Reset).
// Catalog: spec/engine/ops.json (lose-bonus). Mirror: impl/ts/src/engine/op-lose-bonus.ts.
func init() {
	registerOp(OpDef{
		ID: "lose-bonus", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"amount", "scope", "text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "lose-bonus", Triggers: []string{"inCybernet"}}},
		Eligible: boardEffectEligible,
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			for _, p := range fromActivePlayer(ctx.State) {
				if lost := loseCounters(ctx.State, p.ID, e.Block.Amount); lost > 0 {
					*ctx.Events = append(*ctx.Events, EngineEvent{Type: "bonus-withdrawn", PlayerID: p.ID, Amount: lost, Element: "block", ElementID: ctx.SourceID})
				}
			}
			return &EffectResolution{Kind: "lose-bonus"}, nil
		},
	})
}
