package domain

// Pawn positions and space occupancy on the Cybernet. Mirrors
// impl/ts/src/domain/pawn_board.ts. See DOCS/domain-model.md and
// DOCS/rules/speedrunners/board-and-movement.md ("SR-BOARD-001", "SR-MOVE-002").

// Attachment is an action card attached to a pawn or block, occupying a slot and
// optionally holding bonus counters paid to attach it. See DOCS/rules/speedrunners/pawns-abilities-and-cards.md
// ("Attaching cards").
type Attachment struct {
	InstanceID string      `json:"instanceId,omitempty"`
	UseMarkers []UseMarker `json:"useMarkers,omitempty"`
	CardID     string      `json:"cardId"`
	Slot       string      `json:"slot,omitempty"`
	SlotRef    string      `json:"slotRef,omitempty"`
	BonusPaid  int         `json:"bonusPaid,omitempty"`
	// MissionTag is the active mission tag, 1-based; 0 while the mission is inactive (Shadowraiders pp.15-16).
	MissionTag int `json:"missionTag,omitempty"`
	// MissionCount is the eliminations or turns counted toward the mission.
	MissionCount int `json:"missionCount,omitempty"`
	// MissionVisited is the blocks or spaces a traverse mission entered this turn.
	MissionVisited []string `json:"missionVisited,omitempty"`
	// Side is the grid direction of the block edge a block attachment sits against (ADR-0035); nil for pawn
	// attachments and legacy block attachments. The card covers the neighbouring cell and adds one space.
	Side *int `json:"side,omitempty"`
}

// PawnOnBoard is a pawn instance positioned in the Cybernet.
type PawnOnBoard struct {
	PawnID      string       `json:"pawnId"`
	OwnerID     string       `json:"ownerId"` // player id, or "" if free of player control
	Coord       Coord        `json:"coord"`
	SpaceID     string       `json:"spaceId"`
	Attachments []Attachment `json:"attachments,omitempty"`
	// AddOnsBanned bars Add-on attachments while the pawn stays on the board (Spammer, ADR-0032).
	AddOnsBanned bool `json:"addOnsBanned,omitempty"`
}

// HasSlotFilled is historical type-level occupancy. Source capacity uses physical slot queries.
func (p *PawnOnBoard) HasSlotFilled(slot string) bool {
	for _, a := range p.Attachments {
		if a.Slot == slot {
			return true
		}
	}
	return false
}

// Unlimited is the capacity of special / pawn spaces (no pawn limit).
const Unlimited = -1

// SpaceCapacity returns how many pawns a space of the given type may hold.
// -1 (Unlimited) means no limit.
func SpaceCapacity(spaceType string) int {
	switch spaceType {
	case "normal", "effect":
		return 1
	case "double":
		return 2 // legacy data only
	case "special", "pawn":
		return Unlimited
	default:
		return 1
	}
}

// SpaceCapacityFor prefers source-reviewed explicit capacity and falls back to
// the legacy type mapping so older saved games remain readable.
func SpaceCapacityFor(space *Space) int {
	if space != nil && space.Capacity != 0 {
		return int(space.Capacity)
	}
	if space == nil {
		return 0
	}
	return SpaceCapacity(space.Type)
}

// DeriveBoundarySpaces fills BoundarySpaces (indexed by local edge) from the open
// edges and each space's zoneIds via the layout's entrance->zone mapping
// (edgeZones, see BlockLayout.EdgeZones). A closed edge yields an empty list.
// No-op when BoundarySpaces is already the full 6.
func (b *Block) DeriveBoundarySpaces(edgeZones []string) {
	if len(b.BoundarySpaces) == 6 {
		return
	}
	out := make([][]string, 6)
	for e := 0; e < 6; e++ {
		out[e] = []string{}
		if e >= len(b.Edges) || !b.Edges[e] || e >= len(edgeZones) {
			continue
		}
		zone := edgeZones[e]
		for i := range b.Spaces {
			for _, z := range b.Spaces[i].ZoneIDs {
				if z == zone {
					out[e] = append(out[e], b.Spaces[i].ID)
					break
				}
			}
		}
	}
	b.BoundarySpaces = out
}

// Space returns the space definition with the given id on this block, or nil.
func (b *Block) Space(id string) *Space {
	for i := range b.Spaces {
		if b.Spaces[i].ID == id {
			return &b.Spaces[i]
		}
	}
	return nil
}

// PawnByID returns the board pawn with the given id, or nil.
func (cy *Cybernet) PawnByID(pawnID string) *PawnOnBoard {
	for _, p := range cy.Pawns {
		if p.PawnID == pawnID {
			return p
		}
	}
	return nil
}

// PawnsAt returns all board pawns on the block at coord c.
func (cy *Cybernet) PawnsAt(c Coord) []*PawnOnBoard {
	var out []*PawnOnBoard
	for _, p := range cy.Pawns {
		if p.Coord == c {
			out = append(out, p)
		}
	}
	return out
}

// SpaceOccupants returns the board pawns currently on a specific space.
func (cy *Cybernet) SpaceOccupants(c Coord, spaceID string) []*PawnOnBoard {
	var out []*PawnOnBoard
	for _, p := range cy.Pawns {
		if p.Coord == c && p.SpaceID == spaceID {
			out = append(out, p)
		}
	}
	return out
}

// PlacePawn adds a pawn to the board (no validation — callers validate first).
func (cy *Cybernet) PlacePawn(p *PawnOnBoard) {
	cy.Pawns = append(cy.Pawns, p)
}

// RemovePawn removes the board pawn with the given id, reporting whether it was
// present.
func (cy *Cybernet) RemovePawn(pawnID string) bool {
	for i, p := range cy.Pawns {
		if p.PawnID == pawnID {
			cy.Pawns = append(cy.Pawns[:i], cy.Pawns[i+1:]...)
			return true
		}
	}
	return false
}
