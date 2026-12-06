package data

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// jsonLeafPaths lists the paths of the non-zero leaves under value: Go's typed decode omits 0, false,
// "", null and empty containers on re-marshal, which loses no information the engine reads.
func jsonLeafPaths(value any, path string, out map[string]bool) {
	switch v := value.(type) {
	case map[string]any:
		for key, item := range v {
			jsonLeafPaths(item, path+"."+key, out)
		}
	case []any:
		for i, item := range v {
			jsonLeafPaths(item, fmt.Sprintf("%s[%d]", path, i), out)
		}
	case nil:
	case bool:
		if v {
			out[path] = true
		}
	case float64:
		if v != 0 {
			out[path] = true
		}
	case string:
		if v != "" {
			out[path] = true
		}
	}
}

// droppedPaths decodes raw into typed, re-marshals it and returns the
// non-zero leaf paths of raw that the typed round trip lost.
func droppedPaths(t *testing.T, raw []byte, typed any) []string {
	t.Helper()
	if err := json.Unmarshal(raw, typed); err != nil {
		t.Fatalf("typed decode: %v", err)
	}
	again, err := json.Marshal(typed)
	if err != nil {
		t.Fatalf("re-marshal: %v", err)
	}
	var before, after any
	_ = json.Unmarshal(raw, &before)
	_ = json.Unmarshal(again, &after)
	want, got := map[string]bool{}, map[string]bool{}
	jsonLeafPaths(before, "$", want)
	jsonLeafPaths(after, "$", got)
	var lost []string
	for path := range want {
		if !got[path] {
			lost = append(lost, path)
		}
	}
	sort.Strings(lost)
	return lost
}

// TestTypedDecodeDropsNothing guards against Go's json.Unmarshal silently dropping authored fields:
// every block and action card of both canonical expansions (after behaviour expansion, T-DATA-012), block
// and card effects authored as vocabulary nodes (T-DATA-011), and every behaviour example expansion survive
// decode and re-marshal with every non-zero leaf intact.
// Mirrors "typed decode drops nothing" in impl/ts/test/effect-node.test.ts.
func TestTypedDecodeDropsNothing(t *testing.T) {
	root := repoRootForTests(t)
	behaviours := canonicalBehaviours(t)
	for _, expansion := range []string{"speedrunners", "shadowraiders"} {
		for _, file := range []struct {
			name  string
			key   string
			typed func() any
		}{
			{"blocks.json", "blocks", func() any { return &domain.Block{} }},
			{"action-cards.json", "cards", func() any { return &domain.ActionCard{} }},
		} {
			raw, err := os.ReadFile(filepath.Join(root, "spec", "data", expansion, file.name))
			if os.IsNotExist(err) {
				continue // an expansion bundle still being authored
			}
			if err != nil {
				t.Fatal(err)
			}
			// The typed decoder sees the expanded tree, as Load decodes it.
			expanded, err := expandBehaviourRefs(decodeNumbers(t, raw), behaviours)
			if err != nil {
				t.Fatal(err)
			}
			if raw, err = json.Marshal(expanded); err != nil {
				t.Fatal(err)
			}
			var collection map[string]json.RawMessage
			var records []json.RawMessage
			if err := json.Unmarshal(raw, &collection); err != nil || json.Unmarshal(collection[file.key], &records) != nil {
				t.Fatalf("parse %s/%s", expansion, file.name)
			}
			for i, record := range records {
				if lost := droppedPaths(t, record, file.typed()); len(lost) > 0 {
					t.Errorf("%s/%s record %d: typed decode drops %s", expansion, file.name, i, strings.Join(lost, ", "))
				}
			}
		}
	}
	node := `{"id":"node-block","name":"Node","expansion":"speedrunners","effects":{"inCybernet":{"op":"sequence","text":"Both.","params":{"steps":[{"op":"area-attack","params":{"amount":2}},{"op":"place-pawn","params":{"target":"cracker"}}]}},"underControl":{"op":"area-attack","when":{"test":"has-pawn","params":{"pawn":"cracker"}},"target":"source-block"}}}`
	if lost := droppedPaths(t, []byte(node), &domain.Block{}); len(lost) > 0 {
		t.Errorf("block effect nodes: typed decode drops %s", strings.Join(lost, ", "))
	}
	for _, b := range behaviours {
		for index, example := range b.Examples {
			for _, surface := range b.Surfaces {
				effect, err := expandBehaviourEntry(map[string]any{"use": b.ID, "with": example.With}, behaviours, surface, "example")
				if err != nil {
					t.Fatal(err)
				}
				record, typed := map[string]any{"id": "behaviour-block", "name": "Behaviour", "effects": map[string]any{"inCybernet": effect}}, any(&domain.Block{})
				if surface == behaviourSurfaceCard {
					record, typed = map[string]any{"id": "behaviour-card", "name": "Behaviour", "effects": []any{effect}}, &domain.ActionCard{}
				}
				raw, _ := json.Marshal(record)
				if lost := droppedPaths(t, raw, typed); len(lost) > 0 {
					t.Errorf("behaviour %s example %d on %s: typed decode drops %s", b.ID, index, surface, strings.Join(lost, ", "))
				}
			}
		}
	}
	card := `{"id":"node-card","name":"Node","effects":[{"op":"sequence","trigger":"end-turn","params":{"steps":[{"op":"gain-bonus","params":{"amount":2}}]}},{"kind":"gain-bonus","amount":1}]}`
	if lost := droppedPaths(t, []byte(card), &domain.ActionCard{}); len(lost) > 0 {
		t.Errorf("card effect nodes: typed decode drops %s", strings.Join(lost, ", "))
	}
}
