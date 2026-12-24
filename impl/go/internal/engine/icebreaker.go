package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Icebreaker: gain control of a block or pawn that has an ICE value. Mirrors
// impl/ts/src/engine/icebreaker.ts. See DOCS/rules/speedrunners/pawns-abilities-and-cards.md ("SR-ABILITY-002
// ability", "Black ICE"). Backlog: T-104.
//
// Roll a d6 (plus any roll-modifier dice); if any die matches one of the target's
// ICE faces, gain control. Controlling a block places one of your control markers
// on it (the real path to the win condition); controlling a pawn takes its
// control card (changes owner). Failing against Black ICE eliminates the
// attacking pawn.
//
// Verified content supplies exact printed ICE faces. Category-derived faces remain
// a historical/provisional fallback; passing those fixtures does not promote data.

// IceFaces returns the d6 faces that count as a successful Icebreak against the
// given ICE value. Empty for "none" (uncontrollable).
func IceFaces(ice domain.IceValue) []int {
	switch ice {
	case domain.IceLow:
		return []int{4, 5, 6}
	case domain.IceMedium:
		return []int{5, 6}
	case domain.IceHigh:
		return []int{6}
	case domain.IceBlack:
		return []int{6}
	default:
		return nil
	}
}

// iceFacesFor prefers the target's authored exact faces; it falls back to the
// canonical category faces when no exact faces are present.
func iceFacesFor(faces []int, ice domain.IceValue) []int {
	if len(faces) > 0 {
		return faces
	}
	return IceFaces(ice)
}

func uniqueSortedFaces(faces []int) []int {
	if len(faces) == 0 {
		return nil
	}
	seen := map[int]bool{}
	out := []int{}
	for _, face := range faces {
		if !seen[face] {
			seen[face] = true
			out = append(out, face)
		}
	}
	for i := 0; i < len(out); i++ {
		for j := i + 1; j < len(out); j++ {
			if out[j] < out[i] {
				out[i], out[j] = out[j], out[i]
			}
		}
	}
	return out
}

func canonicalFacesForCount(count int) []int {
	if count < 0 {
		count = 0
	}
	if count > 6 {
		count = 6
	}
	out := make([]int, 0, count)
	for face := 7 - count; face <= 6; face++ {
		out = append(out, face)
	}
	return out
}

func adjustIceFaces(baseFaces []int, deltaDice int) []int {
	unique := uniqueSortedFaces(baseFaces)
	if len(unique) == 0 {
		return unique
	}
	if deltaDice == 0 {
		return unique
	}
	return canonicalFacesForCount(len(unique) + deltaDice)
}

func attachmentIceModifier(gd *domain.GameData, atts []domain.Attachment) ([]int, bool, int) {
	faces := []int{}
	black := false
	deltaDice := 0
	seen := map[int]bool{}
	for _, att := range atts {
		card := cardByID(gd, att.CardID)
		if card == nil || card.Attach == nil || card.Attach.IceModifier == nil {
			continue
		}
		for _, face := range card.Attach.IceModifier.Faces {
			if !seen[face] {
				seen[face] = true
				faces = append(faces, face)
			}
		}
		if card.Attach.IceModifier.Black {
			black = true
		}
		deltaDice += card.Attach.IceModifier.DeltaDice
	}
	return faces, black, deltaDice
}

// spaceIceModifierAmount is the ICE dice change of the space spaceID on the block at coord: its modifier answers
// the ice-dice query through its bound space-modifier op (space-ice-bonus, T-DATA-020).
func spaceIceModifierAmount(gd *domain.GameData, s *domain.GameState, coord domain.Coord, spaceID string) int {
	pb := s.Cybernet.At(coord)
	if pb == nil {
		return 0
	}
	block, ok := gd.BlockByID(pb.BlockID)
	if !ok {
		return 0
	}
	if space := block.Space(spaceID); space != nil {
		return querySpaceModifier(OpQueryIceDice, space.Modifier, nil).Amount
	}
	return 0
}

// IcebreakResult reports the outcome of an Icebreak attempt.
type IcebreakResult struct {
	Roll               []int `json:"roll"`
	Success            bool  `json:"success"`
	AttackerEliminated bool  `json:"attackerEliminated"`
}

// icebreakRoll rolls 1 + extraRollDice six-sided dice via the seeded RNG.
func icebreakRoll(rng *domain.RNG, extraRollDice int) []int {
	n := 1 + extraRollDice
	if n < 1 {
		n = 1
	}
	out := make([]int, n)
	for i := range out {
		out[i] = rng.Intn(6) + 1
	}
	return out
}

