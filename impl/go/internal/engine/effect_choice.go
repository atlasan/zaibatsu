package engine

import (
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"strings"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect choices (ADR-0027, T-DATA-014). The composers `choice` (op_choice.go) and `optional`
// (op_optional.go) open a PendingChoice of kind "effect-choice" for the context actor. Its EffectID is
// the address of the composer node, "<surface>:<recordId>:<trigger>#<json-pointer>" with the pointer
// relative to the authored record (a block slot is "/effects/<slot>", a card effect "/effects/<index>",
// a child node appends "/params/<name>/<index>"). The response re-resolves the node from GameData by
// that address, so the state gains no field. Responses are `option:<index>` for each offered option and,
// for `optional` only, `skip`. Options must never suspend (no continuation stack yet, T-DATA-024).
// Mirror: impl/ts/src/engine/effect-choice.ts.

const effectChoiceKind = "effect-choice"

// effectChoiceComposers are the composers that open an effect choice; the value is whether the
// player may decline it (`skip`).
var effectChoiceComposers = map[string]bool{"choice": false, "optional": true}

// blockSlotAddress is the node address of a block slot effect.
func blockSlotAddress(blockID, trigger string) string {
	return fmt.Sprintf("block:%s:%s#/effects/%s", blockID, trigger, trigger)
}

// cardEffectAddress is the node address of a card's effect at index, resolved for trigger.
func cardEffectAddress(cardID, trigger string, index int) string {
	return fmt.Sprintf("card:%s:%s#/effects/%d", cardID, trigger, index)
}

// childNodeAddress is the address of child index of a composer's node param name; an unaddressed
// parent ("", a direct ApplyBlockEffect) has unaddressed children.
func childNodeAddress(parent, name string, index int) string {
	if parent == "" {
		return ""
	}
	return fmt.Sprintf("%s/params/%s/%d", parent, name, index)
}

// effectNodeRef is a node re-resolved from GameData by its address.
type effectNodeRef struct {
	Surface  OpSurface
	RecordID string
	Trigger  string
	Node     *domain.EffectNode
}

// pointerIndex parses a canonical non-negative decimal array index ("0", "12"; never "01" or "+1").
func pointerIndex(token string) (int, bool) {
	n, err := strconv.Atoi(token)
	return n, err == nil && n >= 0 && strconv.Itoa(n) == token
}

// effectNodeAt re-resolves a node address against gd: the record, its slot or effect (which must be a
// node, on the addressed trigger), then each "/params/<name>/<index>" child. Mirror: effectNodeAt in effect-choice.ts.
func effectNodeAt(gd *domain.GameData, address string) (effectNodeRef, error) {
	fail := fmt.Errorf("effect node address %q does not name an effect node", address)
	head, pointer, ok := strings.Cut(address, "#")
	parts := strings.Split(head, ":")
	tokens := strings.Split(pointer, "/")
	if !ok || len(parts) != 3 || len(tokens) < 3 || tokens[0] != "" || tokens[1] != "effects" || (len(tokens)-3)%3 != 0 {
		return effectNodeRef{}, fail
	}
	ref := effectNodeRef{Surface: OpSurface(parts[0]), RecordID: parts[1], Trigger: parts[2]}
	switch ref.Surface {
	case OpSurfaceBlock:
		block, found := gd.BlockByID(ref.RecordID)
		if !found || tokens[2] != ref.Trigger {
			return effectNodeRef{}, fail
		}
		var slot *domain.BlockEffect
		switch BlockEffectTrigger(ref.Trigger) {
		case BlockEffectInCybernet:
			slot = block.Effects.InCybernet
		case BlockEffectUnderControl:
			slot = block.Effects.UnderControl
		}
		if slot == nil || slot.Node == nil {
			return effectNodeRef{}, fail
		}
		ref.Node = slot.Node
	case OpSurfaceCard:
		card := cardByID(gd, ref.RecordID)
		index, valid := pointerIndex(tokens[2])
		if card == nil || !valid || index >= len(card.Effects) || card.Effects[index].Node == nil {
			return effectNodeRef{}, fail
		}
		effect := card.Effects[index]
		trigger := effect.Trigger
		if trigger == "" {
			trigger = "on-play"
		}
		if trigger != ref.Trigger {
			return effectNodeRef{}, fail
		}
		ref.Node = effect.Node
	default:
		return effectNodeRef{}, fail
	}
	for i := 3; i < len(tokens); i += 3 {
		var items []json.RawMessage
		raw, found := ref.Node.Params[tokens[i+1]]
		index, valid := pointerIndex(tokens[i+2])
		if tokens[i] != "params" || !found || !valid || json.Unmarshal(raw, &items) != nil || index >= len(items) {
			return effectNodeRef{}, fail
		}
		child, err := domain.DecodeEffectNode(items[index])
		if err != nil {
			return effectNodeRef{}, fail
		}
		ref.Node = child
	}
	return ref, nil
}

// effectChoiceSlotError rejects a suspending composer (an effect choice) on a block slot other than
// underControl: the choice asks the source block's controller, whom only underControl guarantees.
func effectChoiceSlotError(op *OpDef, surface OpSurface, trigger string) error {
	if op.Class == OpComposer && op.Suspends == OpSuspendsPendingChoice && surface == OpSurfaceBlock && trigger != string(BlockEffectUnderControl) {
		return fmt.Errorf("composer %q asks the source block's controller, so it belongs in the underControl slot", op.ID)
	}
	return nil
}

// suspendingCardEffectError rejects a suspending card effect followed by another effect for the same
// trigger: that effect would resolve before the choice is answered (no continuation stack yet, T-DATA-024).
func suspendingCardEffectError(op *OpDef, trigger string) error {
	return fmt.Errorf("effect op %q suspends (%s), so it must be the last effect for trigger %q (no continuation stack yet, T-DATA-024)", op.ID, op.Suspends, trigger)
}

// effectChoiceIcebreakError rejects data pairing a block whose underControl slot opens an effect choice with
// any card effect on "on-icebreak": a successful Icebreak resolves the block's underControl effect before the
// card's on-icebreak effects (PlayIcebreakBlock), so those would resolve before the choice is answered, or,
// when one is itself an effect choice, fail to open and reject the Icebreak. Rejected at construction until
// the continuation stack can defer them (T-DATA-024). Mirror: effectChoiceIcebreakError in effect-choice.ts.
func effectChoiceIcebreakError(gd *domain.GameData) error {
	for _, block := range gd.Blocks {
		slot := block.Effects.UnderControl
		if slot == nil || slot.Node == nil {
			continue
		}
		op := registeredOp(slot.Node.Op)
		if op == nil || op.Suspends == OpSuspendsNever {
			continue
		}
		for _, card := range gd.Cards {
			for _, e := range card.Effects {
				if e.Trigger == "on-icebreak" {
					return fmt.Errorf("block %s underControl: effect op %q suspends (%s), so no card may have an on-icebreak effect (card %s resolves one after it; no continuation stack yet, T-DATA-024)", block.ID, op.ID, op.Suspends, card.ID)
				}
			}
		}
	}
	return nil
}

// effectChoiceOptions decodes an effect choice's options and lists, in order, the indices it offers in
// ctx: every option whose `when` holds and that resolves without error (optionResolves), so every offered
// response is a legal move and a `choice` (no `skip`) cannot strand its chooser. An option that can
// suspend is an error (composerStepError).
func effectChoiceOptions(ctx *OpContext, op *OpDef, node *domain.EffectNode) ([]*domain.EffectNode, []int, error) {
	options, err := composerSteps(op, node)
	if err != nil {
		return nil, nil, err
	}
	offered := []int{}
	for i, option := range options {
		child, _, err := nodeEffect(ctx.Surface, option)
		if err != nil {
			return nil, nil, err
		}
		if err := composerStepError(op, child); err != nil {
			return nil, nil, err
		}
		if ok, err := conditionHolds(ctx, option); err != nil {
			return nil, nil, err
		} else if !ok {
			continue
		}
		if !optionResolves(ctx, option, i) {
			continue
		}
		offered = append(offered, i)
	}
	return options, offered, nil
}

// optionResolves dry-runs option index on a clone of the context state with the pending choice closed (as
// ResolveEffectChoice leaves it) and its events discarded: whether answering with it would resolve
// without error. The clone keeps the RNG stream, so the real state, its RNG and its events are untouched.
// Mirror: optionResolves in effect-choice.ts.
func optionResolves(ctx *OpContext, option *domain.EffectNode, index int) bool {
	dry := *ctx
	dry.State = CloneState(ctx.State)
	dry.State.PendingChoice = nil
	events := []EngineEvent{}
	dry.Events = &events
	dry.Address = childNodeAddress(ctx.Address, "options", index)
	_, err := resolveEffectNode(&dry, option)
	return err == nil
}

// beginEffectChoice is the resolver of the effect-choice composer id: it opens the PendingChoice for
// the context actor, or resolves to nil when no option is offered. Mirror: beginEffectChoice in effect-choice.ts.
func beginEffectChoice(ctx *OpContext, e OpEffect, id string) (*EffectResolution, error) {
	if e.Node == nil {
		return nil, fmt.Errorf("composer %q resolves only an effect node", id)
	}
	op := registeredOp(id)
	if err := effectChoiceSlotError(op, ctx.Surface, ctx.Trigger); err != nil {
		return nil, err
	}
	s := ctx.State
	switch {
	case s.PlayerByID(ctx.Actor) == nil:
		return nil, fmt.Errorf("composer %q needs a choosing player", id)
	case ctx.Address == "":
		return nil, fmt.Errorf("composer %q needs an addressable effect node (a block slot or card effect)", id)
	}
	_, offered, err := effectChoiceOptions(ctx, op, e.Node)
	if err != nil || len(offered) == 0 {
		return nil, err
	}
	if s.PendingChoice != nil || s.PendingAttack != nil || s.PendingThreats != nil || len(s.PendingEliminations) > 0 || s.PendingBlockSacrifices != nil || s.PendingBlockDiscards != nil {
		return nil, fmt.Errorf("finish pending resolution before opening an effect choice")
	}
	s.DecisionSerial++
	choice := &domain.PendingChoice{ID: fmt.Sprintf("effect-choice-%d", s.DecisionSerial), PlayerID: ctx.Actor, Kind: effectChoiceKind, EffectID: ctx.Address}
	if ctx.Surface == OpSurfaceBlock {
		choice.BlockID = ctx.SourceID
	} else {
		choice.CardID = ctx.SourceID
	}
	if ctx.Coord != nil {
		coord := *ctx.Coord
		choice.Reference = &coord
	}
	s.PendingChoice = choice
	return &EffectResolution{Kind: "pending-effect-choice"}, nil
}

// effectChoiceContext re-resolves the open effect choice's composer node from gd and rebuilds the
// context its options resolve in (the chooser is the actor). A block source must still be the
// chooser's block at the recorded coordinate.
func effectChoiceContext(s *domain.GameState, gd *domain.GameData, events *[]EngineEvent) (*OpContext, *OpDef, *domain.EffectNode, error) {
	c := s.PendingChoice
	if c == nil || c.Kind != effectChoiceKind {
		return nil, nil, nil, fmt.Errorf("no effect choice is pending")
	}
	ref, err := effectNodeAt(gd, c.EffectID)
	if err != nil {
		return nil, nil, nil, err
	}
	op := registeredOp(ref.Node.Op)
	if _, ok := effectChoiceComposers[ref.Node.Op]; !ok || op == nil {
		return nil, nil, nil, fmt.Errorf("effect node address %q does not name an effect choice", c.EffectID)
	}
	ctx := &OpContext{State: s, Data: gd, Surface: ref.Surface, Trigger: ref.Trigger, SourceID: ref.RecordID, Actor: c.PlayerID, Address: c.EffectID, Events: phaseEventSink([]*[]EngineEvent{events})}
	if c.Reference != nil {
		coord := *c.Reference
		ctx.Coord = &coord
	}
	switch ref.Surface {
	case OpSurfaceBlock:
		placed := (*domain.PlacedBlock)(nil)
		if ctx.Coord != nil {
			placed = s.Cybernet.At(*ctx.Coord)
		}
		if c.BlockID != ref.RecordID || placed == nil || placed.BlockID != ref.RecordID || placed.OwnerID != c.PlayerID {
			return nil, nil, nil, fmt.Errorf("the effect choice's source block is unavailable")
		}
	case OpSurfaceCard:
		if c.CardID != ref.RecordID {
			return nil, nil, nil, fmt.Errorf("the effect choice's source card is unavailable")
		}
	}
	return ctx, op, ref.Node, nil
}

// EffectChoiceResponses lists the open effect choice's responses: `skip` first when it may be declined
// (`optional`), then `option:<index>` for each offered option. Empty when the choice is not current.
func EffectChoiceResponses(s *domain.GameState, gd *domain.GameData) []Action {
	out := []Action{}
	ctx, op, node, err := effectChoiceContext(s, gd, nil)
	if err != nil {
		return out
	}
	_, offered, err := effectChoiceOptions(ctx, op, node)
	if err != nil {
		return out
	}
	c := s.PendingChoice
	base := Action{Type: ActResolveChoice, PlayerID: c.PlayerID, ChoiceID: c.ID}
	if effectChoiceComposers[op.ID] {
		skip := base
		skip.OptionID = "skip"
		out = append(out, skip)
	}
	for _, i := range offered {
		a := base
		a.OptionID = fmt.Sprintf("option:%d", i)
		out = append(out, a)
	}
	return out
}

// ResolveEffectChoice answers the open effect choice: `skip` closes it; `option:<index>` closes it and
// resolves that option node in the rebuilt context (its address is the option's own), on the state the
// opening left. Mirror: resolveEffectChoice in effect-choice.ts.
func ResolveEffectChoice(s *domain.GameState, gd *domain.GameData, a Action, events *[]EngineEvent) error {
	c := s.PendingChoice
	if c == nil || c.Kind != effectChoiceKind || a.ChoiceID != c.ID || a.CardID != "" || len(a.CardIDs) > 0 || a.TargetID != "" || len(a.TargetIDs) > 0 || a.PawnID != "" || a.Coord != nil || a.SpaceID != "" || len(a.Path) > 0 || a.AttachmentID != "" || a.SlotRef != "" || a.Joint || a.MovementIndex != 0 || a.Dir != 0 || a.Rotation != 0 || a.ExtraSkulls != 0 || a.ExtraRollDice != 0 {
		return fmt.Errorf("choose a current effect option without another action, target or cost")
	}
	if !slices.ContainsFunc(EffectChoiceResponses(s, gd), func(r Action) bool { return r.OptionID == a.OptionID }) {
		return fmt.Errorf("choose one of the current effect options")
	}
	ctx, op, node, err := effectChoiceContext(s, gd, events)
	if err != nil {
		return err
	}
	s.PendingChoice = nil
	if a.OptionID == "skip" {
		return nil
	}
	options, err := composerSteps(op, node)
	if err != nil {
		return err
	}
	index, _ := pointerIndex(strings.TrimPrefix(a.OptionID, "option:"))
	child := *ctx
	child.Address = childNodeAddress(ctx.Address, "options", index)
	_, err = resolveEffectNode(&child, options[index])
	return err
}
