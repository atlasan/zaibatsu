package engine

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

type catalogEvidence struct {
	Path     string `json:"path"`
	Contains string `json:"contains"`
}

type catalogOp struct {
	ID     string `json:"id"`
	Status string `json:"status"`
	// Class, Suspends and NodeParams describe how the op composes as a vocabulary node (T-DATA-011).
	Class      string   `json:"class"`
	Suspends   string   `json:"suspends"`
	NodeParams []string `json:"nodeParams"`
	// ActorScoped and Selectors describe how the op runs under a for-each (T-DATA-013).
	ActorScoped    bool     `json:"actorScoped"`
	ValidatesNodes bool     `json:"validatesNodes"`
	Selectors      []string `json:"selectors"`
	// Params is the op's params schema; its property names (minus trigger) must equal OpDef.Params.
	Params struct {
		Properties map[string]json.RawMessage `json:"properties"`
	} `json:"params"`
	Demand      bool `json:"demand"`
	Eligibility struct {
		Search *string `json:"search"`
	} `json:"eligibility"`
	Handlers *struct {
		Go string `json:"go"`
		TS string `json:"ts"`
	} `json:"handlers"`
	// Validator names the op's owning whole-block constructor validator (nil: none).
	Validator *struct {
		Go string `json:"go"`
		TS string `json:"ts"`
	} `json:"validator"`
	Tests struct {
		Go []catalogEvidence `json:"go"`
	} `json:"tests"`
	Vectors []catalogVector `json:"vectors"`
	// Choice is the PendingChoice kind the op opens (nil: none); an op answering it declares OpDef.Choices.
	Choice *string `json:"choice"`
}

// catalogVector is one shared op vector; both mirrors execute the same expectations (T-DATA-006).
type catalogVector struct {
	Name    string          `json:"name"`
	Surface string          `json:"surface"`
	Trigger string          `json:"trigger"`
	Effect  json.RawMessage `json:"effect"`
	Spaces  json.RawMessage `json:"spaces"`
	Players int             `json:"players"`
	Expect  struct {
		Search *bool `json:"search"`
		Demand *int  `json:"demand"`
		// Validate and ValidateStrict are "ok" or a substring of the first constructor error (T-DATA-007).
		Validate       *string `json:"validate"`
		ValidateStrict *string `json:"validateStrict"`
	} `json:"expect"`
}

type catalogBinding struct {
	Surface     string   `json:"surface"`
	Kind        string   `json:"kind"`
	Triggers    []string `json:"triggers"`
	Disposition string   `json:"disposition"`
	Op          string   `json:"op"`
}

// catalogPredicate is one `when` predicate (T-DATA-013).
type catalogPredicate struct {
	ID     string `json:"id"`
	Params struct {
		Properties map[string]json.RawMessage `json:"properties"`
	} `json:"params"`
	Tests struct {
		Go []catalogEvidence `json:"go"`
	} `json:"tests"`
}

type opCatalog struct {
	// Surfaces carry each surface's dispatch: "registry" once its hook routes through the op registry.
	Surfaces []struct {
		ID       string `json:"id"`
		Dispatch string `json:"dispatch"`
	} `json:"surfaces"`
	Ops        []catalogOp        `json:"ops"`
	Bindings   []catalogBinding   `json:"bindings"`
	Predicates []catalogPredicate `json:"predicates"`
	// BlockValidatorOrder is the shared constructor order of the whole-block validators (T-DATA-008).
	BlockValidatorOrder []struct {
		Go string `json:"go"`
		TS string `json:"ts"`
	} `json:"blockValidatorOrder"`
}

// readOpCatalog reads spec/engine/ops.json (ADR-0027). Engines never read it; only tests and tools do.
func readOpCatalog(t *testing.T) (opCatalog, string) {
	t.Helper()
	sd, err := data.FindSpecDir()
	if err != nil {
		t.Fatalf("locate spec dir: %v", err)
	}
	root := filepath.Dir(filepath.Dir(sd))
	raw, err := os.ReadFile(filepath.Join(root, "spec", "engine", "ops.json"))
	if err != nil {
		t.Fatalf("read op catalog: %v", err)
	}
	var cat opCatalog
	if err := json.Unmarshal(raw, &cat); err != nil {
		t.Fatalf("parse op catalog: %v", err)
	}
	return cat, root
}

// registrySurfaces are the surfaces whose effects dispatch through the op registry. They must equal the
// catalog surfaces with dispatch "registry" (TestOpRegistrySurfacesMatchCatalogDispatch): a Phase-5
// surface hook adds its surface here and flips its catalog dispatch together (surface-hook:<surface>).
var registrySurfaces = map[string]bool{"block": true, "card": true, "attach-phase": true, "pawn-phase": true, "space-effect": true, "space-modifier": true, "elimination-prevention": true, "control-marker": true, "card-attach": true, "control-card-phase": true}

func opBindingString(surface, kind, op string, triggers []string) string {
	return surface + "/" + kind + "->" + op + "@" + strings.Join(triggers, ",")
}

