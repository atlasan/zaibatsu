package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Movement resolution: step budgets, activation gating, occupancy, and hex
// (block-to-block) execution. Mirrors impl/ts/src/engine/movement.ts. See
// DOCS/rules/speedrunners/board-and-movement.md ("SR-MOVE-001") and DOCS/domain-model.md.
//
// Shared movement primitives; source die decisions live in movement_choice.go.
// This implements pawn positions, space occupancy, the numeric
// step budget for every movement type (fixed / d6 / 2d6 / hex) including
// modifiers, activation gating (card / once-per-turn / none), and EXECUTION of
// hex movement (one whole block, ignoring spaces and space modifiers).
// Printed component topology remains a separate source-promotion requirement.
//
// Space-to-space stepping: StepTargets is the space-adjacency graph (intra-block
// space.neighbors + cross-edge boundarySpaces, respecting open edges, rotation,
// and a space's direction restriction); MoveStep is one validated, capacity-
// checked hop; MoveSteps walks a declared path under the resolved step budget
// (SR-MOVE-002: pass occupied spaces, end only where capacity permits, unused
// steps lost). Cross-edge hops activate once blocks encode boundarySpaces;
// intra-block stepping works on the current neighbours data.

// movementUsedKey namespaces a pawn's once-per-turn movement marker.
func movementUsedKey(pawnID string, movementKey ...string) string {
	key := "base"
	if len(movementKey) > 0 && movementKey[0] != "" {
		key = movementKey[0]
	}
	return "move:" + pawnID + ":" + key
}

type MovementOption struct {
	AttachmentIndex *int
	GrantIndex      int
	Key             string
	Movement        domain.Movement
	Stealth         bool
	// Blocked is a stealth movement the pawn cannot use while an attachment forbids stealth (Shadowraiders p.12).
	Blocked       bool
	PerTurnUses   int
	RolledPerTurn string
}

type MovementExecutionResult struct {
	Pawn          *domain.PawnOnBoard `json:"pawn"`
	MovementIndex int                 `json:"movementIndex"`
	MovementKey   string              `json:"movementKey"`
	Stealth       bool                `json:"stealth"`
}

func grantActivation(attach *domain.Attach) string {
	if attach != nil {
		for _, use := range attach.AbilityUses {
			if use.Ability == "move" && use.Activation != "" {
				if use.Activation == "once-per-turn" {
					return "once-per-turn"
				}
				return "card"
			}
		}
	}
	return "card"
}

func grantUseRule(attach *domain.Attach) (int, string) {
	if attach != nil {
		for _, use := range attach.AbilityUses {
			if use.Ability != "move" {
				continue
			}
			if use.PerTurn >= 1 {
				return use.PerTurn, ""
			}
			if use.Dice == "d6" {
				return 0, "d6"
			}
		}
	}
	return 0, ""
}

func movementFromGrant(grant domain.MovementGrant, activation string) domain.Movement {
	switch grant.Type {
	case "fixed":
		return domain.Movement{Type: "steps", Steps: grant.Amount, Activation: activation}
	case "d6":
		return domain.Movement{Type: "d6", Activation: activation}
	case "2d6":
		return domain.Movement{Type: "2d6", Activation: activation}
	case "hex":
		return domain.Movement{Type: "hex", Activation: activation}
	default:
		return domain.Movement{Type: "steps", Steps: grant.Amount, Activation: activation}
	}
}

