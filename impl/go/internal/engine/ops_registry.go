package engine

import (
	"encoding/json"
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
	// OpSurfaceAttachPhase is an attached card's beginning/end phase effect (card attach.phaseEffects):
	// drainPhaseEffects resolves each pending effect through its bound op (surface hook, T-DATA-017).
	OpSurfaceAttachPhase OpSurface = "attach-phase"
	// OpSurfacePawnPhase is a pawn's native beginning phase effect (pawn phaseEffects, Gynoid):
	// drainPhaseEffects resolves each pawn-sourced pending effect through its bound op (surface hook, T-DATA-018).
	OpSurfacePawnPhase OpSurface = "pawn-phase"
	// OpSurfaceSpaceEffect is a block space's stop effect (block spaces[].effect, Antro): OfferSpaceEffect
	// resolves the effect of the space a pawn stopped on through its bound op (surface hook, T-DATA-019).
	OpSurfaceSpaceEffect OpSurface = "space-effect"
	// OpSurfaceSpaceModifier is a block space's continuous modifier (block spaces[].modifier): the defense
	// profile, hand size, attack skulls and Icebreaker ICE dice ask the op bound to the modifier's kind through
	// querySpaceModifier (surface hook, T-DATA-020). Its ops answer queries (OpDef.Query) and resolve no effect.
	OpSurfaceSpaceModifier OpSurface = "space-modifier"
	// OpSurfaceEliminationPrevention is an attached card's elimination prevention (card attach.eliminationPrevention,
	// Dummy): offerEliminationPrevention opens the replacement window through the op bound to its kind, which
	// answers its own choice (surface hook, T-DATA-021).
	OpSurfaceEliminationPrevention OpSurface = "elimination-prevention"
	// OpSurfaceControlMarker is a pawn's control-marker effect (pawn controlMarkerEffect, Idoru): GainPawnControl
	// places the new controller's marker through the op bound to its kind once control changes (surface hook,
	// T-DATA-022).
	OpSurfaceControlMarker OpSurface = "control-marker"
	// OpSurfaceCardAttach is an attached card's attachment-time effect (card effects with trigger on-attach, Virus):
	// attaching a pawn or enemy card resolves each on-attach effect through the op bound to its kind (surface hook,
	// T-DATA-023).
	OpSurfaceCardAttach OpSurface = "card-attach"
	// OpSurfaceControlCardPhase is a held block control card's beginning phase effect (control card
	// phaseEffects, Google ex Machina): drainPhaseEffects resolves each card-sourced pending effect through its
	// bound op, and ResolveControlCardPhase answers its choice (surface hook, SR-BOARD-029).
	OpSurfaceControlCardPhase OpSurface = "control-card-phase"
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
// on a decision. A composer step may suspend only through an effect choice, whose remainder the effect
// continuation stack resumes (T-DATA-024).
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

// OpEffect is the authored effect. Exactly one of Block, Card, Phase, Space, Prevention, ControlMarker and
// CardAttach is set for a primitive; Node is set as well when the effect was authored as a vocabulary node (Block/Card is then the
// legacy descriptor nodeEffect built from it), and alone for a composer. Phase is the pending attach-phase
// effect (its authored descriptor plus the pawn and card carrying it, T-DATA-017) or the pending
// pawn-phase effect (its native descriptor plus the source pawn, T-DATA-018). Space is the stop effect of
// the space a pawn stopped on (T-DATA-019). Prevention is the elimination prevention of the pawn about to be
// eliminated (T-DATA-021). ControlMarker is the control-marker effect of the pawn whose control changed
// (T-DATA-022). CardAttach is the on-attach effect of the card just attached to a pawn (T-DATA-023). Pointers
// are loaded data or a copy of the pending effect: never mutate.
type OpEffect struct {
	Block         *domain.BlockEffect
	Card          *domain.CardEffect
	Node          *domain.EffectNode
	Phase         *domain.PendingEffect
	Space         *OpSpaceStop
	Prevention    *OpPrevention
	ControlMarker *OpControlMarker
	CardAttach    *OpCardAttach
}

// OpSpaceStop is the space-effect surface's effect (T-DATA-019): the authored stop effect of the space a
// pawn stopped on, the stopping pawn and the space id. OpContext.SourceID is the block holding the space and
// OpContext.Coord its coordinate. Effect is nil only when an open choice's space no longer resolves; the op
// choice re-validates the stop before it acts. Mirror: OpSpaceStop in ops-define.ts.
type OpSpaceStop struct {
	Effect  *domain.SpaceEffect
	PawnID  string
	SpaceID string
}

// OpPrevention is the elimination-prevention surface's effect (T-DATA-021): the authored prevention of the first
// attached prevention card, the pawn about to be eliminated, the elimination cause and every attached card whose
// prevention kind has a bound op (PreventionCards). OpContext.SourceID is that first card and OpContext.Actor
// the pawn's controller; there is no coordinate. Effect is nil only when an open choice's card no longer
// resolves; the op choice re-validates the card before it acts. Mirror: OpPrevention in ops-define.ts.
type OpPrevention struct {
	Effect  *domain.EliminationPrevention
	PawnID  string
	Cause   string
	CardIDs []string
}

// OpControlMarker is the control-marker surface's effect (T-DATA-022): the authored control-marker effect of the
// pawn whose control changed and the one physical control card of that pawn. OpContext.SourceID is the pawn and
// OpContext.Actor the player gaining control; there is no coordinate. GainPawnControl has already checked the
// card, the marker supply and any previous allocation, returned that allocation and changed control.
// Mirror: OpControlMarker in ops-define.ts.
type OpControlMarker struct {
	Effect *domain.ControlMarkerEffect
	CardID string
}

// OpCardAttach is the card-attach surface's effect (T-DATA-023): the authored on-attach effect of the card just
// attached and the pawn it was attached to. OpContext.SourceID is the card and OpContext.Actor the attaching player;
// there is no coordinate. The attach path has already checked the attachment (including SupportsAttachmentTiming),
// paid its cost and added the card to the pawn's attachments. Mirror: OpCardAttach in ops-define.ts.
type OpCardAttach struct {
	Effect *domain.CardEffect
	PawnID string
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
	// Address is the node address of the effect node being resolved,
	// "<surface>:<recordId>:<trigger>#<json-pointer>" (effect_choice.go): set for a block slot or card
	// effect and passed down to composer children with their own pointer; "" for a direct ApplyBlockEffect
	// and for a legacy descriptor. An effect choice records it to re-resolve its node (T-DATA-014).
	Address string
}

// RNG is the only randomness an op may use. Migrated ops keep reading State.RNG verbatim.
func (c *OpContext) RNG() *domain.RNG { return c.State.RNG }

// OpEligibility asks whether an op's effect may appear in official content for a use ("search").
type OpEligibility struct {
	Use    string
	Block  *domain.Block
	Effect *domain.BlockEffect
}

// OpQueryName names a continuous query a space-modifier op may answer (T-DATA-020): the engine value the
// modifier of the space a pawn occupies feeds. Mirror: OpQueryName in ops-define.ts.
type OpQueryName string

const (
	OpQueryDefenseProfile OpQueryName = "defense-profile" // DefenseProfile: the pawn's defense dice
	OpQueryHandSize       OpQueryName = "hand-size"       // HandSizeProfileFor: the controller's space hand-size total
	OpQueryAttackSkulls   OpQueryName = "attack-skulls"   // EffectiveAttackSkulls: skulls added to the pawn's attack
	OpQueryIceDice        OpQueryName = "ice-dice"        // spaceIceModifierAmount: the target's ICE dice change
)

// OpQuery asks a space-modifier op one query about the modifier of the space a pawn occupies (T-DATA-020).
// Modifier is loaded data and never nil: never mutate it. Dice is set only for OpQueryDefenseProfile: the
// caller's working copy of the pawn's defense dice, which the answer may update in place and return.
// Mirror: OpQuery in ops-define.ts.
type OpQuery struct {
	Name     OpQueryName
	Modifier *domain.SpaceModifier
	Dice     []domain.DefenseDie
}

// OpQueryResult answers an OpQuery. Answered is false (the zero result) when the op does not answer the
// query; then the caller adds nothing. Amount is the contribution of a hand-size, attack-skulls or ice-dice
// answer; Dice is the defense-profile answer. Mirror: OpQueryResult in ops-define.ts.
type OpQueryResult struct {
	Answered bool
	Amount   int
	Dice     []domain.DefenseDie
}

// OpChoice answers one PendingChoice kind that an op's Resolve opens (surface hooks, T-DATA-017). The
// surface owns the shell around it: ResolvePhaseChoice (attach-phase), ResolvePawnTheft (pawn-phase,
// T-DATA-018), ResolveSpaceEffect (space-effect, T-DATA-019) or ResolveEliminationChoice (elimination-prevention,
// T-DATA-021) checks the choice is current, runs Resolve on the effect that opened it and retires that effect or
// choice; the phase then resumes. applyPendingChoice
// reaches the shell through resolveOpChoice before its legacy chain. Mirror: OpChoice in ops-define.ts.
type OpChoice struct {
	// Targets lists the destination spaces offered with the open choice (AvailableActions); nil: none.
	Targets func(s *domain.GameState, gd *domain.GameData) []SpaceRef
	// Responses lists the legal responses to the open choice; when set, AvailableActions offers the choice
	// with exactly these responses (steal-card, T-DATA-018; space-discard, T-DATA-019; prevent-elimination,
	// T-DATA-021), or no options when it errors; nil: none.
	Responses func(s *domain.GameState, gd *domain.GameData) ([]Action, error)
	// Resolve applies the chooser's response a to the open choice; an error rejects the response atomically.
	Resolve func(ctx *OpContext, e OpEffect, choice *domain.PendingChoice, a Action) (OpChoiceOutcome, error)
}

// OpChoiceOutcome is what the surface shell does after an OpChoice resolves.
type OpChoiceOutcome struct {
	// StoppedPawn is a pawn that ended a normal move: its space effect is offered once the effect retires.
	StoppedPawn string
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
	// ValidatesNodes mirrors the catalog validatesNodes: the owning whole-block validator also checks the op as an
	// effect node or composer step, so it may be authored as one.
	ValidatesNodes bool
	// NodeParams are a composer's params holding child nodes (catalog nodeParams), e.g. ["steps"].
	NodeParams []string
	// ActorScoped mirrors the catalog actorScoped: the op reads the actor from OpContext.Actor only, so a
	// composer that iterates a selector (for-each) may rebind the actor per iteration (T-DATA-013).
	ActorScoped bool
	// Selectors are the node target selectors the op accepts, sorted (catalog selectors). An op with
	// selectors requires a node target from them; any other op takes no target (T-DATA-013). Composers only.
	Selectors []string
	Bindings  []OpBinding
	Eligible  func(q OpEligibility) bool // nil: never eligible (T-DATA-006)
	// Demand is the reserve counters the effect awards: the block placement preview reads it for a bound
	// block kind (T-DATA-006) and for-each sums it over its iterations before mutating (T-DATA-013).
	Demand  func(s *domain.GameState, e OpEffect) int
	Resolve func(ctx *OpContext, e OpEffect) (*EffectResolution, error)
	// Choices answer the PendingChoice kinds Resolve opens, keyed by kind (catalog `choice`). Only ops on a
	// surface whose hook routes choices through the registry declare them (attach-phase, T-DATA-017;
	// pawn-phase, T-DATA-018; space-effect, T-DATA-019; elimination-prevention, T-DATA-021).
	Choices map[string]OpChoice
	// Query answers the continuous queries of a space-modifier op (T-DATA-020); its Resolve is resolveQueryOp.
	// Exactly the ops bound on space-modifier declare it, and they are primitives that never suspend and open
	// no choice (opIndex.add). It must not mutate state.
	Query func(q OpQuery) OpQueryResult
	file  string // basename of the registering file, checked by TestOpRegistryMatchesCatalog
}

type opBindingKey struct {
	surface OpSurface
	kind    string
}

type opIndex struct {
	ops      map[string]*OpDef
	bindings map[opBindingKey]*OpDef
	choices  map[string]*OpDef // PendingChoice kind -> the op whose Choices answer it
}

func newOpIndex() *opIndex {
	return &opIndex{ops: map[string]*OpDef{}, bindings: map[opBindingKey]*OpDef{}, choices: map[string]*OpDef{}}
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
	case def.Class == OpPrimitive && len(def.Selectors) > 0:
		return fmt.Errorf("op %q is a primitive and cannot take target selectors", def.ID)
	case def.Query != nil && (def.Class != OpPrimitive || def.Suspends != OpSuspendsNever || len(def.Choices) > 0):
		return fmt.Errorf("op %q answers queries: it must be a primitive that never suspends and opens no choice", def.ID)
	case x.ops[def.ID] != nil:
		return fmt.Errorf("duplicate op %q", def.ID)
	}
	d := def
	for _, b := range d.Bindings {
		if (b.Surface == OpSurfaceSpaceModifier) != (d.Query != nil) {
			return fmt.Errorf("op %q binds %s/%s: space-modifier kinds bind only query ops, and query ops bind only space-modifier kinds", d.ID, b.Surface, b.Kind)
		}
		if x.bindings[opBindingKey{b.Surface, b.Kind}] != nil {
			return fmt.Errorf("op %q rebinds %s/%s", d.ID, b.Surface, b.Kind)
		}
	}
	kinds := make([]string, 0, len(d.Choices))
	for kind := range d.Choices {
		kinds = append(kinds, kind)
	}
	sort.Strings(kinds)
	for _, kind := range kinds {
		switch {
		case kind == "" || d.Choices[kind].Resolve == nil:
			return fmt.Errorf("op %q choice %q needs a kind and a resolver", d.ID, kind)
		case x.choices[kind] != nil:
			return fmt.Errorf("op %q reopens choice %q", d.ID, kind)
		}
	}
	for _, b := range d.Bindings {
		x.bindings[opBindingKey{b.Surface, b.Kind}] = &d
	}
	for _, kind := range kinds {
		x.choices[kind] = &d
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
// Empty since T-DATA-023: card gain-target-control, the last one, is bound to its op.
var delegatedOpKinds = map[opBindingKey]string{}

// boundOp returns the op bound to (surface, kind), or nil for reserved, delegated and unknown kinds.
func boundOp(surface OpSurface, kind string) *OpDef {
	return builtinOps.bindings[opBindingKey{surface, kind}]
}

// choiceOp returns the op whose Choices answer PendingChoice kind and that choice, or nil and the zero
// OpChoice for a kind no op answers (still resolved by its legacy path in applyPendingChoice).
func choiceOp(kind string) (*OpDef, OpChoice) {
	op := builtinOps.choices[kind]
	if op == nil {
		return nil, OpChoice{}
	}
	return op, op.Choices[kind]
}

// resolveQueryOp is the Resolve of every query op (space-modifier, T-DATA-020): a space modifier is a
// continuous query answered through OpDef.Query, and no dispatcher resolves it as an effect.
// Mirror: resolveQueryOp in ops-define.ts.
func resolveQueryOp(*OpContext, OpEffect) (*EffectResolution, error) {
	return nil, fmt.Errorf("a query op resolves no effect")
}

// querySpaceModifier asks the op bound to modifier's kind on the space-modifier surface the query name
// (T-DATA-020), passing dice for OpQueryDefenseProfile. The zero result (not answered) means no modifier, a
// kind with no bound op, or an op that answers another query. Mirror: querySpaceModifier in ops-registry.ts.
func querySpaceModifier(name OpQueryName, modifier *domain.SpaceModifier, dice []domain.DefenseDie) OpQueryResult {
	if modifier == nil {
		return OpQueryResult{}
	}
	op := boundOp(OpSurfaceSpaceModifier, modifier.Kind)
	if op == nil || op.Query == nil {
		return OpQueryResult{}
	}
	return op.Query(OpQuery{Name: name, Modifier: modifier, Dice: dice})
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

// PredicateDef is one registered `when` predicate (T-DATA-013): a node condition {test, params} names
// it by id. Registered from its own predicate_<snake_id>.go file; the registry must equal the catalog
// `predicates` (TestPredicateRegistryMatchesCatalog). Mirror: PredicateDef in impl/ts/src/engine/ops-define.ts.
type PredicateDef struct {
	ID string
	// Params are the catalog predicate params property names, sorted: the only params a condition may set.
	Params []string
	// Check rejects invalid param values (names outside Params are rejected before it runs), returning
	// the message tail after `effect node op "<op>" when "<id>" `.
	Check func(params map[string]json.RawMessage) error
	// Test evaluates the predicate in ctx on params Check accepted. It must not mutate state.
	Test func(ctx *OpContext, params map[string]json.RawMessage) bool
	file string // basename of the registering file, checked by TestPredicateRegistryMatchesCatalog
}

// builtinPredicates is filled only by init() in predicate_*.go and is read-only afterwards.
var builtinPredicates = map[string]*PredicateDef{}

// addPredicate is pure over index so tests can exercise it on a fresh map.
func addPredicate(index map[string]*PredicateDef, def PredicateDef) error {
	switch {
	case def.ID == "" || def.Check == nil || def.Test == nil:
		return fmt.Errorf("predicate %q needs an id, a check and a test", def.ID)
	case index[def.ID] != nil:
		return fmt.Errorf("duplicate predicate %q", def.ID)
	}
	d := def
	index[d.ID] = &d
	return nil
}

// registerPredicate is called only from init() in predicate_<snake_id>.go; a bad registration panics.
func registerPredicate(def PredicateDef) {
	if _, file, _, ok := runtime.Caller(1); ok {
		def.file = filepath.Base(file)
	}
	if err := addPredicate(builtinPredicates, def); err != nil {
		panic("registerPredicate: " + err.Error())
	}
}

// registeredPredicate returns the registered predicate with id, or nil.
func registeredPredicate(id string) *PredicateDef {
	return builtinPredicates[id]
}

// registeredPredicates lists every registered predicate sorted by id.
func registeredPredicates() []*PredicateDef {
	out := make([]*PredicateDef, 0, len(builtinPredicates))
	for _, p := range builtinPredicates {
		out = append(out, p)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out
}

// checkCondition rejects a `when` condition on a node naming op that the engine cannot evaluate: an
// unregistered predicate, a param it does not take (sorted), or an invalid param value (its Check).
// Mirror: checkCondition in impl/ts/src/engine/ops-registry.ts.
func checkCondition(op string, cond *domain.EffectCondition) (*PredicateDef, error) {
	p := registeredPredicate(cond.Test)
	if p == nil {
		return nil, fmt.Errorf("effect node op %q has a when condition %q, but no such predicate is registered", op, cond.Test)
	}
	names := make([]string, 0, len(cond.Params))
	for name := range cond.Params {
		names = append(names, name)
	}
	sort.Strings(names)
	for _, name := range names {
		if !slices.Contains(p.Params, name) {
			return nil, fmt.Errorf("effect node op %q when %q takes no param %q", op, p.ID, name)
		}
	}
	if err := p.Check(cond.Params); err != nil {
		return nil, fmt.Errorf("effect node op %q when %q %s", op, p.ID, err.Error())
	}
	return p, nil
}

// conditionHolds evaluates node's `when` in ctx; a node without one always holds.
func conditionHolds(ctx *OpContext, node *domain.EffectNode) (bool, error) {
	if node.When == nil {
		return true, nil
	}
	p, err := checkCondition(node.Op, node.When)
	if err != nil {
		return false, err
	}
	return p.Test(ctx, node.When.Params), nil
}

// composerStepError rejects a composer step op the composer cannot run: one that can suspend other than
// through an effect choice (`choice`, `optional`), whose remainder the effect continuation stack resumes
// (T-DATA-024; no other suspension resumes a composer), or, under a composer that iterates a selector and
// rebinds the actor per iteration (for-each), one that is not actor-scoped (T-DATA-013).
func composerStepError(parent, step *OpDef) error {
	_, effectChoice := effectChoiceComposers[step.ID]
	switch {
	case step.Suspends != OpSuspendsNever && !effectChoice:
		return fmt.Errorf("composer %q step op %q suspends (%s); a composer step may suspend only through an effect choice", parent.ID, step.ID, step.Suspends)
	case len(parent.Selectors) > 0 && !step.ActorScoped:
		return fmt.Errorf("composer %q step op %q is not actor-scoped; its steps run once per selected actor", parent.ID, step.ID)
	}
	return nil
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
// effect kind that is neither bound nor delegated. A suspending card effect node may precede other effects
// for its trigger, and a block underControl effect choice may coexist with card on-icebreak effects: the
// effect continuation stack defers what follows (T-DATA-024). Card triggers are not checked here: attachment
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

// cardEffectTrigger is a card effect's trigger, "on-play" when absent.
func cardEffectTrigger(e domain.CardEffect) string {
	if e.Trigger == "" {
		return "on-play"
	}
	return e.Trigger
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
// rejects: an unregistered op; a composer step the composer cannot run (composerStepError: it can
// suspend, or it is not actor-scoped under for-each); a trigger on a block slot node or on a composer
// step; an effect choice (`choice`, `optional`) on a block slot other than underControl
// (effectChoiceSlotError, T-DATA-014) or, on a block, under a for-each (it would ask each selected actor
// instead of the block's controller, T-DATA-024); a `when` the engine cannot evaluate or a `target` outside the op's selectors (nodeEffect,
// T-DATA-013); a primitive not bound on the surface, or (block) not bound on the slot; a primitive owned by a
// whole-block constructor validator, which reads the legacy slot descriptor and so cannot police a
// node (the ops it owns re-read that descriptor when they resolve); a primitive bound on card-attach
// (gain-target-control, T-DATA-023), whose effect resolves only through the attach path, which reads
// the legacy card kind, so a node would pass construction and then silently do nothing; and params the
// descriptor adapter (nodeEffect) rejects. Mirror: validateEffectNode in impl/ts/src/engine/ops-registry.ts.
func validateEffectNode(surface OpSurface, trigger string, node *domain.EffectNode, parent *OpDef) error {
	op := registeredOp(node.Op)
	if op == nil {
		return fmt.Errorf("unsupported effect op %q", node.Op)
	}
	if parent != nil {
		if err := composerStepError(parent, op); err != nil {
			return err
		}
	}
	switch {
	case parent != nil && node.Trigger != "":
		return fmt.Errorf("composer %q step op %q must not carry a trigger", parent.ID, op.ID)
	case parent == nil && surface == OpSurfaceBlock && node.Trigger != "":
		return fmt.Errorf("block slot effect node op %q must not carry a trigger", op.ID)
	}
	if err := effectChoiceSlotError(op, surface, trigger); err != nil {
		return err
	}
	if _, effectChoice := effectChoiceComposers[op.ID]; effectChoice && surface == OpSurfaceBlock && parent != nil && len(parent.Selectors) > 0 {
		return fmt.Errorf("composer %q under %q would ask each selected actor, but a block effect choice asks the source block's controller", op.ID, parent.ID)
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
	if name := blockValidatorOwning(op.ID); name != "" && !op.ValidatesNodes {
		return fmt.Errorf("op %q is policed by the whole-block validator %s and cannot be authored as an effect node yet", op.ID, name)
	}
	if opBindingKind(op, OpSurfaceCardAttach) != "" {
		return fmt.Errorf("op %q resolves only when its card is attached and cannot be authored as an effect node", op.ID)
	}
	return nil
}
