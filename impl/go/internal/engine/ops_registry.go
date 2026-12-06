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

// OpBinding maps one data discriminator (surface, kind) to an op. Triggers are the slots
// content may use it in; validateDeclaredOps enforces them for block slots (T-DATA-009).
type OpBinding struct {
	Surface  OpSurface
	Kind     string
	Triggers []string
}

// OpEffect is the authored effect, exactly one field set. Pointers are loaded data: never mutate.
type OpEffect struct {
	Block *domain.BlockEffect
	Card  *domain.CardEffect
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
	Bindings []OpBinding
	Eligible func(q OpEligibility) bool                           // nil: never eligible (T-DATA-006)
	Demand   func(s *domain.GameState, e *domain.BlockEffect) int // reserve counters the placement awards (T-DATA-006)
	Resolve  func(ctx *OpContext, e OpEffect) (*EffectResolution, error)
	file     string // basename of the registering file, checked by TestOpRegistryMatchesCatalog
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
	case def.ID == "" || def.Resolve == nil || len(def.Bindings) == 0:
		return fmt.Errorf("op %q needs an id, a resolver and at least one binding", def.ID)
	case def.Status != OpImplemented && def.Status != OpBlocked:
		return fmt.Errorf("op %q has unsupported status %q", def.ID, def.Status)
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
			if boundOp(OpSurfaceCard, e.Kind) == nil && delegatedOpKinds[opBindingKey{OpSurfaceCard, e.Kind}] == "" {
				return fmt.Errorf("unsupported card effect %q", e.Kind)
			}
		}
	}
	return nil
}
