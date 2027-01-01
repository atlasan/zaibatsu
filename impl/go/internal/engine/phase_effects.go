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

// phaseOpSurface is the op surface of a pending phase effect: pawn-phase for a pawn's native effect
// (Source "pawn", T-DATA-018), attach-phase for an attached card's effect (T-DATA-017).
func phaseOpSurface(effect domain.PendingEffect) OpSurface {
	if effect.Source == "pawn" {
		return OpSurfacePawnPhase
	}
	if effect.Source == "control-card" {
		return OpSurfaceControlCardPhase
	}
	return OpSurfaceAttachPhase
}

// phaseOpContext is the OpContext of a pending phase effect: the effect's player (the pawn's controller) is
// the actor and there is no coordinate. The source is the attached card on attach-phase (T-DATA-017) and the
// source pawn on pawn-phase (T-DATA-018).
func phaseOpContext(s *domain.GameState, gd *domain.GameData, effect domain.PendingEffect, events *[]EngineEvent) *OpContext {
	surface, sourceID := phaseOpSurface(effect), effect.CardID
	if surface == OpSurfacePawnPhase {
		sourceID = effect.PawnID
	}
	return &OpContext{State: s, Data: gd, Surface: surface, Trigger: effect.Trigger, SourceID: sourceID, Actor: effect.PlayerID, Events: events}
}

// openPhaseChoice opens the PendingChoice of kind that answers the pending phase effect e (attach-phase or
// pawn-phase); the effect stays pending until its surface shell (ResolvePhaseChoice, ResolvePawnTheft)
// retires it.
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

// phaseDecisionPending reports a decision or combat that must finish before the phase continues.
func phaseDecisionPending(s *domain.GameState) bool {
	return s.PendingChoice != nil || s.PendingAttack != nil || s.PendingThreats != nil || s.PendingBlockSacrifices != nil || s.PendingBlockDiscards != nil
}

func drainPhaseEffects(s *domain.GameState, gd *domain.GameData, events *[]EngineEvent) error {
	if phaseDecisionPending(s) {
		return nil
	}
	for len(s.PendingEffects) > 0 {
		// Effects whose source left play are dropped; two or more due effects ask the active player which
		// resolves next (ADR-0029).
		s.PendingEffects = slices.DeleteFunc(s.PendingEffects, func(e domain.PendingEffect) bool { return !phaseSourceAvailable(s, gd, e) })
		if len(s.PendingEffects) == 0 {
			break
		}
		if len(s.PendingEffects) > 1 && !s.PendingEffects[0].Chosen {
			s.PendingChoice = &domain.PendingChoice{ID: fmt.Sprintf("%d:%s:order:%d", s.Turn, s.PendingPhase, len(s.PendingEffects)), PlayerID: s.CurrentPlayerPtr().ID, Kind: PhaseOrderChoiceKind}
			return nil
		}
		effect := s.PendingEffects[0]
		// Surface hooks: every attach-phase (T-DATA-017) and pawn-phase (T-DATA-018) kind resolves through its
		// bound op.
		op := boundOp(phaseOpSurface(effect), effect.Kind)
		if op == nil {
			return fmt.Errorf("unsupported phase effect %q", effect.Kind)
		}
		if _, err := op.Resolve(phaseOpContext(s, gd, effect, events), OpEffect{Phase: &effect}); err != nil {
			return err
		}
		if op.Suspends != OpSuspendsNever {
			return nil // the op opened its choice; its surface shell retires the effect once it is answered
		}
		s.PendingEffects = s.PendingEffects[1:]
		if phaseDecisionPending(s) {
			return nil // a nested effect (Deja Vu's block effect) waits for a decision; its answer resumes the phase
		}
	}
	finishPhaseEffects(s)
	return nil
}

