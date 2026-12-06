package engine

import "fmt"

// Effect op sequence (ADR-0027, T-DATA-011): a composer that resolves its `steps` child nodes in order
// on the same surface and context, stopping at the first error (the action's state rollback undoes
// earlier steps). Its resolution lists the non-nil step resolutions; effectLeaves flattens them for
// callers that emit caller events. Steps must never suspend (validateEffectNode; no continuation stack
// yet, T-DATA-024). Catalog: spec/engine/ops.json (sequence). Mirror: impl/ts/src/engine/op-sequence.ts.
func init() {
	registerOp(OpDef{
		ID: "sequence", Status: OpImplemented,
		Class: OpComposer, Suspends: OpSuspendsNever,
		Params:     []string{"steps"},
		NodeParams: []string{"steps"},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			if e.Node == nil {
				return nil, fmt.Errorf("composer %q resolves only an effect node", "sequence")
			}
			op := registeredOp("sequence")
			steps, err := composerSteps(op, e.Node)
			if err != nil {
				return nil, err
			}
			out := &EffectResolution{Kind: "sequence", Steps: []*EffectResolution{}}
			for _, step := range steps {
				if child := registeredOp(step.Op); child != nil && child.Suspends != OpSuspendsNever {
					return nil, fmt.Errorf("composer %q step op %q suspends (%s); composer steps must never suspend", op.ID, child.ID, child.Suspends)
				}
				resolution, err := resolveEffectNode(ctx, step)
				if err != nil {
					return nil, err
				}
				if resolution != nil {
					out.Steps = append(out.Steps, resolution)
				}
			}
			return out, nil
		},
	})
}
