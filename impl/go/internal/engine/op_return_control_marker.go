package engine

import "fmt"

// Effect op return-control-marker (ADR-0027): blocked until Cybernet marker removal is resolved (T-RULES-025).
// Catalog: spec/engine/ops.json (return-control-marker). Mirror: impl/ts/src/engine/op-return-control-marker.ts.
func init() {
	registerOp(OpDef{
		ID: "return-control-marker", Status: OpBlocked,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"amount", "text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "return-control-marker", Triggers: []string{"inCybernet", "underControl"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			return nil, fmt.Errorf("Cybernet marker removal is unresolved; Hacktivism remains provisional")
		},
	})
}
