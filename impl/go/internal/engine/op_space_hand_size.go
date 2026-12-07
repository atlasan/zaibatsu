package engine

// Effect op space-hand-size (ADR-0027): a signed hand-size amount applies to the controller of a pawn stopped on
// the space at recycling. Space-modifier kind hand-size; it answers the hand-size query (T-DATA-020).
// Catalog: spec/engine/ops.json (space-hand-size). Mirror: impl/ts/src/engine/op-space-hand-size.ts.
func init() {
	registerOp(OpDef{
		ID: "space-hand-size", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"amount"},
		Bindings: []OpBinding{{Surface: OpSurfaceSpaceModifier, Kind: "hand-size", Triggers: []string{"continuous"}}},
		Resolve:  resolveQueryOp,
		Query:    querySpaceHandSize,
	})
}

// querySpaceHandSize answers the space's signed hand-size amount; HandSizeProfileFor validates the block first.
func querySpaceHandSize(q OpQuery) OpQueryResult {
	if q.Name != OpQueryHandSize {
		return OpQueryResult{}
	}
	return OpQueryResult{Answered: true, Amount: q.Modifier.Amount}
}
