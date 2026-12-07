package engine

// Effect op space-ice-bonus (ADR-0027): an ICE amount on a space changes the effective ICE dice an Icebreaker
// attempt faces (a target pawn's on its own space; a block's on the attacking pawn's space). Space-modifier kind
// ice; it answers the ice-dice query (T-DATA-020).
// Catalog: spec/engine/ops.json (space-ice-bonus). Mirror: impl/ts/src/engine/op-space-ice-bonus.ts.
func init() {
	registerOp(OpDef{
		ID: "space-ice-bonus", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"amount"},
		Bindings: []OpBinding{{Surface: OpSurfaceSpaceModifier, Kind: "ice", Triggers: []string{"continuous"}}},
		Resolve:  resolveQueryOp,
		Query:    querySpaceIceBonus,
	})
}

// querySpaceIceBonus answers the ICE dice change the space gives the Icebreaker target.
func querySpaceIceBonus(q OpQuery) OpQueryResult {
	if q.Name != OpQueryIceDice {
		return OpQueryResult{}
	}
	return OpQueryResult{Answered: true, Amount: q.Modifier.Amount}
}