func EffectiveMovementOptions(gd *domain.GameData, pawn *domain.Pawn, atts []domain.Attachment) []MovementOption {
	if gd.RegressionFixture != "provisional-v1" && pawn.Movement.Activation == "none" {
		return nil
	}
	attachments := attachmentCards(gd, atts)
	for _, card := range attachments {
		if card.Attach != nil && containsString(card.Attach.Removes, "move") {
			return nil
		}
	}
	options := []MovementOption{{Key: "base", Movement: pawn.Movement, Stealth: pawn.Movement.Stealth && pawn.Movement.Activation == "once-per-turn"}}
	for attachIndex, card := range attachments {
		if card.Attach == nil {
			continue
		}
		activation := grantActivation(card.Attach)
		perTurnUses, rolledPerTurn := grantUseRule(card.Attach)
		for grantIndex, grant := range card.Attach.GrantsMovement {
			var physicalIndex *int
			if gd.RegressionFixture != "provisional-v1" {
				known := 0
				for i, att := range atts {
					if attachedCard(gd, att) == nil {
						continue
					}
					if known == attachIndex {
						index := i
						physicalIndex = &index
						break
					}
					known++
				}
			}
			options = append(options, MovementOption{
				AttachmentIndex: physicalIndex, GrantIndex: grantIndex,
				Key:           fmt.Sprintf("%d:%d", attachIndex, grantIndex),
				Movement:      movementFromGrant(grant, activation),
				Stealth:       grant.Stealth || card.Attach.GrantsStealth,
				PerTurnUses:   perTurnUses,
				RolledPerTurn: rolledPerTurn,
			})
		}
	}
	for _, rule := range attachRules(gd, atts) {
		for i := range options {
			options[i].Blocked = options[i].Blocked || rule.BlocksStealth && options[i].Stealth
		}
	}
	return options
}

func MovementOptionAt(gd *domain.GameData, pawn *domain.Pawn, atts []domain.Attachment, movementIndex int) (MovementOption, error) {
	options := EffectiveMovementOptions(gd, pawn, atts)
	if movementIndex < 0 || movementIndex >= len(options) {
		return MovementOption{}, fmt.Errorf("movement option %d is unavailable for pawn %q", movementIndex, pawn.ID)
	}
	return options[movementIndex], nil
}

func CanActivateMovementOption(s *domain.GameState, p *domain.Player, pawnID string, option MovementOption) error {
	if option.Blocked {
		return fmt.Errorf("this pawn cannot use stealth movement")
	}
	if s != nil && s.RulesVersion != "" {
		if option.RolledPerTurn != "" {
			return fmt.Errorf("unsupported source rolled movement-use budget")
		}
		limit := option.PerTurnUses
		if limit == 0 && option.Movement.Activation == "once-per-turn" {
			limit = 1
		}
		if limit > 0 {
			if MovementUsesTaken(s, pawnID, option.AttachmentIndex, option.GrantIndex) < limit {
				return nil
			}
			return fmt.Errorf("the physical movement ability is already spent this turn")
		}
	}
	if option.PerTurnUses > 0 {
		if grantedMovementUsesRemaining(s, p, pawnID, option) > 0 {
			return nil
		}
		return fmt.Errorf("pawn %q already used movement option %q its %d per-turn uses", pawnID, option.Key, option.PerTurnUses)
	}
	if option.RolledPerTurn == "d6" {
		if grantedMovementUsesRemaining(s, p, pawnID, option) > 0 {
			return nil
		}
		return fmt.Errorf("pawn %q already used all rolled uses for movement option %q this turn", pawnID, option.Key)
	}
	switch option.Movement.Activation {
	case "none":
		return fmt.Errorf("pawn %q cannot activate movement", pawnID)
	case "card":
		return nil
	case "once-per-turn":
		if p.OncePerTurnUsed[movementUsedKey(pawnID, option.Key)] {
			return fmt.Errorf("pawn %q already used movement option %q this turn", pawnID, option.Key)
		}
		return nil
	default:
		return fmt.Errorf("pawn %q has unknown movement activation %q", pawnID, option.Movement.Activation)
	}
}

// ResolveSteps computes how many movement steps one activation of the given
// movement attribute yields. Dice types draw from the seeded RNG (deterministic
// and parity-matched). extraSteps folds in cumulative movement modifiers (from
// cards / spaces — not yet sourced automatically). For hex, a "step" is one
// block. The result is clamped at zero.
func ResolveSteps(m domain.Movement, rng *domain.RNG, extraSteps int) int {
	base := 0
	switch m.Type {
	case "steps":
		base = m.Steps
	case "d6":
		base = rng.Intn(6) + 1
	case "2d6":
		base = (rng.Intn(6) + 1) + (rng.Intn(6) + 1)
	case "hex":
		base = 1
	}
	total := base + extraSteps
	if total < 0 {
		total = 0
	}
	return total
}

