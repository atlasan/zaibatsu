package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Mission cards attached to a pawn (Shadowraiders rulebook pp.14-19, ADR-0047): activation at the printed location,
// progress, completion and rewards. The typed rule is card data; this file holds one handler per objective kind.
// Mirror: impl/ts/src/engine/missions.ts.

// carriedMission names one mission attachment. The attachment is looked up again on each use, because removing a card
// rebuilds the pawn's attachment slice.
type carriedMission struct {
	pawn               *domain.PawnOnBoard
	cardID, instanceID string
	rule               *domain.MissionRule
}

func missionRule(gd *domain.GameData, att domain.Attachment) *domain.MissionRule {
	if card := cardByID(gd, att.CardID); card != nil {
		return card.Mission
	}
	return nil
}

func carriedMissions(gd *domain.GameData, pawn *domain.PawnOnBoard) []carriedMission {
	out := []carriedMission{}
	if pawn == nil {
		return out
	}
	for _, att := range pawn.Attachments {
		if rule := missionRule(gd, att); rule != nil {
			out = append(out, carriedMission{pawn, att.CardID, att.InstanceID, rule})
		}
	}
	return out
}

func (m carriedMission) index() int {
	for i, att := range m.pawn.Attachments {
		if att.CardID == m.cardID && att.InstanceID == m.instanceID {
			return i
		}
	}
	return -1
}

// att is the attachment itself, or nil once the card left the pawn.
func (m carriedMission) att() *domain.Attachment {
	if i := m.index(); i >= 0 {
		return &m.pawn.Attachments[i]
	}
	return nil
}

func markID(instanceID string) string { return "mark:" + instanceID }

func coordKey(c domain.Coord) string { return fmt.Sprintf("%d,%d", c.Q, c.R) }

func liveThreatsAt(s *domain.GameState, coord domain.Coord) []domain.ThreatOnBoard {
	out := []domain.ThreatOnBoard{}
	for _, t := range s.Threats {
		if t.Status != "eliminated" && t.Coord == coord {
			out = append(out, t)
		}
	}
	return out
}

func blockIDAt(s *domain.GameState, coord domain.Coord) string {
	if placed := s.Cybernet.At(coord); placed != nil {
		return placed.BlockID
	}
	return ""
}

// atMissionLocation reports whether the pawn's block is the mission's printed location.
func atMissionLocation(s *domain.GameState, gd *domain.GameData, m carriedMission) bool {
	place := m.rule.Location
	if place == nil {
		return false
	}
	if place.Block != "" {
		return blockIDAt(s, m.pawn.Coord) == place.Block
	}
	for _, p := range s.Cybernet.PawnsAt(m.pawn.Coord) {
		if p.PawnID == m.pawn.PawnID {
			continue
		}
		if place.RivalPawn && p.OwnerID != "" && p.OwnerID != m.pawn.OwnerID || !place.RivalPawn && targetHasClass(s, gd, p.PawnID, place.WithClass) {
			return true
		}
	}
	if place.RivalPawn {
		return false
	}
	for _, t := range liveThreatsAt(s, m.pawn.Coord) {
		if !isMark(t.ID) && threatHasClass(gd, t, place.WithClass) {
			return true
		}
	}
	return false
}

func dropMark(s *domain.GameState, instanceID string) {
	for i, t := range s.Threats {
		if t.ID == markID(instanceID) {
			s.Threats = append(append([]domain.ThreatOnBoard{}, s.Threats[:i]...), s.Threats[i+1:]...)
			return
		}
	}
}