// ResumePhaseEffects continues after a choice or combat interruption.
func ResumePhaseEffects(s *domain.GameState, gd *domain.GameData, sinks ...*[]EngineEvent) error {
	events := phaseEventSink(sinks)
	if s.PendingPhase != "" && !phaseDecisionPending(s) {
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
	effects = append(effects, ControlCardPhaseEffects(s, gd, phase)...)
	for _, pawn := range s.Cybernet.Pawns {
		if pawn.OwnerID != s.CurrentPlayerPtr().ID {
			continue
		}
		for index, att := range pawn.Attachments {
			card := attachedCard(gd, att)
			if card == nil || card.Attach == nil {
				continue
			}
			for effectIndex, effect := range card.Attach.PhaseEffects {
				if effect.Trigger == trigger {
					if err := ValidatePhaseEffect(effect); err != nil {
						return err
					}
					effects = append(effects, domain.PendingEffect{PhaseEffect: effect, ID: fmt.Sprintf("%d:%s:%s:%d:%d", s.Turn, phase, pawn.PawnID, index, effectIndex), PlayerID: pawn.OwnerID, PawnID: pawn.PawnID, CardID: att.CardID})
				}
			}
		}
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

// resolveOpChoice answers the open choice that registry op opened through the shell of the op's surface
// (T-DATA-018): the pawn-phase shell ResolvePawnTheft, the space-effect shell ResolveSpaceEffect (T-DATA-019) or
// the elimination-prevention shell ResolveEliminationChoice (T-DATA-021), after which the phase resumes, or the
// attach-phase shell ResolvePhaseChoice, which resumes it itself.
func resolveOpChoice(s *domain.GameState, gd *domain.GameData, op *OpDef, a Action, events *[]EngineEvent) error {
	if opBindingKind(op, OpSurfacePawnPhase) != "" {
		if err := ResolvePawnTheft(s, gd, a, events); err != nil {
			return err
		}
		return ResumePhaseEffects(s, gd, events)
	}
	if opBindingKind(op, OpSurfaceSpaceEffect) != "" {
		if err := ResolveSpaceEffect(s, gd, a, events); err != nil {
			return err
		}
		return ResumePhaseEffects(s, gd, events)
	}
	if opBindingKind(op, OpSurfaceControlCardPhase) != "" {
		if err := ResolveControlCardPhase(s, gd, a, events); err != nil {
			return err
		}
		return ResumePhaseEffects(s, gd, events)
	}
	if opBindingKind(op, OpSurfaceEliminationPrevention) != "" {
		if err := ResolveEliminationChoice(s, gd, a, events); err != nil {
			return err
		}
		return ResumePhaseEffects(s, gd, events)
	}
	return ResolvePhaseChoice(s, gd, a.ChoiceID, a.OptionID, a.CardIDs, a.Coord, a.SpaceID, events)
}

// ResolvePhaseChoice answers the open attach-phase choice through the op that opened it (its OpChoice,
// T-DATA-017), then retires the pending effect, offers a normal-movement stop its space effect and resumes.
// A choice answered by an op on another surface (pawn-phase steal-card, T-DATA-018; space-effect
// space-discard, T-DATA-019; elimination-prevention prevent-elimination, T-DATA-021) is unsupported here.
func ResolvePhaseChoice(s *domain.GameState, gd *domain.GameData, choiceID, optionID string, cardIDs []string, coord *domain.Coord, spaceID string, sinks ...*[]EngineEvent) error {
	events := phaseEventSink(sinks)
	choice := s.PendingChoice
	if choice == nil || choice.ID != choiceID || len(s.PendingEffects) == 0 || s.PendingEffects[0].ID != choice.EffectID {
		return fmt.Errorf("unknown or stale phase choice")
	}
	effect := s.PendingEffects[0]
	op, answer := choiceOp(choice.Kind)
	if answer.Resolve == nil || opBindingKind(op, OpSurfaceAttachPhase) == "" {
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
	if op, answer := choiceOp(choice.Kind); answer.Resolve != nil {
		err = resolveOpChoice(s, gd, op, a, &effects) // a registry op's choice (T-DATA-018), ahead of the legacy chain
	} else if choice.Kind == PhaseOrderChoiceKind {
		err = ResolvePhaseOrder(s, gd, a, &effects)
	} else if choice.Kind == "take-mission" {
		err = ResolveTakeMission(s, a, &effects)
		if err == nil {
			err = ResumePhaseEffects(s, gd, &effects)
		}
	} else if choice.Kind == "icebreak-reroll" {
		err = resolveIcebreakReroll(s, gd, a, &effects)
		if err == nil {
			err = ResumePhaseEffects(s, gd, &effects)
		}
	} else if choice.Kind == "opening-block" {
		err = resolveOpening(s, gd, a, &effects)
	} else if choice.Kind == "flip-block" {
		err = resolveFlip(s, gd, a, &effects)
	} else if choice.Kind == "block-detach" {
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
			err = ResumeEffectContinuations(s, gd, &effects) // the suspended remainder first (T-DATA-024)
		}
		if err == nil {
			err = ResumePhaseEffects(s, gd, &effects)
		}
	} else if choice.Kind == "block-sacrifice" {
		err = ResolveBlockSacrifice(s, gd, a, &effects)
		if err == nil {
			err = ResumePhaseEffects(s, gd, &effects)
		}
	} else if choice.Kind == "block-discard" {
		err = ResolveBlockDiscard(s, gd, a, &effects)
		if err == nil {
			err = ResumePhaseEffects(s, gd, &effects)
		}
	} else if choice.Kind == "move-path" {
		err = ResolveMovementChoice(s, gd, a, &effects)
	} else if choice.Kind == "place-block" {
		err = ResolveSearchPlacement(s, gd, a, &effects)
	} else {
		err = ResolvePhaseChoice(s, gd, a.ChoiceID, a.OptionID, a.CardIDs, a.Coord, a.SpaceID, &effects)
	}
	if err == nil && s.PendingSetup != nil && s.PendingChoice == nil && s.PendingBlockSacrifices == nil && s.PendingBlockDiscards == nil {
		err = continueOpening(s, gd)
	}
	if err == nil && s.Rival != nil && s.Rival.Acting {
		var over bool
		if over, err = continueRival(s, gd, &effects); over {
			passTurn(s)
		}
	}
	if err == nil {
		err = settleMissions(s, gd, &effects)
		shareTeamMarkers(s, gd)
	}
	if err != nil {
		*s = *backup
		return TransitionResult{Phase: s.Phase, Error: err.Error(), Events: []EngineEvent{{Type: "validation-failed", PlayerID: playerID, Message: err.Error()}}}
	}
	ReconcileControlledBonus(s, gd, &effects)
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

// SkipsBeginningPhase reports whether the current player controls an attached card that skips their whole
// beginning-of-turn phase, beginning effects and start-of-turn marker removal included (Black Cube, SR-CARD-028).
func SkipsBeginningPhase(s *domain.GameState, gd *domain.GameData) bool {
	for _, pawn := range s.Cybernet.Pawns {
		if pawn.OwnerID != s.CurrentPlayerPtr().ID {
			continue
		}
		for _, att := range pawn.Attachments {
			if card := attachedCard(gd, att); card != nil && card.Attach != nil && card.Attach.SkipsBeginningPhase {
				return true
			}
		}
	}
	return false
}

// PhaseOrderChoiceKind is the active player's choice of the next due phase effect (ADR-0029).
const PhaseOrderChoiceKind = "phase-order"

func phaseSourceAvailable(s *domain.GameState, gd *domain.GameData, effect domain.PendingEffect) bool {
	switch effect.Source {
	case "pawn":
		return PawnPhaseSourceAvailable(s, gd, effect)
	case "control-card":
		return ControlCardPhaseSourceAvailable(s, gd, effect)
	}
	pawn := s.Cybernet.PawnByID(effect.PawnID)
	if pawn == nil || pawn.OwnerID != effect.PlayerID {
		return false
	}
	for _, att := range pawn.Attachments {
		if att.CardID == effect.CardID {
			return true
		}
	}
	return false
}

// PhaseOrderResponses lists one response per due effect, in queue order (ADR-0029).
func PhaseOrderResponses(s *domain.GameState) []Action {
	out := []Action{}
	if s.PendingChoice == nil || s.PendingChoice.Kind != PhaseOrderChoiceKind {
		return out
	}
	for _, e := range s.PendingEffects {
		out = append(out, Action{Type: ActResolveChoice, PlayerID: s.PendingChoice.PlayerID, ChoiceID: s.PendingChoice.ID, OptionID: e.ID})
	}
	return out
}

// ResolvePhaseOrder moves the chosen due effect to the front, marks it chosen and resumes the phase (ADR-0029).
func ResolvePhaseOrder(s *domain.GameState, gd *domain.GameData, a Action, events *[]EngineEvent) error {
	choice := s.PendingChoice
	if choice == nil || choice.Kind != PhaseOrderChoiceKind || choice.ID != a.ChoiceID {
		return fmt.Errorf("unknown or stale phase-order choice")
	}
	if len(a.CardIDs) > 0 || a.Coord != nil || a.SpaceID != "" || a.TargetID != "" {
		return fmt.Errorf("a phase-order answer names only the next effect")
	}
	at := slices.IndexFunc(s.PendingEffects, func(e domain.PendingEffect) bool { return e.ID == a.OptionID })
	if at < 0 {
		return fmt.Errorf("effect %q is not due", a.OptionID)
	}
	chosen := s.PendingEffects[at]
	chosen.Chosen = true
	rest := slices.Delete(slices.Clone(s.PendingEffects), at, at+1)
	s.PendingEffects = append([]domain.PendingEffect{chosen}, rest...)
	s.PendingChoice = nil
	return drainPhaseEffects(s, gd, events)
}