// CanActivateMovement reports whether the player may activate the pawn's movement
// now. It does not consume anything; MoveHex records the once-per-turn marker.
func CanActivateMovement(p *domain.Player, pawn *domain.Pawn) error {
	return CanActivateMovementOption(nil, p, pawn.ID, MovementOption{Key: "base", Movement: pawn.Movement})
}

func grantedMovementBudgetKey(pawnID, movementKey string, slot int) string {
	return fmt.Sprintf("move-budget:%s:%s:%d", pawnID, movementKey, slot)
}

func grantedMovementUseKey(pawnID, movementKey string, slot int) string {
	return fmt.Sprintf("move-use:%s:%s:%d", pawnID, movementKey, slot)
}

func ensureGrantedMovementBudget(s *domain.GameState, p *domain.Player, pawnID string, option MovementOption) int {
	if option.PerTurnUses > 0 {
		return option.PerTurnUses
	}
	if option.RolledPerTurn != "d6" {
		return 0
	}
	count := 0
	for p.OncePerTurnUsed[grantedMovementBudgetKey(pawnID, option.Key, count)] {
		count++
	}
	if count > 0 {
		return count
	}
	if s == nil || s.RNG == nil {
		return 0
	}
	count = s.RNG.Intn(6) + 1
	for slot := 0; slot < count; slot++ {
		p.OncePerTurnUsed[grantedMovementBudgetKey(pawnID, option.Key, slot)] = true
	}
	return count
}

func grantedMovementUsesRemaining(s *domain.GameState, p *domain.Player, pawnID string, option MovementOption) int {
	budget := ensureGrantedMovementBudget(s, p, pawnID, option)
	used := 0
	for p.OncePerTurnUsed[grantedMovementUseKey(pawnID, option.Key, used)] {
		used++
	}
	return budget - used
}

func consumeGrantedMovementUse(s *domain.GameState, p *domain.Player, pawnID string, option MovementOption) error {
	if s.RulesVersion != "" {
		SpendMovementUse(s, pawnID, option.AttachmentIndex, option.GrantIndex)
		return nil
	}
	budget := ensureGrantedMovementBudget(s, p, pawnID, option)
	for slot := 0; slot < budget; slot++ {
		key := grantedMovementUseKey(pawnID, option.Key, slot)
		if !p.OncePerTurnUsed[key] {
			p.OncePerTurnUsed[key] = true
			return nil
		}
	}
	return fmt.Errorf("pawn %q already exhausted movement option %q this turn", pawnID, option.Key)
}

// SpaceCapacityAt returns the pawn capacity of a space in the Cybernet.
func SpaceCapacityAt(gd *domain.GameData, coord domain.Coord, spaceID string, cy *domain.Cybernet) (int, error) {
	pb := cy.At(coord)
	if pb == nil {
		return 0, fmt.Errorf("no block at %v", coord)
	}
	block, ok := placedBlockDef(gd, pb)
	if !ok {
		return 0, fmt.Errorf("unknown block %q", pb.BlockID)
	}
	sp := block.Space(spaceID)
	if sp == nil {
		return 0, fmt.Errorf("block %q has no space %q", pb.BlockID, spaceID)
	}
	return domain.SpaceCapacityFor(sp), nil
}

// CanEndOn reports whether movingPawnID may finish a move on the given space
// (capacity permitting; the moving pawn does not count against itself).
func CanEndOn(gd *domain.GameData, cy *domain.Cybernet, coord domain.Coord, spaceID, movingPawnID string) error {
	cap, err := SpaceCapacityAt(gd, coord, spaceID, cy)
	if err != nil {
		return err
	}
	if cap == domain.Unlimited {
		return nil
	}
	occ := 0
	for _, p := range cy.SpaceOccupants(coord, spaceID) {
		if p.PawnID != movingPawnID {
			occ++
		}
	}
	if occ >= cap {
		if gd.RegressionFixture != "provisional-v1" {
			return fmt.Errorf("space %q at (%d,%d) is full (%d/%d)", spaceID, coord.Q, coord.R, occ, cap)
		}
		return fmt.Errorf("space %q at %v is full (%d/%d)", spaceID, coord, occ, cap)
	}
	return nil
}