// finishMission moves the card to its owner's completed missions, pays the reward and runs the card's follow-up attack
// (p.19).
func finishMission(s *domain.GameState, gd *domain.GameData, m carriedMission, medals int, events *[]EngineEvent, playerIDs ...string) error {
	playerID := m.pawn.OwnerID
	if len(playerIDs) > 0 {
		playerID = playerIDs[0]
	}
	if i := m.index(); i >= 0 {
		paid := m.pawn.Attachments[i].BonusPaid
		m.pawn.Attachments = append(append([]domain.Attachment{}, m.pawn.Attachments[:i]...), m.pawn.Attachments[i+1:]...)
		if owner := s.PlayerByID(m.pawn.OwnerID); owner != nil {
			owner.BonusCounters += paid
		}
	}
	dropMark(s, m.instanceID)
	if err := completeMission(s, playerID, m.cardID, medals, events); err != nil || s.WinnerID != "" {
		return err
	}
	if m.rule.Reward != nil && m.rule.Reward.PawnID != "" {
		if err := placeRewardPawn(s, gd, m.rule.Reward.PawnID, playerID, events); err != nil {
			return err
		}
	}
	if m.rule.AfterAttack != nil && s.WinnerID == "" {
		coord := m.pawn.Coord
		return withAttackCredit(s, gd, playerID, []string{m.pawn.PawnID}, func() error {
			return phaseAreaAttack(cardContext(s, gd, m.cardID, playerID, events), m.cardID, m.rule.AfterAttack.Skulls, &coord, false, []string{"explosive"})
		})
	}
	return nil
}

func cardContext(s *domain.GameState, gd *domain.GameData, cardID, actor string, events *[]EngineEvent) *OpContext {
	return &OpContext{State: s, Data: gd, Surface: OpSurfaceAttachPhase, SourceID: cardID, Actor: actor, Events: events}
}

// placeRewardPawn: the reward pawn enters on its printed icon space, or the block's first open space when that one is
// taken. Without its block in the Cybernet, or once out of the game, it cannot.
func placeRewardPawn(s *domain.GameState, gd *domain.GameData, pawnID, playerID string, events *[]EngineEvent) error {
	if containsString(s.OutOfGame, pawnID) {
		return nil
	}
	for _, placed := range s.Cybernet.Blocks {
		block, ok := gd.BlockByID(placed.BlockID)
		if !ok {
			continue
		}
		for _, sp := range block.Spaces {
			if sp.PawnID == pawnID {
				_, err := placePawnUnderControl(s, gd, placed.Coord, playerID, pawnID, events, true)
				return err
			}
		}
	}
	return nil
}

// withAttackCredit runs one attack with its attacker on record; the record stays while a prevention decision holds an
// elimination. Only a game with Mission cards needs the record.
func withAttackCredit(s *domain.GameState, gd *domain.GameData, playerID string, pawnIDs []string, attack func() error) error {
	missions := false
	for i := range gd.Cards {
		missions = missions || gd.Cards[i].Mission != nil
	}
	if !missions {
		return attack()
	}
	previous := s.AttackCredit
	s.AttackCredit = &domain.AttackCredit{PlayerID: playerID, PawnIDs: append([]string{}, pawnIDs...)}
	if err := attack(); err != nil {
		return err
	}
	if len(s.PendingEliminations) == 0 {
		s.AttackCredit = previous
	}
	return nil
}

// activateMission starts a mission's first tag. Counter missions begin when attached; the others when the pawn reaches
// the location.
func activateMission(s *domain.GameState, m carriedMission, events *[]EngineEvent) {
	att := m.att()
	att.MissionTag = 1
	att.MissionVisited = []string{coordKey(m.pawn.Coord)}
	*events = append(*events, EngineEvent{Type: "mission-activated", PlayerID: m.pawn.OwnerID, PawnID: m.pawn.PawnID, CardID: m.cardID})
	if m.rule.Tags[0].Kind == "mark" {
		s.Threats = append(s.Threats, domain.ThreatOnBoard{ID: markID(m.instanceID), ThreatID: m.cardID, Coord: m.pawn.Coord, Status: "inactive"})
	}
}

