package data

import (
	"reflect"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Mirrors impl/ts/test/layout.test.ts.

func layoutTestBlock(layoutID string) domain.Block {
	return domain.Block{
		ID:       "probe",
		LayoutID: layoutID,
		Edges:    []bool{true, true, false, false, false, false},
		Spaces: []domain.Space{
			{ID: "north", Type: "normal", ZoneIDs: []string{"a"}},
			{ID: "east", Type: "normal", ZoneIDs: []string{"b"}},
		},
	}
}

func TestLoadedBlocksUseDeclaredLayoutEntrances(t *testing.T) {
	gd, err := LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	layout := domain.LayoutByID(gd.Layouts, domain.StandardBlockLayoutID)
	if layout == nil {
		t.Fatal("standard layout not loaded")
	}
	if got, want := layout.EdgeZones(), []string{"h3", "h4", "h5", "h6", "h7", "h2"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("edge zones = %v, want %v", got, want)
	}
	for _, b := range gd.Blocks {
		if len(b.BoundarySpaces) != 6 {
			t.Fatalf("block %s boundary map not filled", b.ID)
		}
		derived := domain.Block{Edges: b.Edges, Spaces: b.Spaces}
		derived.DeriveBoundarySpaces(layout.EdgeZones())
		if b.Provisional {
			continue
		}
		if !reflect.DeepEqual(derived.BoundarySpaces, b.BoundarySpaces) {
			t.Fatalf("block %s boundary = %v, layout derives %v", b.ID, b.BoundarySpaces, derived.BoundarySpaces)
		}
	}
}

func TestResolveBlockLayoutsDerivesFromEachBlocksLayout(t *testing.T) {
	layouts := []domain.BlockLayout{{
		ID:    "probe-layout",
		Edges: []domain.LayoutEdge{{ID: "e1", ZoneID: "b"}, {ID: "e2", ZoneID: "a"}, {ID: "e3", ZoneID: "a"}, {ID: "e4", ZoneID: "a"}, {ID: "e5", ZoneID: "a"}, {ID: "e6", ZoneID: "a"}},
		Zones: []domain.LayoutZone{{ID: "a", Touches: []string{"b"}}, {ID: "b", Touches: []string{"a"}}},
	}}
	blocks := []domain.Block{layoutTestBlock("probe-layout")}
	if err := domain.ResolveBlockLayouts(blocks, layouts); err != nil {
		t.Fatal(err)
	}
	want := [][]string{{"east"}, {"north"}, {}, {}, {}, {}}
	if !reflect.DeepEqual(blocks[0].BoundarySpaces, want) {
		t.Fatalf("boundary = %v, want %v", blocks[0].BoundarySpaces, want)
	}
}

func TestResolveBlockLayoutsRejectsUndeclaredLayoutsAndZones(t *testing.T) {
	gd, err := LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	unknown := []domain.Block{layoutTestBlock("missing-layout")}
	if err := domain.ResolveBlockLayouts(unknown, gd.Layouts); err == nil || !strings.Contains(err.Error(), "unknown layoutId") {
		t.Fatalf("unknown layout error = %v", err)
	}
	badZone := []domain.Block{layoutTestBlock(domain.StandardBlockLayoutID)}
	if err := domain.ResolveBlockLayouts(badZone, gd.Layouts); err == nil || !strings.Contains(err.Error(), "is not in layout") {
		t.Fatalf("undeclared zone error = %v", err)
	}
	defaulted := []domain.Block{{ID: "plain", Edges: []bool{true, false, false, false, false, false}, Spaces: []domain.Space{{ID: "s", Type: "normal", ZoneIDs: []string{"h3"}}}}}
	if err := domain.ResolveBlockLayouts(defaulted, gd.Layouts); err != nil || !reflect.DeepEqual(defaulted[0].BoundarySpaces[0], []string{"s"}) {
		t.Fatalf("omitted layoutId should use the standard layout: %v %v", err, defaulted[0].BoundarySpaces)
	}
}