// firstOpenSpace returns the first space on the block at coord that movingPawnID
// could end on, or "" if none is available.
func firstOpenSpace(gd *domain.GameData, cy *domain.Cybernet, coord domain.Coord, movingPawnID string) string {
	pb := cy.At(coord)
	if pb == nil {
		return ""
	}
	block, ok := placedBlockDef(gd, pb)
	if !ok {
		return ""
	}
	for _, sp := range block.Spaces {
		if CanEndOn(gd, cy, coord, sp.ID, movingPawnID) == nil {
			return sp.ID
		}
	}
	return ""
}

// SpaceRef names a gameplay space: the block cell it sits in plus the space id.
type SpaceRef struct {
	Coord   domain.Coord `json:"coord"`
	SpaceID string       `json:"spaceId"`
}

func sliceHas(xs []string, s string) bool {
	for _, x := range xs {
		if x == s {
			return true
		}
	}
	return false
}

// StepTargets lists the spaces a pawn on (coord, spaceID) may step to in one
// step: intra-block neighbours (from space.neighbors), plus cross-edge boundary
// hops into an adjacent block when both blocks encode boundarySpaces and the edge
// is open. A space's `direction`, when set, restricts its cross-edge exit to that
// single edge (the printed direction arrow). Order is deterministic.
// MovementEntryError checks entry by movement, not occupancy or placement.
func MovementEntryError(gd *domain.GameData, cy *domain.Cybernet, pawnID string, from, to domain.Coord) error {
	if gd.RegressionFixture != "provisional-v1" {
		if def, ok := gd.PawnByID(pawnID); ok && def.Movement.Activation == "none" {
			return fmt.Errorf("pawn cannot move")
		}
		if pawn := cy.PawnByID(pawnID); pawn != nil {
			for _, att := range pawn.Attachments {
				card := attachedCard(gd, att)
				if card != nil && card.Attach != nil && containsString(card.Attach.Removes, "move") {
					return fmt.Errorf("pawn cannot move")
				}
			}
		}
	}
	if from == to {
		return nil
	}
	placed := cy.At(to)
	if placed == nil {
		return nil
	}
	block, ok := gd.BlockByID(placed.BlockID)
	if !ok || !block.IsCentralCore {
		return nil
	}
	pawn := cy.PawnByID(pawnID)
	if pawn != nil {
		for _, att := range pawn.Attachments {
			card := attachedCard(gd, att)
			if card != nil && card.Attach != nil && containsString(card.Attach.ForbiddenDestinations, "central-core") {
				return fmt.Errorf("pawn %q cannot enter Central Core", pawnID)
			}
		}
	}
	return nil
}

func StepTargets(gd *domain.GameData, cy *domain.Cybernet, coord domain.Coord, spaceID string, pawnIDs ...string) []SpaceRef {
	ignoreArrows := false
	if len(pawnIDs) > 0 {
		ignoreArrows = IgnoresDirectionArrows(gd, cy.PawnByID(pawnIDs[0]))
	}
	pb := cy.At(coord)
	if pb == nil {
		return nil
	}
	block, ok := placedBlockDef(gd, pb)
	if !ok {
		return nil
	}
	sp := block.Space(spaceID)
	if sp == nil {
		return nil
	}
	var out []SpaceRef
	for _, nb := range sp.Neighbors {
		if block.Space(nb) != nil && (gd.RegressionFixture == "provisional-v1" || ignoreArrows || arrowAllowsStep(block, spaceID, nb)) {
			out = append(out, SpaceRef{coord, nb})
		}
	}
	// Cross-edge hops. boundarySpaces and space.direction are indexed by the
	// block's LOCAL edge; a local edge e faces grid direction (e + rotation) % 6.
	if len(block.BoundarySpaces) == 6 && len(block.Edges) == 6 {
		for e := 0; e < 6; e++ {
			if !block.Edges[e] || !sliceHas(block.BoundarySpaces[e], spaceID) {
				continue
			}
			if sp.Direction != nil && *sp.Direction != e && !ignoreArrows {
				continue // the printed arrow restricts exit to this local edge only
			}
			gridDir := (e + pb.Rotation) % 6
			ncoord := coord.Neighbor(gridDir)
			npb := cy.At(ncoord)
			if npb == nil {
				continue
			}
			nblock, ok := gd.BlockByID(npb.BlockID)
			if !ok || len(nblock.BoundarySpaces) != 6 || len(nblock.Edges) != 6 {
				continue
			}
			ne := ((domain.Opposite(gridDir)-npb.Rotation)%6 + 6) % 6 // neighbour's local edge facing back
			if !nblock.Edges[ne] {
				continue
			}
			for _, nsid := range nblock.BoundarySpaces[ne] {
				out = append(out, SpaceRef{ncoord, nsid})
			}
		}
	}
	if len(pawnIDs) > 0 {
		filtered := []SpaceRef{}
		for _, target := range out {
			if MovementEntryError(gd, cy, pawnIDs[0], coord, target.Coord) == nil {
				filtered = append(filtered, target)
			}
		}
		return filtered
	}
	return out
}

