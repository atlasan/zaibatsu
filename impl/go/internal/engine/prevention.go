package engine

import (
	"fmt"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// PreventionCards lists, once each in attachment order, the pawn's attached cards whose elimination prevention
// kind has an op bound on the elimination-prevention surface (T-DATA-021).
func PreventionCards(s *domain.GameState, gd *domain.GameData, pawnID string) []string {
	cards := []string{}
	pawn := s.Cybernet.PawnByID(pawnID)
	if pawn == nil {
		return cards
	}
	for _, att := range pawn.Attachments {
		card := attachedCard(gd, att)
		if card != nil && card.Attach != nil && card.Attach.EliminationPrevention != nil && boundOp(OpSurfaceEliminationPrevention, card.Attach.EliminationPrevention.Kind) != nil && !containsString(cards, att.CardID) {
			cards = append(cards, att.CardID)
		}
	}
	return cards
}

// offerEliminationPrevention opens only the replacement window named by a typed attachment: the prevention of the
// first attached prevention card resolves through the op bound to its kind (surface hook, T-DATA-021), which
// holds the pawn's cleanup behind its choice.
func offerEliminationPrevention(s *domain.GameState, gd *domain.GameData, pawnID, cause string) (bool, error) {
	cards := PreventionCards(s, gd, pawnID)
	if len(cards) == 0 {
		return false, nil
	}
	if cause == "sacrifice" {
		return false, nil // a sacrifice is a chosen cost, not a preventable elimination (ADR-0034)
	}
	if s.PendingChoice != nil || len(s.PendingEliminations) > 0 {
		return false, fmt.Errorf("simultaneous elimination-prevention ordering is unresolved; this combination remains provisional")
	}
	pawn := s.Cybernet.PawnByID(pawnID)
	if s.PlayerByID(pawn.OwnerID) == nil {
		return false, fmt.Errorf("the prevention decision needs a controlling player")
	}
	prevention := cardByID(gd, cards[0]).Attach.EliminationPrevention
	op := boundOp(OpSurfaceEliminationPrevention, prevention.Kind)
	// offerEliminationPrevention has no event sink: an elimination-prevention op emits nothing when it opens its choice.
	if _, err := op.Resolve(preventionOpContext(s, gd, cards[0], pawn.OwnerID, &[]EngineEvent{}), OpEffect{Prevention: &OpPrevention{Effect: prevention, PawnID: pawnID, Cause: cause, CardIDs: cards}}); err != nil {
		return false, err
	}
	return true, nil
}

// preventionOpContext is the OpContext of an elimination prevention (T-DATA-021): the prevention card is the
// source and the threatened pawn's controller the actor; there is no coordinate.
func preventionOpContext(s *domain.GameState, gd *domain.GameData, cardID, actor string, events *[]EngineEvent) *OpContext {
	return &OpContext{State: s, Data: gd, Surface: OpSurfaceEliminationPrevention, Trigger: "on-elimination", SourceID: cardID, Actor: actor, Events: events}
}

// attemptEliminatePawn defers final cleanup only for a source-defined replacement. An optional second sink takes what
// the elimination earns when the journal derives the elimination itself from the state change.
func attemptEliminatePawn(s *domain.GameState, gd *domain.GameData, pawnID, cause string, events ...*[]EngineEvent) (bool, error) {
	offered, err := offerEliminationPrevention(s, gd, pawnID, cause)
	if err != nil || offered {
		return false, err
	}
	return finalizePawnElimination(s, pawnID, gd, phaseEventSink(events), events[min(1, len(events)):]...)
}

// PreventionResponses lists the open prevent-elimination choice's responses: prevent with each attached prevention
// card, then allow. The prevent-by-discarding-self op choice offers them (T-DATA-021).
func PreventionResponses(s *domain.GameState, gd *domain.GameData) []Action {
	out := []Action{}
	choice := s.PendingChoice
	if choice == nil || choice.Kind != "prevent-elimination" {
		return out
	}
	for _, cardID := range PreventionCards(s, gd, choice.PawnID) {
		out = append(out, Action{Type: ActResolveChoice, ChoiceID: choice.ID, PlayerID: choice.PlayerID, OptionID: "prevent", CardID: cardID})
	}
	return append(out, Action{Type: ActResolveChoice, ChoiceID: choice.ID, PlayerID: choice.PlayerID, OptionID: "allow"})
}

// ResolveEliminationChoice is the elimination-prevention choice shell (T-DATA-021): it checks the open choice is
// current, holds the pending elimination and is answered by an op bound on elimination-prevention, runs that
// op's OpChoice (prevent-by-discarding-self answers prevent-elimination) and closes the choice and the pending
// elimination. resolveOpChoice then resumes the phase.
func ResolveEliminationChoice(s *domain.GameState, gd *domain.GameData, a Action, events *[]EngineEvent) error {
	choice := s.PendingChoice
	if choice == nil || choice.ID != a.ChoiceID || len(s.PendingEliminations) != 1 || s.PendingEliminations[0].ID != choice.EffectID {
		return fmt.Errorf("unknown or stale elimination choice")
	}
	op, answer := choiceOp(choice.Kind)
	if answer.Resolve == nil || opBindingKind(op, OpSurfaceEliminationPrevention) == "" {
		return fmt.Errorf("unknown or stale elimination choice")
	}
	prevention := &OpPrevention{PawnID: choice.PawnID, Cause: s.PendingEliminations[0].Cause, CardIDs: choice.CardIDs}
	if card := cardByID(gd, choice.CardID); card != nil && card.Attach != nil {
		prevention.Effect = card.Attach.EliminationPrevention
	}
	if _, err := answer.Resolve(preventionOpContext(s, gd, choice.CardID, choice.PlayerID, events), OpEffect{Prevention: prevention}, choice, a); err != nil {
		return err
	}
	s.PendingChoice = nil
	s.PendingEliminations = nil
	s.AttackCredit = nil
	return nil
}
