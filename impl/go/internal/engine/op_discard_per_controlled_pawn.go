package engine

// Effect op discard-per-controlled-pawn (ADR-0027): every player discards one card per controlled pawn.
// Catalog: spec/engine/ops.json (discard-per-controlled-pawn). Mirror: impl/ts/src/engine/op-discard-per-controlled-pawn.ts.
func init() {
	registerOp(OpDef{
		ID: "discard-per-controlled-pawn", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsBatch,
		Params:   []string{"text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "discard-per-controlled-pawn", Triggers: []string{"inCybernet", "underControl"}}},
		// T-DATA-006: search clause moved verbatim from the SupportsSearchBlockEffect whitelist
		// (Go absent==zero semantics kept; T-DATA-016).
		Eligible: func(q OpEligibility) bool { return q.Effect.Target == "" && q.Effect.Amount == 0 },
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			if err := BeginBlockDiscards(ctx.State, ctx.Data, *ctx.Coord); err != nil {
				return nil, err
			}
			return &EffectResolution{Kind: "pending-discard"}, nil
		},
	})
}
