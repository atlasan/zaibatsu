package engine

import (
	"encoding/json"
	"fmt"
	"math"
	"slices"
	"sort"
	"strings"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

type BlockEffectTrigger string

const (
	BlockEffectInCybernet   BlockEffectTrigger = "inCybernet"
	BlockEffectUnderControl BlockEffectTrigger = "underControl"
)

// EffectResolution is what one resolved effect did. Kind "pending-effect-choice" (T-DATA-014) means an
// effect choice (`choice`, `optional`) opened a PendingChoice and nothing else happened yet.
type EffectResolution struct {
	PlayerIDs []string            `json:"playerIds,omitempty"`
	Kind      string              `json:"kind"`
	Result    *DeleteAreaResult   `json:"result,omitempty"`
	Pawn      *domain.PawnOnBoard `json:"pawn,omitempty"`
	PlayerID  string              `json:"playerId,omitempty"`
	Amount    int                 `json:"amount,omitempty"`
	// Steps are a composed resolution's non-nil step resolutions in order: a `sequence` (T-DATA-011)
	// or a `for-each`, whose steps are every iteration's in iteration order (T-DATA-013).
	Steps []*EffectResolution `json:"steps,omitempty"`
}

// composedResolutionKinds are the resolution kinds of composer ops, which carry Steps.
var composedResolutionKinds = map[string]bool{"sequence": true, "for-each": true}

// MarshalJSON keeps a composed resolution's steps key even when no step resolved (TS always has
// `steps`), and every other resolution unchanged.
func (r EffectResolution) MarshalJSON() ([]byte, error) {
	type raw EffectResolution
	if !composedResolutionKinds[r.Kind] {
		return json.Marshal(raw(r))
	}
	steps := r.Steps
	if steps == nil {
		steps = []*EffectResolution{}
	}
	return json.Marshal(struct {
		raw
		Steps []*EffectResolution `json:"steps"`
	}{raw(r), steps})
}

// effectLeaves flattens a resolution into its primitive resolutions in order: a composed resolution
// (`sequence`, `for-each`) contributes its steps' leaves, nil contributes nothing, and any other
// resolution is its own single leaf. Callers that emit caller events for a resolution kind iterate the
// leaves so a composed effect reports what each step did (T-DATA-011). Mirror: effectLeaves in effects.ts.
func effectLeaves(r *EffectResolution) []*EffectResolution {
	if r == nil {
		return nil
	}
	if !composedResolutionKinds[r.Kind] {
		return []*EffectResolution{r}
	}
	out := []*EffectResolution{}
	for _, step := range r.Steps {
		out = append(out, effectLeaves(step)...)
	}
	return out
}

func placePawnEffect(s *domain.GameState, gd *domain.GameData, playerID string, coord domain.Coord, pawnID string) (*EffectResolution, error) {
	return placePawnEffectOn(s, gd, playerID, coord, "", pawnID)
}

// placePawnEffectOn places on spaceID, or on the first open space when spaceID is "".
func placePawnEffectOn(s *domain.GameState, gd *domain.GameData, playerID string, coord domain.Coord, spaceID, pawnID string) (*EffectResolution, error) {
	if s.RulesVersion != "" && containsString(s.OutOfGame, pawnID) {
		return nil, nil
	}
	if pawnID == "" || s.PlayerByID(playerID) == nil {
		return nil, nil
	}
	if _, ok := gd.PawnByID(pawnID); !ok || s.Cybernet.PawnByID(pawnID) != nil {
		return nil, nil
	}
	if spaceID == "" {
		spaceID = firstOpenSpace(gd, s.Cybernet, coord, pawnID)
	} else if CanEndOn(gd, s.Cybernet, coord, spaceID, pawnID) != nil {
		spaceID = ""
	}
	if spaceID == "" {
		return nil, nil
	}
	for i, eliminatedID := range s.Eliminated {
		if eliminatedID == pawnID {
			s.Eliminated = append(s.Eliminated[:i], s.Eliminated[i+1:]...)
			break
		}
	}
	pawn := &domain.PawnOnBoard{PawnID: pawnID, OwnerID: playerID, Coord: coord, SpaceID: spaceID}
	for i, id := range s.Reserve {
		if id == pawnID {
			s.Reserve = append(s.Reserve[:i], s.Reserve[i+1:]...)
			break
		}
	}
	s.Cybernet.PlacePawn(pawn)
	if err := GainPawnControl(s, gd, pawnID, playerID); err != nil {
		return nil, err
	}
	return &EffectResolution{Kind: "place-pawn", Pawn: pawn}, nil
}

// applyTypedBlockEffect dispatches a typed block effect through the op registry (ADR-0027).
// A kind with no bound op (reserved or unknown) fails closed (T-DATA-009); NewGame already
// rejects it in content, so this guards direct callers.
// A vocabulary node resolves through resolveEffectNode (T-DATA-011).
func applyTypedBlockEffect(s *domain.GameState, gd *domain.GameData, coord domain.Coord, trigger BlockEffectTrigger, effect *domain.BlockEffect, sinks ...*[]EngineEvent) (*EffectResolution, error) {
	return applyTypedBlockEffectAs(s, gd, coord, trigger, effect, "", sinks...)
}

// applyTypedBlockEffectAs resolves the effect for actor, or for the block's controller when actor is "".
func applyTypedBlockEffectAs(s *domain.GameState, gd *domain.GameData, coord domain.Coord, trigger BlockEffectTrigger, effect *domain.BlockEffect, actor string, sinks ...*[]EngineEvent) (*EffectResolution, error) {
	if effect == nil {
		return nil, nil
	}
	ctx := &OpContext{State: s, Data: gd, Surface: OpSurfaceBlock, Trigger: string(trigger), Coord: &coord, Events: phaseEventSink(sinks)}
	if placed := s.Cybernet.At(coord); placed != nil {
		ctx.SourceID, ctx.Actor = placed.BlockID, placed.OwnerID
		if trigger != "" {
			ctx.Address = blockSlotAddress(placed.BlockID, string(trigger))
		}
	}
	if actor != "" {
		ctx.Actor = actor
	}
	if effect.Node != nil {
		return resolveEffectNode(ctx, effect.Node)
	}
	op := boundOp(OpSurfaceBlock, effect.Kind)
	if op == nil {
		return nil, fmt.Errorf("unsupported block effect %q", effect.Kind)
	}
	return op.Resolve(ctx, OpEffect{Block: effect})
}

// nodeParamType is the JSON type of one legacy descriptor field a primitive node param maps onto.
type nodeParamType string

const (
	nodeParamInteger nodeParamType = "integer"
	nodeParamString  nodeParamType = "string"
	nodeParamBoolean nodeParamType = "boolean"
)

// nodeParamFields are the legacy descriptor fields a primitive node's params may set on each
// vocabulary-node surface (the descriptor's fields other than kind; a card node's trigger is the node
// trigger). attach-phase has none: no node is authored there (T-DATA-017). Mirror: NODE_PARAM_FIELDS in effects.ts.
var nodeParamFields = map[OpSurface]map[string]nodeParamType{
	OpSurfaceBlock: {"amount": nodeParamInteger, "markerThreshold": nodeParamInteger, "minimumControlledPawns": nodeParamInteger, "optional": nodeParamBoolean, "scope": nodeParamString, "target": nodeParamString, "text": nodeParamString},
	OpSurfaceCard:  {"amount": nodeParamInteger, "target": nodeParamString, "text": nodeParamString},
}

// nodeParamValue decodes one primitive node param as its descriptor field type. 0, false and "" are
// rejected: Go cannot tell them from an absent field while TS can (T-DATA-016), so the mirrors would diverge.
// An integer is any integral JSON number (1.0 and 1e0 included), as TS Number.isInteger and the schema read it.
func nodeParamValue(opID, name string, typ nodeParamType, raw json.RawMessage) (any, error) {
	article := "a"
	if typ == nodeParamInteger {
		article = "an"
	}
	wrong := fmt.Errorf("effect node op %q param %q must be %s %s", opID, name, article, typ)
	if string(raw) == "null" {
		return nil, wrong
	}
	var value any
	var zero bool
	switch typ {
	case nodeParamInteger:
		var f float64
		if json.Unmarshal(raw, &f) != nil || f != math.Trunc(f) || math.Abs(f) > 1<<53 {
			return nil, wrong
		}
		n := int(f)
		value, zero = n, n == 0
	case nodeParamBoolean:
		var b bool
		if json.Unmarshal(raw, &b) != nil {
			return nil, wrong
		}
		value, zero = b, !b
	default:
		var str string
		if json.Unmarshal(raw, &str) != nil {
			return nil, wrong
		}
		value, zero = str, str == ""
	}
	if zero {
		return nil, fmt.Errorf("effect node op %q param %q is 0, false or \"\": the mirrors cannot tell it from absent (T-DATA-016)", opID, name)
	}
	return value, nil
}

// opBindingKind is the kind op is bound to on surface, or "" when it has no binding there.
func opBindingKind(op *OpDef, surface OpSurface) string {
	for _, b := range op.Bindings {
		if b.Surface == surface {
			return b.Kind
		}
	}
	return ""
}

// nodeEffect adapts a vocabulary node for resolution on surface (T-DATA-011). A primitive node
// becomes the legacy descriptor of the op's binding on that surface, copying only the params
// present (each must be one of op.Params, so a node cannot carry a descriptor field its op does not
// take), so op resolvers stay untouched; a composer receives the node itself. A `when` must name a
// registered predicate with valid params (checkCondition); a node `target` must be one of the op's
// selectors, and an op with selectors requires one (T-DATA-013); ops without selectors (every
// primitive) take no target, so their default target applies. Mirror: nodeEffect in effects.ts.
func nodeEffect(surface OpSurface, node *domain.EffectNode) (*OpDef, OpEffect, error) {
	op := registeredOp(node.Op)
	if op == nil {
		return nil, OpEffect{}, fmt.Errorf("unsupported effect op %q", node.Op)
	}
	if node.When != nil {
		if _, err := checkCondition(node.Op, node.When); err != nil {
			return nil, OpEffect{}, err
		}
	}
	selectors := strings.Join(op.Selectors, ", ")
	switch {
	case node.Target != "" && len(op.Selectors) == 0:
		return nil, OpEffect{}, fmt.Errorf("effect node op %q takes no target selector", node.Op)
	case node.Target == "" && len(op.Selectors) > 0:
		return nil, OpEffect{}, fmt.Errorf("effect node op %q needs a target selector (%s)", node.Op, selectors)
	case node.Target != "" && !slices.Contains(op.Selectors, node.Target):
		return nil, OpEffect{}, fmt.Errorf("effect node op %q target %q is not one of its selectors (%s)", node.Op, node.Target, selectors)
	case op.Class == OpComposer:
		return op, OpEffect{Node: node}, nil
	}
	kind := opBindingKind(op, surface)
	if kind == "" {
		return nil, OpEffect{}, fmt.Errorf("op %q is not bound on the %s surface", node.Op, surface)
	}
	names := make([]string, 0, len(node.Params))
	for name := range node.Params {
		names = append(names, name)
	}
	sort.Strings(names)
	values := map[string]any{}
	for _, name := range names {
		if !slices.Contains(op.Params, name) {
			return nil, OpEffect{}, fmt.Errorf("effect node op %q takes no param %q", node.Op, name)
		}
		typ, ok := nodeParamFields[surface][name]
		if !ok {
			return nil, OpEffect{}, fmt.Errorf("effect node op %q has no %s param %q", node.Op, surface, name)
		}
		value, err := nodeParamValue(node.Op, name, typ, node.Params[name])
		if err != nil {
			return nil, OpEffect{}, err
		}
		values[name] = value
	}
	str := func(name string) string { v, _ := values[name].(string); return v }
	num := func(name string) int { v, _ := values[name].(int); return v }
	if surface == OpSurfaceCard {
		return op, OpEffect{Card: &domain.CardEffect{Kind: kind, Amount: num("amount"), Target: str("target"), Text: str("text"), Trigger: node.Trigger}, Node: node}, nil
	}
	optional, _ := values["optional"].(bool)
	return op, OpEffect{Block: &domain.BlockEffect{Kind: kind, Amount: num("amount"), Target: str("target"), Text: str("text"), MarkerThreshold: num("markerThreshold"), MinimumControlledPawns: num("minimumControlledPawns"), Optional: optional, Scope: str("scope")}, Node: node}, nil
}

// resolveEffectNode resolves one vocabulary node in ctx: a primitive through its bound op on the
// descriptor nodeEffect builds, a composer through its own resolver. A node whose `when` does not hold
// in ctx resolves to nil without running its op (T-DATA-013). Mirror: resolveEffectNode in effects.ts.
func resolveEffectNode(ctx *OpContext, node *domain.EffectNode) (*EffectResolution, error) {
	op, effect, err := nodeEffect(ctx.Surface, node)
	if err != nil {
		return nil, err
	}
	if ok, err := conditionHolds(ctx, node); err != nil || !ok {
		return nil, err
	}
	return op.Resolve(ctx, effect)
}

// composerSteps decodes a composer node's node params (op.NodeParams, in order) into child nodes:
// each must be a non-empty array of nodes, and a composer takes no other params in Phase 4.
// Mirror: composerSteps in effects.ts.
func composerSteps(op *OpDef, node *domain.EffectNode) ([]*domain.EffectNode, error) {
	allowed := map[string]bool{}
	for _, name := range op.NodeParams {
		allowed[name] = true
	}
	names := make([]string, 0, len(node.Params))
	for name := range node.Params {
		names = append(names, name)
	}
	sort.Strings(names)
	for _, name := range names {
		if !allowed[name] {
			return nil, fmt.Errorf("composer %q has no param %q", op.ID, name)
		}
	}
	out := []*domain.EffectNode{}
	for _, name := range op.NodeParams {
		var items []json.RawMessage
		if raw, ok := node.Params[name]; !ok || json.Unmarshal(raw, &items) != nil || len(items) == 0 {
			return nil, fmt.Errorf("composer %q needs a non-empty %s list of effect nodes", op.ID, name)
		}
		for _, item := range items {
			child, err := domain.DecodeEffectNode(item)
			if err != nil {
				return nil, fmt.Errorf("composer %q %s: %w", op.ID, name, err)
			}
			out = append(out, child)
		}
	}
	return out, nil
}

func PlaceNeutralPawn(s *domain.GameState, gd *domain.GameData, coord domain.Coord, pawnID string) (*EffectResolution, error) {
	if s.RulesVersion == "" {
		return nil, fmt.Errorf("neutral block placement requires source rules")
	}
	var spaces []domain.Space
	if placed := s.Cybernet.At(coord); placed != nil {
		if block, ok := gd.BlockByID(placed.BlockID); ok {
			for _, space := range block.Spaces {
				if space.Type == "pawn" && space.PawnID == pawnID {
					spaces = append(spaces, space)
				}
			}
		}
	}
	if _, ok := gd.PawnByID(pawnID); pawnID == "" || !ok || len(spaces) != 1 {
		return nil, fmt.Errorf("neutral placement requires one matching printed pawn space and a known pawn")
	}
	if s.Cybernet.PawnByID(pawnID) != nil || !containsString(s.Reserve, pawnID) || containsString(s.Eliminated, pawnID) || containsString(s.OutOfGame, pawnID) {
		return nil, fmt.Errorf("neutral placement requires the physical pawn in reserve")
	}
	cards := []domain.ControlCardState{}
	for _, card := range s.ControlCards {
		if card.Subject.Kind == "pawn" && card.Subject.ID == pawnID {
			cards = append(cards, card)
		}
	}
	if len(cards) != 1 || cards[0].OwnerID != "" || cards[0].Zone != "common" {
		return nil, fmt.Errorf("neutral placement requires its physical control card in the common area")
	}
	if err := CanEndOn(gd, s.Cybernet, coord, spaces[0].ID, pawnID); err != nil {
		return nil, err
	}
	pawn := &domain.PawnOnBoard{PawnID: pawnID, Coord: coord, SpaceID: spaces[0].ID}
	kept := []string{}
	for _, id := range s.Reserve {
		if id != pawnID {
			kept = append(kept, id)
		}
	}
	s.Reserve = kept
	s.Cybernet.PlacePawn(pawn)
	SetPawnControl(s, pawnID, "")
	return &EffectResolution{Kind: "place-pawn", Pawn: pawn}, nil
}

func ApplyBlockEffect(s *domain.GameState, gd *domain.GameData, coord domain.Coord, effect *domain.BlockEffect, sinks ...*[]EngineEvent) (*EffectResolution, error) {
	return applyBlockEffectAt(s, gd, coord, "", effect, sinks...)
}

// applyBlockEffectAt is ApplyBlockEffect with the slot that triggered it ("" for a direct call).
func applyBlockEffectAt(s *domain.GameState, gd *domain.GameData, coord domain.Coord, trigger BlockEffectTrigger, effect *domain.BlockEffect, sinks ...*[]EngineEvent) (*EffectResolution, error) {
	if effect == nil || (effect.Kind == "" && effect.Node == nil) {
		return nil, nil
	}
	return applyTypedBlockEffect(s, gd, coord, trigger, effect, sinks...)
}

// applyBlockEffectAs runs the block's effect for a player who need not control it (Shipper).
func applyBlockEffectAs(s *domain.GameState, gd *domain.GameData, coord domain.Coord, trigger BlockEffectTrigger, actor string, events *[]EngineEvent) (*EffectResolution, error) {
	placed := s.Cybernet.At(coord)
	if placed == nil {
		return nil, nil
	}
	block, ok := gd.BlockByID(placed.BlockID)
	if !ok {
		return nil, nil
	}
	effect := block.Effects.InCybernet
	if trigger == BlockEffectUnderControl {
		effect = block.Effects.UnderControl
	}
	if effect == nil || effect.Kind == "" && effect.Node == nil {
		return nil, nil
	}
	return applyTypedBlockEffectAs(s, gd, coord, trigger, effect, actor, events)
}

func ApplyBlockEffectForTrigger(s *domain.GameState, gd *domain.GameData, coord domain.Coord, trigger BlockEffectTrigger, sinks ...*[]EngineEvent) (*EffectResolution, error) {
	placed := s.Cybernet.At(coord)
	if placed == nil {
		return nil, nil
	}
	block, ok := gd.BlockByID(placed.BlockID)
	if !ok {
		return nil, nil
	}
	switch trigger {
	case BlockEffectInCybernet:
		return applyBlockEffectAt(s, gd, coord, trigger, block.Effects.InCybernet, sinks...)
	case BlockEffectUnderControl:
		return applyBlockEffectAt(s, gd, coord, trigger, block.Effects.UnderControl, sinks...)
	default:
		return nil, nil
	}
}

// cardEffectsForTrigger lists the indices of the card's effects for trigger (absent: "on-play"), in order.
func cardEffectsForTrigger(gd *domain.GameData, cardID, trigger string) []int {
	card := cardByID(gd, cardID)
	if card == nil {
		return nil
	}
	out := []int{}
	for i, effect := range card.Effects {
		if cardEffectTrigger(effect) == trigger {
			out = append(out, i)
		}
	}
	return out
}

// applyCardEffect dispatches one authored card effect through the op registry (ADR-0027).
// A delegated kind is skipped (none since T-DATA-023: card gain-target-control is bound to its op, which
// resolves nothing on the card surface); any other kind with no bound op (reserved or unknown) fails closed
// (T-DATA-009).
// A vocabulary node resolves through resolveEffectNode (T-DATA-011), addressed by the effect's index (T-DATA-014).
func applyCardEffect(s *domain.GameState, gd *domain.GameData, playerID, cardID, trigger string, coord *domain.Coord, index int, effect domain.CardEffect) (*EffectResolution, error) {
	ctx := &OpContext{State: s, Data: gd, Surface: OpSurfaceCard, Trigger: trigger, SourceID: cardID, Actor: playerID, Coord: coord, Address: cardEffectAddress(cardID, trigger, index), Events: phaseEventSink(nil)}
	if effect.Node != nil {
		return resolveEffectNode(ctx, effect.Node)
	}
	op := boundOp(OpSurfaceCard, effect.Kind)
	if op == nil {
		if delegatedOpKinds[opBindingKey{OpSurfaceCard, effect.Kind}] != "" {
			return nil, nil
		}
		return nil, fmt.Errorf("unsupported card effect %q", effect.Kind)
	}
	return op.Resolve(ctx, OpEffect{Card: &effect})
}

// ApplyCardEffectsForTrigger resolves the card's effects for trigger in order. An effect that opens an
// effect choice defers the trigger's later effects on the effect continuation stack (T-DATA-024).
func ApplyCardEffectsForTrigger(s *domain.GameState, gd *domain.GameData, playerID, cardID, trigger string, coord *domain.Coord) ([]*EffectResolution, error) {
	return applyCardEffectsFrom(s, gd, playerID, cardID, trigger, coord, 0)
}
