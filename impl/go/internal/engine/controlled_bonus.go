package engine

import "github.com/zaibatsu/zaibatsu-go/internal/domain"

// ReconcileControlledBonus keeps controlledBonus counters in step with who controls each attachment (SR-CARD-006,
// ADR-0036). An attachment is controlled by its pawn's or block's controller. A grant whose holder no longer controls
// that attachment ends first: the holder returns one free counter to the reserve, or nothing if every counter is
// spent, and no paid cost is undone. Then each controlled attachment without a grant takes one counter from the
// reserve when the reserve has one; with an empty reserve it waits and is granted on a later reconcile.
// Mirror: impl/ts/src/engine/controlled-bonus.ts.
func ReconcileControlledBonus(s *domain.GameState, gd *domain.GameData, events *[]EngineEvent) {
	if s.RulesVersion == "" || s.BonusCounterSupply == nil {
		return
	}
	type holding struct{ instance, card, owner string }
	var wanted []holding
	collect := func(owner string, atts []domain.Attachment) {
		for i := range atts {
			card := cardByID(gd, atts[i].CardID)
			if card == nil || card.Attach == nil || card.Attach.ControlledBonus < 1 || owner == "" {
				continue
			}
			ensureAttachmentInstance(s, &atts[i])
			wanted = append(wanted, holding{atts[i].InstanceID, atts[i].CardID, owner})
		}
	}
	for _, pawn := range s.Cybernet.Pawns {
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
			p.BonusCounters--
			*events = append(*events, EngineEvent{Type: EventBonusWithdrawn, PlayerID: grant.PlayerID, CardID: grant.CardID, Amount: 1})
		}
	}
	s.ControlledBonusGrants = kept
	for _, h := range wanted {
		granted := false
		for _, grant := range s.ControlledBonusGrants {
			granted = granted || grant.InstanceID == h.instance
		}
		if available, err := AvailableBonusCounters(s, 1); granted || err != nil || available == 0 {
			continue
		}
		s.PlayerByID(h.owner).BonusCounters++
		s.ControlledBonusGrants = append(s.ControlledBonusGrants, domain.ControlledBonusGrant{InstanceID: h.instance, CardID: h.card, PlayerID: h.owner})
		*events = append(*events, EngineEvent{Type: EventBonusAwarded, PlayerID: h.owner, CardID: h.card, Amount: 1})
	}
}
