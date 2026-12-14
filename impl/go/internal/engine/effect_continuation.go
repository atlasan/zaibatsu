package engine

import (
	"fmt"
	"slices"
	"strings"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect continuation stack (ADR-0027, T-DATA-024). An effect choice (`choice`, `optional`) may open inside
// a composer (`sequence` steps, `for-each` steps, effect-choice options), before later effects of the same
// card trigger, or in a block's underControl slot before an Icebreak card's on-icebreak effects. What
// remains of each enclosing resolution is deferred as an EffectContinuation frame on
// GameState.EffectContinuations, innermost frame last, so it is serialized and snapshotted with the state
// and needs no closure. A resolver records the stack depth when it starts (its base) and, when a child
// suspends with work left, inserts its own frame at that base: the frames its children pushed stay above
// it, so the innermost remainder resumes first. Once the effect choice is answered,
// ResumeEffectContinuations pops and resumes frames until another decision opens or the stack is empty.
// Frames hold node addresses, re-resolved from GameData like an effect choice's effectId, plus the
// context actor and coordinate; resumption draws no randomness of its own, so it stays deterministic under
// the seeded RNG. Only an effect choice suspends inside a composer (composerStepError).
// Mirror: impl/ts/src/engine/effect-continuation.ts.

const (
	continuationSequence    = "sequence"
	continuationForEach     = "for-each"
	continuationCardEffects = "card-effects"
)

// effectSuspended reports whether a resolution stopped on an open effect choice: it is the choice's own
// pending resolution, or a composed resolution whose last step suspended.
func effectSuspended(r *EffectResolution) bool {
	if r == nil {
		return false
	}
	if r.Kind == "pending-effect-choice" {
		return true
	}
	return composedResolutionKinds[r.Kind] && len(r.Steps) > 0 && effectSuspended(r.Steps[len(r.Steps)-1])
}

// effectResolutionPending reports whether any decision or batch is open, so no effect may resume or open.
func effectResolutionPending(s *domain.GameState) bool {
	return s.PendingChoice != nil || s.PendingAttack != nil || s.PendingThreats != nil || len(s.PendingEliminations) > 0 || s.PendingBlockSacrifices != nil || s.PendingBlockDiscards != nil
}

// deferContinuation inserts frame at depth base, below every frame pushed since that depth was recorded.
func deferContinuation(s *domain.GameState, base int, frame domain.EffectContinuation) {
	if frame.Coord != nil {
		coord := *frame.Coord
		frame.Coord = &coord
	}
	s.EffectContinuations = slices.Insert(s.EffectContinuations, base, frame)
}

// cardEffectsAddress is the address of a card's effect list for trigger, a card-effects frame's Address.
func cardEffectsAddress(cardID, trigger string) string {
	return fmt.Sprintf("card:%s:%s#/effects", cardID, trigger)
}

// resolveSequenceFrom resolves steps[from:] of the sequence node at ctx.Address into out. When a step
// suspends with steps left, it defers a sequence frame at base and stops.
func resolveSequenceFrom(ctx *OpContext, op *OpDef, steps []*domain.EffectNode, from, base int, out *EffectResolution) error {
	for i := from; i < len(steps); i++ {
		step := steps[i]
		if child := registeredOp(step.Op); child != nil {
			if err := composerStepError(op, child); err != nil {
				return err
			}
		}
		stepCtx := *ctx
		stepCtx.Address = childNodeAddress(ctx.Address, "steps", i)
		resolution, err := resolveEffectNode(&stepCtx, step)
		if err != nil {
			return err
		}
		if resolution != nil {
			out.Steps = append(out.Steps, resolution)
		}
		if effectSuspended(resolution) {
			if i+1 < len(steps) {
				deferContinuation(ctx.State, base, domain.EffectContinuation{Kind: continuationSequence, Address: ctx.Address, Actor: ctx.Actor, Coord: ctx.Coord, Next: i + 1})
			}
			return nil
		}
	}
	return nil
}

// resolveForEachFrom resolves the planned iterations[from:] of the for-each node at ctx.Address into out.
// When an iteration suspends with iterations left, it defers a for-each frame (every planned iteration and
// the next one) at base and stops.
func resolveForEachFrom(ctx *OpContext, steps []*domain.EffectNode, iterations []domain.EffectIteration, from, base int, out *EffectResolution) error {
	for k := from; k < len(iterations); k++ {
		it := iterations[k]
		child, effect, err := nodeEffect(ctx.Surface, steps[it.Step])
		if err != nil {
			return err
		}
		iteration := *ctx
		iteration.Actor, iteration.Address = it.Actor, childNodeAddress(ctx.Address, "steps", it.Step)
		resolution, err := child.Resolve(&iteration, effect)
		if err != nil {
			return err
		}
		if resolution != nil {
			out.Steps = append(out.Steps, resolution)
		}
		if effectSuspended(resolution) {
			if k+1 < len(iterations) {
				deferContinuation(ctx.State, base, domain.EffectContinuation{Kind: continuationForEach, Address: ctx.Address, Actor: ctx.Actor, Coord: ctx.Coord, Next: k + 1, Iterations: slices.Clone(iterations)})
			}
			return nil
		}
	}
	return nil
}

// applyCardEffectsFrom resolves the card's effects for trigger from position from of that trigger's
// effect list (their op events are discarded, as for every card effect; callers report state deltas).
// When one suspends with effects left, it defers a card-effects frame at the stack depth it started at
// and stops.
func applyCardEffectsFrom(s *domain.GameState, gd *domain.GameData, playerID, cardID, trigger string, coord *domain.Coord, from int) ([]*EffectResolution, error) {
	base := len(s.EffectContinuations)
	indices := cardEffectsForTrigger(gd, cardID, trigger)
	out := make([]*EffectResolution, 0, len(indices))
	for k := from; k < len(indices); k++ {
		index := indices[k]
		resolution, err := applyCardEffect(s, gd, playerID, cardID, trigger, coord, index, cardByID(gd, cardID).Effects[index])
		if err != nil {
			return nil, err
		}
		if resolution != nil {
			out = append(out, resolution)
		}
		if effectSuspended(resolution) {
			if k+1 < len(indices) {
				deferContinuation(s, base, domain.EffectContinuation{Kind: continuationCardEffects, Address: cardEffectsAddress(cardID, trigger), Actor: playerID, Coord: coord, Next: k + 1})
			}
			break
		}
	}
	return out, nil
}

// ResumeEffectContinuations resumes deferred effect remainders, innermost first, until a decision opens,
// the game is won (the stack is then dropped) or the stack is empty. The pending-choice reducer calls it
// after an effect choice is answered, before phase effects resume. Mirror: resumeEffectContinuations.
func ResumeEffectContinuations(s *domain.GameState, gd *domain.GameData, sinks ...*[]EngineEvent) error {
	for len(s.EffectContinuations) > 0 && !effectResolutionPending(s) {
		if s.WinnerID != "" {
			break
		}
		last := len(s.EffectContinuations) - 1
		frame := s.EffectContinuations[last]
		s.EffectContinuations = s.EffectContinuations[:last]
		if err := resumeEffectContinuation(s, gd, frame, sinks...); err != nil {
			return err
		}
	}
	if s.WinnerID != "" || len(s.EffectContinuations) == 0 {
		s.EffectContinuations = nil
	}
	return nil
}

// resumeEffectContinuation resumes one frame: a composer's remaining steps or iterations in the context
// rebuilt from its node address, or a card trigger's remaining effects.
func resumeEffectContinuation(s *domain.GameState, gd *domain.GameData, frame domain.EffectContinuation, sinks ...*[]EngineEvent) error {
	fail := fmt.Errorf("effect continuation %q at %q cannot resume", frame.Kind, frame.Address)
	base := len(s.EffectContinuations)
	var coord *domain.Coord
	if frame.Coord != nil {
		c := *frame.Coord
		coord = &c
	}
	if frame.Kind == continuationCardEffects {
		head, pointer, ok := strings.Cut(frame.Address, "#")
		parts := strings.Split(head, ":")
		if !ok || pointer != "/effects" || len(parts) != 3 || parts[0] != string(OpSurfaceCard) || cardByID(gd, parts[1]) == nil || frame.Next < 0 {
			return fail
		}
		_, err := applyCardEffectsFrom(s, gd, frame.Actor, parts[1], parts[2], coord, frame.Next)
		return err
	}
	ref, err := effectNodeAt(gd, frame.Address)
	if err != nil || ref.Node.Op != frame.Kind || (frame.Kind != continuationSequence && frame.Kind != continuationForEach) {
		return fail
	}
	op := registeredOp(frame.Kind)
	steps, err := composerSteps(op, ref.Node)
	if err != nil {
		return err
	}
	ctx := &OpContext{State: s, Data: gd, Surface: ref.Surface, Trigger: ref.Trigger, SourceID: ref.RecordID, Actor: frame.Actor, Coord: coord, Address: frame.Address, Events: phaseEventSink(sinks)}
	out := &EffectResolution{Kind: frame.Kind}
	if frame.Kind == continuationSequence {
		if frame.Next < 0 || frame.Next > len(steps) {
			return fail
		}
		return resolveSequenceFrom(ctx, op, steps, frame.Next, base, out)
	}
	for _, it := range frame.Iterations {
		if it.Step < 0 || it.Step >= len(steps) {
			return fail
		}
	}
	if frame.Next < 0 || frame.Next > len(frame.Iterations) {
		return fail
	}
	return resolveForEachFrom(ctx, steps, frame.Iterations, frame.Next, base, out)
}

// deferIcebreakCardEffects defers a successful Icebreak's on-icebreak card effects when the block's
// underControl effect opened an effect choice: a card-effects frame at base (the stack depth before the
// Icebreak), below the frames the underControl effect pushed, so they resolve after its remainder. It
// reports whether it deferred them.
func deferIcebreakCardEffects(s *domain.GameState, gd *domain.GameData, base int, playerID, cardID string, coord domain.Coord) bool {
	if s.PendingChoice == nil || s.PendingChoice.Kind != effectChoiceKind {
		return false
	}
	if len(cardEffectsForTrigger(gd, cardID, "on-icebreak")) > 0 {
		deferContinuation(s, base, domain.EffectContinuation{Kind: continuationCardEffects, Address: cardEffectsAddress(cardID, "on-icebreak"), Actor: playerID, Coord: &coord, Next: 0})
	}
	return true
}
