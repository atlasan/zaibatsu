package engine

// Effect op discard-all-hands (ADR-0027): discard the attachment carrying this phase effect, then every player,
// in seat order, discards their whole hand (Financial Crisis, beginning of the turn, SR-CARD-022).
// Attach-phase kind discard-all-hands. Catalog: spec/engine/ops.json (discard-all-hands).
// Mirror: impl/ts/src/engine/op-discard-all-hands.ts.
func init() {
	registerOp(OpDef{
		ID: "discard-all-hands", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{},
		Bindings: []OpBinding{{Surface: OpSurfaceAttachPhase, Kind: "discard-all-hands", Triggers: []string{"begin-turn"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			s := ctx.State
			discardPhaseSource(s, ctx.Data, *e.Phase, ctx.Events)
			for i := range s.Players {
				for _, id := range s.Players[i].Hand {
					*ctx.Events = append(*ctx.Events, EngineEvent{Type: "card-discarded", PlayerID: s.Players[i].ID, CardID: id})
				}
				s.Discard = append(s.Discard, s.Players[i].Hand...)
				s.Players[i].Hand = []string{}
			}
			return nil, nil
		},
	})
}