// MoveStep moves a pawn one step to an adjacent space, validating that the target
// is reachable (StepTargets) and has capacity (CanEndOn). It is the primitive the
// step/d6/2d6 budget layer chains; it does no activation gating itself.
func MoveStep(s *domain.GameState, gd *domain.GameData, pawnID string, target domain.Coord, targetSpaceID string) (*domain.PawnOnBoard, error) {
	pob := s.Cybernet.PawnByID(pawnID)
	if pob == nil {
		return nil, fmt.Errorf("pawn %q is not on the board", pawnID)
	}
	reachable := false
	for _, t := range StepTargets(gd, s.Cybernet, pob.Coord, pob.SpaceID, pawnID) {
		if t.Coord == target && t.SpaceID == targetSpaceID {
			reachable = true
			break
		}
	}
	if !reachable {
		return nil, fmt.Errorf("space %q at %v is not adjacent to pawn %q's space", targetSpaceID, target, pawnID)
	}
	if err := CanEndOn(gd, s.Cybernet, target, targetSpaceID, pawnID); err != nil {
		return nil, err
	}
	pob.Coord = target
	pob.SpaceID = targetSpaceID
	return pob, nil
}

type validatedPath struct {
	pawn    *domain.PawnOnBoard
	coord   domain.Coord
	spaceID string
}

// validatePath checks a whole path without consuming RNG or changing the board.
func validatePath(s *domain.GameState, gd *domain.GameData, pawnID string, path []SpaceRef) (validatedPath, error) {
	pob := s.Cybernet.PawnByID(pawnID)
	if pob == nil {
		return validatedPath{}, fmt.Errorf("pawn %q is not on the board", pawnID)
	}
	if len(path) == 0 {
		if gd.RegressionFixture == "provisional-v1" {
			return validatedPath{}, fmt.Errorf("empty movement path")
		}
		if err := CanEndOn(gd, s.Cybernet, pob.Coord, pob.SpaceID, pawnID); err != nil {
			return validatedPath{}, err
		}
	}
	coord, spaceID := pob.Coord, pob.SpaceID
	for i, step := range path {
		reachable := false
		for _, target := range StepTargets(gd, s.Cybernet, coord, spaceID, pawnID) {
			if target.Coord == step.Coord && target.SpaceID == step.SpaceID {
				reachable = true
				break
			}
		}
		if !reachable {
			return validatedPath{}, fmt.Errorf("step %d to space %q is not adjacent", i+1, step.SpaceID)
		}
		if i == len(path)-1 {
			if err := CanEndOn(gd, s.Cybernet, step.Coord, step.SpaceID, pawnID); err != nil {
				return validatedPath{}, err
			}
		}
		coord, spaceID = step.Coord, step.SpaceID
	}
	return validatedPath{pawn: pob, coord: coord, spaceID: spaceID}, nil
}

// MovePathWithBudget moves through a declared path using an explicit, already
// authorized budget. It does not gate pawn activation or use RNG, allowing a
// movement-valued action card to consume its own action rather than the pawn's
// once-per-turn movement.
func IgnoresDirectionArrows(gd *domain.GameData, pawn *domain.PawnOnBoard) bool {
	if pawn == nil {
		return false
	}
	for _, card := range attachmentCards(gd, pawn.Attachments) {
		if card.Attach != nil && card.Attach.IgnoresDirectionArrows {
			return true
		}
	}
	return false
}