// TestOpRegistryMatchesCatalog checks the Go registry against spec/engine/ops.json in both directions:
// ops, statuses, hook presence, registering file, stray op_*.go files, test evidence, every op binding
// with its triggers, and the delegated kinds (delegatedOpKinds).
// Mirrors impl/ts/test/ops-catalog.test.ts.
func TestOpRegistryMatchesCatalog(t *testing.T) {
	cat, root := readOpCatalog(t)
	registered := map[string]*OpDef{}
	for _, op := range registeredOps() {
		registered[op.ID] = op
	}
	for _, c := range cat.Ops {
		op, ok := registered[c.ID]
		if c.Status == "planned" {
			if ok {
				t.Errorf("op %s is planned in spec/engine/ops.json but registered in Go", c.ID)
			}
			continue
		}
		if !ok {
			t.Errorf("catalog op %s has no Go registration (bun tools/scaffold.ts op %s)", c.ID, c.ID)
			continue
		}
		delete(registered, c.ID)
		if string(op.Status) != c.Status || (op.Eligible != nil) != (c.Eligibility.Search != nil) || (op.Demand != nil) != c.Demand {
			t.Errorf("op %s: Go status/eligible/demand diverge from spec/engine/ops.json", c.ID)
		}
		if string(op.Class) != c.Class || string(op.Suspends) != c.Suspends || !slices.Equal(op.NodeParams, c.NodeParams) {
			t.Errorf("op %s: Go class/suspends/nodeParams %s/%s/%v diverge from spec/engine/ops.json %s/%s/%v", c.ID, op.Class, op.Suspends, op.NodeParams, c.Class, c.Suspends, c.NodeParams)
		}
		if op.ValidatesNodes != c.ValidatesNodes {
			t.Errorf("op %s: Go ValidatesNodes diverges from spec/engine/ops.json", c.ID)
		}
		if op.ActorScoped != c.ActorScoped || !slices.Equal(op.Selectors, c.Selectors) {
			t.Errorf("op %s: Go actorScoped/selectors %v/%v diverge from spec/engine/ops.json %v/%v", c.ID, op.ActorScoped, op.Selectors, c.ActorScoped, c.Selectors)
		}
		if want := catalogNodeParams(c); !slices.Equal(op.Params, want) {
			t.Errorf("op %s: Go Params %v diverge from the spec/engine/ops.json params properties %v (minus trigger, sorted)", c.ID, op.Params, want)
		}
		want := "op_" + strings.ReplaceAll(c.ID, "-", "_") + ".go"
		if c.Handlers == nil || filepath.Base(c.Handlers.Go) != want || op.file != want {
			t.Errorf("op %s must be registered from %s (got %s)", c.ID, want, op.file)
		}
		for _, ev := range c.Tests.Go {
			if b, err := os.ReadFile(filepath.Join(root, ev.Path)); err != nil || !strings.Contains(string(b), ev.Contains) {
				t.Errorf("op %s: test evidence %s does not contain %q", c.ID, ev.Path, ev.Contains)
			}
		}
	}
	for id := range registered {
		t.Errorf("Go registers op %s that spec/engine/ops.json does not list", id)
	}
	entries, err := os.ReadDir(filepath.Join(root, "impl", "go", "internal", "engine"))
	if err != nil {
		t.Fatalf("list engine dir: %v", err)
	}
	opFile := regexp.MustCompile(`^op_[a-z0-9_]+\.go$`)
	var files, expected []string
	for _, e := range entries {
		if name := e.Name(); opFile.MatchString(name) && !strings.HasSuffix(name, "_test.go") {
			files = append(files, name)
		}
	}
	for _, op := range registeredOps() {
		expected = append(expected, op.file)
	}
	slices.Sort(files)
	slices.Sort(expected)
	if !slices.Equal(files, expected) {
		t.Errorf("op files %s != registered ops %s", strings.Join(files, ","), strings.Join(expected, ","))
	}
	var want, got, wantDelegated, gotDelegated []string
	for _, b := range cat.Bindings {
		switch {
		case !registrySurfaces[b.Surface]:
		case b.Disposition == "op":
			want = append(want, opBindingString(b.Surface, b.Kind, b.Op, b.Triggers))
		case b.Disposition == "delegated":
			wantDelegated = append(wantDelegated, b.Surface+"/"+b.Kind)
		}
	}
	for _, op := range registeredOps() {
		for _, b := range op.Bindings {
			got = append(got, opBindingString(string(b.Surface), b.Kind, op.ID, b.Triggers))
		}
	}
	for k := range delegatedOpKinds {
		gotDelegated = append(gotDelegated, string(k.surface)+"/"+k.kind)
		if boundOp(k.surface, k.kind) != nil {
			t.Errorf("delegated kind %s/%s is also bound to an op", k.surface, k.kind)
		}
	}
	for _, l := range [][]string{want, got, wantDelegated, gotDelegated} {
		slices.Sort(l)
	}
	if !slices.Equal(got, want) {
		t.Errorf("Go op bindings %v != catalog %v", got, want)
	}
	if !slices.Equal(gotDelegated, wantDelegated) {
		t.Errorf("Go delegated kinds %v != catalog %v", gotDelegated, wantDelegated)
	}
}

