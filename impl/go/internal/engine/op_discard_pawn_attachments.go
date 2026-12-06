package engine

// Effect op discard-pawn-attachments (ADR-0027): the controller picks a pawn whose attachments are all discarded.
// Catalog: spec/engine/ops.json (discard-pawn-attachments). Mirror: impl/ts/src/engine/op-discard-pawn-attachments.ts.
func init() {
	registerOp(OpDef{
		ID: "discard-pawn-attachments", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsPendingChoice,
		Params:   []string{"scope", "text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "discard-pawn-attachments", Triggers: []string{"underControl"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			return &EffectResolution{Kind: "pending-block-detach"}, BeginBlockDetach(ctx.State, ctx.Data, *ctx.Coord)
		},
	})
}
