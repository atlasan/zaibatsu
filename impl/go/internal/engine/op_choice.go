package engine

// Effect op choice (ADR-0027, T-DATA-014): a composer that asks the context actor to pick one of its
// `options` effect nodes. It opens a PendingChoice of kind "effect-choice" addressed by the node's own
// address; the responses are `option:<index>` for every option whose `when` holds and whose demand the
// bonus reserve covers, and the choice cannot be declined. With no option offered it resolves to nil.
// An option may itself open an effect choice (T-DATA-024). The op is actor-scoped: it asks the context
// actor, so a card's for-each asks each selected actor. Shared logic: effect_choice.go. Catalog: spec/engine/ops.json (choice).
// Mirror: impl/ts/src/engine/op-choice.ts.
func init() {
	registerOp(OpDef{
		ID: "choice", Status: OpImplemented,
		Class: OpComposer, Suspends: OpSuspendsPendingChoice,
		Params:      []string{"options"},
		NodeParams:  []string{"options"},
		ActorScoped: true,
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			return beginEffectChoice(ctx, e, "choice")
		},
	})
}
