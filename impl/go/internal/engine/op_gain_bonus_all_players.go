package engine

import "fmt"

// Effect op gain-bonus-all-players (ADR-0027): every player takes counters from the physical reserve.
// Catalog: spec/engine/ops.json (gain-bonus-all-players). Mirror: impl/ts/src/engine/op-gain-bonus-all-players.ts.
func init() {
	registerOp(OpDef{
		ID: "gain-bonus-all-players", Status: OpImplemented,
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "gain-bonus-all-players", Triggers: []string{"inCybernet"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			s, effect := ctx.State, e.Block
			if effect.Amount < 1 || effect.Target != "" {
				return nil, fmt.Errorf("unsupported all-player bonus award descriptor")
			}
			if err := RequireBonusReserve(s, len(s.Players)*effect.Amount); err != nil {
				return nil, err
			}
			ids := []string{}
			for _, p := range s.Players {
				if err := GrantBonusCounters(s, p.ID, effect.Amount); err != nil {
					return nil, err
				}
				ids = append(ids, p.ID)
			}
			return &EffectResolution{Kind: "gain-bonus-all-players", PlayerIDs: ids, Amount: effect.Amount}, nil
		},
	})
}
