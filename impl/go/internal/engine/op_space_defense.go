package engine

import (
	"sort"
)

// Effect op space-defense (ADR-0027): printed defense dice on a space set the shielding of the named faces for a
// pawn occupying it. Space-modifier kind defense; it answers the defense-profile query (T-DATA-020).
// Catalog: spec/engine/ops.json (space-defense). Mirror: impl/ts/src/engine/op-space-defense.ts.
func init() {
	registerOp(OpDef{
		ID: "space-defense", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"amount", "dice"},
		Bindings: []OpBinding{{Surface: OpSurfaceSpaceModifier, Kind: "defense", Triggers: []string{"continuous"}}},
		Resolve:  resolveQueryOp,
		Query:    querySpaceDefense,
	})
}

// querySpaceDefense applies the printed space faces after the pawn/armor profile: a printed face sets the
// shielding of the same face, or is added when the profile lacks it; the profile is then sorted by face.
func querySpaceDefense(q OpQuery) OpQueryResult {
	if q.Name != OpQueryDefenseProfile {
		return OpQueryResult{}
	}
	dice := q.Dice
	for _, printed := range q.Modifier.Dice {
		found := false
		for i := range dice {
			if dice[i].Value == printed.Value {
				dice[i].Shielded = printed.Shielded
				found = true
				break
			}
		}
		if !found {
			dice = append(dice, printed)
		}
	}
	sort.Slice(dice, func(i, j int) bool { return dice[i].Value < dice[j].Value })
	return OpQueryResult{Answered: true, Dice: dice}
}
