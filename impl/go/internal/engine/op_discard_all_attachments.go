package engine

// Effect op discard-all-attachments (ADR-0027): every pawn in the Cybernet, in board order, discards all of its
// attached cards, the phase source included; paid counters return to each pawn's controller (Zero-Day Attack,
// beginning of the turn, SR-CARD-022). Attach-phase kind discard-all-attachments.
// Catalog: spec/engine/ops.json (discard-all-attachments). Mirror: impl/ts/src/engine/op-discard-all-attachments.ts.
func init() {
	registerOp(OpDef{
		ID: "discard-all-attachments", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{},
		Bindings: []OpBinding{{Surface: OpSurfaceAttachPhase, Kind: "discard-all-attachments", Triggers: []string{"begin-turn"}}},
		Resolve: func(ctx *OpContext, _ OpEffect) (*EffectResolution, error) {
			for _, pob := range ctx.State.Cybernet.Pawns {
				cards := make([]string, 0, len(pob.Attachments))
				for _, att := range pob.Attachments {
					cards = append(cards, att.CardID)
				}
				discardAttachments(ctx.State, pob)
				for _, id := range cards {
					*ctx.Events = append(*ctx.Events, EngineEvent{Type: "card-discarded", PawnID: pob.PawnID, CardID: id})
				}
			}
			return nil, nil
		},
	})
}
