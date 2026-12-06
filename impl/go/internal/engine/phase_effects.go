package engine

import (
	"fmt"
	"slices"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

func discardPhaseSource(s *domain.GameState, gd *domain.GameData, e domain.PendingEffect, events *[]EngineEvent) {
	pawn := s.Cybernet.PawnByID(e.PawnID)
	if pawn == nil {
		return
	}
	for i, att := range pawn.Attachments {
		if att.CardID == e.CardID {
			DiscardPawnAttachment(s, gd, pawn, i, events)
			return
		}
	}
}

// phaseOpContext is the OpContext of a pending attach-phase effect: the attached card is the source and the
// effect's player (the pawn's controller) the actor; there is no coordinate (T-DATA-017).
func phaseOpContext(s *domain.GameState, gd *domain.GameData, effect domain.PendingEffect, events *[]EngineEvent) *OpContext {
	return &OpContext{State: s, Data: gd, Surface: OpSurfaceAttachPhase, Trigger: effect.Trigger, SourceID: effect.CardID, Actor: effect.PlayerID, Events: events}
}

// openPhaseChoice opens the PendingChoice of kind that answers the pending attach-phase effect e; the effect
// stays pending until ResolvePhaseChoice retires it.
func openPhaseChoice(ctx *OpContext, e OpEffect, kind string) {
	effect := e.Phase
	ctx.State.PendingChoice = &domain.PendingChoice{ID: effect.ID, PlayerID: ctx.Actor, Kind: kind, Amount: effect.Amount, EffectID: effect.ID, PawnID: effect.PawnID, CardID: effect.CardID}
}

func phaseEventSink(sinks []*[]EngineEvent) *[]EngineEvent {
	if len(sinks) > 0 && sinks[0] != nil {
		return sinks[0]
	}
	events := []EngineEvent{}
	return &events
}

func sacrificePhasePawn(s *domain.GameState, gd *domain.GameData, pawnID string, events *[]EngineEvent) error {
	_, err := attemptEliminatePawn(s, gd, pawnID, "sacrifice", events)
	return err
}

func finishPhaseEffects(s *domain.GameState) {
	if s.PendingAttack != nil || s.PendingThreats != nil {
		return
	}
	if s.PendingPhase == "beginning" {
		ClearControlledUseMarkers(s, s.CurrentPlayerPtr().ID)
		s.CurrentPlayerPtr().OncePerTurnUsed = map[string]bool{}
		ResetThreats(s)
		s.Phase = domain.PhaseAction
	} else {
		s.Phase = domain.PhaseRecycle
	}
	s.PendingPhase = ""
	s.PendingEffects = nil
	s.PendingChoice = nil
}

func drainPhaseEffects(s *domain.GameState, gd *domain.GameData, events *[]EngineEvent) error {
	if s.PendingChoice != nil || s.PendingAttack != nil || s.PendingThreats != nil {
		return nil
	}
	for len(s.PendingEffects) > 0 {
		effect := s.PendingEffects[0]
		pawn := s.Cybernet.PawnByID(effect.PawnID)
		attached := false
		if pawn != nil && pawn.OwnerID == effect.PlayerID {
			for _, att := range pawn.Attachments {
				if att.CardID == effect.CardID {
					attached = true
				}
			}
		}
		if effect.Source == "pawn" {
			attached = PawnPhaseSourceAvailable(s, gd, effect)
		}
		if !attached {
			s.PendingEffects = s.PendingEffects[1:]
			continue
		}
		owner := s.PlayerByID(effect.PlayerID)
		if effect.Source == "pawn" {
			s.PendingChoice = &domain.PendingChoice{ID: effect.ID, PlayerID: owner.ID, Kind: "steal-card", EffectID: effect.ID, PawnID: effect.PawnID, Amount: effect.Amount}
			return nil
		}
		// Surface hook (T-DATA-017): every attach-phase kind resolves through its bound op.
		op := boundOp(OpSurfaceAttachPhase, effect.Kind)
		if op == nil {
			return fmt.Errorf("unsupported phase effect %q", effect.Kind)
		}
		if _, err := op.Resolve(phaseOpContext(s, gd, effect, events), OpEffect{Phase: &effect}); err != nil {
			return err
		}
		if op.Suspends != OpSuspendsNever {
			return nil // the op opened its choice; ResolvePhaseChoice retires the effect once it is answered
		}
		s.PendingEffects = s.PendingEffects[1:]
	}
	finishPhaseEffects(s)
	return nil
}

// ResumePhaseEffects continues after a choice or combat interruption.
func ResumePhaseEffects(s *domain.GameState, gd *domain.GameData, sinks ...*[]EngineEvent) error {
	events := phaseEventSink(sinks)
	if s.PendingPhase != "" && s.PendingChoice == nil && s.PendingAttack == nil && s.PendingThreats == nil {
		return drainPhaseEffects(s, gd, events)
	}
	return nil
}

// ValidatePhaseEffect rejects unsupported definitions before execution: a kind with no op bound on the
// attach-phase surface, an amount on an op that takes none (or a missing one on an op that takes it), and a
// threat mode on an op that takes none (T-DATA-017; the op Params equal the catalog params).
func ValidatePhaseEffect(effect domain.PhaseEffect) error {
	if effect.Trigger != "begin-turn" && effect.Trigger != "end-action" {
		return fmt.Errorf("unsupported phase trigger %q", effect.Trigger)
	}
	op := boundOp(OpSurfaceAttachPhase, effect.Kind)
	if op == nil {
		return fmt.Errorf("unsupported phase effect %q", effect.Kind)
	}
	counted := slices.Contains(op.Params, "amount")
	if counted && effect.Amount < 1 {
		return fmt.Errorf("phase effect requires a positive card amount")
	}
	if !counted && effect.Amount != 0 {
		return fmt.Errorf("this phase effect cannot carry a card amount")
	}
	if effect.ThreatMode != "" && (!slices.Contains(op.Params, "threatMode") || effect.ThreatMode != "normal-movement" && effect.ThreatMode != "placement") {
		return fmt.Errorf("unsupported relocation threat policy")
	}
	return nil
}

// StartPhaseEffects rejects unresolved simultaneous ordering without mutating state.
func StartPhaseEffects(s *domain.GameState, gd *domain.GameData, phase string, sinks ...*[]EngineEvent) error {
	events := phaseEventSink(sinks)
	if s.PendingChoice != nil || s.PendingPhase != "" {
		return fmt.Errorf("resolve the pending decision first")
	}
	trigger := "begin-turn"
	if phase == "action" {
		trigger = "end-action"
	}
	effects, err := PawnPhaseEffects(s, gd, phase)
	if err != nil {
		return err
	}
	for _, pawn := range s.Cybernet.Pawns {
		if pawn.OwnerID != s.CurrentPlayerPtr().ID {
			continue
		}
		for index, att := range pawn.Attachments {
			card := cardByID(gd, att.CardID)
			if card == nil || card.Attach == nil {
				continue
			}
			for effectIndex, effect := range card.Attach.PhaseEffects {
				if effect.Trigger == trigger {
					if err := ValidatePhaseEffect(effect); err != nil {
						return err
					}
					if effect.Kind == "discard-cards" && len(s.CurrentPlayerPtr().Hand) < effect.Amount {
						return fmt.Errorf("forced discard shortfall interpretation is unresolved; this combination remains provisional")
					}
					effects = append(effects, domain.PendingEffect{PhaseEffect: effect, ID: fmt.Sprintf("%d:%s:%s:%d:%d", s.Turn, phase, pawn.PawnID, index, effectIndex), PlayerID: pawn.OwnerID, PawnID: pawn.PawnID, CardID: att.CardID})
				}
			}
		}
	}
	if len(effects) > 1 {
		return fmt.Errorf("multiple phase-effect ordering is unresolved; this combination remains provisional")
	}
	s.PendingPhase = phase
	s.PendingEffects = effects
	return drainPhaseEffects(s, gd, events)
}

func threatening(s *domain.GameState, coord domain.Coord) bool {
	for _, t := range s.Threats {
		if t.Coord == coord && t.Status != "eliminated" {
			return true
		}
	}
	return false
}

// PhaseChoiceTargets returns copied destinations without changing state or RNG.
func PhaseChoiceTargets(s *domain.GameState, gd *domain.GameData) []SpaceRef {
	targets := []SpaceRef{}
	if s.PendingChoice == nil || s.PendingChoice.Kind != "relocate-pawn" || len(s.PendingEffects) == 0 {
		return targets
	}
	effect := s.PendingEffects[0]
	preview := CloneState(s)
	discardPhaseSource(preview, gd, s.PendingEffects[0], &[]EngineEvent{})
	pawn := preview.Cybernet.PawnByID(s.PendingChoice.PawnID)
	for _, placed := range s.Cybernet.Blocks {
		block, ok := gd.BlockByID(placed.BlockID)
		if !ok || s.PendingEffects[0].ThreatMode == "" && threatening(s, placed.Coord) {
			continue
		}
		if s.PendingEffects[0].ThreatMode != "placement" && pawn != nil && MovementEntryError(gd, preview.Cybernet, pawn.PawnID, pawn.Coord, placed.Coord) != nil {
			continue
		}
		for _, space := range block.Spaces {
			if space.Effect != nil && effect.ThreatMode != "placement" && (effect.ThreatMode != "normal-movement" || SpaceStopError(preview, gd, s.PendingChoice.PawnID, SpaceRef{Coord: placed.Coord, SpaceID: space.ID}) != nil) {
				continue
			}
			if CanEndOn(gd, s.Cybernet, placed.Coord, space.ID, s.PendingChoice.PawnID) == nil {
				targets = append(targets, SpaceRef{Coord: placed.Coord, SpaceID: space.ID})
			}
		}
	}
	return targets
}

func discardChosen(s *domain.GameState, playerID string, cardIDs []string, amount int, events *[]EngineEvent) error {
	owner := s.PlayerByID(playerID)
	remaining := append([]string{}, owner.Hand...)
	if len(cardIDs) != amount {
		return fmt.Errorf("choose exactly %d physical hand card(s) to discard", amount)
	}
	for _, id := range cardIDs {
		found := -1
		for i, c := range remaining {
			if c == id {
				found = i
				break
			}
		}
		if found < 0 {
			return fmt.Errorf("a selected physical hand card is unavailable")
		}
		remaining = append(remaining[:found], remaining[found+1:]...)
	}
	owner.Hand = remaining
	s.Discard = append(s.Discard, cardIDs...)
	for _, id := range cardIDs {
		*events = append(*events, EngineEvent{Type: "card-discarded", CardID: id})
	}
	return nil
}

// ResolvePhaseChoice answers the open attach-phase choice through the op that opened it (its OpChoice,
// T-DATA-017), then retires the pending effect, offers a normal-movement stop its space effect and resumes.
func ResolvePhaseChoice(s *domain.GameState, gd *domain.GameData, choiceID, optionID string, cardIDs []string, coord *domain.Coord, spaceID string, sinks ...*[]EngineEvent) error {
	events := phaseEventSink(sinks)
	choice := s.PendingChoice
	if choice == nil || choice.ID != choiceID || len(s.PendingEffects) == 0 || s.PendingEffects[0].ID != choice.EffectID {
		return fmt.Errorf("unknown or stale phase choice")
	}
	effect := s.PendingEffects[0]
	_, answer := choiceOp(choice.Kind)
	if answer.Resolve == nil {
		return fmt.Errorf("unsupported pending phase choice")
	}
	response := Action{Type: ActResolveChoice, ChoiceID: choiceID, OptionID: optionID, CardIDs: cardIDs, Coord: coord, SpaceID: spaceID}
	outcome, err := answer.Resolve(phaseOpContext(s, gd, effect, events), OpEffect{Phase: &effect}, choice, response)
	if err != nil {
		return err
	}
	s.PendingChoice = nil
	s.PendingEffects = s.PendingEffects[1:]
	if outcome.StoppedPawn != "" {
		if err := OfferSpaceEffect(s, gd, outcome.StoppedPawn); err != nil {
			return err
		}
	}
	return drainPhaseEffects(s, gd, events)
}

func applyPendingChoice(s *domain.GameState, gd *domain.GameData, a Action) TransitionResult {
	choice := s.PendingChoice
	if s.PendingBlockSacrifices != nil {
		choice = BlockSacrificeChoice(s, a.ChoiceID)
	}
	if s.PendingBlockDiscards != nil {
		choice = BlockDiscardChoice(s, a.ChoiceID)
	}
	playerID := a.PlayerID
	if playerID == "" {
		playerID = s.CurrentPlayerPtr().ID
	}
	if s.WinnerID != "" || a.Type != ActResolveChoice || choice == nil || playerID != choice.PlayerID {
		return TransitionResult{Phase: s.Phase, Error: "only the pending choice's player may resolve it", Events: []EngineEvent{{Type: "validation-failed", PlayerID: playerID, Message: "resolve the pending decision first"}}}
	}
	backup := CloneState(s)
	before, from := watchState(s), s.Phase
	effects := []EngineEvent{}
	var err error
	if choice.Kind == "block-detach" {
		err = ResolveBlockDetach(s, gd, a, &effects)
		if err == nil {
			err = ResumePhaseEffects(s, gd, &effects)
		}
	} else if choice.Kind == "block-attack" {
		err = ResolveBlockAttack(s, gd, a, &effects)
		if err == nil {
			err = ResumePhaseEffects(s, gd, &effects)
		}
	} else if choice.Kind == effectChoiceKind {
		err = ResolveEffectChoice(s, gd, a, &effects)
		if err == nil {
			err = ResumePhaseEffects(s, gd, &effects)
		}
	} else if choice.Kind == "steal-card" {
		err = ResolvePawnTheft(s, gd, a, &effects)
		if err == nil {
			err = ResumePhaseEffects(s, gd, &effects)
		}
	} else if choice.Kind == "space-discard" {
		err = ResolveSpaceEffect(s, gd, a, &effects)
		if err == nil {
			err = ResumePhaseEffects(s, gd, &effects)
		}
	} else if choice.Kind == "block-sacrifice" {
		err = ResolveBlockSacrifice(s, gd, a, &effects)
	} else if choice.Kind == "block-discard" {
		err = ResolveBlockDiscard(s, gd, a, &effects)
	} else if choice.Kind == "move-path" {
		err = ResolveMovementChoice(s, gd, a, &effects)
	} else if choice.Kind == "place-block" {
		err = ResolveSearchPlacement(s, gd, a, &effects)
	} else if choice.Kind == "prevent-elimination" {
		err = ResolveEliminationChoice(s, gd, a, &effects)
		if err == nil {
			err = ResumePhaseEffects(s, gd, &effects)
		}
	} else {
		err = ResolvePhaseChoice(s, gd, a.ChoiceID, a.OptionID, a.CardIDs, a.Coord, a.SpaceID, &effects)
	}
	if err != nil {
		*s = *backup
		return TransitionResult{Phase: s.Phase, Error: err.Error(), Events: []EngineEvent{{Type: "validation-failed", PlayerID: playerID, Message: err.Error()}}}
	}
	events := []EngineEvent{{Type: EventChoiceResolved, PlayerID: playerID, CardID: choice.CardID, ElementID: choice.ID}}
	events = append(events, effects...)
	events = appendUnreportedDeltas(events, deltaEvents(s, before))
	if s.Phase != from {
		events = append(events, EngineEvent{Type: EventPhaseAdvanced, PlayerID: s.CurrentPlayerPtr().ID, FromPhase: from, ToPhase: s.Phase})
	}
	if s.PendingChoice != nil {
		events = append(events, EngineEvent{Type: EventChoiceRequired, PlayerID: s.PendingChoice.PlayerID, ElementID: s.PendingChoice.ID})
	}
	return TransitionResult{Accepted: true, Phase: s.Phase, Events: events}
}
