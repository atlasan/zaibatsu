package engine

import (
	"fmt"
	"path/filepath"
	"runtime"
	"slices"
	"sort"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect-op registry (ADR-0027). Each content effect discriminator (surface, kind) that the
// engine executes is bound to one op, registered from its own op_<snake_id>.go file. The
// registry must equal spec/engine/ops.json (TestOpRegistryMatchesCatalog); the engine never
// reads that catalog at runtime. Mirror: impl/ts/src/engine/ops-registry.ts.

// OpSurface is a content surface whose effect discriminators dispatch through the op registry.
type OpSurface string

const (
	OpSurfaceBlock OpSurface = "block"
	OpSurfaceCard  OpSurface = "card"
)

// OpStatus mirrors spec/engine/ops.json. "planned" ops are catalogued and never registered.
type OpStatus string

const (
	OpImplemented OpStatus = "implemented" // Resolve applies the effect
	OpBlocked     OpStatus = "blocked"     // Resolve always rejects: the rule is unresolved
)

// OpClass mirrors the catalog `class`: a primitive is reached through its (surface, kind) bindings
// and its node form; a composer has no binding and is reached only as a vocabulary node (T-DATA-011).
type OpClass string

const (
	OpPrimitive OpClass = "primitive"
	OpComposer  OpClass = "composer"
)

// OpSuspension mirrors the catalog `suspends`: whether resolving the op can leave the game waiting
// on a decision. Composer steps must be OpSuspendsNever (no continuation stack yet, T-DATA-024).
type OpSuspension string

const (
	OpSuspendsNever         OpSuspension = "never"          // resolves completely in one call
	OpSuspendsPendingChoice OpSuspension = "pending-choice" // opens a PendingChoice answered later
	OpSuspendsBatch         OpSuspension = "batch"          // opens a simultaneous off-turn batch
)

// OpBinding maps one data discriminator (surface, kind) to an op. Triggers are the slots
// content may use it in; validateDeclaredOps enforces them for block slots (T-DATA-009).
type OpBinding struct {
	Surface  OpSurface
	Kind     string
	Triggers []string
}

// OpEffect is the authored effect. Exactly one of Block and Card is set for a primitive; Node is
// set as well when the effect was authored as a vocabulary node (Block/Card is then the legacy
// descriptor nodeEffect built from it), and alone for a composer. Pointers are loaded data: never mutate.
type OpEffect struct {
	Block *domain.BlockEffect
	Card  *domain.CardEffect
	Node  *domain.EffectNode
}

// Target is the authored target of whichever effect is set.
func (e OpEffect) Target() string {
	switch {
	case e.Block != nil:
		return e.Block.Target
	case e.Card != nil:
		return e.Card.Target
	}
	return ""
}

// OpContext is everything a resolver may read or write; there is no other channel.
type OpContext struct {
	State    *domain.GameState
	Data     *domain.GameData
	Surface  OpSurface
	Trigger  string         // block: "inCybernet" | "underControl" | "" (direct ApplyBlockEffect); card: caller trigger
	SourceID string         // block id under Coord, or the card id
	Actor    string         // block: owner of the placed block ("" if none); card: the playing player
	Coord    *domain.Coord  // block: always set; card: caller-supplied, may be nil
	Events   *[]EngineEvent // never nil: phaseEventSink(sinks), computed once per dispatch
}

// RNG is the only randomness an op may use. Migrated ops keep reading State.RNG verbatim.
func (c *OpContext) RNG() *domain.RNG { return c.State.RNG }

// OpEligibility asks whether an op's effect may appear in official content for a use ("search").
type OpEligibility struct {
	Use    string
	Block  *domain.Block
	Effect *domain.BlockEffect
}

// OpDef is one registered effect op.
type OpDef struct {
	ID       string
	Status   OpStatus
	Class    OpClass      // catalog class; a composer has no bindings
	Suspends OpSuspension // catalog suspends
	// Params are the catalog params property names other than trigger, sorted: the only params a
	// vocabulary node naming this op may set (nodeEffect), so a node cannot carry a descriptor field
	// the op does not take (a misplaced field the whole-block validators would reject in a legacy slot).
	Params []string
	// NodeParams are a composer's params holding child nodes (catalog nodeParams), e.g. ["steps"].
	NodeParams []string
	Bindings   []OpBinding
	Eligible   func(q OpEligibility) bool                           // nil: never eligible (T-DATA-006)
	Demand     func(s *domain.GameState, e *domain.BlockEffect) int // reserve counters the placement awards (T-DATA-006)
	Resolve    func(ctx *OpContext, e OpEffect) (*EffectResolution, error)
	file       string // basename of the registering file, checked by TestOpRegistryMatchesCatalog
}

type opBindingKey struct {
	surface OpSurface
	kind    string
}

type opIndex struct {
	ops      map[string]*OpDef
	bindings map[opBindingKey]*OpDef
}

func newOpIndex() *opIndex {
	return &opIndex{ops: map[string]*OpDef{}, bindings: map[opBindingKey]*OpDef{}}
}

// builtinOps is filled only by init() in op_*.go and is read-only afterwards (no lock needed).
// Package-level var initialisers must never call boundOp: init() has not run yet.
var builtinOps = newOpIndex()

// add is pure over the receiver so tests can exercise it on a fresh index without touching builtinOps.
func (x *opIndex) add(def OpDef) error {
	switch {
	case def.ID == "" || def.Resolve == nil || (def.Class != OpComposer && len(def.Bindings) == 0):
		return fmt.Errorf("op %q needs an id, a resolver and at least one binding", def.ID)
	case def.Status != OpImplemented && def.Status != OpBlocked:
		return fmt.Errorf("op %q has unsupported status %q", def.ID, def.Status)
	case def.Class != OpPrimitive && def.Class != OpComposer:
		return fmt.Errorf("op %q has unsupported class %q", def.ID, def.Class)
	case def.Suspends != OpSuspendsNever && def.Suspends != OpSuspendsPendingChoice && def.Suspends != OpSuspendsBatch:
		return fmt.Errorf("op %q has unsupported suspension %q", def.ID, def.Suspends)
	case def.Class == OpComposer && (len(def.Bindings) > 0 || len(def.NodeParams) == 0):
		return fmt.Errorf("op %q is a composer: it takes node params and no bindings", def.ID)
	case def.Class == OpPrimitive && len(def.NodeParams) > 0:
		return fmt.Errorf("op %q is a primitive and cannot take node params", def.ID)
	case x.ops[def.ID] != nil:
		return fmt.Errorf("duplicate op %q", def.ID)
	}
	d := def
	for _, b := range d.Bindings {
		if x.bindings[opBindingKey{b.Surface, b.Kind}] != nil {
			return fmt.Errorf("op %q rebinds %s/%s", d.ID, b.Surface, b.Kind)
		}
	}
	for _, b := range d.Bindings {
		x.bindings[opBindingKey{b.Surface, b.Kind}] = &d
	}
	x.ops[d.ID] = &d
	return nil
}

// registerOp is called only from init() in op_<snake_id>.go; a bad registration panics so every test fails.
func registerOp(def OpDef) {
	if _, file, _, ok := runtime.Caller(1); ok {
		def.file = filepath.Base(file)
	}
	if err := builtinOps.add(def); err != nil {
		panic("registerOp: " + err.Error())
	}
}

// delegatedOpKinds are catalog bindings with disposition "delegated": resolved by another engine
// path (the value names it), never by the op registry. TestOpRegistryMatchesCatalog checks them.
var delegatedOpKinds = map[opBindingKey]string{{OpSurfaceCard, "gain-target-control"}: "attach"}

// boundOp returns the op bound to (surface, kind), or nil for reserved, delegated and unknown kinds.
func boundOp(surface OpSurface, kind string) *OpDef {
	return builtinOps.bindings[opBindingKey{surface, kind}]
}

// registeredOp returns the registered op with id, or nil (vocabulary nodes name ops by id).
func registeredOp(id string) *OpDef {
	return builtinOps.ops[id]
}

// registeredOps lists every registered op sorted by id.
func registeredOps() []*OpDef {
	out := make([]*OpDef, 0, len(builtinOps.ops))
	for _, op := range builtinOps.ops {
		out = append(out, op)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out
}

// opBindingAllows reports whether op's (surface, kind) binding lists trigger.
func opBindingAllows(op *OpDef, surface OpSurface, kind, trigger string) bool {
	for _, b := range op.Bindings {
		if b.Surface == surface && b.Kind == kind {
			return slices.Contains(b.Triggers, trigger)
		}
	}
	return false
}

// validateDeclaredOps fails closed on content the engine cannot execute (T-DATA-009): a block slot
// whose kind has no bound op (reserved or unknown) or whose binding does not list that slot, a
// legacy string-form block effect id (supported only by the provisional-v1 fixture), and a card
// effect kind that is neither bound nor delegated. Card triggers are not checked here: attachment
// timing stays governed by SupportsAttachmentTiming. NewGame calls it outside the regression
// fixture, in every mode. Mirror: validateDeclaredOps in impl/ts/src/engine/ops-registry.ts.
func validateDeclaredOps(gd *domain.GameData) error {
	for i := range gd.Blocks {
		b := &gd.Blocks[i]
		for _, slot := range []struct {
			trigger string
			e       *domain.BlockEffect
		}{{string(BlockEffectInCybernet), b.Effects.InCybernet}, {string(BlockEffectUnderControl), b.Effects.UnderControl}} {
			if slot.e == nil {
				continue
			}
			if slot.e.Node != nil {
				if err := validateEffectNode(OpSurfaceBlock, slot.trigger, slot.e.Node, nil); err != nil {
					return fmt.Errorf("block %s %s: %w", b.ID, slot.trigger, err)
				}
				continue
			}
			if slot.e.Kind == "" {
				return fmt.Errorf("legacy block effect id %q on %s is supported only by the provisional-v1 fixture", slot.e.ID, b.ID)
			}
			op := boundOp(OpSurfaceBlock, slot.e.Kind)
			if op == nil || !opBindingAllows(op, OpSurfaceBlock, slot.e.Kind, slot.trigger) {
				return fmt.Errorf("unsupported block effect %q on %s", slot.e.Kind, slot.trigger)
			}
		}
	}
	for _, card := range gd.Cards {
		for _, e := range card.Effects {
			if e.Node != nil {
				if err := validateEffectNode(OpSurfaceCard, e.Trigger, e.Node, nil); err != nil {
					return fmt.Errorf("card %s: %w", card.ID, err)
				}
				continue
			}
			if boundOp(OpSurfaceCard, e.Kind) == nil && delegatedOpKinds[opBindingKey{OpSurfaceCard, e.Kind}] == "" {
				return fmt.Errorf("unsupported card effect %q", e.Kind)
			}
		}
	}
	return nil
}

// blockValidatorOwning names the whole-block constructor validator that owns op id, or "".
func blockValidatorOwning(id string) string {
	for _, v := range blockContentValidators {
		if slices.Contains(v.Ops, id) {
			return v.Name
		}
	}
	return ""
}

// validateEffectNode fails closed on a vocabulary node the engine cannot execute (T-DATA-011), on
// surface in slot trigger (a card node's own trigger; card triggers are not checked, as for legacy
// card effects). parent is the composer whose step node is, or nil for a slot or card effect. It
// rejects: an unregistered op; a `when` or `target` (Phase 4); a trigger on a block slot node or on
// a composer step; a composer step that can suspend (no continuation stack yet, T-DATA-024); a
// primitive not bound on the surface, or (block) not bound on the slot; a primitive owned by a
// whole-block constructor validator, which reads the legacy slot descriptor and so cannot police a
// node (the ops it owns re-read that descriptor when they resolve); and params the descriptor
// adapter (nodeEffect) rejects. Mirror: validateEffectNode in impl/ts/src/engine/ops-registry.ts.
func validateEffectNode(surface OpSurface, trigger string, node *domain.EffectNode, parent *OpDef) error {
	op := registeredOp(node.Op)
	switch {
	case op == nil:
		return fmt.Errorf("unsupported effect op %q", node.Op)
	case parent != nil && op.Suspends != OpSuspendsNever:
		return fmt.Errorf("composer %q step op %q suspends (%s); composer steps must never suspend", parent.ID, op.ID, op.Suspends)
	case parent != nil && node.Trigger != "":
		return fmt.Errorf("composer %q step op %q must not carry a trigger", parent.ID, op.ID)
	case parent == nil && surface == OpSurfaceBlock && node.Trigger != "":
		return fmt.Errorf("block slot effect node op %q must not carry a trigger", op.ID)
	}
	if _, _, err := nodeEffect(surface, node); err != nil {
		return err
	}
	if op.Class == OpComposer {
		steps, err := composerSteps(op, node)
		if err != nil {
			return err
		}
		for _, step := range steps {
			if err := validateEffectNode(surface, trigger, step, op); err != nil {
				return err
			}
		}
		return nil
	}
	kind := opBindingKind(op, surface)
	if surface == OpSurfaceBlock && !opBindingAllows(op, surface, kind, trigger) {
		return fmt.Errorf("unsupported block effect op %q on %s", op.ID, trigger)
	}
	if name := blockValidatorOwning(op.ID); name != "" {
		return fmt.Errorf("op %q is policed by the whole-block validator %s and cannot be authored as an effect node yet", op.ID, name)
	}
	return nil
}
