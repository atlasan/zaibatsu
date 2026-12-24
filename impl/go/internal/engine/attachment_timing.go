package engine

import (
	"fmt"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

func SupportsAttachmentTiming(card *domain.ActionCard) bool {
	effects := []domain.CardEffect{}
	for _, effect := range card.Effects {
		if effect.Trigger == "on-attach" {
			effects = append(effects, effect)
		}
	}
	if len(effects) == 0 {
		return true
	}
	if len(effects) == 1 && effects[0].Kind == "place-pawn" && card.Attach != nil && card.Attach.As == "block" && card.Attach.Cost == 0 && effects[0].Amount == 0 && effects[0].Target != "" {
		return true // Gentleman Loser: place the pawn on the space the card adds (ADR-0035)
	}
	return len(effects) == 1 && (effects[0].Kind == "gain-target-control" || effects[0].Kind == "ban-target-add-ons") && card.Attach != nil && card.Attach.As == "enemy" && card.Attach.Cost == 0 && effects[0].Amount == 0 && effects[0].Target == ""
}
func ValidateAttachmentRules(card *domain.ActionCard) error {
	for _, effect := range card.Effects {
		if (effect.Kind == "gain-target-control" || effect.Kind == "ban-target-add-ons") && (effect.Trigger != "on-attach" || !SupportsAttachmentTiming(card)) {
			return fmt.Errorf("unsupported %s timing, target, cost or sequencing", effect.Kind)
		}
	}
	if card.Attach != nil {
		for _, use := range card.Attach.AbilityUses {
			if use.Ability == "move" && use.Dice != "" {
				return fmt.Errorf("unsupported source rolled movement-use budget; encode die steps as a movement type")
			}
		}
		if card.Attach.ControllerHand != "" && (card.Attach.ControllerHand != "face-up" || (card.Attach.As != "pawn" && card.Attach.As != "enemy")) {
			return fmt.Errorf("unsupported controller hand visibility")
		}
		if card.Attach.ForbiddenDestinations != nil && len(card.Attach.ForbiddenDestinations) != 1 {
			return fmt.Errorf("unsupported attachment movement destination restriction")
		}
		for _, kind := range card.Attach.ForbiddenDestinations {
			if kind != "central-core" || (card.Attach.As != "pawn" && card.Attach.As != "enemy") {
				return fmt.Errorf("unsupported attachment movement destination restriction")
			}
		}
	}
	return nil
}
