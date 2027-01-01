package engine

import (
	"fmt"
	"slices"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// The starting layouts of the modes that begin with face-down blocks (Shadowraiders rulebook pp.28, 36, 41, 42,
// SH-MODE-004) and the Search that turns one face up (p.29). Mirror: impl/ts/src/engine/cybernet-layouts.ts.

// coreRow is the number of blocks between the two Cores of Total War.
const coreRow = 3

// ringRadius is how far the face-down ring reaches from the Core with direction dice.
const ringRadius = 2

// layFaceDown takes the next block of the pile and lays it face down, unseen.
func layFaceDown(s *domain.GameState, coord domain.Coord) error {
	last := len(s.BlockPile) - 1
	if last < 0 {
		return fmt.Errorf("not enough blocks for the starting layout")
	}
	s.Cybernet.FaceDown = append(s.Cybernet.FaceDown, domain.FaceDownBlock{BlockID: s.BlockPile[last], Coord: coord})
	s.BlockPile = s.BlockPile[:last]
	return nil
}

// layArms lays one straight arm of blocks from every side of the Core.
func layArms(s *domain.GameState, length int) error {
	for dir := 0; dir < 6; dir++ {
		at := s.Cybernet.Blocks[0].Coord
		for i := 0; i < length; i++ {
			at = at.Neighbor(dir)
			if err := layFaceDown(s, at); err != nil {
				return err
			}
		}
	}
	return nil
}

// layRing fills every empty cell within two blocks of the Core, row by row.
func layRing(s *domain.GameState, gd *domain.GameData) error {
	core, _ := diceCore(s, gd)
	for r := -ringRadius; r <= ringRadius; r++ {
		for q := -ringRadius; q <= ringRadius; q++ {
			at := domain.Coord{Q: core.Coord.Q + q, R: core.Coord.R + r}
			if q+r > ringRadius || q+r < -ringRadius || s.Cybernet.Occupied(at) {
				continue
			}
			if err := layFaceDown(s, at); err != nil {
				return err
			}
		}
	}
	return nil
}

// setBlock puts a block face up at coord, whatever lay there face down, and forms the bonus icons it completes.
func setBlock(s *domain.GameState, gd *domain.GameData, coord domain.Coord, blockID string, rotation int) (*domain.PlacedBlock, error) {
	placed, hidden := &domain.PlacedBlock{BlockID: blockID, Rotation: rotation, Coord: coord}, s.Cybernet.FaceDown
	s.Cybernet.FaceDown = slices.DeleteFunc(slices.Clone(hidden), func(b domain.FaceDownBlock) bool { return b.Coord == coord })
	s.Cybernet.Blocks = append(s.Cybernet.Blocks, placed)
	if _, err := DetectBonusIconsAfterPlacement(s, gd, placed); err != nil {
		s.Cybernet.Blocks = s.Cybernet.Blocks[:len(s.Cybernet.Blocks)-1]
		s.Cybernet.FaceDown = hidden
		return nil, err
	}
	return placed, nil
}

// adjacentFaceDown lists the face-down blocks beside coord, in direction order.
func adjacentFaceDown(s *domain.GameState, coord domain.Coord) []domain.Coord {
	out := []domain.Coord{}
	for dir := 0; dir < 6; dir++ {
		if at := coord.Neighbor(dir); s.Cybernet.FaceDownAt(at) != nil {
			out = append(out, at)
		}
	}
	return out
}