// TestPredicateRegistryMatchesCatalog checks the Go predicate registry against the spec/engine/ops.json
// predicates in both directions: ids, params property names, registering file
// (predicate_<snake_id>.go), stray predicate_*.go files and test evidence (T-DATA-013).
// Mirrors "predicate registry matches spec/engine/ops.json in both directions" in impl/ts/test/ops-catalog.test.ts.
func TestPredicateRegistryMatchesCatalog(t *testing.T) {
	cat, root := readOpCatalog(t)
	registered := map[string]*PredicateDef{}
	for _, p := range registeredPredicates() {
		registered[p.ID] = p
	}
	for _, c := range cat.Predicates {
		p, ok := registered[c.ID]
		if !ok {
			t.Errorf("catalog predicate %s has no Go registration", c.ID)
			continue
		}
		delete(registered, c.ID)
		want := []string{}
		for name := range c.Params.Properties {
			want = append(want, name)
		}
		slices.Sort(want)
		if !slices.Equal(p.Params, want) {
			t.Errorf("predicate %s: Go Params %v diverge from the spec/engine/ops.json params properties %v", c.ID, p.Params, want)
		}
		if file := "predicate_" + strings.ReplaceAll(c.ID, "-", "_") + ".go"; p.file != file {
			t.Errorf("predicate %s must be registered from %s (got %s)", c.ID, file, p.file)
		}
		if len(c.Tests.Go) == 0 {
			t.Errorf("predicate %s has no Go test evidence", c.ID)
		}
		for _, ev := range c.Tests.Go {
			if b, err := os.ReadFile(filepath.Join(root, ev.Path)); err != nil || !strings.Contains(string(b), ev.Contains) {
				t.Errorf("predicate %s: test evidence %s does not contain %q", c.ID, ev.Path, ev.Contains)
			}
		}
	}
	for id := range registered {
		t.Errorf("Go registers predicate %s that spec/engine/ops.json does not list", id)
	}
	entries, err := os.ReadDir(filepath.Join(root, "impl", "go", "internal", "engine"))
	if err != nil {
		t.Fatalf("list engine dir: %v", err)
	}
	predicateFile := regexp.MustCompile(`^predicate_[a-z0-9_]+\.go$`)
	var files, expected []string
	for _, e := range entries {
		if name := e.Name(); predicateFile.MatchString(name) && !strings.HasSuffix(name, "_test.go") {
			files = append(files, name)
		}
	}
	for _, p := range registeredPredicates() {
		expected = append(expected, p.file)
	}
	slices.Sort(files)
	slices.Sort(expected)
	if len(expected) == 0 || !slices.Equal(files, expected) {
		t.Errorf("predicate files %v != registered predicates %v", files, expected)
	}
}

func TestPredicateIndexRejectsIncompleteAndDuplicate(t *testing.T) {
	index := map[string]*PredicateDef{}
	ok := PredicateDef{ID: "p", Check: func(map[string]json.RawMessage) error { return nil }, Test: func(*OpContext, map[string]json.RawMessage) bool { return true }}
	if err := addPredicate(index, ok); err != nil {
		t.Fatal(err)
	}
	noTest, noID := ok, ok
	noTest.ID, noTest.Test = "q", nil
	noID.ID = ""
	for _, bad := range []PredicateDef{ok, noTest, noID} {
		if addPredicate(index, bad) == nil {
			t.Errorf("predicate %q accepted", bad.ID)
		}
	}
	if len(index) != 1 {
		t.Errorf("rejected predicates changed the index: %d", len(index))
	}
}

// catalogNodeParams are an op's catalog params property names other than trigger, sorted (OpDef.Params).
func catalogNodeParams(c catalogOp) []string {
	out := []string{}
	for name := range c.Params.Properties {
		if name != "trigger" {
			out = append(out, name)
		}
	}
	slices.Sort(out)
	return out
}

// schemaPropertyType is the JSON type a schema property admits: its "type", or the type of its const
// or first enum value ("integer" for an integral number).
func schemaPropertyType(raw json.RawMessage) string {
	var prop struct {
		Type  string `json:"type"`
		Const any    `json:"const"`
		Enum  []any  `json:"enum"`
	}
	if json.Unmarshal(raw, &prop) != nil {
		return ""
	}
	value := prop.Const
	switch {
	case prop.Type != "":
		return prop.Type
	case value == nil && len(prop.Enum) > 0:
		value = prop.Enum[0]
	}
	switch v := value.(type) {
	case string:
		return "string"
	case bool:
		return "boolean"
	case float64:
		if v == float64(int(v)) {
			return "integer"
		}
		return "number"
	}
	return ""
}

