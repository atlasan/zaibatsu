package engine

// Effect op optional (ADR-0027, T-DATA-014): a composer that lets the context actor resolve one of its
// `options` effect nodes or decline. It opens a PendingChoice of kind "effect-choice" addressed by the
// node's own address; the responses are `skip` and `option:<index>` for every option whose `when` holds
// and whose demand the bonus reserve covers. With no option offered it resolves to nil. An option may
// itself open an effect choice (T-DATA-024). The op is actor-scoped: it asks the context actor, so a
// card's for-each asks each selected actor. Shared logic: effect_choice.go. Catalog: spec/engine/ops.json (optional).
// Mirror: impl/ts/src/engine/op-optional.ts.
func init() {
	registerOp(OpDef{
		ID: "optional", Status: OpImplemented,
		Class: OpComposer, Suspends: OpSuspendsPendingChoice,
		Params:      []string{"options"},
		NodeParams:  []string{"options"},
		ActorScoped: true,
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			return beginEffectChoice(ctx, e, "optional")
		},
	})
}
