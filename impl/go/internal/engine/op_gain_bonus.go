package engine

import "github.com/zaibatsu/zaibatsu-go/internal/domain"

// Effect op gain-bonus (ADR-0027): the playing player takes `amount` counters (default 1) from the physical reserve.
// Catalog: spec/engine/ops.json (gain-bonus). Mirror: impl/ts/src/engine/op-gain-bonus.ts.
func init() {
	registerOp(OpDef{
		ID: "gain-bonus", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:      []string{"amount", "text"},
		ActorScoped: true,
		Bindings:    []OpBinding{{Surface: OpSurfaceCard, Kind: "gain-bonus", Triggers: []string{"on-play", "begin-turn", "end-turn", "on-control", "on-icebreak", "continuous", "on-attach"}}},
		// T-DATA-013: the counters the award takes, summed by for-each before it mutates.
		Demand: func(_ *domain.GameState, e OpEffect) int { return amountFromCardEffect(*e.Card) },
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			s, playerID := ctx.State, ctx.Actor
			player := s.PlayerByID(playerID)
			if player == nil {
				return nil, nil
			}
			amount := amountFromCardEffect(*e.Card)
			if err := GrantBonusCounters(s, playerID, amount); err != nil {
				return nil, err
			}
			return &EffectResolution{Kind: "gain-bonus", PlayerID: playerID, Amount: amount}, nil
		},
	})
}

func amountFromCardEffect(effect domain.CardEffect) int {
	if effect.Amount > 0 {
		return effect.Amount
	}
	return 1
}
