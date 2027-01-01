package domain

// Hex geometry for the Cybernet. Blocks are hexagonal tiles connected edge to
// edge. This mirrors impl/ts/src/domain/hex.ts exactly — same direction ordering,
// edge-facing convention, and rotation convention (the parity/determinism
// contract in DOCS/parity.md). See DOCS/domain-model.md ("Cybernet").
//
// Coordinates are axial (Q, R). The six edges of a hex are indexed 0..5 and each
// edge i faces grid direction i. HexDirections[i] is the coordinate delta to the
// neighbor across edge i. The neighbor's edge facing back is Opposite(i).

// Coord is an axial hex coordinate.
type Coord struct {
	Q int `json:"q"`
	R int `json:"r"`
}

// HexDirections maps each of the 6 edge/grid directions to a neighbor delta.
// The ordering is canonical and shared with the TS mirror; do not reorder.
var HexDirections = [6]Coord{
	{Q: 1, R: 0},
	{Q: 1, R: -1},
	{Q: 0, R: -1},
	{Q: -1, R: 0},
	{Q: -1, R: 1},
	{Q: 0, R: 1},
}

// Neighbor returns the coordinate across edge/direction dir (0..5).
func (c Coord) Neighbor(dir int) Coord {
	d := HexDirections[((dir%6)+6)%6]
	return Coord{Q: c.Q + d.Q, R: c.R + d.R}
}

// Opposite returns the edge that faces back across a shared border.
func Opposite(dir int) int {
	return ((dir % 6) + 6 + 3) % 6
}

// PlacedBlock is a block instance positioned in the Cybernet with a rotation.
// A block's local edge e faces grid direction (e + Rotation) mod 6.
type BlockBonusCounter struct {
	CollectedBy string `json:"collectedBy,omitempty"`
}

type PlacedBlock struct {
	BonusCounter *BlockBonusCounter `json:"bonusCounter,omitempty"`
	BlockID      string             `json:"blockId"`
	Rotation     int                `json:"rotation"`
	Coord        Coord              `json:"coord"`
	// OwnerID is the player controlling this block (via Icebreaker), or "" if
	// uncontrolled. A controlled block carries one of that player's control markers.
	OwnerID string `json:"ownerId,omitempty"`
	// ExtraMarkers counts the owner's additional control markers on this block beyond the one every controlled
	// block carries (Freeside, SR-BOARD-027). They return with the ordinary marker when control changes.
	ExtraMarkers int `json:"extraMarkers,omitempty"`
	// Attachments are action cards attached to this block.
	Attachments []Attachment `json:"attachments,omitempty"`
}

// BonusIcon is a formed board icon keyed by the three incident block coordinates.
type BonusIcon struct {
	CounterPlaced bool    `json:"counterPlaced,omitempty"`
	Key           string  `json:"key"`
	Coords        []Coord `json:"coords"`
	CollectedBy   string  `json:"collectedBy,omitempty"`
}

// Cybernet is the growing hex layout of placed blocks and the pawns on them.
// Both are stored in insertion order (deterministic iteration); lookups scan the
// small slices.
type Cybernet struct {
	Blocks     []*PlacedBlock `json:"blocks"`
	Pawns      []*PawnOnBoard `json:"pawns"`
	BonusIcons []*BonusIcon   `json:"bonusIcons,omitempty"`
	// FaceDown lists the blocks lying face down (Shadowraiders pp.28-29): no pawn enters them and nothing on them is
	// in play.
	FaceDown []FaceDownBlock `json:"faceDown,omitempty"`
}

// FaceDownBlock is a block no player has seen yet, at its place in the Cybernet.
type FaceDownBlock struct {
	BlockID string `json:"blockId"`
	Coord   Coord  `json:"coord"`
}

// NewCybernet returns an empty Cybernet.
func NewCybernet() *Cybernet {
	return &Cybernet{Blocks: []*PlacedBlock{}, Pawns: []*PawnOnBoard{}, BonusIcons: []*BonusIcon{}}
}

// At returns the placed block at coord c, or nil if the cell is empty.
func (cy *Cybernet) At(c Coord) *PlacedBlock {
	for _, pb := range cy.Blocks {
		if pb.Coord == c {
			return pb
		}
	}
	return nil
}

// FaceDownAt returns the face-down block at coord c, or nil.
func (cy *Cybernet) FaceDownAt(c Coord) *FaceDownBlock {
	for i := range cy.FaceDown {
		if cy.FaceDown[i].Coord == c {
			return &cy.FaceDown[i]
		}
	}
	return nil
}

// Occupied reports whether cell c holds a block, face down too, or is covered by a card attached to a neighbouring block's side
// (ADR-0035).
func (cy *Cybernet) Occupied(c Coord) bool {
	if cy.At(c) != nil || cy.FaceDownAt(c) != nil {
		return true
	}
	for _, pb := range cy.Blocks {
		for _, att := range pb.Attachments {
			if att.Side != nil && pb.Coord.Neighbor(*att.Side) == c {
				return true
			}
		}
	}
	return false
}

// place adds a block instance (no validation — callers validate first).
func (cy *Cybernet) place(pb *PlacedBlock) {
	cy.Blocks = append(cy.Blocks, pb)
}
