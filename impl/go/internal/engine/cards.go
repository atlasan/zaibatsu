package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// PlayRebootCard uses a matching Reboot action part (the discard-four alternative remains).
func PlayRebootCard(s *domain.GameState, gd *domain.GameData, playerID, cardID, pawnID string, destination ...SpaceRef) (*domain.PawnOnBoard, error) {
	p := s.PlayerByID(playerID)
	if p == nil || !cardInHand(p, cardID) || !cardActivates(gd, cardID, "reboot") {
		return nil, fmt.Errorf("select a Reboot card in hand")
	}
	pawn, err := Reboot(s, gd, pawnID, playerID, destination...)
	if err != nil {
		return nil, err
	}
	_ = consumeCard(s, p, cardID)
	return pawn, nil
}

// Action-card use resolution: playing cards from hand to drive the core
// abilities. Mirrors impl/ts/src/engine/cards.ts. See DOCS/rules/speedrunners/pawns-abilities-and-cards.md
// ("Action cards — ways to use an action card"). Backlog: card-use resolution.
//
// An action card is multi-use; one use is chosen per play. This layer covers the
// ability-activation uses:
//   - Delete / Icebreaker: play ONE card whose `activates` lists the ability.
//   - Search: discard ONE card (any card).
//   - Reboot: discard FOUR cards (any cards).
// The remaining two uses — activate card movement, and attach to an element — are
// now covered by PlayMove and the attachment resolvers below this layer.
//
// Consumed cards move to the discard pile. Illegal plays are rejected WITHOUT
// consuming a card; a legal play (including a Delete/Icebreak that rolls a miss)
// consumes it.

// cardByID returns the action-card definition with the given id, or nil.
func cardByID(gd *domain.GameData, id string) *domain.ActionCard {
	for i := range gd.Cards {
		if gd.Cards[i].ID == id {
			return &gd.Cards[i]
		}
	}
	return nil
}

// cardInHand reports whether the player holds at least one copy of cardID.
func cardInHand(p *domain.Player, cardID string) bool {
	for _, c := range p.Hand {
		if c == cardID {
			return true
		}
	}
	return false
}

// cardActivates reports whether the card can activate the named ability.
func cardActivates(gd *domain.GameData, cardID, ability string) bool {
	c := cardByID(gd, cardID)
	if c == nil {
		return false
	}
	for _, a := range c.Activates {
		if a == ability {
			return true
		}
	}
	return false
}

// consumeCard removes one copy of cardID from the player's hand and moves it to
// the discard pile.
func consumeCard(s *domain.GameState, p *domain.Player, cardID string, discardNow ...bool) error {
	if s.PlayedCardOwners != nil && len(s.PlayedCardOwners) != len(s.PlayedCards) {
		return fmt.Errorf("played card ownership does not match physical cards")
	}
	for i, c := range p.Hand {
		if c == cardID {
			p.Hand = append(p.Hand[:i], p.Hand[i+1:]...)
			if (s.RulesVersion != "" || s.Phase == domain.PhaseAction || s.PendingPhase != "") && !(len(discardNow) > 0 && discardNow[0]) {
				if s.RulesVersion != "" {
					if s.PlayedCardOwners == nil {
						s.PlayedCardOwners = []string{}
						for range s.PlayedCards {
							s.PlayedCardOwners = append(s.PlayedCardOwners, s.CurrentPlayerPtr().ID)
						}
					}
					if len(s.PlayedCardOwners) != len(s.PlayedCards) {
						return fmt.Errorf("played card ownership does not match physical cards")
					}
					s.PlayedCardOwners = append(s.PlayedCardOwners, p.ID)
				}
				s.PlayedCards = append(s.PlayedCards, cardID)
			} else {
				s.Discard = append(s.Discard, cardID)
			}
			return nil
		}
	}
	return fmt.Errorf("card %q is not in %s's hand", cardID, p.ID)
}

// handContainsAll reports whether the player holds all of the given cards,
// counting duplicates.
func handContainsAll(p *domain.Player, cardIDs []string) bool {
	counts := map[string]int{}
	for _, c := range p.Hand {
		counts[c]++
	}
	for _, id := range cardIDs {
		if counts[id] <= 0 {
			return false
		}
		counts[id]--
	}
	return true
}

// requireOwnedActor validates that pawnID is on the board and controlled by playerID.
func requireOwnedActor(s *domain.GameState, playerID, pawnID string) error {
	pob := s.Cybernet.PawnByID(pawnID)
	if pob == nil {
		return fmt.Errorf("pawn %q is not on the board", pawnID)
	}
	if pob.OwnerID != playerID {
		return fmt.Errorf("pawn %q is not controlled by %s", pawnID, playerID)
	}
	return nil
}

