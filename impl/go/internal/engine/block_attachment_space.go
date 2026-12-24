package engine

import (
	"slices"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Block attachment geometry (SR-CARD-009, ADR-0035). A card attached to a block sits against one edge of it and
// becomes part of that block: it covers the neighbouring cell, so no block can be placed there, and adds one
// normal space for one pawn. The added space is adjacent to the block's spaces on that edge.
// Mirror: impl/ts/src/engine/block-attachment-space.ts.

// BlockAttachmentSpaceID names the space a block attachment adds.
func BlockAttachmentSpaceID(cardID string) string { return "attached:" + cardID }

// BlockAttachmentSides lists the grid directions a card may attach to on the block at coord: the block's edge has
// a connecting space and the neighbouring cell is empty (no block and no other attached card), as for placing a
// block (p.15).
func BlockAttachmentSides(gd *domain.GameData, cy *domain.Cybernet, coord domain.Coord) []int {
	pb := cy.At(coord)
	if pb == nil {
		return nil
	}
	def, ok := gd.BlockByID(pb.BlockID)
	if !ok {
		return nil
	}
	out := []int{}
	for dir := 0; dir < 6; dir++ {
		local := ((dir-pb.Rotation)%6 + 6) % 6
		if edgeHasSpace(def, pb.Rotation, dir) && len(def.BoundarySpaces) == 6 && len(def.BoundarySpaces[local]) > 0 && !cy.Occupied(coord.Neighbor(dir)) {
			out = append(out, dir)
		}
	}
	return out
}

// placedBlockDef returns the block definition at pb with the spaces its side attachments add. A block without
// one returns its shared definition unchanged.
func placedBlockDef(gd *domain.GameData, pb *domain.PlacedBlock) (*domain.Block, bool) {
	def, ok := gd.BlockByID(pb.BlockID)
	if !ok {
		return nil, false
	}
	sided := false
	for _, att := range pb.Attachments {
		sided = sided || att.Side != nil
	}
	if !sided || len(def.BoundarySpaces) != 6 {
		return def, true
	}
	b := *def
	b.Spaces = make([]domain.Space, len(def.Spaces))
	for i, sp := range def.Spaces {
		sp.Neighbors = slices.Clone(sp.Neighbors)
		b.Spaces[i] = sp
	}
	for _, att := range pb.Attachments {
		if att.Side == nil {
			continue
		}
		id := BlockAttachmentSpaceID(att.CardID)
		edge := def.BoundarySpaces[((*att.Side-pb.Rotation)%6+6)%6]
		for i := range b.Spaces {
			if slices.Contains(edge, b.Spaces[i].ID) {
				b.Spaces[i].Neighbors = append(b.Spaces[i].Neighbors, id)
			}
		}
		b.Spaces = append(b.Spaces, domain.Space{ID: id, Type: "normal", Capacity: 1, Neighbors: slices.Clone(edge)})
	}
	return &b, true
}
