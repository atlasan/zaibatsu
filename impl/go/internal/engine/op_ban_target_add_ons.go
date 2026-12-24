package engine

// Effect op ban-target-add-ons (ADR-0032): attaching the card discards every attachment of the target pawn, the
// card itself included, refunding paid counters, and bars that pawn from attaching Add-on cards while it stays on
// the board (Spammer, SR-CARD-016). Card-attach kind ban-target-add-ons; on the card surface it resolves nothing.
// Catalog: spec/engine/ops.json (ban-target-add-ons). Mirror: impl/ts/src/engine/op-ban-target-add-ons.ts.
func init() {
	registerOp(OpDef{
		ID:       "ban-target-add-ons",
		Status:   OpImplemented,
		Class:    OpPrimitive,
		Suspends: OpSuspendsNever,
		Params:   []string{"text"},
		Bindings: []OpBinding{
			{Surface: OpSurfaceCard, Kind: "ban-target-add-ons", Triggers: []string{"on-attach"}},
			{Surface: OpSurfaceCardAttach, Kind: "ban-target-add-ons", Triggers: []string{"on-attach"}},
		},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			if e.CardAttach == nil {
				return nil, nil
			}
			tgt := ctx.State.Cybernet.PawnByID(e.CardAttach.PawnID)
			for _, att := range tgt.Attachments {
				*ctx.Events = append(*ctx.Events, EngineEvent{Type: "card-discarded", CardID: att.CardID})
			}
			discardAttachments(ctx.State, tgt)
			tgt.AddOnsBanned = true
			return nil, nil
		},
	})
}