func anyMatch(roll, faces []int) bool {
	for _, r := range roll {
		for _, f := range faces {
			if r == f {
				return true
			}
		}
	}
	return false
}

// checkIcebreaker validates that the attacker may activate Icebreaker now and
// returns the owner, pawn definition, and board position.
// A free activation (free) may use an attachment's once-per-turn Icebreaker (attached reports it), which then
// spends that attachment's use marker instead of a card.
func checkIcebreaker(s *domain.GameState, gd *domain.GameData, attackerID string, free bool) (*domain.Player, *domain.PawnOnBoard, bool, error) {
	atkPob := s.Cybernet.PawnByID(attackerID)
	if atkPob == nil {
		return nil, nil, false, fmt.Errorf("attacker %q is not on the board", attackerID)
	}
	atk, ok := gd.PawnByID(attackerID)
	if !ok {
		return nil, nil, false, fmt.Errorf("unknown attacker pawn %q", attackerID)
	}
	ability := effectiveAbility(gd, atk, atkPob.Attachments, "icebreaker")
	attached := free && AttachedFreeIcebreaker(gd, atk, atkPob.Attachments)
	if !attached && (ability == nil || ability.Activation == "none") {
		return nil, nil, false, fmt.Errorf("pawn %q cannot activate Icebreaker", attackerID)
	}
	owner := s.PlayerByID(atkPob.OwnerID)
	if owner == nil {
		return nil, nil, false, fmt.Errorf("attacker %q has no controlling player", attackerID)
	}
	if (attached || ability.Activation == "once-per-turn") && AbilityUseSpent(s, gd, owner, attackerID, "icebreaker") {
		return nil, nil, false, fmt.Errorf("pawn %q already used its once-per-turn Icebreaker this turn", attackerID)
	}
	return owner, atkPob, attached, nil
}

// AttachedFreeIcebreaker reports whether an attachment supplies a free once-per-turn Icebreaker beside the
// pawn's own activation (Ghost in the Machine, SR-CARD-027). A pawn with a printed once-per-turn Icebreaker, or
// an attachment that removes Icebreaker, has none.
func AttachedFreeIcebreaker(gd *domain.GameData, pawn *domain.Pawn, atts []domain.Attachment) bool {
	if pawn != nil {
		if ab := findAbility(pawn, "icebreaker"); ab != nil && ab.Activation == "once-per-turn" {
			return false
		}
	}
	free := false
	for _, a := range atts {
		card := cardByID(gd, a.CardID)
		if card == nil || card.Attach == nil {
			continue
		}
		if abilityListHas(card.Attach.Removes, "icebreaker") {
			return false
		}
		for _, use := range card.Attach.AbilityUses {
			if use.Ability == "icebreaker" && use.Activation == "once-per-turn" {
				free = true
			}
		}
	}
	return free
}

// markIcebreakerUsed records the once-per-turn marker if applicable.
func markIcebreakerUsed(s *domain.GameState, gd *domain.GameData, owner *domain.Player, attackerID string, atts []domain.Attachment, attached bool) {
	if attached {
		SpendAbilityUse(s, gd, owner, attackerID, "icebreaker")
		return
	}
	if atk, ok := gd.PawnByID(attackerID); ok {
		if ab := effectiveAbility(gd, atk, atts, "icebreaker"); ab != nil && ab.Activation == "once-per-turn" {
			SpendAbilityUse(s, gd, owner, attackerID, "icebreaker")
		}
	}
}

// resolveBlackIceFailure eliminates the attacker if the target had Black ICE and
// the attempt failed. Returns whether the attacker was eliminated.
func resolveBlackIceFailure(s *domain.GameState, gd *domain.GameData, isBlack bool, attackerID string, success bool) (bool, error) {
	if !success && isBlack {
		return attemptEliminatePawn(s, gd, attackerID, "black-ice")
	}
	return false, nil
}

// IcebreakBlock attempts to gain control of the block the attacker occupies.
func IcebreakBlock(s *domain.GameState, gd *domain.GameData, attackerID string, coord domain.Coord, extraRollDice int, sinks ...*[]EngineEvent) (IcebreakResult, error) {
	return icebreakBlockWithPayment(s, gd, attackerID, coord, extraRollDice, true, nil, sinks...)
}

