package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect op for-each (ADR-0027, T-DATA-013): a composer that resolves its `steps` child nodes once per
// actor its node `target` selects, rebinding only OpContext.Actor and, per step, OpContext.Address
// (surface, trigger, source, coordinate and event sink are unchanged):
//   - each-player: every player once, in s.Players order;
//   - each-controlled-pawn: every player in s.Players order, once per pawn they control (on the board
//     or by a control card in their control zone; ControlledPawnCount).
//
// Steps must be actor-scoped (composerStepError); a step may suspend only on an effect choice, which asks
// the iteration's actor (a card's for-each only: on a block an effect choice asks the controller). Planning is atomic:
// the actors, every step's `when` and the reserve demand are all read from the state before anything
// changes, the summed Demand of the steps that will run is checked with RequireBonusReserve, and only
// then do the steps resolve, iteration by iteration. When one suspends, the remaining planned iterations
// are deferred on the effect continuation stack (T-DATA-024) and resolve, without re-planning, once the
// choice is answered. Its resolution lists the non-nil step resolutions
// in that order. Catalog: spec/engine/ops.json (for-each). Mirror: impl/ts/src/engine/op-for-each.ts.
func init() {
	registerOp(OpDef{
		ID: "for-each", Status: OpImplemented,
		Class: OpComposer, Suspends: OpSuspendsNever,
		Params:     []string{"steps"},
		NodeParams: []string{"steps"},
		Selectors:  []string{"each-controlled-pawn", "each-player"},
		Resolve:    resolveForEach,
	})
}

func resolveForEach(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
	if e.Node == nil {
		return nil, fmt.Errorf("composer %q resolves only an effect node", "for-each")
	}
	op := registeredOp("for-each")
	steps, err := composerSteps(op, e.Node)
	if err != nil {
		return nil, err
	}
	actors, err := forEachActors(ctx.State, e.Node.Target)
	if err != nil {
		return nil, err
	}
	planned := []domain.EffectIteration{}
	demand := 0
	for _, actor := range actors {
		iteration := *ctx
		iteration.Actor = actor
		for i, step := range steps {
			child, effect, err := nodeEffect(ctx.Surface, step)
			if err != nil {
				return nil, err
			}
			if err := composerStepError(op, child); err != nil {
				return nil, err
			}
			if ok, err := conditionHolds(&iteration, step); err != nil {
				return nil, err
			} else if !ok {
				continue
			}
			if child.Demand != nil {
				demand += child.Demand(ctx.State, effect)
			}
			planned = append(planned, domain.EffectIteration{Actor: actor, Step: i})
		}
	}
	if err := RequireBonusReserve(ctx.State, demand); err != nil {
		return nil, err
	}
	out := &EffectResolution{Kind: "for-each", Steps: []*EffectResolution{}}
	if err := resolveForEachFrom(ctx, steps, planned, 0, len(ctx.State.EffectContinuations), out); err != nil {
		return nil, err
	}
	return out, nil
}

// forEachActors lists the actor of each iteration a for-each selector picks, in order.
func forEachActors(s *domain.GameState, selector string) ([]string, error) {
	out := []string{}
	switch selector {
	case "each-player":
		for _, p := range s.Players {
			out = append(out, p.ID)
		}
	case "each-controlled-pawn":
		for _, p := range s.Players {
			for range ControlledPawnCount(s, p.ID) {
				out = append(out, p.ID)
			}
		}
	default:
		return nil, fmt.Errorf("composer %q cannot iterate selector %q", "for-each", selector)
	}
	return out, nil
}
