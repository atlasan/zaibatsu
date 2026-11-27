package engine

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
)

type catalogEvidence struct {
	Path     string `json:"path"`
	Contains string `json:"contains"`
}

type catalogOp struct {
	ID          string `json:"id"`
	Status      string `json:"status"`
	Demand      bool   `json:"demand"`
	Eligibility struct {
		Search *string `json:"search"`
	} `json:"eligibility"`
	Handlers *struct {
		Go string `json:"go"`
		TS string `json:"ts"`
	} `json:"handlers"`
	Tests struct {
		Go []catalogEvidence `json:"go"`
	} `json:"tests"`
}

type catalogBinding struct {
	Surface     string   `json:"surface"`
	Kind        string   `json:"kind"`
	Triggers    []string `json:"triggers"`
	Disposition string   `json:"disposition"`
	Op          string   `json:"op"`
}

type opCatalog struct {
	Ops      []catalogOp      `json:"ops"`
	Bindings []catalogBinding `json:"bindings"`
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

// registrySurfaces grows as surfaces move onto the registry (Phase-5 surfaces later).
var registrySurfaces = map[string]bool{"block": true, "card": true}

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

func TestOpIndexRejectsIncompleteDuplicateAndRebinding(t *testing.T) {
	x := newOpIndex()
	ok := OpDef{ID: "a", Status: OpImplemented, Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "k"}}, Resolve: func(*OpContext, OpEffect) (*EffectResolution, error) { return nil, nil }}
	if err := x.add(ok); err != nil {
		t.Fatal(err)
	}
	dup, rebind, empty, planned := ok, ok, ok, ok
	rebind.ID = "b"
	empty.ID, empty.Resolve = "c", nil
	planned.ID, planned.Status, planned.Bindings = "d", "planned", []OpBinding{{Surface: OpSurfaceBlock, Kind: "other"}}
	for _, bad := range []OpDef{dup, rebind, empty, planned} {
		if x.add(bad) == nil {
			t.Errorf("op %s accepted", bad.ID)
		}
	}
	if len(x.ops) != 1 || len(x.bindings) != 1 {
		t.Errorf("rejected ops changed the index: %d ops, %d bindings", len(x.ops), len(x.bindings))
	}
}
