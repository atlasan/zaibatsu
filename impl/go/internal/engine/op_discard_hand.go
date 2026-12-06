package engine

// Effect op discard-hand (ADR-0027): discard the controller's whole hand (Rootkit, end of the action phase).
// Attach-phase kind discard-hand (T-DATA-017).
// Catalog: spec/engine/ops.json (discard-hand). Mirror: impl/ts/src/engine/op-discard-hand.ts.
func init() {
	registerOp(OpDef{
		ID: "discard-hand", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Bindings: []OpBinding{{Surface: OpSurfaceAttachPhase, Kind: "discard-hand", Triggers: []string{"begin-turn", "end-action"}}},
		Resolve: func(ctx *OpContext, _ OpEffect) (*EffectResolution, error) {
			s, owner := ctx.State, ctx.State.PlayerByID(ctx.Actor)
			for _, id := range owner.Hand {
				*ctx.Events = append(*ctx.Events, EngineEvent{Type: "card-discarded", CardID: id})
			}
			s.Discard = append(s.Discard, owner.Hand...)
			owner.Hand = []string{}
			return nil, nil
		},
	})
}