// PlayMove plays a movement-valued action card and consumes it after a legal
// path. Its explicit card budget does not consume the pawn's once-per-turn move.
func PlayMove(s *domain.GameState, gd *domain.GameData, playerID, cardID, pawnID string, path []SpaceRef) (*domain.PawnOnBoard, error) {
	player := s.PlayerByID(playerID)
	if player == nil {
		return nil, fmt.Errorf("unknown player %q", playerID)
	}
	if !cardInHand(player, cardID) {
		return nil, fmt.Errorf("card %q is not in %s's hand", cardID, playerID)
	}
	card := cardByID(gd, cardID)
	if card == nil || card.Movement <= 0 {
		return nil, fmt.Errorf("card %q has no movement value", cardID)
	}
	if err := requireOwnedActor(s, playerID, pawnID); err != nil {
		return nil, err
	}
	pob, err := movePath(s, gd, pawnID, path, card.Movement, true, cardMoveIsStealth(gd, s.Cybernet.PawnByID(pawnID), cardID))
	if err != nil {
		return nil, err
	}
	_ = consumeCard(s, player, cardID)
	return pob, nil
}

// PlayDelete plays a Delete-capable card to activate the attacker's Delete
// ability against a co-located target. The card is consumed only if the play is
// legal (a rolled miss still consumes it).
func PlayDelete(s *domain.GameState, gd *domain.GameData, playerID, cardID, attackerID, targetID string, extraSkulls int, sinks ...*[]EngineEvent) (DeleteResult, error) {
	var res DeleteResult
	player := s.PlayerByID(playerID)
	if player == nil {
		return res, fmt.Errorf("unknown player %q", playerID)
	}
	if !cardInHand(player, cardID) {
		return res, fmt.Errorf("card %q is not in %s's hand", cardID, playerID)
	}
	if !cardActivates(gd, cardID, "delete") {
		return res, fmt.Errorf("card %q cannot activate Delete", cardID)
	}
	if err := requireOwnedActor(s, playerID, attackerID); err != nil {
		return res, err
	}
	res, err := deleteWithEvents(s, gd, attackerID, targetID, extraSkulls, phaseEventSink(sinks), "card")
	if err != nil {
		return res, err
	}
	_ = consumeCard(s, player, cardID)
	return res, nil
}

// PlayDeleteMulti spends one Delete card and assigns dice, including concentration.
func PlayDeleteMulti(s *domain.GameState, gd *domain.GameData, playerID, cardID, attackerID string, targetIDs []string, extraSkulls int, sinks ...*[]EngineEvent) (DeleteMultiResult, error) {
	var res DeleteMultiResult
	p := s.PlayerByID(playerID)
	if p == nil {
		return res, fmt.Errorf("unknown player %q", playerID)
	}
	if !cardInHand(p, cardID) {
		return res, fmt.Errorf("card %q is not in %s's hand", cardID, playerID)
	}
	if !cardActivates(gd, cardID, "delete") {
		return res, fmt.Errorf("card %q cannot activate Delete", cardID)
	}
	if err := requireOwnedActor(s, playerID, attackerID); err != nil {
		return res, err
	}
	res, err := deleteMultiWithEvents(s, gd, attackerID, targetIDs, extraSkulls, phaseEventSink(sinks), "card")
	if err != nil {
		return res, err
	}
	_ = consumeCard(s, p, cardID)
	return res, nil
}

// PlayDeleteArea spends a Delete card to activate a Bomb-class area Delete.
func PlayDeleteArea(s *domain.GameState, gd *domain.GameData, playerID, cardID, attackerID string, extraSkulls int, sinks ...*[]EngineEvent) (DeleteAreaResult, error) {
	var res DeleteAreaResult
	player := s.PlayerByID(playerID)
	if player == nil {
		return res, fmt.Errorf("unknown player %q", playerID)
	}
	if !cardInHand(player, cardID) {
		return res, fmt.Errorf("card %q is not in %s's hand", cardID, playerID)
	}
	if !cardActivates(gd, cardID, "delete") {
		return res, fmt.Errorf("card %q cannot activate Delete", cardID)
	}
	if err := requireOwnedActor(s, playerID, attackerID); err != nil {
		return res, err
	}
	res, err := deleteAreaWithEvents(s, gd, attackerID, extraSkulls, phaseEventSink(sinks), "card")
	if err != nil {
		return res, err
	}
	_ = consumeCard(s, player, cardID)
	return res, nil
}

