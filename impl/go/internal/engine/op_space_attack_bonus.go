package engine

// Effect op space-attack-bonus (ADR-0027): an attack amount on a space adds skulls to attacks by a pawn occupying
// it. Space-modifier kind attack; it answers the attack-skulls query (T-DATA-020).
// Catalog: spec/engine/ops.json (space-attack-bonus). Mirror: impl/ts/src/engine/op-space-attack-bonus.ts.
func init() {
	registerOp(OpDef{
		ID: "space-attack-bonus", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"amount"},
		Bindings: []OpBinding{{Surface: OpSurfaceSpaceModifier, Kind: "attack", Triggers: []string{"continuous"}}},
		Resolve:  resolveQueryOp,
		Query:    querySpaceAttackBonus,
	})
}

// querySpaceAttackBonus answers the skulls the space adds to the occupying pawn's attack.
func querySpaceAttackBonus(q OpQuery) OpQueryResult {
	if q.Name != OpQueryAttackSkulls {
		return OpQueryResult{}
	}
	return OpQueryResult{Answered: true, Amount: q.Modifier.Amount}
}
