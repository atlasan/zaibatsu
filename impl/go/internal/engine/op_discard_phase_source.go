package engine

// Effect op discard-phase-source (ADR-0027): discard the attachment that carries this phase effect from its
// pawn, refunding paid counters (Selective Disclosure). Attach-phase kind discard-self (T-DATA-017).
// Catalog: spec/engine/ops.json (discard-phase-source). Mirror: impl/ts/src/engine/op-discard-phase-source.ts.
func init() {
	registerOp(OpDef{
		ID: "discard-phase-source", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Bindings: []OpBinding{{Surface: OpSurfaceAttachPhase, Kind: "discard-self", Triggers: []string{"begin-turn", "end-action"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			discardPhaseSource(ctx.State, ctx.Data, *e.Phase, ctx.Events)
			return nil, nil
		},
	})
}