// missionMoved applies one finished movement action to the pawn's missions, before the threats it woke respond.
func missionMoved(s *domain.GameState, gd *domain.GameData, pawnID string, from domain.Coord, path []SpaceRef, events *[]EngineEvent) error {
	pawn := s.Cybernet.PawnByID(pawnID)
	if s.RulesVersion == "" || pawn == nil || pawn.OwnerID == "" || len(path) == 0 {
		return nil
	}
	entered, arrived := []domain.Coord{}, false
	previous := from
	for _, step := range path {
		if step.Coord != previous {
			entered = append(entered, step.Coord)
			arrived = arrived || step.Coord == pawn.Coord
		}
		previous = step.Coord
	}
	for _, m := range carriedMissions(gd, pawn) {
		att := m.att()
		if s.WinnerID != "" || att == nil {
			continue
		}
		objective := m.rule.Objective
		if objective.Kind == "traverse" {
			keys := []string{}
			if objective.Unit == "blocks" {
				for _, c := range entered {
					keys = append(keys, coordKey(c))
				}
			} else {
				for _, step := range path {
					keys = append(keys, coordKey(step.Coord)+":"+step.SpaceID)
				}
			}
			for _, key := range keys {
				if !containsString(att.MissionVisited, key) {
					att.MissionVisited = append(att.MissionVisited, key)
				}
			}
			if len(att.MissionVisited) >= objective.Count {
				if err := finishMission(s, gd, m, m.rule.Reward.Medals, events); err != nil {
					return err
				}
			}
		} else if att.MissionTag == 0 {
			if arrived && len(m.rule.Tags) > 0 && atMissionLocation(s, gd, m) {
				activateMission(s, m, events)
			}
		} else if arrived && activeCargo(gd, *att) && (objective.Kind == "deliver" || m.rule.ThenDeliver != "") {
			if block, ok := gd.BlockByID(blockIDAt(s, pawn.Coord)); ok && block.IsCentralCore {
				if err := finishMission(s, gd, m, m.rule.Reward.Medals, events); err != nil {
					return err
				}
			}
		}
	}
	return settleMissions(s, gd, events)
}

