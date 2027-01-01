package engine

import (
	"fmt"
	"slices"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// SupportsSearchBlockEffect reports whether a block's placement effect is in the registered
// subset a Search-drawn (or any official) tile may carry: no effect, or a typed effect whose
// bound op declares it eligible (T-DATA-006). String-form ids ("" kind), reserved kinds and
// effect nodes (T-DATA-011; "" kind) have no bound op and are unsupported.
func SupportsSearchBlockEffect(block *domain.Block) bool {
	effect := block.Effects.InCybernet
	if effect == nil {
		return true
	}
	op := boundOp(OpSurfaceBlock, effect.Kind)
	return op != nil && op.Eligible != nil && op.Eligible(OpEligibility{Use: "search", Block: block, Effect: effect})
}

// SearchDeclarationError checks public eligibility without inspecting the hidden tile.
func SearchDeclarationError(s *domain.GameState, gd *domain.GameData, playerID, pawnID, cardID string, flips ...*domain.Coord) error {
	if s.WinnerID != "" || s.Phase != domain.PhaseAction || s.PendingChoice != nil || s.PendingPhase != "" || s.PendingAttack != nil || s.PendingThreats != nil {
		return fmt.Errorf("Search cannot begin during pending resolution or outside the action phase")
	}
	player := s.PlayerByID(playerID)
	placed := s.Cybernet.PawnByID(pawnID)
	pawn, ok := gd.PawnByID(pawnID)
	if player == nil || player.ID != s.CurrentPlayerPtr().ID || placed == nil || !ok || placed.OwnerID != playerID {
		return fmt.Errorf("only the active player's controlled pawn may Search")
	}
	ability := effectiveAbility(gd, pawn, placed.Attachments, "search")
	if ability == nil || ability.Activation == "none" {
		return fmt.Errorf("the pawn cannot activate Search")
	}
	if ability.Activation != "card" && ability.Activation != "once-per-turn" {
		return fmt.Errorf("unsupported Search activation")
	}
	if ability.Activation == "card" && (cardID == "" || !cardInHand(player, cardID) || cardByID(gd, cardID) == nil) {
		return fmt.Errorf("Search requires one action card from the controller's hand")
	}
	if ability.Activation == "once-per-turn" && (cardID != "" || AbilityUseSpent(s, gd, player, pawnID, "search")) {
		return fmt.Errorf("free Search is already spent or cannot use a hand card")
	}
	if len(flips) > 0 && flips[0] != nil {
		if !slices.Contains(adjacentFaceDown(s, placed.Coord), *flips[0]) {
			return fmt.Errorf("Search turns up only a face-down block beside the pawn's block")
		}
		return nil
	}
	if len(s.BlockPile) == 0 {
		return fmt.Errorf("no blocks left in the pile")
	}
	reference := s.Cybernet.At(placed.Coord)
	if reference != nil {
		if block, ok := gd.BlockByID(reference.BlockID); ok {
			for dir := 0; dir < 6; dir++ {
				if edgeHasSpace(block, reference.Rotation, dir) && !s.Cybernet.Occupied(placed.Coord.Neighbor(dir)) {
					return nil
				}
			}
		}
	}
	return fmt.Errorf("the reference block has no open connecting side")
}

// BeginSearch commits activation and reveals one physical tile into PendingChoice.
func BeginSearch(s *domain.GameState, gd *domain.GameData, playerID, pawnID, cardID string, eventSinks ...*[]EngineEvent) error {
	return beginSearch(s, gd, playerID, pawnID, cardID, nil, eventSinks...)
}

// beginSearch is BeginSearch; flip names an adjacent face-down block to turn up instead (Shadowraiders p.29).
func beginSearch(s *domain.GameState, gd *domain.GameData, playerID, pawnID, cardID string, flip *domain.Coord, eventSinks ...*[]EngineEvent) error {
	if err := SearchDeclarationError(s, gd, playerID, pawnID, cardID, flip); err != nil {
		return err
	}
	events := phaseEventSink(eventSinks)
	placed := s.Cybernet.PawnByID(pawnID)
	player := s.PlayerByID(playerID)
	kind, reference, blockID := "place-block", placed.Coord, ""
	if flip != nil {
		kind, reference, blockID = "flip-block", *flip, s.Cybernet.FaceDownAt(*flip).BlockID
	} else {
		blockID = s.BlockPile[len(s.BlockPile)-1]
	}
	block, ok := gd.BlockByID(blockID)
	connected := false
	if ok {
		for _, edge := range block.Edges {
			connected = connected || edge
		}
	}
	duplicate := false
	for _, pb := range s.Cybernet.Blocks {
		duplicate = duplicate || pb.BlockID == blockID
	}
	if !ok || len(block.Edges) != 6 || !connected || duplicate {
		return fmt.Errorf("unsupported drawn block topology or duplicate physical block")
	}
	if cardID != "" {
		if err := removeCardFromHand(player, cardID); err != nil {
			return err
		}
		s.Discard = append(s.Discard, cardID)
		*events = append(*events, EngineEvent{Type: "card-discarded", CardID: cardID})
	} else {
		SpendAbilityUse(s, gd, player, pawnID, "search")
	}
	if flip == nil {
		s.BlockPile = s.BlockPile[:len(s.BlockPile)-1]
	}
	s.DecisionSerial++
	id := fmt.Sprintf("search-%d", s.DecisionSerial)
	s.PendingChoice = &domain.PendingChoice{ID: id, PlayerID: playerID, Kind: kind, EffectID: id, PawnID: pawnID, CardID: cardID, BlockID: blockID, Reference: &reference}
	*events = append(*events, EngineEvent{Type: EventBlockDrawn, PlayerID: playerID, PawnID: pawnID, Element: "block", ElementID: blockID, Coord: &reference})
	return nil
}

func SearchPlacementResponses(s *domain.GameState, gd *domain.GameData) []Action {
	out := []Action{}
	choice := s.PendingChoice
	if choice == nil || choice.Kind != "place-block" || choice.Reference == nil || choice.BlockID == "" {
		return out
	}
	// Offer only responses ResolveSearchPlacement can accept: an unsupported placement effect rejects every one.
	if block, ok := gd.BlockByID(choice.BlockID); ok && !SupportsSearchBlockEffect(block) {
		return out
	}
	for _, p := range ValidPlacements(s.Cybernet, gd, *choice.Reference, choice.BlockID) {
		if BonusPlacementError(s, gd, &domain.PlacedBlock{BlockID: choice.BlockID, Coord: choice.Reference.Neighbor(p.Dir), Rotation: p.Rotation}) != nil {
			continue
		}
		out = append(out, Action{Type: ActResolveChoice, PlayerID: choice.PlayerID, ChoiceID: choice.ID, OptionID: fmt.Sprintf("place:%d:%d", p.Dir, p.Rotation)})
	}
	return out
}

// ResolveSearchPlacement retains the paid activation on rejection via the live reducer.
func ResolveSearchPlacement(s *domain.GameState, gd *domain.GameData, a Action, eventSinks ...*[]EngineEvent) error {
	choice := s.PendingChoice
	option := a.OptionID
	valid := len(option) == 9 && option[:6] == "place:" && option[6] >= '0' && option[6] <= '5' && option[7] == ':' && option[8] >= '0' && option[8] <= '5'
	if choice == nil || choice.Kind != "place-block" || a.ChoiceID != choice.ID || choice.Reference == nil || choice.BlockID == "" || !valid {
		return fmt.Errorf("choose a current Search placement response")
	}
	if a.CardID != "" || len(a.CardIDs) > 0 || a.TargetID != "" || len(a.TargetIDs) > 0 || a.Coord != nil || a.SpaceID != "" || len(a.Path) > 0 || (a.PawnID != "" && a.PawnID != choice.PawnID) {
		return fmt.Errorf("a Search placement cannot change targets or pay another cost")
	}
	pawn := s.Cybernet.PawnByID(choice.PawnID)
	if pawn == nil || pawn.OwnerID != choice.PlayerID || pawn.Coord != *choice.Reference {
		return fmt.Errorf("the Search reference pawn is unavailable")
	}
	block, ok := gd.BlockByID(choice.BlockID)
	if ok && !SupportsSearchBlockEffect(block) {
		return fmt.Errorf("unsupported drawn block placement effect")
	}
	if err := BonusPlacementError(s, gd, &domain.PlacedBlock{BlockID: choice.BlockID, Coord: choice.Reference.Neighbor(int(option[6] - '0')), Rotation: int(option[8] - '0')}); err != nil {
		return err
	}
	if err := CanPlace(s.Cybernet, gd, *choice.Reference, int(option[6]-'0'), choice.BlockID, int(option[8]-'0')); err != nil {
		return err
	}
	return enterBlock(s, gd, choice, choice.Reference.Neighbor(int(option[6]-'0')), int(option[8]-'0'), phaseEventSink(eventSinks))
}

// flipResponses: the turned block stays where it is, in any rotation (p.29).
func flipResponses(s *domain.GameState) []Action {
	out, choice := []Action{}, s.PendingChoice
	if choice == nil || choice.Kind != "flip-block" {
		return out
	}
	for rotation := 0; rotation < 6; rotation++ {
		out = append(out, Action{Type: ActResolveChoice, PlayerID: choice.PlayerID, ChoiceID: choice.ID, OptionID: fmt.Sprintf("flip:%d", rotation)})
	}
	return out
}

func resolveFlip(s *domain.GameState, gd *domain.GameData, a Action, events *[]EngineEvent) error {
	choice := s.PendingChoice
	if choice != nil && choice.Kind == "flip-block" && a.ChoiceID == choice.ID {
		for rotation, response := range flipResponses(s) {
			if response.OptionID == a.OptionID {
				return enterBlock(s, gd, choice, *choice.Reference, rotation, events)
			}
		}
	}
	return fmt.Errorf("choose a rotation for the turned block")
}

// enterBlock brings the searched block into the Cybernet: its bonus icons, its effect and its threats.
func enterBlock(s *domain.GameState, gd *domain.GameData, choice *domain.PendingChoice, at domain.Coord, rotation int, events *[]EngineEvent) error {
	bonusKeys := map[string]bool{}
	for _, icon := range s.Cybernet.BonusIcons {
		bonusKeys[icon.Key] = true
	}
	pb, err := setBlock(s, gd, at, choice.BlockID, rotation)
	if err != nil {
		return err
	}
	s.PendingChoice = nil
	coord := pb.Coord
	*events = append(*events, EngineEvent{Type: EventBlockPlaced, PlayerID: choice.PlayerID, PawnID: choice.PawnID, Element: "block", ElementID: pb.BlockID, Coord: &coord})
	for _, icon := range s.Cybernet.BonusIcons {
		if !bonusKeys[icon.Key] {
			*events = append(*events, EngineEvent{Type: EventBonusIconCreated, Element: "bonus-icon", ElementID: icon.Key})
			if icon.CounterPlaced {
				*events = append(*events, EngineEvent{Type: EventBonusCounterPlaced, Element: "bonus-icon", ElementID: icon.Key, Amount: 1})
			}
		}
	}
	result, err := ApplyBlockEffectForTrigger(s, gd, pb.Coord, BlockEffectInCybernet, events)
	if err != nil {
		return err
	}
	// Caller events per primitive leaf: a single resolution is its own leaf; a sequence reports each step (T-DATA-011).
	for _, leaf := range effectLeaves(result) {
		if leaf.Kind == "area-attack" && leaf.Result != nil {
			*events = append(*events, EngineEvent{Type: EventRoll, PlayerID: choice.PlayerID, ActionType: ActResolveChoice, Roll: append([]int{}, leaf.Result.Roll...)})
		}
		if leaf.Kind == "gain-bonus-all-players" {
			for _, id := range leaf.PlayerIDs {
				*events = append(*events, EngineEvent{Type: EventBonusAwarded, PlayerID: id, Element: "block", ElementID: pb.BlockID, Amount: leaf.Amount})
			}
		}
	}
	checkWin(s)
	if s.WinnerID == "" && s.PendingBlockSacrifices == nil && s.PendingBlockDiscards == nil {
		return DeployThreats(s, gd, pb.Coord)
	}
	return nil
}