func icebreakBlockWithPayment(s *domain.GameState, gd *domain.GameData, attackerID string, coord domain.Coord, extraRollDice int, free bool, beforeRoll func() error, sinks ...*[]EngineEvent) (IcebreakResult, error) {
	var res IcebreakResult
	owner, atkPob, attached, err := checkIcebreaker(s, gd, attackerID, free)
	if err != nil {
		return res, err
	}
	spaceID := atkPob.SpaceID
	if atkPob.Coord != coord {
		if !IcebreaksAdjacent(gd, atkPob) || !adjacentCoord(atkPob.Coord, coord) {
			return res, fmt.Errorf("attacker %q is not on the target block", attackerID)
		}
		spaceID = ""
	}
	pb := s.Cybernet.At(coord)
	if pb == nil {
		return res, fmt.Errorf("no block at %v", coord)
	}
	blockDef, ok := gd.BlockByID(pb.BlockID)
	if !ok {
		return res, fmt.Errorf("unknown block %q", pb.BlockID)
	}
	if TargetIceNullified(gd, pb.Attachments) {
		return res, fmt.Errorf("block %q has no ICE value and cannot be controlled", pb.BlockID)
	}
	modifierFaces, modifierBlack, modifierDelta := attachmentIceModifier(gd, pb.Attachments)
	faces := append([]int{}, iceFacesFor(blockDef.IceFaces, blockDef.IceValue)...)
	for _, face := range modifierFaces {
		duplicate := false
		for _, existing := range faces {
			if existing == face {
				duplicate = true
				break
			}
		}
		if !duplicate {
			faces = append(faces, face)
		}
	}
	faces = adjustIceFaces(faces, modifierDelta+spaceIceModifierAmount(gd, s, coord, spaceID))
	if len(faces) == 0 {
		return res, fmt.Errorf("block %q has no ICE value and cannot be controlled", pb.BlockID)
	}
	if pb.OwnerID == owner.ID {
		return res, fmt.Errorf("you already control block %q", pb.BlockID)
	}

	actorModifier := EffectiveIcebreakerModifier(gd, atkPob)
	faces = append(faces, actorModifier.Faces...)
	if beforeRoll != nil {
		if err := beforeRoll(); err != nil {
			return res, err
		}
	}
	if s.RulesVersion != "" {
		markIcebreakerUsed(s, gd, owner, attackerID, atkPob.Attachments, attached)
	}
	opponentDice := 0
	if pb.OwnerID != "" && pb.OwnerID != owner.ID {
		opponentDice = actorModifier.OpponentBlockRollDice
	}
	res.Roll = icebreakRoll(s.RNG, extraRollDice+actorModifier.RollDice+opponentDice)
	res.Success = anyMatch(res.Roll, faces)

	if res.Success {
		if owner.MarkersRemaining() <= 0 {
			return res, fmt.Errorf("player %s has no control markers to place", owner.ID)
		}
		// Steal: return the previous controller's marker and any additional markers on the block (SR-BOARD-027).
		if pb.OwnerID != "" {
			if prev := s.PlayerByID(pb.OwnerID); prev != nil {
				prev.ControlMarkersPlaced -= min(prev.ControlMarkersPlaced, 1+pb.ExtraMarkers)
			}
		}
		pb.ExtraMarkers = 0
		previousOwner := pb.OwnerID
		pb.OwnerID = owner.ID
		owner.ControlMarkersPlaced++
		if s.RulesVersion != "" {
			sink := phaseEventSink(sinks)
			*sink = append(*sink, EngineEvent{Type: EventControlChanged, Element: "block", ElementID: fmt.Sprintf("%d,%d", coord.Q, coord.R), FromOwnerID: previousOwner, ToOwnerID: owner.ID})
		}
		collected, err := CollectControlledBonusIcons(s, owner.ID)
		if err != nil {
			return res, err
		}
		if s.RulesVersion != "" {
			sink := phaseEventSink(sinks)
			for _, icon := range collected {
				*sink = append(*sink, EngineEvent{Type: EventBonusCollected, PlayerID: owner.ID, Element: "bonus-icon", ElementID: icon.Key})
			}
		}
		checkWin(s)
		if s.RulesVersion == "" || s.WinnerID == "" {
			if _, err := ApplyBlockEffectForTrigger(s, gd, coord, BlockEffectUnderControl, sinks...); err != nil {
				return res, err
			}
		}
	} else {
		isBlack := blockDef.IceValue == domain.IceBlack || blockDef.BlackIce || modifierBlack || actorModifier.Black
		res.AttackerEliminated, err = resolveBlackIceFailure(s, gd, isBlack && !actorModifier.IgnoresBlackIce, attackerID, res.Success)
		if err != nil {
			return res, err
		}
	}

	if s.RulesVersion == "" {
		markIcebreakerUsed(s, gd, owner, attackerID, atkPob.Attachments, attached)
	}
	return res, nil
}