// TestNodeParamFieldsMatchCatalogAndDescriptors ties the hand-written node param table (nodeParamFields)
// to the legacy descriptor schemas (block.schema.json effect descriptor minus kind; action-card.schema.json
// genericCardEffect minus kind and trigger) and to every registered primitive's catalog params on each
// vocabulary-node surface (block, card) it is bound on, names and JSON types. Mirrors the TS test of the same name in ops-catalog.test.ts.
func TestNodeParamFieldsMatchCatalogAndDescriptors(t *testing.T) {
	cat, root := readOpCatalog(t)
	descriptor := func(file string, path ...string) map[string]json.RawMessage {
		raw, err := os.ReadFile(filepath.Join(root, "spec", "schema", file))
		if err != nil {
			t.Fatal(err)
		}
		var node any
		if err := json.Unmarshal(raw, &node); err != nil {
			t.Fatal(err)
		}
		for _, key := range path {
			switch n := node.(type) {
			case map[string]any:
				node = n[key]
			case []any:
				var i int
				fmt.Sscan(key, &i)
				node = n[i]
			}
		}
		props, _ := json.Marshal(node)
		out := map[string]json.RawMessage{}
		if err := json.Unmarshal(props, &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	schemas := map[OpSurface]map[string]json.RawMessage{
		OpSurfaceBlock: descriptor("block.schema.json", "$defs", "effect", "oneOf", "1", "properties"),
		OpSurfaceCard:  descriptor("action-card.schema.json", "$defs", "genericCardEffect", "properties"),
	}
	for surface, props := range schemas {
		want := map[string]nodeParamType{}
		for name, raw := range props {
			if name != "kind" && name != "trigger" {
				want[name] = nodeParamType(schemaPropertyType(raw))
			}
		}
		got := map[string]nodeParamType{}
		for name, typ := range nodeParamFields[surface] {
			got[name] = typ
		}
		if fmt.Sprint(got) != fmt.Sprint(want) {
			t.Errorf("nodeParamFields[%s] %v, want the descriptor schema fields %v", surface, got, want)
		}
	}
	byID := map[string]catalogOp{}
	for _, c := range cat.Ops {
		byID[c.ID] = c
	}
	for _, op := range registeredOps() {
		if op.Class != OpPrimitive {
			continue
		}
		for _, b := range op.Bindings {
			if _, nodes := nodeParamFields[b.Surface]; !nodes {
				continue // not a vocabulary-node surface (attach-phase, T-DATA-017): nodeEffect rejects the op there
			}
			for _, name := range op.Params {
				want := nodeParamType(schemaPropertyType(byID[op.ID].Params.Properties[name]))
				if got, ok := nodeParamFields[b.Surface][name]; !ok || got != want {
					t.Errorf("op %s param %s on %s: node param type %q, want the catalog type %q", op.ID, name, b.Surface, got, want)
				}
			}
		}
	}
}

// TestOpChoicesMatchCatalog requires every op on a registry surface whose hook routes choices (attach-phase,
// T-DATA-017; pawn-phase, T-DATA-018; space-effect, T-DATA-019; elimination-prevention, T-DATA-021) to answer
// exactly the catalog `choice` it opens through OpDef.Choices, and no other op to declare Choices: block and card
// ops whose choices keep their own resolvers (block-attack, effect-choice, ...) declare none. Mirrors "op choices
// match the catalog choice" in impl/ts/test/ops-catalog.test.ts.
func TestOpChoicesMatchCatalog(t *testing.T) {
	cat, _ := readOpCatalog(t)
	byID := map[string]catalogOp{}
	for _, c := range cat.Ops {
		byID[c.ID] = c
	}
	for _, op := range registeredOps() {
		var got []string
		for kind := range op.Choices {
			got = append(got, kind)
			if registered, answer := choiceOp(kind); registered != op || answer.Resolve == nil {
				t.Errorf("op %s choice %s is not indexed to the op", op.ID, kind)
			}
		}
		var want []string
		if c := byID[op.ID].Choice; c != nil && (opBindingKind(op, OpSurfaceAttachPhase) != "" || opBindingKind(op, OpSurfacePawnPhase) != "" || opBindingKind(op, OpSurfaceControlCardPhase) != "" || opBindingKind(op, OpSurfaceSpaceEffect) != "" || opBindingKind(op, OpSurfaceEliminationPrevention) != "") {
			want = []string{*c}
		}
		if !slices.Equal(got, want) {
			t.Errorf("op %s Choices %v, want %v (the catalog choice of an attach-phase, pawn-phase, control-card-phase, space-effect or elimination-prevention op)", op.ID, got, want)
		}
	}
}

// TestOpRegistrySurfacesMatchCatalogDispatch requires the registry surfaces to equal the catalog surfaces
// whose dispatch is "registry"; the others are legacy surfaces still on their old dispatchers (T-DATA-010).
// Mirrors "registry surfaces match the catalog dispatch" in impl/ts/test/ops-catalog.test.ts.
func TestOpRegistrySurfacesMatchCatalogDispatch(t *testing.T) {
	cat, _ := readOpCatalog(t)
	var want, got []string
	for _, s := range cat.Surfaces {
		if s.Dispatch == "registry" {
			want = append(want, s.ID)
		}
	}
	for s := range registrySurfaces {
		got = append(got, s)
	}
	slices.Sort(want)
	slices.Sort(got)
	if len(want) == 0 || !slices.Equal(got, want) {
		t.Fatalf("Go registry surfaces %v != catalog registry-dispatch surfaces %v", got, want)
	}
}

func TestOpIndexRejectsIncompleteDuplicateAndRebinding(t *testing.T) {
	x := newOpIndex()
	ok := OpDef{ID: "a", Status: OpImplemented, Class: OpPrimitive, Suspends: OpSuspendsNever, Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "k"}}, Resolve: func(*OpContext, OpEffect) (*EffectResolution, error) { return nil, nil }}
	if err := x.add(ok); err != nil {
		t.Fatal(err)
	}
	dup, rebind, empty, planned, classless, suspension, boundComposer, primitiveSteps, primitiveSelectors := ok, ok, ok, ok, ok, ok, ok, ok, ok
	rebind.ID = "b"
	empty.ID, empty.Resolve = "c", nil
	planned.ID, planned.Status, planned.Bindings = "d", "planned", []OpBinding{{Surface: OpSurfaceBlock, Kind: "other"}}
	classless.ID, classless.Class, classless.Bindings = "e", "", []OpBinding{{Surface: OpSurfaceBlock, Kind: "e"}}
	suspension.ID, suspension.Suspends, suspension.Bindings = "f", "later", []OpBinding{{Surface: OpSurfaceBlock, Kind: "f"}}
	boundComposer.ID, boundComposer.Class, boundComposer.NodeParams, boundComposer.Bindings = "g", OpComposer, []string{"steps"}, []OpBinding{{Surface: OpSurfaceBlock, Kind: "g"}}
	primitiveSteps.ID, primitiveSteps.NodeParams, primitiveSteps.Bindings = "h", []string{"steps"}, []OpBinding{{Surface: OpSurfaceBlock, Kind: "h"}}
	primitiveSelectors.ID, primitiveSelectors.Selectors, primitiveSelectors.Bindings = "i", []string{"each-player"}, []OpBinding{{Surface: OpSurfaceBlock, Kind: "i"}}
	for _, bad := range []OpDef{dup, rebind, empty, planned, classless, suspension, boundComposer, primitiveSteps, primitiveSelectors} {
		if x.add(bad) == nil {
			t.Errorf("op %s accepted", bad.ID)
		}
	}
	if len(x.ops) != 1 || len(x.bindings) != 1 {
		t.Errorf("rejected ops changed the index: %d ops, %d bindings", len(x.ops), len(x.bindings))
	}
	composer := OpDef{ID: "seq", Status: OpImplemented, Class: OpComposer, Suspends: OpSuspendsNever, NodeParams: []string{"steps"}, Resolve: ok.Resolve}
	if err := x.add(composer); err != nil || len(x.bindings) != 1 {
		t.Errorf("a composer with node params and no bindings must register without a binding: %v", err)
	}
	// T-DATA-017: a choice kind is answered by one op, and an op's choice needs a resolver.
	answer := OpChoice{Resolve: func(*OpContext, OpEffect, *domain.PendingChoice, Action) (OpChoiceOutcome, error) {
		return OpChoiceOutcome{}, nil
	}}
	chooser, rechooser, unanswered := ok, ok, ok
	chooser.ID, chooser.Bindings, chooser.Choices = "j", []OpBinding{{Surface: OpSurfaceAttachPhase, Kind: "j"}}, map[string]OpChoice{"pick": answer}
	rechooser.ID, rechooser.Bindings, rechooser.Choices = "k", []OpBinding{{Surface: OpSurfaceAttachPhase, Kind: "k"}}, map[string]OpChoice{"pick": answer}
	unanswered.ID, unanswered.Bindings, unanswered.Choices = "l", []OpBinding{{Surface: OpSurfaceAttachPhase, Kind: "l"}}, map[string]OpChoice{"other": {}}
	if err := x.add(chooser); err != nil || x.choices["pick"] == nil || x.choices["pick"].ID != "j" {
		t.Fatalf("an op with a choice must index it: %v", err)
	}
	if err := x.add(rechooser); err == nil || !strings.Contains(err.Error(), `reopens choice "pick"`) {
		t.Errorf("a second op answering choice pick: %v", err)
	}
	if err := x.add(unanswered); err == nil || !strings.Contains(err.Error(), `choice "other" needs a kind and a resolver`) {
		t.Errorf("a choice without a resolver: %v", err)
	}
	if len(x.choices) != 1 || x.ops["k"] != nil || x.ops["l"] != nil || x.bindings[opBindingKey{OpSurfaceAttachPhase, "k"}] != nil {
		t.Errorf("rejected choice ops changed the index: %d choices", len(x.choices))
	}
	// T-DATA-020: exactly the ops bound on space-modifier answer queries, as primitives that never suspend or choose.
	query := func(OpQuery) OpQueryResult { return OpQueryResult{} }
	asker, misplacedAsker, unasked, suspendingAsker, choosingAsker := ok, ok, ok, ok, ok
	asker.ID, asker.Bindings, asker.Resolve, asker.Query = "m", []OpBinding{{Surface: OpSurfaceSpaceModifier, Kind: "m"}}, resolveQueryOp, query
	misplacedAsker.ID, misplacedAsker.Bindings, misplacedAsker.Query = "n", []OpBinding{{Surface: OpSurfaceBlock, Kind: "n"}}, query
	unasked.ID, unasked.Bindings = "o", []OpBinding{{Surface: OpSurfaceSpaceModifier, Kind: "o"}}
	suspendingAsker.ID, suspendingAsker.Bindings, suspendingAsker.Query, suspendingAsker.Suspends = "p", []OpBinding{{Surface: OpSurfaceSpaceModifier, Kind: "p"}}, query, OpSuspendsPendingChoice
	choosingAsker.ID, choosingAsker.Bindings, choosingAsker.Query, choosingAsker.Choices = "q", []OpBinding{{Surface: OpSurfaceSpaceModifier, Kind: "q"}}, query, map[string]OpChoice{"ask": answer}
	if err := x.add(asker); err != nil || x.bindings[opBindingKey{OpSurfaceSpaceModifier, "m"}] == nil {
		t.Fatalf("a query op bound on space-modifier must register: %v", err)
	}
	for _, bad := range []struct {
		def  OpDef
		want string
	}{
		{misplacedAsker, `op "n" binds block/n: space-modifier kinds bind only query ops, and query ops bind only space-modifier kinds`},
		{unasked, `op "o" binds space-modifier/o: space-modifier kinds bind only query ops, and query ops bind only space-modifier kinds`},
		{suspendingAsker, `op "p" answers queries: it must be a primitive that never suspends and opens no choice`},
		{choosingAsker, `op "q" answers queries: it must be a primitive that never suspends and opens no choice`},
	} {
		if err := x.add(bad.def); err == nil || err.Error() != bad.want {
			t.Errorf("op %s: %v, want %q", bad.def.ID, err, bad.want)
		}
	}
	if len(x.choices) != 1 || x.ops["n"] != nil || x.ops["o"] != nil || x.ops["p"] != nil || x.ops["q"] != nil {
		t.Errorf("rejected query ops changed the index: %d choices", len(x.choices))
	}
}