func MovementStepModifier(gd *domain.GameData, pawn *domain.PawnOnBoard, stealth ...bool) int {
	amount := 0
	for _, card := range attachmentCards(gd, pawn.Attachments) {
		if card.Attach != nil {
			amount += card.Attach.MovementModifier
			if len(stealth) > 0 && stealth[0] {
				amount += card.Attach.StealthModifier
			}
		}
	}
	return amount
}

func MovePathWithBudget(s *domain.GameState, gd *domain.GameData, pawnID string, path []SpaceRef, budget int, applyModifiers ...bool) (*domain.PawnOnBoard, error) {
	return movePath(s, gd, pawnID, path, budget, len(applyModifiers) == 0 || applyModifiers[0], false)
}

func movePath(s *domain.GameState, gd *domain.GameData, pawnID string, path []SpaceRef, budget int, applyModifiers, stealth bool) (*domain.PawnOnBoard, error) {
	pawn := s.Cybernet.PawnByID(pawnID)
	if pawn == nil {
		return nil, fmt.Errorf("pawn cannot move")
	}
	if gd.RegressionFixture != "provisional-v1" {
		if def, ok := gd.PawnByID(pawnID); ok && def.Movement.Activation == "none" {
			return nil, fmt.Errorf("pawn cannot move")
		}
	}
	for _, card := range attachmentCards(gd, pawn.Attachments) {
		if card.Attach != nil && containsString(card.Attach.Removes, "move") {
			return nil, fmt.Errorf("pawn cannot move")
		}
	}
	if applyModifiers {
		budget += MovementStepModifier(gd, pawn, stealth)
	}
	if budget < 0 {
		budget = 0
	}
	result, err := validatePath(s, gd, pawnID, path)
	if err != nil {
		return nil, err
	}
	if len(path) > budget {
		return nil, fmt.Errorf("path of %d steps exceeds the movement budget of %d", len(path), budget)
	}
	result.pawn.Coord, result.pawn.SpaceID = result.coord, result.spaceID
	return result.pawn, nil
}

// MoveSteps walks a pawn along a declared path of adjacent spaces, one space per
// step, under its resolved step budget. Per SR-MOVE-002 a pawn MAY PASS occupied
// spaces but MAY END only where capacity permits, and UNUSED STEPS ARE LOST — so
// the path may be shorter than the budget but not longer, each hop must be
// adjacent, and only the final space is capacity-checked. Gates activation and
// records the once-per-turn marker. Hex movement uses MoveHex instead.
func MoveSteps(s *domain.GameState, gd *domain.GameData, pawnID string, path []SpaceRef) (*MovementExecutionResult, error) {
	return MoveStepsWithOption(s, gd, pawnID, path, 0)
}

func MoveStepsWithOption(s *domain.GameState, gd *domain.GameData, pawnID string, path []SpaceRef, movementIndex int) (*MovementExecutionResult, error) {
	pob := s.Cybernet.PawnByID(pawnID)
	if pob == nil {
		return nil, fmt.Errorf("pawn %q is not on the board", pawnID)
	}
	pawn, ok := gd.PawnByID(pawnID)
	if !ok {
		return nil, fmt.Errorf("unknown pawn %q", pawnID)
	}
	option, err := MovementOptionAt(gd, pawn, pob.Attachments, movementIndex)
	if err != nil {
		return nil, err
	}
	if gd.RegressionFixture != "provisional-v1" && (option.Movement.Type == "d6" || option.Movement.Type == "2d6") {
		return nil, fmt.Errorf("roll movement before choosing its path")
	}
	if gd.RegressionFixture != "provisional-v1" && option.RolledPerTurn != "" {
		return nil, fmt.Errorf("unsupported source rolled movement-use budget")
	}
	if option.Movement.Type == "hex" {
		return nil, fmt.Errorf("pawn %q movement option %q is hex; use MoveHex", pawnID, option.Key)
	}
	owner := s.PlayerByID(pob.OwnerID)
	if owner == nil {
		return nil, fmt.Errorf("pawn %q has no controlling player", pawnID)
	}
	if err := CanActivateMovementOption(s, owner, pawnID, option); err != nil {
		return nil, err
	}
	// Frozen dice validate here before RNG; source dice use the committed decision API.
	if _, err := validatePath(s, gd, pawnID, path); err != nil {
		return nil, err
	}
	// Then resolve the budget (d6/2d6 draw the RNG) and apply the walk.
	result, err := MovePathWithBudget(s, gd, pawnID, path, ResolveSteps(option.Movement, s.RNG, MovementStepModifier(gd, pob, option.Stealth)), false)
	if err != nil {
		return nil, err
	}
	if option.PerTurnUses > 0 || option.RolledPerTurn == "d6" {
		if err := consumeGrantedMovementUse(s, owner, pawnID, option); err != nil {
			return nil, err
		}
	} else if option.Movement.Activation == "once-per-turn" {
		if s.RulesVersion != "" {
			SpendMovementUse(s, pawnID, option.AttachmentIndex, option.GrantIndex)
		} else {
			owner.OncePerTurnUsed[movementUsedKey(pawnID, option.Key)] = true
		}
	}
	return &MovementExecutionResult{Pawn: result, MovementIndex: movementIndex, MovementKey: option.Key, Stealth: option.Stealth}, nil
}

