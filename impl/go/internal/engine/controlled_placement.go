package engine

import (
	"encoding/json"
	"fmt"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
	"slices"
)

func ValidateControlledPlacement(block *domain.Block, gd *domain.GameData) error {
	for _, entry := range []struct {
		name string
		e    *domain.BlockEffect
	}{{"inCybernet", block.Effects.InCybernet}, {"underControl", block.Effects.UnderControl}} {
		for _, e := range controlledPlacements(entry.e) {
			_, known := gd.PawnByID(e.Target)
			spaces, cards := 0, 0
			for _, sp := range block.Spaces {
				if sp.Type == "pawn" && sp.PawnID == e.Target {
					spaces++
				}
			}
			for _, c := range gd.ControlCards {
				if c.Subject.Kind == "pawn" && c.Subject.ID == e.Target {
					cards++
				}
			}
			if entry.name != "underControl" || !known || e.Amount != 0 || e.MinimumControlledPawns != 0 || spaces != 1 || cards != 1 {
				return fmt.Errorf("controlled placement requires under-control timing, a known pawn, one matching space and physical control card")
			}
		}
	}
	return nil
}

// controlledPlacements lists the place-controlled-pawn effects of a slot: a descriptor, or the nodes of an effect node,
// composer steps included (Landfill).
func controlledPlacements(e *domain.BlockEffect) []*domain.BlockEffect {
	if e == nil {
		return nil
	}
	if e.Node != nil {
		return nodePlacements(e.Node)
	}
	if e.Kind == "place-controlled-pawn" {
		return []*domain.BlockEffect{e}
	}
	return nil
}

func nodePlacements(node *domain.EffectNode) []*domain.BlockEffect {
	if node.Op == "place-controlled-pawn" {
		descriptor := &domain.BlockEffect{Kind: node.Op}
		if target, ok := node.Params["target"]; ok {
			_ = json.Unmarshal(target, &descriptor.Target)
		}
		if amount, ok := node.Params["amount"]; ok {
			_ = json.Unmarshal(amount, &descriptor.Amount)
		}
		return []*domain.BlockEffect{descriptor}
	}
	out := []*domain.BlockEffect{}
	names := make([]string, 0, len(node.Params))
	for name := range node.Params {
		names = append(names, name)
	}
	slices.Sort(names)
	for _, name := range names {
		var steps []*domain.EffectNode
		if json.Unmarshal(node.Params[name], &steps) != nil {
			continue
		}
		for _, step := range steps {
			if step != nil && step.Op != "" {
				out = append(out, nodePlacements(step)...)
			}
		}
	}
	return out
}

func placeControlledPawn(s *domain.GameState, gd *domain.GameData, coord domain.Coord, pawnID string, events *[]EngineEvent) (*domain.PawnOnBoard, error) {
	ownerID := ""
	if placed := s.Cybernet.At(coord); placed != nil {
		ownerID = placed.OwnerID
	}
	return placePawnUnderControl(s, gd, coord, ownerID, pawnID, events, false)
}

// placePawnUnderControl puts the pawn on its printed icon space under the player's control, whoever controls the block
// (Shadowraiders p.19). With elsewhere, a full icon space sends it to the block's first open space instead of failing.
func placePawnUnderControl(s *domain.GameState, gd *domain.GameData, coord domain.Coord, playerID, pawnID string, events *[]EngineEvent, elsewhere bool) (*domain.PawnOnBoard, error) {
	placed := s.Cybernet.At(coord)
	if placed == nil {
		return nil, fmt.Errorf("controlled placement needs a controlled block")
	}
	block, ok := gd.BlockByID(placed.BlockID)
	owner := s.PlayerByID(playerID)
	_, known := gd.PawnByID(pawnID)
	if s.RulesVersion == "" || !ok || owner == nil || !known {
		return nil, fmt.Errorf("controlled placement needs a controlled block and matching physical pawn/card")
	}
	spaceID := ""
	spaces, cards := 0, 0
	var card *domain.ControlCardState
	for _, sp := range block.Spaces {
		if sp.PawnID == pawnID {
			spaceID = sp.ID
			spaces++
		}
	}
	for i := range s.ControlCards {
		c := &s.ControlCards[i]
		if c.Subject.Kind == "pawn" && c.Subject.ID == pawnID {
			card = c
			cards++
		}
	}
	if spaces != 1 || cards != 1 {
		return nil, fmt.Errorf("controlled placement needs a matching physical pawn/card")
	}
	existing := s.Cybernet.PawnByID(pawnID)
	count := 0
	reserve, retained := false, false
	for _, p := range s.Cybernet.Pawns {
		if p.PawnID == pawnID {
			count++
		}
	}
	for _, id := range s.Reserve {
		if id == pawnID {
			count++
			reserve = true
		}
	}
	for _, id := range s.Eliminated {
		if id == pawnID {
			count++
			retained = true
		}
	}
	if slices.Contains(s.OutOfGame, pawnID) || count != 1 || reserve && (card.Zone != "common" || card.OwnerID != "") || existing != nil && (card.OwnerID != existing.OwnerID || existing.OwnerID != "" && card.Zone != "control" || existing.OwnerID == "" && card.Zone != "common") || retained && (card.Zone != "control" || s.PlayerByID(card.OwnerID) == nil) {
		return nil, fmt.Errorf("controlled placement physical pool/control-card mismatch")
	}
	if elsewhere && CanEndOn(gd, s.Cybernet, coord, spaceID, pawnID) != nil {
		if open := firstOpenSpace(gd, s.Cybernet, coord, pawnID); open != "" {
			spaceID = open
		}
	}
	if err := CanEndOn(gd, s.Cybernet, coord, spaceID, pawnID); err != nil {
		return nil, err
	}
	if existing != nil && existing.OwnerID != owner.ID {
		ids := []string{}
		for _, a := range existing.Attachments {
			ids = append(ids, a.CardID)
		}
		discardAttachments(s, existing)
		for _, id := range ids {
			*events = append(*events, EngineEvent{Type: "card-discarded", CardID: id})
		}
	}
	pawn := existing
	if pawn == nil {
		pawn = &domain.PawnOnBoard{PawnID: pawnID, OwnerID: card.OwnerID, Coord: coord, SpaceID: spaceID}
	}
	moved := existing != nil && (pawn.Coord != coord || pawn.SpaceID != spaceID)
	pawn.Coord = coord
	pawn.SpaceID = spaceID
	if existing == nil {
		s.Cybernet.PlacePawn(pawn)
		c := coord
		*events = append(*events, EngineEvent{Type: EventPawnPlaced, Element: "pawn", ElementID: pawnID, ToOwnerID: owner.ID, Coord: &c, SpaceID: spaceID})
	} else if moved {
		c := coord
		*events = append(*events, EngineEvent{Type: "pawn-relocated", PawnID: pawnID, Coord: &c, SpaceID: spaceID})
	}
	s.Reserve = slices.DeleteFunc(s.Reserve, func(id string) bool { return id == pawnID })
	s.Eliminated = slices.DeleteFunc(s.Eliminated, func(id string) bool { return id == pawnID })
	if err := GainPawnControl(s, gd, pawnID, owner.ID, events); err != nil {
		return nil, err
	}
	return pawn, nil
}
