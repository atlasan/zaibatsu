package engine

import (
	"fmt"
	"slices"
	"sort"
	"strings"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// The automated rivals of the solitaire modes (Shadowraiders rulebook pp.26-38, 42, ADR-0048): Chaos and Outbreak.
// A rival acts after a player's turn from its own hand of action cards. Numbers and components are mode data; Chaos'
// four sections are threats in the Cybernet, so ordinary combat rules read them.
// Mirror: impl/ts/src/engine/rival.ts.

const (
	chaosID    = "chaos"
	outbreakID = "outbreak"
)

// chaosSection returns the megacard section of a Chaos threat id, or "" for any other threat.
func chaosSection(threatID string) string {
	section, ok := strings.CutPrefix(threatID, "chaos:")
	if !ok {
		return ""
	}
	return section
}

// diceCore returns the Core whose printed direction dice orient the Cybernet (p.9), and those dice.
func diceCore(s *domain.GameState, gd *domain.GameData) (*domain.PlacedBlock, []int) {
	for _, placed := range s.Cybernet.Blocks {
		if block, ok := gd.BlockByID(placed.BlockID); ok && len(block.DirectionDice) == 6 {
			return placed, block.DirectionDice
		}
	}
	return nil, nil
}

// dieDirection is the direction a die points to, read from that Core.
func dieDirection(s *domain.GameState, gd *domain.GameData, die int) (int, error) {
	core, dice := diceCore(s, gd)
	if core == nil {
		return 0, fmt.Errorf("a direction roll needs a Core with direction dice")
	}
	return (slices.Index(dice, die) + core.Rotation) % 6, nil
}

// setupRival puts the rival beside the Cybernet: its cards, its shuffled Black ICE tokens and, for Chaos, its pawn on
// the Core.
func setupRival(s *domain.GameState, gd *domain.GameData, rule *domain.RivalRule) {
	s.Rival = &domain.RivalState{Kind: rule.Kind, Hand: []string{}}
	if rule.Kind == outbreakID {
		s.Rival.Steps = make([]int, len(rule.IceTokens))
	} else {
		core, _ := diceCore(s, gd)
		coord := core.Coord
		s.Rival.IcePile = append([]int{}, rule.IceTokens...)
		domain.ShuffleSlice(s.RNG, s.Rival.IcePile)
		s.Rival.Coord = &coord
		for _, section := range gd.Threats {
			if section.Type == "chaos" {
				s.Threats = append(s.Threats, domain.ThreatOnBoard{ID: "chaos:" + section.ID[6:], ThreatID: section.ID, Coord: coord, Status: "inactive"})
			}
		}
	}
	dealRival(s, rule)
}

func dealRival(s *domain.GameState, rule *domain.RivalRule) {
	for i := 0; i < rule.Hand; i++ {
		card, ok := draw(s)
		if !ok {
			return
		}
		s.Rival.Hand = append(s.Rival.Hand, card)
	}
}

// rivalPlays reports whether the rival takes a turn after the player's: a captured Chaos has stopped (p.34).
func rivalPlays(s *domain.GameState) bool { return s.Rival != nil && s.Rival.CapturedBy == "" }

// rivalControls reports whether Chaos controls the block or face-down block at coord.
func rivalControls(s *domain.GameState, coord domain.Coord) bool {
	return s.Rival != nil && slices.Contains(s.Rival.Markers, coord)
}

func rivalIdle(s *domain.GameState) bool {
	return s.PendingChoice == nil && s.PendingBlockSacrifices == nil && s.PendingBlockDiscards == nil && len(s.PendingEliminations) == 0 && len(s.EffectContinuations) == 0
}

func rivalHasToken(s *domain.GameState, section string) bool {
	return slices.ContainsFunc(s.Rival.Ice, func(t domain.RivalIce) bool { return t.Section == section })
}

// continueRival plays the rival's turn until it ends or a player's decision interrupts it, and reports whether the turn
// is over.
func continueRival(s *domain.GameState, gd *domain.GameData, events *[]EngineEvent) (bool, error) {
	rule := gd.Mode.Rival
	if rule.Kind == outbreakID && s.WinnerID == "" {
		if err := spreadOutbreak(s, gd, events); err != nil {
			return false, err
		}
	}
	// A refused effect restores the whole state, so the rival is always read from it.
	for s.WinnerID == "" && rivalIdle(s) && len(s.Rival.Hand) > 0 {
		if err := moveChaos(s, gd, events); err != nil {
			return false, err
		}
		cardID := s.Rival.Hand[0]
		s.Rival.Hand = s.Rival.Hand[1:]
		s.Discard = append(s.Discard, cardID)
		*events = append(*events, EngineEvent{Type: "rival-card", Element: "pawn", ElementID: chaosID, CardID: cardID})
		if err := activateChaos(s, gd, cardID, events); err != nil {
			return false, err
		}
	}
	if s.WinnerID != "" || !rivalIdle(s) {
		return false, nil
	}
	dealRival(s, rule)
	if len(s.Rival.Ice) > 0 {
		token := s.Rival.Ice[0]
		s.Rival.Ice = s.Rival.Ice[1:]
		s.Rival.IcePile = append(s.Rival.IcePile, token.Value)
		domain.ShuffleSlice(s.RNG, s.Rival.IcePile)
		for i := range s.Threats {
			if chaosSection(s.Threats[i].ID) == token.Section {
				s.Threats[i].Status = "inactive"
			}
		}
		*events = append(*events, EngineEvent{Type: "black-ice-removed", Element: "pawn", ElementID: chaosID, Amount: token.Value})
	}
	s.Rival.Acting = false
	return true, nil
}

// moveChaos moves Chaos one block in a random direction, ignoring spaces; outside the Cybernet it returns to the Core
// (p.30).
func moveChaos(s *domain.GameState, gd *domain.GameData, events *[]EngineEvent) error {
	if rivalHasToken(s, "d") {
		return nil
	}
	dir, err := dieDirection(s, gd, s.RNG.Intn(6)+1)
	if err != nil {
		return err
	}
	at := s.Rival.Coord.Neighbor(dir)
	if s.Cybernet.At(at) == nil && s.Cybernet.FaceDownAt(at) == nil {
		core, _ := diceCore(s, gd)
		at = core.Coord
	}
	s.Rival.Coord = &at
	for i := range s.Threats {
		if chaosSection(s.Threats[i].ID) != "" {
			s.Threats[i].Coord = at
		}
	}
	coord := at
	*events = append(*events, EngineEvent{Type: "rival-moved", Element: "pawn", ElementID: chaosID, Coord: &coord})
	return nil
}

// activateChaos uses one printed ability of the card; a card that prints several uses one at random (SH-MODE-005).
func activateChaos(s *domain.GameState, gd *domain.GameData, cardID string, events *[]EngineEvent) error {
	rule, at := gd.Mode.Rival, *s.Rival.Coord
	printed := []string{}
	if card := cardByID(gd, cardID); card != nil {
		for _, ability := range card.Activates {
			if ability == "delete" || ability == "icebreaker" || ability == "reboot" {
				printed = append(printed, ability)
			}
		}
	}
	if len(printed) == 0 {
		return nil
	}
	ability := printed[0]
	if len(printed) > 1 {
		ability = printed[s.RNG.Intn(len(printed))]
	}
	switch ability {
	case "delete":
		target := slices.ContainsFunc(s.Cybernet.Pawns, func(p *domain.PawnOnBoard) bool { return p.Coord == at && s.PlayerByID(p.OwnerID) != nil })
		if rivalHasToken(s, "c") || !target {
			return nil
		}
		ctx := &OpContext{State: s, Data: gd, Surface: OpSurfaceAttachPhase, SourceID: chaosID, Events: events}
		return phaseAreaAttack(ctx, "", rule.Skulls, &at, true, nil)
	case "icebreaker":
		chaosControls(s, gd, rule, events)
		return nil
	}
	// Reboot reactivates the block. An effect that cannot happen again, such as a pawn that already entered, does nothing.
	if s.Cybernet.At(at) == nil {
		return nil
	}
	placed, err := seedEventSpaces(s, gd, []domain.Coord{at})
	if err != nil {
		return err
	}
	if placed > 0 {
		*events = append(*events, EngineEvent{Type: "threats-placed", Amount: placed, Element: "pawn", ElementID: chaosID})
	}
	backup, reported := CloneState(s), len(*events)
	if _, err := ApplyBlockEffectForTrigger(s, gd, at, BlockEffectInCybernet, events); err != nil {
		*s = *backup
		*events = (*events)[:reported]
	}
	return nil
}

// releaseBlock removes the controller's marker and any additional markers from a block (SR-BOARD-027).
func releaseBlock(s *domain.GameState, placed *domain.PlacedBlock, toOwnerID string, events *[]EngineEvent) {
	if placed == nil {
		return
	}
	owner := s.PlayerByID(placed.OwnerID)
	if owner == nil {
		return
	}
	owner.ControlMarkersPlaced -= min(owner.ControlMarkersPlaced, 1+placed.ExtraMarkers)
	placed.ExtraMarkers, placed.OwnerID = 0, ""
	*events = append(*events, EngineEvent{Type: EventControlChanged, Element: "block", ElementID: fmt.Sprintf("%d,%d", placed.Coord.Q, placed.Coord.R), FromOwnerID: owner.ID, ToOwnerID: toOwnerID})
}

// chaosControls gives Chaos its block, face down too, except a Core; the block's control effect stays unused (p.30).
func chaosControls(s *domain.GameState, gd *domain.GameData, rule *domain.RivalRule, events *[]EngineEvent) {
	at := *s.Rival.Coord
	placed := s.Cybernet.At(at)
	if rivalControls(s, at) {
		return
	}
	if placed != nil {
		if block, ok := gd.BlockByID(placed.BlockID); ok && block.IsCentralCore {
			return
		}
	}
	releaseBlock(s, placed, chaosID, events)
	s.Rival.Markers = append(s.Rival.Markers, at)
	*events = append(*events, EngineEvent{Type: "rival-marker-placed", Element: "pawn", ElementID: chaosID, Coord: &at})
	if len(s.Rival.Markers) >= rule.Markers {
		s.WinnerID = chaosID
	}
}

// spreadOutbreak rolls one die per Icebreaker card and moves the marker of its direction one block toward the Core
// (pp.37-38).
func spreadOutbreak(s *domain.GameState, gd *domain.GameData, events *[]EngineEvent) error {
	rival, rule, dice := s.Rival, gd.Mode.Rival, 0
	for _, cardID := range rival.Hand {
		if cardActivates(gd, cardID, "icebreaker") {
			dice++
		}
		*events = append(*events, EngineEvent{Type: "rival-card", Element: "pawn", ElementID: outbreakID, CardID: cardID})
	}
	s.Discard = append(s.Discard, rival.Hand...)
	rival.Hand = []string{}
	if dice == 0 {
		return nil
	}
	roll := make([]int, dice)
	for i := range roll {
		roll[i] = s.RNG.Intn(6) + 1
	}
	*events = append(*events, EngineEvent{Type: EventRoll, Element: "pawn", ElementID: outbreakID, Roll: roll})
	for _, die := range roll {
		rival.Steps[die-1]++
		steps := rival.Steps[die-1]
		coord, err := outbreakCoord(s, gd, rule, die, steps)
		if err != nil {
			return err
		}
		*events = append(*events, EngineEvent{Type: "rival-moved", Element: "pawn", ElementID: outbreakID, Coord: &coord})
		if steps > rule.Arm {
			s.WinnerID = outbreakID
			return nil
		}
		releaseBlock(s, s.Cybernet.At(coord), outbreakID, events)
	}
	return nil
}

// outbreakCoord is where a marker stands after its steps; 0 steps is its Black ICE token at the edge.
func outbreakCoord(s *domain.GameState, gd *domain.GameData, rule *domain.RivalRule, die, steps int) (domain.Coord, error) {
	dir, err := dieDirection(s, gd, die)
	if err != nil {
		return domain.Coord{}, err
	}
	core, _ := diceCore(s, gd)
	at := core.Coord
	for i := 0; i < rule.Arm+1-steps; i++ {
		at = at.Neighbor(dir)
	}
	return at, nil
}

// rivalLosesBlock drives the rival from a block a player gains: Chaos' marker returns, an Outbreak marker starts over
// (p.38).
func rivalLosesBlock(s *domain.GameState, gd *domain.GameData, coord domain.Coord, events *[]EngineEvent) error {
	rival := s.Rival
	if rival == nil {
		return nil
	}
	if rivalControls(s, coord) {
		rival.Markers = slices.DeleteFunc(rival.Markers, func(at domain.Coord) bool { return at == coord })
		*events = append(*events, EngineEvent{Type: "rival-marker-returned", Element: "pawn", ElementID: rival.Kind, Coord: &coord})
	}
	for i, steps := range rival.Steps {
		if steps == 0 {
			continue
		}
		at, err := outbreakCoord(s, gd, gd.Mode.Rival, i+1, steps)
		if err != nil {
			return err
		}
		if at == coord {
			rival.Steps[i] = 0
			*events = append(*events, EngineEvent{Type: "rival-marker-returned", Element: "pawn", ElementID: rival.Kind, Coord: &coord})
		}
	}
	return nil
}

// woundChaos opens a random Black ICE value on the megacard for every defeated section (p.34).
func woundChaos(s *domain.GameState, threatIDs []string, events *[]EngineEvent) {
	for _, id := range threatIDs {
		section := chaosSection(id)
		if section == "" || s.Rival == nil {
			continue
		}
		last := len(s.Rival.IcePile) - 1
		value := s.Rival.IcePile[last]
		s.Rival.IcePile = s.Rival.IcePile[:last]
		s.Rival.Ice = append(s.Rival.Ice, domain.RivalIce{Section: section, Value: value})
		sort.Slice(s.Rival.Ice, func(i, j int) bool { return s.Rival.Ice[i].Section < s.Rival.Ice[j].Section })
		*events = append(*events, EngineEvent{Type: "black-ice-placed", Element: "pawn", ElementID: chaosID, Amount: value})
	}
}

// areaHitsChaos strikes every section of Chaos in the area of an attack; a nil coord is the whole Cybernet (p.34).
func areaHitsChaos(s *domain.GameState, gd *domain.GameData, roll []int, coord *domain.Coord, events *[]EngineEvent) {
	hit := []string{}
	for i := range s.Threats {
		t := &s.Threats[i]
		if chaosSection(t.ID) == "" || t.Status == "eliminated" || coord != nil && t.Coord != *coord {
			continue
		}
		if def := threatDef(gd, t.ThreatID); def != nil && Defeats(roll, def.Defense) {
			t.Status = "eliminated"
			hit = append(hit, t.ID)
		}
	}
	woundChaos(s, hit, events)
}

// chaosFaces are the ICE values a pawn in the block may break: those of the tokens on the megacard (p.34).
func chaosFaces(s *domain.GameState, coord domain.Coord) []int {
	faces := []int{}
	if s.Rival != nil && s.Rival.Kind == chaosID && s.Rival.CapturedBy == "" && *s.Rival.Coord == coord {
		for _, token := range s.Rival.Ice {
			faces = append(faces, token.Value)
		}
	}
	return faces
}

// captureChaos gives the player the megacard with one marker per printed medal; Chaos leaves the Cybernet.
func captureChaos(s *domain.GameState, gd *domain.GameData, playerID string, events *[]EngineEvent) {
	p := s.PlayerByID(playerID)
	s.Rival.CapturedBy = playerID
	s.Rival.Medals = min(gd.Mode.Rival.Reward, p.ControlMarkersTotal-p.ControlMarkersPlaced)
	p.ControlMarkersPlaced += s.Rival.Medals
	s.Threats = slices.DeleteFunc(s.Threats, func(t domain.ThreatOnBoard) bool { return chaosSection(t.ID) != "" })
	*events = append(*events, EngineEvent{Type: "rival-captured", PlayerID: playerID, Element: "pawn", ElementID: chaosID, Amount: s.Rival.Medals})
	checkWin(s)
}
