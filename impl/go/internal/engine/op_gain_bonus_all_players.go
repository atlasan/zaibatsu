package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect op gain-bonus-all-players (ADR-0027): every player takes counters from the physical reserve.
// Catalog: spec/engine/ops.json (gain-bonus-all-players). Mirror: impl/ts/src/engine/op-gain-bonus-all-players.ts.
func init() {
	registerOp(OpDef{
		ID: "gain-bonus-all-players", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"amount", "text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "gain-bonus-all-players", Triggers: []string{"inCybernet"}}},
		// T-DATA-006: search clause moved verbatim from the SupportsSearchBlockEffect whitelist
		// (Go absent==zero semantics kept; T-DATA-016).
		Eligible: func(q OpEligibility) bool { return q.Effect.Amount >= 1 && q.Effect.Target == "" },
		// T-DATA-006: every player takes amount counters (moved from BonusPlacementError).
		Demand: func(s *domain.GameState, e OpEffect) int { return len(s.Players) * e.Block.Amount },
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			s, effect := ctx.State, e.Block
			if effect.Amount < 1 || effect.Target != "" {
				return nil, fmt.Errorf("unsupported all-player bonus award descriptor")
			}
			// From the active player in turn order, each player takes the full amount while the reserve lasts
			// (ADR-0042).
			ids := []string{}
			for i := range s.Players {
				p := s.Players[(s.CurrentPlayer+i)%len(s.Players)]
				if _, err := GrantBonusCounters(s, p.ID, effect.Amount); err != nil {
					return nil, err
				}
				ids = append(ids, p.ID)
			}
			return &EffectResolution{Kind: "gain-bonus-all-players", PlayerIDs: ids, Amount: effect.Amount}, nil
		},
	})
}
