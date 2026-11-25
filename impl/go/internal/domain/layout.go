package domain

import "fmt"

// Block layouts are data, not code: spec/data/block-layouts.json is the single
// source for a block's placement zones, their adjacency and which ring zone each
// local entrance opens onto. Mirrors impl/ts/src/domain/layout.ts. See
// DOCS/domain-model.md ("Block layouts").

// StandardBlockLayoutID is the layout assumed when a block omits layoutId.
const StandardBlockLayoutID = "standard-seven-zone-2-3-2-pointy"

// LayoutEdge is one block entrance. Its array position is the local edge index
// (0 = E1, clockwise); ZoneID is the placement zone a pawn crosses through it.
type LayoutEdge struct {
	ID     string `json:"id"`
	ZoneID string `json:"zoneId"`
}

// LayoutZone is one standardized placement zone and the zones it touches.
type LayoutZone struct {
	ID      string   `json:"id"`
	Touches []string `json:"touches"`
}

// BlockLayout is the engine-relevant subset of a block layout record; render
// coordinates stay in the data file for the editor and are not decoded here.
type BlockLayout struct {
	ID    string       `json:"id"`
	Edges []LayoutEdge `json:"edges"`
	Zones []LayoutZone `json:"zones"`
}

// EdgeZones returns the entrance -> ring-zone mapping indexed by local edge.
func (l *BlockLayout) EdgeZones() []string {
	out := make([]string, len(l.Edges))
	for i, e := range l.Edges {
		out[i] = e.ZoneID
	}
	return out
}

// HasZone reports whether the layout declares the zone id.
func (l *BlockLayout) HasZone(id string) bool {
	for _, z := range l.Zones {
		if z.ID == id {
			return true
		}
	}
	return false
}

// LayoutByID returns the declared layout with the given id, or nil.
func LayoutByID(layouts []BlockLayout, id string) *BlockLayout {
	for i := range layouts {
		if layouts[i].ID == id {
			return &layouts[i]
		}
	}
	return nil
}

// BlockLayoutID is the block's declared layout, defaulting to the standard one.
func (b *Block) BlockLayoutID() string {
	if b.LayoutID == "" {
		return StandardBlockLayoutID
	}
	return b.LayoutID
}

// ResolveBlockLayouts checks every block against the declared layouts (known
// layout, six entrances, known zones) and fills each block's derived
// boundary map from its own layout's entrance mapping.
func ResolveBlockLayouts(blocks []Block, layouts []BlockLayout) error {
	for i := range blocks {
		b := &blocks[i]
		layout := LayoutByID(layouts, b.BlockLayoutID())
		if layout == nil {
			return fmt.Errorf("block %s: unknown layoutId %q", b.ID, b.BlockLayoutID())
		}
		if len(layout.Edges) != 6 {
			return fmt.Errorf("layout %s: want 6 entrances, got %d", layout.ID, len(layout.Edges))
		}
		for _, sp := range b.Spaces {
			for _, z := range sp.ZoneIDs {
				if !layout.HasZone(z) {
					return fmt.Errorf("block %s/%s: zone %q is not in layout %s", b.ID, sp.ID, z, layout.ID)
				}
			}
		}
		for _, z := range b.NonPlayableZoneIDs {
			if !layout.HasZone(z) {
				return fmt.Errorf("block %s: non-playable zone %q is not in layout %s", b.ID, z, layout.ID)
			}
		}
		b.DeriveBoundarySpaces(layout.EdgeZones())
	}
	return nil
}
