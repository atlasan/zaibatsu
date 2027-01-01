package engine

// Effect op discard-all-attachments (ADR-0027): every pawn in the Cybernet, in board order, discards all of its
// attached cards, the phase source included; paid counters return to each pawn's controller (Zero-Day Attack,
// beginning of the turn, SR-CARD-022; Formatting, on placement). Attach-phase and block kind discard-all-attachments.
// Catalog: spec/engine/ops.json (discard-all-attachments). Mirror: impl/ts/src/engine/op-discard-all-attachments.ts.
func init() {
	registerOp(OpDef{
		ID: "discard-all-attachments", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"text"},
		Bindings: []OpBinding{{Surface: OpSurfaceAttachPhase, Kind: "discard-all-attachments", Triggers: []string{"begin-turn"}}, {Surface: OpSurfaceBlock, Kind: "discard-all-attachments", Triggers: []string{"inCybernet"}}},
		Eligible: boardEffectEligible,
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			for _, pawn := range ctx.State.Cybernet.Pawns {
				detachAll(ctx.State, pawn, ctx.Events)
			}
			if e.Block != nil {
				return &EffectResolution{Kind: "discard-all-attachments"}, nil
			}
			return nil, nil
		},
	})
}