// IcebreakPawn attempts to gain control of a co-located pawn that has an ICE value.
func IcebreakPawn(s *domain.GameState, gd *domain.GameData, attackerID, targetID string, extraRollDice int) (IcebreakResult, error) {
	return icebreakPawn(s, gd, attackerID, targetID, extraRollDice, true)
}

func icebreakPawn(s *domain.GameState, gd *domain.GameData, attackerID, targetID string, extraRollDice int, free bool) (IcebreakResult, error) {
	var res IcebreakResult
	if attackerID == targetID {
		return res, fmt.Errorf("a pawn cannot Icebreak itself")
	}
	owner, atkPob, attached, err := checkIcebreaker(s, gd, attackerID, free)
	if err != nil {
		return res, err
	}
	tgtPob := s.Cybernet.PawnByID(targetID)
	if tgtPob == nil {
		return res, fmt.Errorf("target %q is not on the board", targetID)
	}
	if atkPob.Coord != tgtPob.Coord {
		return res, fmt.Errorf("attacker and target are not in the same block")
	}
	if tgtPob.OwnerID == owner.ID {
		return res, fmt.Errorf("you already control pawn %q", targetID)
	}
	tgt, ok := gd.PawnByID(targetID)
	if !ok {
		return res, fmt.Errorf("unknown target pawn %q", targetID)
	}
	if TargetIceNullified(gd, tgtPob.Attachments) {
		return res, fmt.Errorf("pawn %q has no ICE value and cannot be controlled", targetID)
	}
	modifierFaces, modifierBlack, modifierDelta := attachmentIceModifier(gd, tgtPob.Attachments)
	faces := append([]int{}, iceFacesFor(tgt.IceFaces, tgt.IceValue)...)
	for _, face := range modifierFaces {
		duplicate := false
		for _, existing := range faces {
			if existing == face {
				duplicate = true
				break
			}
		}
		if !duplicate {
			faces = append(faces, face)
		}
	}
	faces = adjustIceFaces(faces, modifierDelta+spaceIceModifierAmount(gd, s, tgtPob.Coord, tgtPob.SpaceID))
	if len(faces) == 0 {
		return res, fmt.Errorf("pawn %q has no ICE value and cannot be controlled", targetID)
	}

	actorModifier := EffectiveIcebreakerModifier(gd, atkPob)
	faces = append(faces, actorModifier.Faces...)
	if s.RulesVersion != "" {
		markIcebreakerUsed(s, gd, owner, attackerID, atkPob.Attachments, attached)
	}
	res.Roll = icebreakRoll(s.RNG, extraRollDice+actorModifier.RollDice)
	res.Success = anyMatch(res.Roll, faces)

	if res.Success {
		// Gaining control of a pawn discards its attached cards (returning any
		// bonus counters to the previous owner) before ownership transfers.
		discardAttachments(s, tgtPob)
		if err := GainPawnControl(s, gd, targetID, owner.ID); err != nil {
			return res, err
		}
	} else {
		res.AttackerEliminated, err = resolveBlackIceFailure(s, gd, (tgt.IceValue == domain.IceBlack || modifierBlack || actorModifier.Black) && !actorModifier.IgnoresBlackIce, attackerID, res.Success)
		if err != nil {
			return res, err
		}
	}

	if s.RulesVersion == "" {
		markIcebreakerUsed(s, gd, owner, attackerID, atkPob.Attachments, attached)
	}
	return res, nil
}

// IcebreaksAdjacent reports whether an attachment lets the pawn attempt Icebreaker against a placed block adjacent
// to its own (Navi, SR-CARD-029). The attacker then stands on no space of the target block, so no space ICE
// modifier applies.
func IcebreaksAdjacent(gd *domain.GameData, pob *domain.PawnOnBoard) bool {
	for _, card := range attachmentCards(gd, pob.Attachments) {
		if card.Attach != nil && card.Attach.IcebreakAdjacent {
			return true
		}
	}
	return false
}

func adjacentCoord(a, b domain.Coord) bool {
	for dir := 0; dir < 6; dir++ {
		if a.Neighbor(dir) == b {
			return true
		}
	}
	return false
}
