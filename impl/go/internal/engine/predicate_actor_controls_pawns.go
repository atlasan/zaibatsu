package engine

import (
	"encoding/json"
	"fmt"
	"math"
)

// Predicate actor-controls-pawns (ADR-0027, T-DATA-013): the context actor controls at least `minimum`
// pawns, on the board or by a control card in their control zone (ControlledPawnCount), the count
// sacrifice-per-player reads for its threshold. An empty or unknown actor controls none.
// Catalog: spec/engine/ops.json (predicates). Mirror: impl/ts/src/engine/predicate-actor-controls-pawns.ts.
func init() {
	registerPredicate(PredicateDef{
		ID:     "actor-controls-pawns",
		Params: []string{"minimum"},
		Check: func(params map[string]json.RawMessage) error {
			if _, ok := params["minimum"]; !ok {
				return fmt.Errorf("needs param %q", "minimum")
			}
			if _, ok := positiveIntegerParam(params["minimum"]); !ok {
				return fmt.Errorf("param %q must be a positive integer", "minimum")
			}
			return nil
		},
		Test: func(ctx *OpContext, params map[string]json.RawMessage) bool {
			minimum, _ := positiveIntegerParam(params["minimum"])
			return ctx.Actor != "" && ControlledPawnCount(ctx.State, ctx.Actor) >= minimum
		},
	})
}

// positiveIntegerParam decodes a predicate param written as any integral JSON number >= 1 (1.0 and
// 1e0 included, as TS Number.isInteger reads them), up to 2^53.
func positiveIntegerParam(raw json.RawMessage) (int, bool) {
	var f float64
	if string(raw) == "null" || json.Unmarshal(raw, &f) != nil || f != math.Trunc(f) || f < 1 || f > 1<<53 {
		return 0, false
	}
	return int(f), true
}
