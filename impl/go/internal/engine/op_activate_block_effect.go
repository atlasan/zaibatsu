package engine

// Effect op activate-block-effect (ADR-0027): discard the attachment carrying this phase effect, then activate
// the in-Cybernet effect of the block its pawn occupies (Deja Vu, beginning of the turn, SR-CARD-031). A block
// effect that needs a decision pauses the phase until it is answered. Attach-phase kind activate-block-effect.
// Catalog: spec/engine/ops.json (activate-block-effect). Mirror: impl/ts/src/engine/op-activate-block-effect.ts.
func init() {
	registerOp(OpDef{
		ID:       "activate-block-effect",
		Status:   OpImplemented,
		Class:    OpPrimitive,
		Suspends: OpSuspendsNever,
		Params:   []string{},
		Bindings: []OpBinding{
			{Surface: OpSurfaceAttachPhase, Kind: "activate-block-effect", Triggers: []string{"begin-turn"}},
		},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			pawn := ctx.State.Cybernet.PawnByID(e.Phase.PawnID)
			discardPhaseSource(ctx.State, ctx.Data, *e.Phase, ctx.Events)
			if pawn == nil {
				return nil, nil
			}
			return ApplyBlockEffectForTrigger(ctx.State, ctx.Data, pawn.Coord, BlockEffectInCybernet, ctx.Events)
		},
	})
}