// settleMissions keeps marks in the block of their pawn, drops marks whose card left play and completes cleared
// locations.
func settleMissions(s *domain.GameState, gd *domain.GameData, events *[]EngineEvent) error {
	if s.RulesVersion == "" || s.WinnerID != "" {
		return nil
	}
	marks := false
	for _, t := range s.Threats {
		marks = marks || isMark(t.ID)
	}
	if marks {
		holders := map[string]domain.Coord{}
		for _, pawn := range s.Cybernet.Pawns {
			for _, att := range pawn.Attachments {
				holders[markID(att.InstanceID)] = pawn.Coord
			}
		}
		kept := []domain.ThreatOnBoard{}
		for _, t := range s.Threats {
			coord, held := holders[t.ID]
			if isMark(t.ID) && !held {
				continue
			}
			if held {
				t.Coord = coord
			}
			kept = append(kept, t)
		}
		s.Threats = kept
		if s.PendingThreats != nil && s.PendingAttack == nil {
			active := false
			for _, t := range liveThreatsAt(s, s.PendingThreats.Coord) {
				active = active || t.Status == "active"
			}
			if !active {
				s.PendingThreats = nil
			}
		}
	}
	for _, pawn := range append([]*domain.PawnOnBoard{}, s.Cybernet.Pawns...) {
		for _, m := range carriedMissions(gd, pawn) {
			att, objective := m.att(), m.rule.Objective
			if s.WinnerID != "" || att == nil || pawn.OwnerID == "" || att.MissionCount == 0 || !(objective.Kind == "clear-threats" || objective.Kind == "eliminate-mark" && objective.AllThreats) {
				continue
			}
			if len(att.MissionVisited) > 0 && att.MissionVisited[0] == coordKey(pawn.Coord) && len(liveThreatsAt(s, pawn.Coord)) == 0 {
				if err := finishMission(s, gd, m, m.rule.Reward.Medals, events); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

// creditThreats credits the attacking pawns' missions with eliminated threats. A mark defeated without its pawn, or
// away from the printed block, is gone and the pawn must reach the location again.
func creditThreats(s *domain.GameState, gd *domain.GameData, attackerIDs []string, killed []domain.ThreatOnBoard, events *[]EngineEvent) error {
	if s.RulesVersion == "" {
		return nil
	}
	for _, pawn := range append([]*domain.PawnOnBoard{}, s.Cybernet.Pawns...) {
		for _, m := range carriedMissions(gd, pawn) {
			for _, threat := range killed {
				att, objective, credited := m.att(), m.rule.Objective, containsString(attackerIDs, pawn.PawnID)
				if s.WinnerID != "" || att == nil {
					break
				}
				atStart := len(att.MissionVisited) > 0 && att.MissionVisited[0] == coordKey(threat.Coord)
				var err error
				switch {
				case threat.ID == markID(m.instanceID):
					dropMark(s, m.instanceID)
					if !credited || !atStart {
						att.MissionTag, att.MissionVisited = 0, nil
						continue
					}
					att.MissionCount = 1
					if m.rule.ThenDeliver != "" {
						att.MissionTag = 2
					} else if !objective.AllThreats {
						err = finishMission(s, gd, m, m.rule.Reward.Medals, events)
					}
				case credited && objective.Kind == "clear-threats":
					if att.MissionTag != 0 && atStart {
						att.MissionCount++
					}
				case credited && objective.Kind == "eliminate-count" && objective.Class != "" && threatHasClass(gd, threat, objective.Class):
					err = countElimination(s, gd, m, events)
				}
				if err != nil {
					return err
				}
			}
		}
	}
	return settleMissions(s, gd, events)
}

// countElimination counts one elimination; the last tag completes the mission by itself.
func countElimination(s *domain.GameState, gd *domain.GameData, m carriedMission, events *[]EngineEvent) error {
	att := m.att()
	att.MissionCount++
	att.MissionTag = min(len(m.rule.Tags), att.MissionCount+1)
	if att.MissionCount >= m.rule.Objective.Count {
		return finishMission(s, gd, m, earnedMedals(m, *att), events)
	}
	return nil
}

func earnedMedals(m carriedMission, att domain.Attachment) int {
	if i := att.MissionCount - 1; i >= 0 && i < len(m.rule.Reward.MedalsByCount) {
		return m.rule.Reward.MedalsByCount[i]
	}
	return m.rule.Reward.Medals
}

// creditElimination is called while the victim still has its cards: a hunted mission goes to the player who eliminated
// the pawn, and the attackers' missions count the pawn.
func creditElimination(s *domain.GameState, gd *domain.GameData, victim *domain.PawnOnBoard, events *[]EngineEvent) error {
	credit := s.AttackCredit
	if s.RulesVersion == "" || credit == nil || s.PlayerByID(credit.PlayerID) == nil {
		return nil
	}
	if victim.OwnerID != "" && victim.OwnerID != credit.PlayerID {
		for _, m := range carriedMissions(gd, victim) {
			if m.rule.RewardToEliminator && s.WinnerID == "" {
				if err := finishMission(s, gd, m, m.rule.Reward.Medals, events, credit.PlayerID); err != nil {
					return err
				}
			}
		}
	}
	definition, known := gd.PawnByID(victim.PawnID)
	for _, id := range credit.PawnIDs {
		for _, m := range carriedMissions(gd, s.Cybernet.PawnByID(id)) {
			if s.WinnerID != "" || id == victim.PawnID || m.att() == nil {
				continue
			}
			objective := m.rule.Objective
			if objective.Kind == "eliminate-count" {
				match := false
				if objective.StarterOf != "" {
					match = known && definition.IsStarter && string(definition.Expansion) == objective.StarterOf
				} else {
					match = objective.Class != "" && targetHasClass(s, gd, victim.PawnID, objective.Class)
				}
				if match {
					if err := countElimination(s, gd, m, events); err != nil {
						return err
					}
				}
			}
			if m.rule.StealOnElimination > 0 {
				stealRandomCards(s, gd, victim, m, events)
			}
		}
	}
	return nil
}

func stealRandomCards(s *domain.GameState, gd *domain.GameData, victim *domain.PawnOnBoard, m carriedMission, events *[]EngineEvent) {
	from, to := s.PlayerByID(victim.OwnerID), s.PlayerByID(m.pawn.OwnerID)
	if from == nil || to == nil || from == to {
		return
	}
	for i := 0; i < m.rule.StealOnElimination && len(from.Hand) > 0; i++ {
		at := s.RNG.Intn(len(from.Hand))
		cardID := from.Hand[at]
		from.Hand = append(append([]string{}, from.Hand[:at]...), from.Hand[at+1:]...)
		to.Hand = append(to.Hand, cardID)
		*events = append(*events, EngineEvent{Type: "card-stolen", PlayerID: to.ID, PawnID: m.pawn.PawnID, Element: "pawn", ElementID: victim.PawnID, FromOwnerID: from.ID, ToOwnerID: to.ID, CardID: cardID,
			CardRevealed: ControllerHandRevealed(s, gd, from.ID) || ControllerHandRevealed(s, gd, to.ID)})
	}
}

// missionBlockControlled: gaining control of the location with the active bot completes a bot mission (p.18).
func missionBlockControlled(s *domain.GameState, gd *domain.GameData, pawnID string, coord domain.Coord, events *[]EngineEvent) error {
	for _, m := range carriedMissions(gd, s.Cybernet.PawnByID(pawnID)) {
		att := m.att()
		if s.WinnerID != "" || att == nil || m.rule.Objective.Kind != "control-block" || !activeCargo(gd, *att) || m.rule.Location == nil || blockIDAt(s, coord) != m.rule.Location.Block {
			continue
		}
		if err := finishMission(s, gd, m, m.rule.Reward.Medals, events); err != nil {
			return err
		}
	}
	return nil
}

// advanceSurvival: at the beginning of the controller's turn, survival missions count one full turn (The Running Man,
// Bodyguard).
func advanceSurvival(s *domain.GameState, gd *domain.GameData, events *[]EngineEvent) error {
	if s.RulesVersion == "" {
		return nil
	}
	own := []*domain.PawnOnBoard{}
	for _, pawn := range s.Cybernet.Pawns {
		if pawn.OwnerID == s.CurrentPlayerPtr().ID {
			own = append(own, pawn)
		}
	}
	for _, pawn := range own {
		for _, m := range carriedMissions(gd, pawn) {
			att := m.att()
			if s.WinnerID != "" || att == nil || m.rule.Objective.Kind != "survive" {
				continue
			}
			att.MissionCount++
			att.MissionTag = min(len(m.rule.Tags), att.MissionCount+1)
			if att.MissionCount >= m.rule.Objective.Turns {
				if err := finishMission(s, gd, m, m.rule.Reward.Medals, events); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

// clearTraversed: the blocks and spaces of a traverse mission count within one turn only.
func clearTraversed(s *domain.GameState, gd *domain.GameData) {
	for _, pawn := range s.Cybernet.Pawns {
		for i := range pawn.Attachments {
			if rule := missionRule(gd, pawn.Attachments[i]); rule != nil && rule.Objective.Kind == "traverse" {
				pawn.Attachments[i].MissionVisited = nil
			}
		}
	}
}

// completableMissions lists the missions a player may complete now by choice: an early Terminator, Bribery's payment,
// Gangsta's Accelerator.
func completableMissions(s *domain.GameState, gd *domain.GameData, pawn *domain.PawnOnBoard) []Action {
	out := []Action{}
	owner := s.PlayerByID(pawn.OwnerID)
	if s.RulesVersion == "" || owner == nil {
		return out
	}
	for _, m := range carriedMissions(gd, pawn) {
		at := m.index()
		action := Action{Type: ActCompleteMission, PawnID: pawn.PawnID, CardID: m.cardID}
		if m.rule.Objective.StopEarly && pawn.Attachments[at].MissionCount > 0 {
			out = append(out, action)
		}
		if m.rule.Objective.Kind == "pay-at-location" && atMissionLocation(s, gd, m) && owner.BonusCounters >= m.rule.Objective.Counters {
			out = append(out, action)
		}
		if m.rule.Alternative == nil || !atMissionLocation(s, gd, m) {
			continue
		}
		for i, other := range pawn.Attachments {
			if card := attachedCard(gd, other); i != at && card != nil && containsString(card.Class, m.rule.Alternative.Class) {
				use := action
				use.TargetID = other.CardID
				out = append(out, use)
			}
		}
	}
	return out
}

func completeByChoice(s *domain.GameState, gd *domain.GameData, a Action, events *[]EngineEvent) error {
	pawn := s.Cybernet.PawnByID(a.PawnID)
	offered := false
	if pawn != nil {
		for _, option := range completableMissions(s, gd, pawn) {
			offered = offered || option.CardID == a.CardID && option.TargetID == a.TargetID
		}
	}
	if !offered {
		return fmt.Errorf("this mission cannot be completed now")
	}
	for _, m := range carriedMissions(gd, pawn) {
		if m.cardID != a.CardID {
			continue
		}
		if m.rule.Objective.Kind == "pay-at-location" {
			loseCounters(s, pawn.OwnerID, m.rule.Objective.Counters)
		}
		medals := m.rule.Reward.Medals
		if m.rule.Objective.StopEarly {
			medals = earnedMedals(m, *m.att())
		}
		if a.TargetID != "" {
			for i, att := range pawn.Attachments {
				if att.CardID == a.TargetID {
					DiscardPawnAttachment(s, gd, pawn, i, events)
					break
				}
			}
		}
		return finishMission(s, gd, m, medals, events)
	}
	return nil
}

// activatedMissionCard: activated text that gives up an active cargo (Hot Potato, Shipper).
func activatedMissionCard(gd *domain.GameData, pawn *domain.PawnOnBoard, cardID string) bool {
	for _, m := range carriedMissions(gd, pawn) {
		if m.cardID == cardID && m.rule.Sacrifice != nil && activeCargo(gd, *m.att()) {
			return true
		}
	}
	return false
}

// sacrificePawnAttack is the pawn's own sacrifice attack (Bot-Bombs).
func sacrificePawnAttack(s *domain.GameState, gd *domain.GameData, pawn *domain.PawnOnBoard, playerID string, events *[]EngineEvent) error {
	definition, ok := gd.PawnByID(pawn.PawnID)
	if !ok || definition.SacrificeAttack == nil {
		return fmt.Errorf("pawn %q has no activated attack", pawn.PawnID)
	}
	coord := pawn.Coord
	if _, err := attemptEliminatePawn(s, gd, pawn.PawnID, "sacrifice", events); err != nil {
		return err
	}
	return withAttackCredit(s, gd, playerID, nil, func() error {
		return phaseAreaAttack(cardContext(s, gd, pawn.PawnID, playerID, events), "", definition.SacrificeAttack.Skulls, &coord, false, definition.Class)
	})
}

func sacrificeCargo(s *domain.GameState, gd *domain.GameData, pawn *domain.PawnOnBoard, cardID string, events *[]EngineEvent) error {
	for _, m := range carriedMissions(gd, pawn) {
		if m.cardID != cardID {
			continue
		}
		playerID, coord := pawn.OwnerID, pawn.Coord
		classes := attachedCard(gd, *m.att()).Class
		DiscardPawnAttachment(s, gd, pawn, m.index(), events)
		if m.rule.Sacrifice.Kind == "activate-under-control" {
			_, err := applyBlockEffectAs(s, gd, coord, BlockEffectUnderControl, playerID, events)
			return err
		}
		return withAttackCredit(s, gd, playerID, []string{pawn.PawnID}, func() error {
			return phaseAreaAttack(cardContext(s, gd, cardID, playerID, events), cardID, m.rule.Sacrifice.Skulls, &coord, false, classes)
		})
	}
	return nil
}

// attachesFree reports whether the player attaches a card of these classes without paying (Runner B).
func attachesFree(s *domain.GameState, gd *domain.GameData, playerID string, classes []string) bool {
	for _, pawn := range s.Cybernet.Pawns {
		if pawn.OwnerID != playerID {
			continue
		}
		for _, rule := range attachRules(gd, pawn.Attachments) {
			for _, name := range rule.FreeCostClasses {
				if containsString(classes, name) {
					return true
				}
			}
		}
	}
	return false
}