// MoveHex executes one block of hex movement for the pawn in grid direction dir.
// Hex movement ignores spaces and space modifiers, so it does not require a
// spaced-edge connection — only that a placed block exists in the target cell
// with room for the pawn to land. It records the once-per-turn marker when the
// pawn's movement is a once-per-turn free action.
func MoveHex(s *domain.GameState, gd *domain.GameData, pawnID string, dir int) (*MovementExecutionResult, error) {
	return MoveHexWithOption(s, gd, pawnID, dir, 0)
}

func MoveHexWithOption(s *domain.GameState, gd *domain.GameData, pawnID string, dir int, movementIndex int) (*MovementExecutionResult, error) {
	if dir < 0 || dir > 5 {
		return nil, fmt.Errorf("direction %d out of range 0..5", dir)
	}
	pob := s.Cybernet.PawnByID(pawnID)
	if pob == nil {
		return nil, fmt.Errorf("pawn %q is not on the board", pawnID)
	}
	pawn, ok := gd.PawnByID(pawnID)
	if !ok {
		return nil, fmt.Errorf("unknown pawn %q", pawnID)
	}
	option, err := MovementOptionAt(gd, pawn, pob.Attachments, movementIndex)
	if err != nil {
		return nil, err
	}
	if gd.RegressionFixture != "provisional-v1" && option.RolledPerTurn != "" {
		return nil, fmt.Errorf("unsupported source rolled movement-use budget")
	}
	if option.Movement.Type != "hex" {
		return nil, fmt.Errorf("pawn %q movement option %q is not hex", pawnID, option.Key)
	}

	owner := s.PlayerByID(pob.OwnerID)
	if owner == nil {
		return nil, fmt.Errorf("pawn %q has no controlling player", pawnID)
	}
	if err := CanActivateMovementOption(s, owner, pawnID, option); err != nil {
		return nil, err
	}

	target := pob.Coord.Neighbor(dir)
	if s.Cybernet.At(target) == nil {
		return nil, fmt.Errorf("no block at %v to move onto", target)
	}
	if err := MovementEntryError(gd, s.Cybernet, pawnID, pob.Coord, target); err != nil {
		return nil, err
	}
	landing := firstOpenSpace(gd, s.Cybernet, target, pawnID)
	if landing == "" {
		return nil, fmt.Errorf("no open space to land on at %v", target)
	}

	pob.Coord = target
	pob.SpaceID = landing
	if option.PerTurnUses > 0 || option.RolledPerTurn == "d6" {
		if err := consumeGrantedMovementUse(s, owner, pawnID, option); err != nil {
			return nil, err
		}
	} else if option.Movement.Activation == "once-per-turn" {
		if s.RulesVersion != "" {
			SpendMovementUse(s, pawnID, option.AttachmentIndex, option.GrantIndex)
		} else {
			owner.OncePerTurnUsed[movementUsedKey(pawnID, option.Key)] = true
		}
	}
	return &MovementExecutionResult{Pawn: pob, MovementIndex: movementIndex, MovementKey: option.Key, Stealth: option.Stealth}, nil
}
