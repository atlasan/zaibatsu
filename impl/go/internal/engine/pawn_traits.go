package engine

import (
	"sort"
	"strings"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Printed pawn and attachment traits that change how other rules read a pawn (Shadowraiders rulebook pp.11-13 and the
// control and action cards): stealth, quiet movement, dice limited to a target class, ranged Delete, area immunity.
// Mirror: impl/ts/src/engine/pawn-traits.ts.

func attachRules(gd *domain.GameData, atts []domain.Attachment) []*domain.Attach {
	out := []*domain.Attach{}
	for _, card := range attachmentCards(gd, atts) {
		if card.Attach != nil {
			out = append(out, card.Attach)
		}
	}
	return out
}

// cardMoveIsStealth: a stealth step on a movement card is stealth only for a pawn with a card-activated stealth badge
// (p.12).
func cardMoveIsStealth(gd *domain.GameData, pawn *domain.PawnOnBoard, cardID string) bool {
	card := cardByID(gd, cardID)
	if card == nil || !card.MovementStealth {
		return false
	}
	def, ok := gd.PawnByID(pawn.PawnID)
	badge := ok && def.Movement.Stealth && def.Movement.Activation == "card"
	for _, rule := range attachRules(gd, pawn.Attachments) {
		if rule.BlocksStealth {
			return false
		}
		badge = badge || rule.GrantsStealth && len(rule.GrantsMovement) == 0
	}
	return badge
}

// wakesNoThreats: the pawn's movement and Delete wake no threats (Merc B, Cyberninja, Masamune).
func wakesNoThreats(gd *domain.GameData, pawnID string, pawn *domain.PawnOnBoard) bool {
	if def, ok := gd.PawnByID(pawnID); ok && (def.Special == "does-not-activate-threats" || def.WakesNoThreats) {
		return true
	}
	if pawn == nil {
		return false
	}
	for _, rule := range attachRules(gd, pawn.Attachments) {
		if rule.WakesNoThreats {
			return true
		}
	}
	return false
}

func isMark(id string) bool { return strings.HasPrefix(id, "mark:") }

// threatDefinition returns a threat's combat data and class. A mark's come from the Mark tag of its mission card
// (p.17).
func threatDefinition(gd *domain.GameData, threat domain.ThreatOnBoard) (*domain.Threat, []string) {
	if !isMark(threat.ID) {
		return threatDef(gd, threat.ThreatID), nil
	}
	card := cardByID(gd, threat.ThreatID)
	if card == nil || card.Mission == nil {
		return nil, nil
	}
	for _, tag := range card.Mission.Tags {
		if tag.Kind == "mark" {
			return &domain.Threat{ID: threat.ThreatID, Name: tag.Name, Type: "mark", AttackDie: tag.AttackDie, Defense: tag.Defense}, tag.Class
		}
	}
	return nil, nil
}

// threatAnswers reports whether a threat still answers in its block: defeated threats and Chaos' sections without an
// attack die do not (p.20).
func threatAnswers(gd *domain.GameData, threat domain.ThreatOnBoard) bool {
	if threat.Status == "eliminated" {
		return false
	}
	def, _ := threatDefinition(gd, threat)
	return def == nil || def.Type != "chaos" || def.AttackDie != 0
}

func threatHasClass(gd *domain.GameData, threat domain.ThreatOnBoard, name string) bool {
	def, class := threatDefinition(gd, threat)
	return def != nil && (def.Type == name || containsString(class, name))
}

func targetHasClass(s *domain.GameState, gd *domain.GameData, id, name string) bool {
	if pawn := s.Cybernet.PawnByID(id); pawn != nil {
		return containsString(EffectivePawnClasses(gd, pawn), name)
	}
	for _, t := range s.Threats {
		if t.ID == id {
			return threatHasClass(gd, t, name)
		}
	}
	return false
}

// limitedDice lists one class per extra Delete die the pawn gains while such a target is present, native dice first.
func limitedDice(gd *domain.GameData, pawn *domain.PawnOnBoard, present func(string) bool) []string {
	extra := []domain.ClassSkulls{}
	if def, ok := gd.PawnByID(pawn.PawnID); ok {
		extra = append(extra, def.SkullsAgainst...)
	}
	for _, rule := range attachRules(gd, pawn.Attachments) {
		extra = append(extra, rule.SkullsAgainst...)
	}
	out := []string{}
	for _, entry := range extra {
		if !present(entry.Class) {
			continue
		}
		for i := 0; i < entry.Skulls; i++ {
			out = append(out, entry.Class)
		}
	}
	return out
}

// deleteReach is the widest Cybernet-wide Delete the pawn has: an unlimited one wins over a limited one.
func deleteReach(gd *domain.GameData, pawn *domain.PawnOnBoard) *domain.DeleteRange {
	ranges := []*domain.DeleteRange{}
	if def, ok := gd.PawnByID(pawn.PawnID); ok && def.DeleteRange != nil {
		ranges = append(ranges, def.DeleteRange)
	}
	for _, rule := range attachRules(gd, pawn.Attachments) {
		if rule.DeleteRange != nil {
			ranges = append(ranges, rule.DeleteRange)
		}
	}
	for _, r := range ranges {
		if r.MaxSkulls == 0 {
			return r
		}
	}
	if len(ranges) == 0 {
		return nil
	}
	sort.SliceStable(ranges, func(i, j int) bool { return ranges[i].MaxSkulls > ranges[j].MaxSkulls })
	return ranges[0]
}

// ignoresAttack reports whether the pawn ignores an area attack whose source has these classes (Hardsuits).
func ignoresAttack(gd *domain.GameData, pawn *domain.PawnOnBoard, classes []string) bool {
	if len(classes) == 0 {
		return false
	}
	for _, rule := range attachRules(gd, pawn.Attachments) {
		for _, name := range rule.IgnoresClassAttacks {
			if containsString(classes, name) {
				return true
			}
		}
	}
	return false
}

// overlayDice sets the shielding of the named faces; a later change of the same face wins.
func overlayDice(dice, changes []domain.DefenseDie) []domain.DefenseDie {
	out := append([]domain.DefenseDie{}, dice...)
	for i := range out {
		for _, change := range changes {
			if change.Value == out[i].Value {
				out[i].Shielded = change.Shielded
			}
		}
	}
	return out
}

// activeCargo reports whether the active tag of a mission attachment is a cargo.
func activeCargo(gd *domain.GameData, att domain.Attachment) bool {
	tag := activeMissionTag(cardByID(gd, att.CardID), att)
	return tag != nil && tag.Kind == "cargo"
}