// spaceModifierQueries is the one query each space-modifier kind's op answers (T-DATA-020). Mirrors
// SPACE_MODIFIER_QUERIES in impl/ts/test/ops-catalog.test.ts.
var spaceModifierQueries = map[string]OpQueryName{"attack": OpQueryAttackSkulls, "defense": OpQueryDefenseProfile, "hand-size": OpQueryHandSize, "ice": OpQueryIceDice}

// TestSpaceModifierQueryOpsAnswerOneQuery pins the space-modifier surface hook (T-DATA-020): exactly the ops bound
// on space-modifier declare Query; each catalog space-modifier kind's op resolves no effect and, asked through
// querySpaceModifier, answers its kind's one query (spaceModifierQueries) and leaves the other three unanswered; a
// missing modifier or an unbound kind is never answered. Mirrors "space-modifier query ops answer one query each" in
// impl/ts/test/ops-catalog.test.ts.
func TestSpaceModifierQueryOpsAnswerOneQuery(t *testing.T) {
	cat, _ := readOpCatalog(t)
	for _, op := range registeredOps() {
		if (op.Query != nil) != (opBindingKind(op, OpSurfaceSpaceModifier) != "") {
			t.Errorf("op %s: Query declared %v, bound on space-modifier %v", op.ID, op.Query != nil, opBindingKind(op, OpSurfaceSpaceModifier) != "")
		}
	}
	var kinds, tableKinds []string
	for _, b := range cat.Bindings {
		if b.Surface == string(OpSurfaceSpaceModifier) {
			kinds = append(kinds, b.Kind)
		}
	}
	for kind := range spaceModifierQueries {
		tableKinds = append(tableKinds, kind)
	}
	slices.Sort(tableKinds)
	if !slices.Equal(kinds, tableKinds) {
		t.Fatalf("catalog space-modifier kinds %v, query table kinds %v", kinds, tableKinds)
	}
	names := []OpQueryName{OpQueryDefenseProfile, OpQueryHandSize, OpQueryAttackSkulls, OpQueryIceDice}
	for _, kind := range kinds {
		op := boundOp(OpSurfaceSpaceModifier, kind)
		if op == nil || op.Query == nil {
			t.Errorf("space-modifier kind %s has no bound query op", kind)
			continue
		}
		if _, err := op.Resolve(&OpContext{Surface: OpSurfaceSpaceModifier}, OpEffect{}); err == nil || err.Error() != "a query op resolves no effect" {
			t.Errorf("op %s Resolve: %v", op.ID, err)
		}
		modifier := &domain.SpaceModifier{Kind: kind, Amount: -2}
		if kind == "defense" {
			modifier = &domain.SpaceModifier{Kind: kind, Dice: []domain.DefenseDie{{Value: 4, Shielded: true}, {Value: 1}}}
		}
		for _, name := range names {
			got := querySpaceModifier(name, modifier, []domain.DefenseDie{{Value: 2}, {Value: 1, Shielded: true}})
			want := OpQueryResult{}
			switch {
			case name != spaceModifierQueries[kind]:
			case kind == "defense":
				want = OpQueryResult{Answered: true, Dice: []domain.DefenseDie{{Value: 1}, {Value: 2}, {Value: 4, Shielded: true}}}
			default:
				want = OpQueryResult{Answered: true, Amount: -2}
			}
			if !reflect.DeepEqual(got, want) {
				t.Errorf("op %s asked %s: %+v, want %+v", op.ID, name, got, want)
			}
		}
	}
	for _, modifier := range []*domain.SpaceModifier{nil, {Kind: "unbound", Amount: 2}} {
		for _, name := range names {
			if got := querySpaceModifier(name, modifier, nil); !reflect.DeepEqual(got, OpQueryResult{}) {
				t.Errorf("modifier %+v asked %s: %+v, want unanswered", modifier, name, got)
			}
		}
	}
}

