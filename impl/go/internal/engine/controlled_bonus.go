package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// ReconcileControlledBonus keeps controlledBonus counters in step with who controls each attachment (SR-CARD-006,
// ADR-0036). An attachment is controlled by its pawn's or block's controller. A grant whose holder no longer controls
// that attachment ends first: the holder returns one free counter to the reserve, or nothing if every counter is
// spent, and no paid cost is undone. Then each controlled attachment without a grant takes one counter from the
// reserve when the reserve has one; with an empty reserve it waits and is granted on a later reconcile.
// A controlled pawn that brings counters itself (Deviser B) holds one grant per counter. With threat tokens in play the
// counter is a token drawn from the pile, and a returned one goes back to it (Shadowraiders p.5).
// Mirror: impl/ts/src/engine/controlled-bonus.ts.
func ReconcileControlledBonus(s *domain.GameState, gd *domain.GameData, events *[]EngineEvent) {
	if s.RulesVersion == "" || s.BonusCounterSupply == nil {
		return
	}
	type holding struct{ instance, card, owner string }
	var wanted []holding
	collect := func(owner string, atts []domain.Attachment) {
		for i := range atts {
			card := attachedCard(gd, atts[i])
			if card == nil || card.Attach == nil || card.Attach.ControlledBonus < 1 || owner == "" {
				continue
			}
			ensureAttachmentInstance(s, &atts[i])
			wanted = append(wanted, holding{atts[i].InstanceID, atts[i].CardID, owner})
		}
	}
	for _, pawn := range s.Cybernet.Pawns {
		if def, ok := gd.PawnByID(pawn.PawnID); ok && pawn.OwnerID != "" && def.ControlledBonus > 0 {
			cardID := pawn.PawnID
			if card := pawnControlCard(s, pawn.PawnID); card != nil {
				cardID = card.CardID
			}
			for n := 1; n <= def.ControlledBonus; n++ {
				wanted = append(wanted, holding{fmt.Sprintf("pawn:%s:%d", pawn.PawnID, n), cardID, pawn.OwnerID})
			}
		}
		collect(pawn.OwnerID, pawn.Attachments)
	}
	for _, block := range s.Cybernet.Blocks {
		collect(block.OwnerID, block.Attachments)
	}
	controller := map[string]string{}
	for _, h := range wanted {
		controller[h.instance] = h.owner
	}
	var kept []domain.ControlledBonusGrant
	for _, grant := range s.ControlledBonusGrants {
		if controller[grant.InstanceID] == grant.PlayerID {
			kept = append(kept, grant)
			continue
		}
		if p := s.PlayerByID(grant.PlayerID); p != nil && p.BonusCounters > 0 {
			loseCounters(s, p.ID, 1)
			*events = append(*events, EngineEvent{Type: EventBonusWithdrawn, PlayerID: grant.PlayerID, CardID: grant.CardID, Amount: 1})
		}
	}
	s.ControlledBonusGrants = kept
	tokens := false
	for _, t := range gd.Threats {
		tokens = tokens || t.Type == "token"
	}
	for _, h := range wanted {
		granted := false
		for _, grant := range s.ControlledBonusGrants {
			granted = granted || grant.InstanceID == h.instance
		}
		available, err := AvailableBonusCounters(s, 1)
		if granted || err != nil || available == 0 && !s.MixedCounters {
			continue
		}
		if s.MixedCounters && available == 0 || !s.MixedCounters && tokens {
			if len(s.ThreatPile) == 0 {
				continue
			}
			last := len(s.ThreatPile) - 1
			s.CollectedTokens = append(s.CollectedTokens, s.ThreatPile[last])
			s.ThreatPile = s.ThreatPile[:last]
			if s.MixedCounters {
				*s.BonusCounterSupply++
			}
		}
		s.PlayerByID(h.owner).BonusCounters++
		s.ControlledBonusGrants = append(s.ControlledBonusGrants, domain.ControlledBonusGrant{InstanceID: h.instance, CardID: h.card, PlayerID: h.owner})
		*events = append(*events, EngineEvent{Type: EventBonusAwarded, PlayerID: h.owner, CardID: h.card, Amount: 1})
	}
}
