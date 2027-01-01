package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// The opening placement of a mode that starts with several blocks (Shadowraiders rulebook p.7, SH-SETUP-004). Players
// place in turn order from player one: the direction die picks a side of the Core, the drawn block goes at that end of
// the Cybernet, and the placing player chooses a legal rotation.
// Mirror: impl/ts/src/engine/opening-blocks.ts.

// openingRotations connect the block and leave a space on its far side. A block without opposite spaces only connects.
func openingRotations(gd *domain.GameData, blockID string, dir int) []int {
	out, through := []int{}, []int{}
	block, ok := gd.BlockByID(blockID)
	if !ok {
		return out
	}
	for rotation := 0; rotation < 6; rotation++ {
		if !edgeHasSpace(block, rotation, domain.Opposite(dir)) {
			continue
		}
		out = append(out, rotation)
		if edgeHasSpace(block, rotation, dir) {
			through = append(through, rotation)
		}
	}
	if len(through) > 0 {
		return through
	}
	return out
}

// continueOpening rolls, draws and asks the placing player for a rotation, or ends the setup.
func continueOpening(s *domain.GameState, gd *domain.GameData) error {
	setup := s.PendingSetup
	if setup == nil {
		return nil
	}
	if setup.BlocksLeft == 0 {
		s.PendingSetup = nil
		s.CurrentPlayer = 0
		if containsString(gd.Mode.Setup, "face-down-ring") {
			return layRing(s, gd)
		}
		return nil
	}
	dir, err := dieDirection(s, gd, s.RNG.Intn(6)+1)
	if err != nil {
		return err
	}
	core, _ := diceCore(s, gd)
	at := core.Coord
	for s.Cybernet.At(at.Neighbor(dir)) != nil {
		at = at.Neighbor(dir)
	}
	blockID := ""
	if hidden := s.Cybernet.FaceDownAt(at.Neighbor(dir)); hidden != nil {
		// A face-down block on the way is turned up instead of drawing a new one (p.41).
		blockID = hidden.BlockID
	} else if last := len(s.BlockPile) - 1; last >= 0 {
		blockID, s.BlockPile = s.BlockPile[last], s.BlockPile[:last]
	}
	if len(openingRotations(gd, blockID, dir)) == 0 {
		return fmt.Errorf("the opening needs a block with a space")
	}
	s.CurrentPlayer = setup.Seat
	s.DecisionSerial++
	id := fmt.Sprintf("opening-%d", s.DecisionSerial)
	s.PendingChoice = &domain.PendingChoice{ID: id, PlayerID: s.Players[setup.Seat].ID, Kind: "opening-block", EffectID: id, BlockID: blockID, Reference: &at, Amount: dir + 1}
	return nil
}

func openingResponses(s *domain.GameState, gd *domain.GameData) []Action {
	out := []Action{}
	c := s.PendingChoice
	if c == nil || c.Kind != "opening-block" {
		return out
	}
	dir := c.Amount - 1
	for _, rotation := range openingRotations(gd, c.BlockID, dir) {
		out = append(out, Action{Type: ActResolveChoice, PlayerID: c.PlayerID, ChoiceID: c.ID, OptionID: fmt.Sprintf("place:%d:%d", dir, rotation)})
	}
	return out
}

func resolveOpening(s *domain.GameState, gd *domain.GameData, a Action, events *[]EngineEvent) error {
	c := s.PendingChoice
	legal := false
	for _, option := range openingResponses(s, gd) {
		legal = legal || option.OptionID == a.OptionID
	}
	if c == nil || c.Kind != "opening-block" || a.ChoiceID != c.ID || !legal {
		return fmt.Errorf("choose a legal rotation for the opening block")
	}
	var dir, rotation int
	if _, err := fmt.Sscanf(a.OptionID, "place:%d:%d", &dir, &rotation); err != nil {
		return err
	}
	placed, err := setBlock(s, gd, c.Reference.Neighbor(dir), c.BlockID, rotation)
	if err != nil {
		return err
	}
	s.PendingChoice = nil
	coord := placed.Coord
	*events = append(*events, EngineEvent{Type: EventBlockPlaced, PlayerID: c.PlayerID, Element: "block", ElementID: placed.BlockID, Coord: &coord})
	if _, err := ApplyBlockEffectForTrigger(s, gd, placed.Coord, BlockEffectInCybernet, events); err != nil {
		return err
	}
	if err := DeployThreats(s, gd, placed.Coord); err != nil {
		return err
	}
	s.PendingSetup.BlocksLeft--
	s.PendingSetup.Seat = (s.PendingSetup.Seat + 1) % len(s.Players)
	return nil
}