// vectorBlock decodes a vector into a block the way content loads: the binding kind is added to the
// vector effect, which sits in the vector's trigger slot of a block carrying the vector's spaces.
func vectorBlock(t *testing.T, kind string, v catalogVector) *domain.Block {
	t.Helper()
	var effect map[string]any
	if err := json.Unmarshal(v.Effect, &effect); err != nil {
		t.Fatalf("vector %s effect: %v", v.Name, err)
	}
	effect["kind"] = kind
	spaces := v.Spaces
	if spaces == nil {
		spaces = json.RawMessage("[]")
	}
	raw, err := json.Marshal(map[string]any{"id": "vector", "spaces": spaces, "effects": map[string]any{v.Trigger: effect}})
	if err != nil {
		t.Fatalf("vector %s: %v", v.Name, err)
	}
	var block domain.Block
	if err := json.Unmarshal(raw, &block); err != nil {
		t.Fatalf("vector %s block: %v", v.Name, err)
	}
	return &block
}

// vectorValidation runs the block through validateBlockContent and reports "ok" or the first error.
// It also requires at most one validator to reject the block, so the expectation does not depend on
// the validator order.
func vectorValidation(block *domain.Block, gd *domain.GameData, strict bool) (string, []string) {
	var failing []string
	for _, v := range blockContentValidators {
		if v.Run(block, gd, strict) != nil {
			failing = append(failing, v.Name)
		}
	}
	if err := validateBlockContent(block, gd, strict); err != nil {
		return err.Error(), failing
	}
	return "ok", failing
}

