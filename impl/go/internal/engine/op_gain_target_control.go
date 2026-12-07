package engine

// Effect op gain-target-control (ADR-0027): attaching the card discards every attachment of the target pawn,
// including itself, and transfers the pawn's control to the attaching player (Virus). Card-attach kind
// gain-target-control (T-DATA-023). It is also bound on the card surface, where it resolves nothing: the effect
// takes place only when the card is attached. Catalog: spec/engine/ops.json (gain-target-control).
// Mirror: impl/ts/src/engine/op-gain-target-control.ts.
func init() {
	registerOp(OpDef{
		ID: "gain-target-control", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params: []string{"text"},
		Bindings: []OpBinding{
			{Surface: OpSurfaceCard, Kind: "gain-target-control", Triggers: []string{"on-attach"}},
			{Surface: OpSurfaceCardAttach, Kind: "gain-target-control", Triggers: []string{"on-attach"}},
		},
		Resolve: gainTargetControl,
	})
}

// gainTargetControl journals and discards every attachment of the target pawn (the card just attached included,
// refunding paid counters to the pawn's current owner), then the attaching player gains control of the pawn
// (GainPawnControl, the control-marker shell). The attach path has already checked and paid for the attachment.
// On the card surface (no CardAttach) it resolves nothing, as the delegated card binding did before T-DATA-023.
func gainTargetControl(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
	if e.CardAttach == nil {
		return nil, nil
	}
	s := ctx.State
	tgt := s.Cybernet.PawnByID(e.CardAttach.PawnID)
	for _, att := range tgt.Attachments {
		*ctx.Events = append(*ctx.Events, EngineEvent{Type: "card-discarded", CardID: att.CardID})
	}
	discardAttachments(s, tgt)
	return nil, GainPawnControl(s, ctx.Data, tgt.PawnID, ctx.Actor, ctx.Events)
}
