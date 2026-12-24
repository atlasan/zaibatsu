package engine

// Effect op sacrifice-attached-pawn (ADR-0027): sacrifice the pawn carrying the attachment whose phase effect this
// is; elimination cleanup discards its attachments, the source included (Berserker, beginning of the turn,
// SR-CARD-026). Attach-phase kind sacrifice-self.
// Catalog: spec/engine/ops.json (sacrifice-attached-pawn). Mirror: impl/ts/src/engine/op-sacrifice-attached-pawn.ts.
func init() {
	registerOp(OpDef{
		ID: "sacrifice-attached-pawn", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{},
		Bindings: []OpBinding{{Surface: OpSurfaceAttachPhase, Kind: "sacrifice-self", Triggers: []string{"begin-turn"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			return nil, sacrificePhasePawn(ctx.State, ctx.Data, e.Phase.PawnID, ctx.Events)
		},
	})
}