func vectorValidationMatches(got, want string) bool {
	if want == "ok" {
		return got == "ok"
	}
	return got != "ok" && strings.Contains(got, want)
}

// runCatalogOpVectors runs one catalog op's shared vectors: search through the registry-driven
// SupportsSearchBlockEffect, demand through the bound op's Demand hook (absent hook: 0), and
// validate/validateStrict through validateBlockContent against the canonical data. It returns the
// number of expectations it checked. Mirrors opVectorProblems in impl/ts/test/ops-vectors.ts.
func runCatalogOpVectors(t *testing.T, cat opCatalog, gd *domain.GameData, c catalogOp) int {
	t.Helper()
	ran := 0
	for _, v := range c.Vectors {
		kind := ""
		for _, b := range cat.Bindings {
			if b.Surface == v.Surface && b.Disposition == "op" && b.Op == c.ID {
				kind = b.Kind
				break
			}
		}
		if kind == "" || v.Surface != string(OpSurfaceBlock) {
			t.Errorf("op %s vector %s: no %s binding dispatches to the op", c.ID, v.Name, v.Surface)
			continue
		}
		block := vectorBlock(t, kind, v)
		if v.Expect.Search != nil {
			ran++
			if got := SupportsSearchBlockEffect(block); got != *v.Expect.Search {
				t.Errorf("op %s vector %s: search eligibility %v, catalog expects %v", c.ID, v.Name, got, *v.Expect.Search)
			}
		}
		if v.Expect.Demand != nil {
			ran++
			s := &domain.GameState{}
			for i := 0; i < v.Players; i++ {
				s.Players = append(s.Players, &domain.Player{ID: fmt.Sprintf("p%d", i+1)})
			}
			got := 0
			if op := boundOp(OpSurfaceBlock, kind); op != nil && op.Demand != nil {
				got = op.Demand(s, OpEffect{Block: block.Effects.InCybernet})
			}
			if got != *v.Expect.Demand {
				t.Errorf("op %s vector %s: demand %d, catalog expects %d", c.ID, v.Name, got, *v.Expect.Demand)
			}
		}
		for _, check := range []struct {
			label  string
			want   *string
			strict bool
		}{{"validate", v.Expect.Validate, false}, {"validateStrict", v.Expect.ValidateStrict, true}} {
			if check.want == nil {
				continue
			}
			ran++
			got, failing := vectorValidation(block, gd, check.strict)
			if len(failing) > 1 {
				t.Errorf("op %s vector %s: %s is rejected by %d validators %v; vectors must violate one validator only", c.ID, v.Name, check.label, len(failing), failing)
			}
			if !vectorValidationMatches(got, *check.want) {
				t.Errorf("op %s vector %s: %s gives %q, catalog expects %q", c.ID, v.Name, check.label, got, *check.want)
			}
		}
	}
	return ran
}