// PlayIcebreakBlock plays an Icebreaker-capable card to Icebreak the block the
// attacker occupies.
func PlayIcebreakBlock(s *domain.GameState, gd *domain.GameData, playerID, cardID, attackerID string, coord domain.Coord, extraRollDice int, sinks ...*[]EngineEvent) (IcebreakResult, error) {
	var res IcebreakResult
	player := s.PlayerByID(playerID)
	if player == nil {
		return res, fmt.Errorf("unknown player %q", playerID)
	}
	if !cardInHand(player, cardID) {
		return res, fmt.Errorf("card %q is not in %s's hand", cardID, playerID)
	}
	if !cardActivates(gd, cardID, "icebreaker") {
		return res, fmt.Errorf("card %q cannot activate Icebreaker", cardID)
	}
	if err := requireOwnedActor(s, playerID, attackerID); err != nil {
		return res, err
	}
	var payment func() error
	if s.RulesVersion != "" {
		payment = func() error { return consumeCard(s, player, cardID) }
	}
	base := len(s.EffectContinuations)
	res, err := icebreakBlockWithPayment(s, gd, attackerID, coord, extraRollDice, false, payment, sinks...)
	if err != nil {
		return res, err
	}
	// An effect choice opened by the block's underControl effect defers the card's on-icebreak effects
	// after the underControl remainder (T-DATA-024).
	if res.Success && !deferIcebreakCardEffects(s, gd, base, playerID, cardID, coord) {
		if _, err := ApplyCardEffectsForTrigger(s, gd, playerID, cardID, "on-icebreak", &coord); err != nil {
			return res, err
		}
	}
	if s.RulesVersion == "" {
		_ = consumeCard(s, player, cardID)
	}
	return res, nil
}

// PlayIcebreakPawn plays an Icebreaker-capable card to Icebreak a co-located pawn.
func PlayIcebreakPawn(s *domain.GameState, gd *domain.GameData, playerID, cardID, attackerID, targetID string, extraRollDice int, sinks ...*[]EngineEvent) (IcebreakResult, error) {
	var res IcebreakResult
	player := s.PlayerByID(playerID)
	if player == nil {
		return res, fmt.Errorf("unknown player %q", playerID)
	}
	if !cardInHand(player, cardID) {
		return res, fmt.Errorf("card %q is not in %s's hand", cardID, playerID)
	}
	if !cardActivates(gd, cardID, "icebreaker") {
		return res, fmt.Errorf("card %q cannot activate Icebreaker", cardID)
	}
	if err := requireOwnedActor(s, playerID, attackerID); err != nil {
		return res, err
	}
	res, err := icebreakPawn(s, gd, attackerID, targetID, extraRollDice, false, phaseEventSink(sinks))
	if err != nil {
		return res, err
	}
	_ = consumeCard(s, player, cardID)
	return res, nil
}

// PlaySearch discards one card (any card) to activate a pawn's Search ability.
func PlaySearch(s *domain.GameState, gd *domain.GameData, playerID, cardID, pawnID string, dir, rot int) (*domain.PlacedBlock, error) {
	player := s.PlayerByID(playerID)
	if player == nil {
		return nil, fmt.Errorf("unknown player %q", playerID)
	}
	if !cardInHand(player, cardID) {
		return nil, fmt.Errorf("card %q is not in %s's hand", cardID, playerID)
	}
	if err := requireOwnedActor(s, playerID, pawnID); err != nil {
		return nil, err
	}
	pb, err := Search(s, gd, pawnID, dir, rot)
	if err != nil {
		return nil, err
	}
	_ = consumeCard(s, player, cardID, true)
	return pb, nil
}

// PlayReboot discards four cards (any cards) to activate Reboot on an eliminated
// pawn, returning it to the Central Core under playerID's control.
func PlayReboot(s *domain.GameState, gd *domain.GameData, playerID string, cardIDs []string, pawnID string, destination ...SpaceRef) (*domain.PawnOnBoard, error) {
	player := s.PlayerByID(playerID)
	if player == nil {
		return nil, fmt.Errorf("unknown player %q", playerID)
	}
	if len(cardIDs) != 4 {
		return nil, fmt.Errorf("Reboot requires discarding exactly 4 cards, got %d", len(cardIDs))
	}
	if !handContainsAll(player, cardIDs) {
		return nil, fmt.Errorf("%s does not hold all 4 cards to discard", playerID)
	}
	pob, err := Reboot(s, gd, pawnID, playerID, destination...)
	if err != nil {
		return nil, err
	}
	for _, c := range cardIDs {
		_ = consumeCard(s, player, c, true)
	}
	return pob, nil
}
