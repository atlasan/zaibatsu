package engine

import (
	"reflect"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// The card an attachment stands for. A mission card's active tag adds its class and attributes to the attached pawn
// (Shadowraiders rulebook pp.15-16, ADR-0047), so every rule that reads an attachment asks here.
// Mirror: impl/ts/src/engine/attached-card.ts.

func activeMissionTag(card *domain.ActionCard, att domain.Attachment) *domain.MissionTag {
	if card == nil || card.Mission == nil || att.MissionTag < 1 || att.MissionTag > len(card.Mission.Tags) {
		return nil
	}
	return &card.Mission.Tags[att.MissionTag-1]
}

func attachedCard(gd *domain.GameData, att domain.Attachment) *domain.ActionCard {
	card := cardByID(gd, att.CardID)
	tag := activeMissionTag(card, att)
	if tag == nil || tag.Kind == "mark" { // a mark's class and dice belong to the mark, not the pawn
		return card
	}
	merged := *card
	if tag.Class != nil {
		merged.Class = tag.Class
	}
	if tag.Grants != nil {
		attach := domain.Attach{}
		if card.Attach != nil {
			attach = *card.Attach
		}
		from, to := reflect.ValueOf(tag.Grants).Elem(), reflect.ValueOf(&attach).Elem()
		for i := 0; i < from.NumField(); i++ {
			if !from.Field(i).IsZero() {
				to.Field(i).Set(from.Field(i))
			}
		}
		merged.Attach = &attach
	}
	return &merged
}