// runOpVectors runs the shared vectors of the catalog op opID; scaffolded op tests
// (bun tools/scaffold.ts op <id>) call it. Mirrors runOpVectors in impl/ts/test/ops-vectors.ts.
func runOpVectors(t *testing.T, opID string) int {
	t.Helper()
	cat, _ := readOpCatalog(t)
	gd, err := data.LoadDefault("speedrunners")
	if err != nil {
		t.Fatalf("load canonical speedrunners data: %v", err)
	}
	for _, c := range cat.Ops {
		if c.ID == opID {
			return runCatalogOpVectors(t, cat, gd, c)
		}
	}
	t.Fatalf("spec/engine/ops.json has no op %s", opID)
	return 0
}

// TestOpCatalogVectors runs every shared catalog vector's expectations (runCatalogOpVectors).
// Mirrors "op catalog vectors hold in TS" in impl/ts/test/ops-catalog.test.ts.
func TestOpCatalogVectors(t *testing.T) {
	cat, _ := readOpCatalog(t)
	gd, err := data.LoadDefault("speedrunners")
	if err != nil {
		t.Fatalf("load canonical speedrunners data: %v", err)
	}
	ran := 0
	for _, c := range cat.Ops {
		ran += runCatalogOpVectors(t, cat, gd, c)
	}
	if ran == 0 {
		t.Fatal("spec/engine/ops.json has no search, demand or validate vectors")
	}
}

func TestRunOpVectorsRunsOneOp(t *testing.T) {
	cat, _ := readOpCatalog(t)
	want := 0
	for _, c := range cat.Ops {
		if c.ID == "gain-bonus-all-players" {
			for _, v := range c.Vectors {
				for _, set := range []bool{v.Expect.Search != nil, v.Expect.Demand != nil, v.Expect.Validate != nil, v.Expect.ValidateStrict != nil} {
					if set {
						want++
					}
				}
			}
		}
	}
	if got := runOpVectors(t, "gain-bonus-all-players"); got != want || want == 0 {
		t.Fatalf("runOpVectors(gain-bonus-all-players) checked %d expectations, catalog declares %d", got, want)
	}
}

// TestBlockContentValidatorsCoverCatalog checks blockContentValidators against the catalog validators:
// every op with a validator is owned by exactly one list entry with that Go name, and every op a list
// entry owns is catalogued with that validator. A new op whose validator is never wired fails here.
// Mirrors "block content validators cover the catalog" in impl/ts/test/ops-catalog.test.ts.
func TestBlockContentValidatorsCoverCatalog(t *testing.T) {
	cat, _ := readOpCatalog(t)
	catalogValidator := map[string]string{}
	for _, c := range cat.Ops {
		if c.Validator != nil {
			catalogValidator[c.ID] = c.Validator.Go
		}
	}
	owners := map[string][]string{}
	names := map[string]bool{}
	for _, v := range blockContentValidators {
		if names[v.Name] || v.Run == nil {
			t.Errorf("block content validator %s is listed twice or has no Run", v.Name)
		}
		names[v.Name] = true
		for _, id := range v.Ops {
			owners[id] = append(owners[id], v.Name)
			if want, ok := catalogValidator[id]; !ok || want != v.Name {
				t.Errorf("block content validator %s owns op %s, but spec/engine/ops.json gives it validator %q", v.Name, id, want)
			}
		}
	}
	for id, want := range catalogValidator {
		if got := owners[id]; len(got) != 1 || got[0] != want {
			t.Errorf("catalog op %s names validator %s, but blockContentValidators owners are %v", id, want, got)
		}
	}
	if len(catalogValidator) == 0 {
		t.Fatal("spec/engine/ops.json names no validators")
	}
}

// TestBlockContentValidatorsFollowCatalogOrder checks that blockContentValidators runs in the shared
// constructor order spec/engine/ops.json gives as blockValidatorOrder, so content that breaks several
// validators reports the same first error in both mirrors (T-DATA-008).
// Mirrors "block content validators follow the catalog order" in impl/ts/test/ops-catalog.test.ts.
func TestBlockContentValidatorsFollowCatalogOrder(t *testing.T) {
	cat, _ := readOpCatalog(t)
	var want, got []string
	for _, entry := range cat.BlockValidatorOrder {
		want = append(want, entry.Go)
	}
	for _, v := range blockContentValidators {
		got = append(got, v.Name)
	}
	if len(want) == 0 {
		t.Fatal("spec/engine/ops.json has no blockValidatorOrder")
	}
	if !slices.Equal(got, want) {
		t.Fatalf("blockContentValidators order %v, spec/engine/ops.json blockValidatorOrder %v", got, want)
	}
}
