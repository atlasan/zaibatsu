// Package engine is the Zaibatsu rules engine: setup and the turn-phase state
// machine. It is a pure reducer (state Ã— action â†’ state) with no I/O. It mirrors
// impl/ts/src/engine. See DOCS/turn-flow.md and DOCS/parity.md.
package engine

import (
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"strings"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Config describes a new game to set up.
type Config struct {
	Data             *domain.GameData
	PlayerNames      []string
	Seed             uint64
	AllowProvisional bool
	// RollStartingPlayer runs the printed starting-player roll (SR-SETUP-005) with the game RNG before any other
	// setup draw. PlayerNames are then the table seats in left-passing order, and the winner becomes p1.
	RollStartingPlayer bool
}

// ActionType enumerates the player actions the engine understands. Each maps to
// a resolver; Apply dispatches on it. See DOCS/architecture.md ("State & actions").
type ActionType string

const (
	ActRollMovement       ActionType = "roll-movement"
	ActRollDelete         ActionType = "roll-delete"
	ActResolveChoice      ActionType = "resolve-choice"
	ActAssignDelete       ActionType = "assign-delete"
	ActAssignThreatAttack ActionType = "assign-threat-attack"
	ActCollectThreat      ActionType = "collect-threat"
	ActRecycle            ActionType = "recycle"
	ActPass               ActionType = "pass"
	ActPlaceMarker        ActionType = "place-marker" // direct marker placement (utility)
	ActMoveHex            ActionType = "move-hex"
	ActMoveSteps          ActionType = "move-steps"
	ActDelete             ActionType = "delete"
	ActDeleteArea         ActionType = "delete-area"
	ActDeleteMulti        ActionType = "delete-multi"
	ActIcebreakBlk        ActionType = "icebreak-block"
	ActIcebreakPawn       ActionType = "icebreak-pawn"
	ActSearch             ActionType = "search"
	ActReboot             ActionType = "reboot"
	// Card-driven variants (consume cards from hand).
	ActPlayDelete       ActionType = "play-delete"
	ActPlayDeleteMulti  ActionType = "play-delete-multi"
	ActPlayDeleteArea   ActionType = "play-delete-area"
	ActPlayMove         ActionType = "play-move"
	ActPlayIcebreakBlk  ActionType = "play-icebreak-block"
	ActPlayIcebreakPawn ActionType = "play-icebreak-pawn"
	ActPlaySearch       ActionType = "play-search"
	ActPlayRebootCard   ActionType = "play-reboot-card"
	ActPlayReboot       ActionType = "play-reboot"
	ActAttachPawn       ActionType = "attach-pawn"
	ActAttachEnemy      ActionType = "attach-enemy"
	ActAttachBlock      ActionType = "attach-block"
	// ActActivateAttachment activates an attached card's printed text (Kamikaze, SR-CARD-030).
	ActActivateAttachment ActionType = "activate-attachment"
	// ActDiscardAttachment discards an attached card whose text allows it at any time (Runner A, C, D).
	ActDiscardAttachment ActionType = "discard-attachment"
	// ActCompleteMission takes the reward of a mission the player may complete by choice (SH-MISSION-004).
	ActCompleteMission ActionType = "complete-mission"
	// ActHirePawn pays for a mercenary in the acting pawn's block (Shadowraiders p.11).
	ActHirePawn ActionType = "hire-pawn"
	// ActReroll repeats the attack roll waiting for assignment (Arkadia).
	ActReroll ActionType = "reroll"
)

// Action is a single player intent â€” a tagged union whose Type selects which
// fields are read. PlayerID defaults to the current player when empty. It mirrors
// impl/ts Action. Not every field applies to every Type.
type Action struct {
	AttachmentID  string        `json:"attachmentId,omitempty"`
	SlotRef       string        `json:"slotRef,omitempty"`
	SpaceID       string        `json:"spaceId,omitempty"`
	ChoiceID      string        `json:"choiceId,omitempty"`
	OptionID      string        `json:"optionId,omitempty"`
	Type          ActionType    `json:"type"`
	Joint         bool          `json:"joint,omitempty"`
	PlayerID      string        `json:"playerId,omitempty"`
	CardID        string        `json:"cardId,omitempty"`
	CardIDs       []string      `json:"cardIds,omitempty"`
	PawnID        string        `json:"pawnId,omitempty"`        // acting pawn (attacker/actor/searcher/rebooted)
	Path          []SpaceRef    `json:"path,omitempty"`          // declared space-to-space movement path
	MovementIndex int           `json:"movementIndex,omitempty"` // explicit movement option index: base=0, granted options follow attachment order
	TargetID      string        `json:"targetId,omitempty"`
	TargetIDs     []string      `json:"targetIds,omitempty"` // ordered die assignments for delete-multi; duplicates concentrate dice
	Coord         *domain.Coord `json:"coord,omitempty"`
	Dir           int           `json:"dir,omitempty"`
	Rotation      int           `json:"rotation,omitempty"`
	ExtraSkulls   int           `json:"extraSkulls,omitempty"`
	ExtraRollDice int           `json:"extraRollDice,omitempty"`
}

// EventType identifies a presentation-free engine event for local clients.
// It mirrors impl/ts/src/engine/index.ts.
type EventType string

const (
	EventBonusAwarded            EventType = "bonus-awarded"
	EventBonusWithdrawn          EventType = "bonus-withdrawn"
	EventBonusCounterPlaced      EventType = "bonus-counter-placed"
	EventPawnSacrificeSelected   EventType = "pawn-sacrifice-selected"
	EventMarkerSacrificeSelected EventType = "marker-sacrifice-selected"
	EventBlockDrawn              EventType = "block-drawn"
	EventBlockPlaced             EventType = "block-placed"
	EventChoiceRequired          EventType = "choice-required"
	EventChoiceResolved          EventType = "choice-resolved"
	EventPhaseAdvanced           EventType = "phase-advanced"
	EventActionAccepted          EventType = "action-accepted"
	EventRoll                    EventType = "roll"
	EventDraw                    EventType = "draw"
	EventBonusIconCreated        EventType = "bonus-icon-created"
	EventBonusCollected          EventType = "bonus-collected"
	EventPawnPlaced              EventType = "pawn-placed"
	EventElimination             EventType = "elimination"
	EventControlChanged          EventType = "control-changed"
	EventValidationFail          EventType = "validation-failed"
	EventWinnerDeclared          EventType = "winner-declared"
)

// EngineEvent is structured output from phase transitions and accepted actions.
// Trusted journal: use EventsForPlayer before exposing history to a player.
type EngineEvent struct {
	CardRevealed bool          `json:"cardRevealed,omitempty"`
	Amount       int           `json:"amount,omitempty"`
	Coord        *domain.Coord `json:"coord,omitempty"`
	SpaceID      string        `json:"spaceId,omitempty"`
	Type         EventType     `json:"type"`
	PlayerID     string        `json:"playerId,omitempty"`
	ActionType   ActionType    `json:"actionType,omitempty"`
	FromPhase    domain.Phase  `json:"fromPhase,omitempty"`
	ToPhase      domain.Phase  `json:"toPhase,omitempty"`
	Roll         []int         `json:"roll,omitempty"`
	PawnID       string        `json:"pawnId,omitempty"`
	Element      string        `json:"element,omitempty"`
	ElementID    string        `json:"elementId,omitempty"`
	FromOwnerID  string        `json:"fromOwnerId,omitempty"`
	ToOwnerID    string        `json:"toOwnerId,omitempty"`
	CardID       string        `json:"cardId,omitempty"`
	Message      string        `json:"message,omitempty"`
}

// TransitionResult reports whether a phase advance or action was accepted.
type TransitionResult struct {
	Accepted bool          `json:"accepted"`
	Phase    domain.Phase  `json:"phase"`
	Events   []EngineEvent `json:"events"`
	Error    string        `json:"error,omitempty"`
}

var colors = []string{"red", "blue", "green", "yellow", "cyan", "magenta", "orange", "white"}

// ControlMarkersFor returns the control-marker allotment for a player count under
// the given mode, honoring the mode's per-count table and its "default".
func ControlMarkersFor(mode domain.Mode, n int) int {
	key := fmt.Sprintf("%d", n)
	if v, ok := mode.ControlMarkers[key]; ok {
		return v
	}
	if v, ok := mode.ControlMarkers["default"]; ok {
		return v
	}
	return 8
}

// starterPawnIDs returns the ids of the drawable starter pawns, in data order.
func starterPawnIDs(gd *domain.GameData) []string {
	var ids []string
	for _, p := range gd.Pawns {
		if p.IsStarter {
			ids = append(ids, p.ID)
		}
	}
	return ids
}

// buildDeck expands each action card by its copy count into a flat list of ids.
func buildDeck(gd *domain.GameData) []string {
	var deck []string
	for _, c := range gd.Cards {
		copies := c.Copies
		if copies < 1 {
			copies = 1
		}
		for i := 0; i < copies; i++ {
			deck = append(deck, c.ID)
		}
	}
	return deck
}

// buildBlockPile returns the non-core block ids.
func buildBlockPile(gd *domain.GameData) []string {
	var pile []string
	for _, b := range gd.Blocks {
		if !b.IsCentralCore {
			pile = append(pile, b.ID)
		}
	}
	return pile
}

// NewGame sets up a fresh game per the config and the mode rules.
func NewGame(cfg Config) (*domain.GameState, error) {
	if cfg.Data == nil {
		return nil, fmt.Errorf("NewGame: nil data")
	}
	n := len(cfg.PlayerNames)
	mode := cfg.Data.Mode
	if mode.BonusCounterSupply != nil && *mode.BonusCounterSupply < 0 {
		return nil, fmt.Errorf("invalid configured bonus-counter supply")
	}
	if cfg.Data.RegressionFixture != "" && cfg.Data.RegressionFixture != "provisional-v1" {
		return nil, fmt.Errorf("unsupported regression fixture")
	}
	for _, card := range cfg.Data.Cards {
		if cfg.Data.RegressionFixture != "provisional-v1" {
			if err := ValidateDeleteAttachment(card.Attach); err != nil {
				return nil, err
			}
			if err := ValidateAttachmentRules(&card); err != nil {
				return nil, err
			}
			if err := ValidateIcebreakerAttachment(card.Attach); err != nil {
				return nil, err
			}
		}
		if card.Attach != nil {
			if cfg.Data.RegressionFixture != "provisional-v1" && (len(card.Attach.Class) > 0 || len(card.Attach.ForbiddenClasses) > 0) && card.Attach.As != "pawn" && card.Attach.As != "enemy" {
				return nil, fmt.Errorf("target-class restrictions require a pawn or enemy attachment")
			}
			// Elimination prevention is checked before phase effects in both mirrors (T-DATA-008).
			// The kind must have an op bound on the elimination-prevention surface (T-DATA-021).
			if card.Attach.EliminationPrevention != nil && boundOp(OpSurfaceEliminationPrevention, card.Attach.EliminationPrevention.Kind) == nil {
				return nil, fmt.Errorf("unsupported elimination prevention handler")
			}
			for _, effect := range card.Attach.PhaseEffects {
				if err := ValidatePhaseEffect(effect); err != nil {
					return nil, err
				}
			}
		}
	}
	if !cfg.AllowProvisional && cfg.Data.RegressionFixture != "provisional-v1" {
		for i := range cfg.Data.Blocks {
			if !SupportsSearchBlockEffect(&cfg.Data.Blocks[i]) {
				return nil, fmt.Errorf("unsupported block placement effects in official content")
			}
		}
	}
	if err := validateModeRecipe(mode); err != nil {
		return nil, err
	}
	for _, step := range mode.Setup {
		if !setupSteps[step] {
			return nil, fmt.Errorf("unsupported mode setup step %q", step)
		}
	}
	for _, condition := range mode.Win {
		if !winConditions[condition] || condition == "team-all-control-markers-assigned" && !mode.Teams {
			return nil, fmt.Errorf("unsupported win condition %q", condition)
		}
	}
	if n < mode.Players.Min || n > mode.Players.Max {
		return nil, fmt.Errorf("mode %q supports %d-%d players, got %d", mode.ID, mode.Players.Min, mode.Players.Max, n)
	}

	if len(mode.AllowedPlayerCounts) > 0 {
		allowed := false
		for _, count := range mode.AllowedPlayerCounts {
			if n == count {
				allowed = true
			}
		}
		if !allowed {
			counts := make([]string, len(mode.AllowedPlayerCounts))
			for i, count := range mode.AllowedPlayerCounts {
				counts[i] = strconv.Itoa(count)
			}
			return nil, fmt.Errorf("mode %q supports player counts %s, got %d", mode.ID, strings.Join(counts, ", "), n)
		}
	}
	// Provisional content is checked after the player count in both mirrors (T-DATA-008). An official match
	// composes its bundle from accepted records and leaves unsourced pilot records out (ADR-0044).
	if !mode.Provisional && !cfg.AllowProvisional {
		bundle, err := OfficialBundle(cfg.Data)
		if err != nil {
			return nil, err
		}
		cfg.Data = bundle
	}
	rng := domain.NewRNG(cfg.Seed)

	// Assign starter pawns at random.
	if !cfg.AllowProvisional && !mode.Provisional {
		for _, card := range cfg.Data.Cards {
			if !SupportsAttachmentTiming(&card) {
				return nil, fmt.Errorf("unsupported attachment-time effects in official content")
			}
		}
	}
	if cfg.Data.RegressionFixture == "" {
		strict := !cfg.AllowProvisional && !mode.Provisional
		for i := range cfg.Data.Blocks {
			if err := validateBlockContent(&cfg.Data.Blocks[i], cfg.Data, strict); err != nil {
				return nil, err
			}
		}
	}
	if cfg.Data.RegressionFixture == "" {
		for _, pawn := range cfg.Data.Pawns {
			// The kind must have an op bound on the control-marker surface (T-DATA-022).
			if e := pawn.ControlMarkerEffect; e != nil && (boundOp(OpSurfaceControlMarker, e.Kind) == nil || e.Amount != 1 && e.Amount != 2) {
				return nil, fmt.Errorf("unsupported control-marker effect")
			}
		}
	}
	if cfg.Data.RegressionFixture == "" && !cfg.AllowProvisional && !mode.Provisional && mode.BonusCounterSupply == nil {
		return nil, fmt.Errorf("official mode requires a configured physical bonus-counter supply")
	}
	if cfg.Data.RegressionFixture == "" {
		for i := range cfg.Data.Pawns {
			if err := ValidateAbilityTurn(&cfg.Data.Pawns[i]); err != nil {
				return nil, err
			}
			if err := ValidatePawnPhaseEffects(&cfg.Data.Pawns[i], cfg.Data, !cfg.AllowProvisional && !mode.Provisional); err != nil {
				return nil, err
			}
		}
		for i := range cfg.Data.ControlCards {
			if err := ValidateControlCardPhaseEffects(&cfg.Data.ControlCards[i]); err != nil {
				return nil, err
			}
		}
	}
	// Fail closed on reserved, unbound and string-form effect kinds in every mode (T-DATA-009).
	if cfg.Data.RegressionFixture == "" {
		if err := validateDeclaredOps(cfg.Data); err != nil {
			return nil, err
		}
	}
	names := cfg.PlayerNames
	var startingRoll *domain.StartingRoll
	if cfg.RollStartingPlayer {
		roll := RollStartingPlayer(rng, n)
		startingRoll = &roll
		names = StartingSeatOrder(cfg.PlayerNames, roll.Start)
	}
	starters := starterPawnIDs(cfg.Data)
	if len(starters) < n {
		return nil, fmt.Errorf("not enough starter pawns (%d) for %d players", len(starters), n)
	}
	rng.Shuffle(starters)
	seats, err := startingPawns(cfg.Data, starters, n)
	if err != nil {
		return nil, err
	}

	markers := ControlMarkersFor(mode, n)
	maxHand := mode.MaxHandSize
	if maxHand < 1 {
		maxHand = 5
	}

	players := make([]*domain.Player, n)
	for i, name := range names {
		color := colors[i%len(colors)]
		team := ""
		if pawn, ok := cfg.Data.PawnByID(seats[i][0]); ok {
			if pawn.Color != "" {
				color = pawn.Color
			}
			if mode.Teams {
				team = string(pawn.Expansion)
			}
		}
		players[i] = &domain.Player{
			ID:                  fmt.Sprintf("p%d", i+1),
			Name:                name,
			Color:               color,
			PawnID:              seats[i][0],
			Team:                team,
			ControlMarkersTotal: markers,
			MaxHandSize:         maxHand,
			Hand:                []string{},
			OncePerTurnUsed:     map[string]bool{},
		}
	}

	deck := buildDeck(cfg.Data)
	rng.Shuffle(deck)
	blockPile := buildBlockPile(cfg.Data)
	rng.Shuffle(blockPile)

	// Seed the Cybernet with the Central Core at the origin; of two Cores, the one with direction dice (SH-MODE-004).
	core, ok := cfg.Data.CentralCore()
	var far *domain.Block
	for i := range cfg.Data.Blocks {
		if block := &cfg.Data.Blocks[i]; block.IsCentralCore && len(block.DirectionDice) > 0 {
			core = block
			break
		}
	}
	for i := range cfg.Data.Blocks {
		if block := &cfg.Data.Blocks[i]; block.IsCentralCore && block != core {
			far = block
			break
		}
	}
	if !ok {
		return nil, fmt.Errorf("no Central Core block in data")
	}
	cybernet := domain.NewCybernet()
	origin := domain.Coord{Q: 0, R: 0}
	cybernet.Blocks = append(cybernet.Blocks, &domain.PlacedBlock{
		BlockID:  core.ID,
		Rotation: 0,
		Coord:    origin,
	})
	row, farCoord := containsString(mode.Setup, "central-core-row"), domain.Coord{Q: coreRow + 1}
	if row && far == nil {
		return nil, fmt.Errorf("the Core row needs two Central Cores")
	}
	if (mode.Rival != nil || len(mode.Setup) > 0) && len(core.DirectionDice) != 6 {
		return nil, fmt.Errorf("the starting layout needs a Core with direction dice")
	}
	if row {
		cybernet.Blocks = append(cybernet.Blocks, &domain.PlacedBlock{BlockID: far.ID, Coord: farCoord})
	}
	// Starting pawns begin on the Central Core, or with two Cores on the one of their own pack (p.41). Its (special)
	// space has unlimited capacity, so all of them share it.
	for i, p := range players {
		for _, pawnID := range seats[i] {
			home, coord, space := core, origin, ""
			if pawn, ok := cfg.Data.PawnByID(pawnID); ok && row && pawn.Expansion == far.Expansion {
				home, coord = far, farCoord
			}
			if len(home.Spaces) > 0 {
				space = home.Spaces[0].ID
			}
			cybernet.PlacePawn(&domain.PawnOnBoard{PawnID: pawnID, OwnerID: p.ID, Coord: coord, SpaceID: space})
		}
	}

	state := &domain.GameState{
		Players:       players,
		CurrentPlayer: 0,
		Turn:          1,
		Phase:         domain.PhaseBeginning,
		Deck:          deck,
		Discard:       []string{},
		PlayedCards:   []string{},
		BlockPile:     blockPile,
		Cybernet:      cybernet,
		Eliminated:    []string{},
		RNG:           rng,
		StartingRoll:  startingRoll,
	}

	if cfg.Data.RegressionFixture == "" {
		state.RulesVersion = "source-v25"
		if mode.BonusCounterSupply != nil {
			n := *mode.BonusCounterSupply
			state.BonusCounterSupply = &n
		}
		state.NativeUseMarkers = []domain.NativeUseMarker{}
		state.UnresolvedUseCards = []domain.Attachment{}
		state.Reserve = []string{}
		state.OutOfGame = []string{}
		for _, pawn := range cfg.Data.Pawns {
			if cybernet.PawnByID(pawn.ID) == nil {
				if pawn.IsStarter {
					state.OutOfGame = append(state.OutOfGame, pawn.ID)
				} else {
					state.Reserve = append(state.Reserve, pawn.ID)
				}
			}
		}
	}
	if len(cfg.Data.Threats) > 0 {
		state.Threats = []domain.ThreatOnBoard{}
		state.ThreatPile = []string{}
		for _, t := range cfg.Data.Threats {
			if t.Type == "token" {
				n := t.Copies
				if n < 1 {
					n = 1
				}
				for i := 0; i < n; i++ {
					state.ThreatPile = append(state.ThreatPile, t.ID)
				}
			}
		}
		rng.Shuffle(state.ThreatPile)
		for _, placed := range cybernet.Blocks {
			if err := DeployThreats(state, cfg.Data, placed.Coord); err != nil {
				return nil, err
			}
		}
	}
	for _, card := range cfg.Data.ControlCards {
		ownerID := ""
		if card.Subject.Kind == "pawn" {
			if pawn := cybernet.PawnByID(card.Subject.ID); pawn != nil {
				ownerID = pawn.OwnerID
			}
		}
		zone := ""
		if state.RulesVersion != "" {
			zone = "common"
			if ownerID != "" {
				zone = "control"
			} else if card.Subject.Kind == "pawn" && containsString(state.OutOfGame, card.Subject.ID) {
				zone = "out-of-game"
			}
		}
		state.ControlCards = append(state.ControlCards, domain.ControlCardState{CardID: card.ID, Subject: card.Subject, OwnerID: ownerID, Zone: zone})
	}
	state.MixedCounters = mode.MixedCounters
	dealOpeningHands(state, mode)
	if row {
		for q := 1; q <= coreRow; q++ {
			if err := layFaceDown(state, domain.Coord{Q: q}); err != nil {
				return nil, err
			}
		}
	}
	if containsString(mode.Setup, "face-down-arms") {
		if err := layArms(state, mode.Rival.Arm); err != nil {
			return nil, err
		}
	}
	if mode.Rival != nil {
		setupRival(state, cfg.Data, mode.Rival)
	}
	if containsString(mode.Setup, "opening-blocks") {
		state.PendingSetup = &domain.PendingSetup{BlocksLeft: 4}
		if err := continueOpening(state, cfg.Data); err != nil {
			return nil, err
		}
	}
	return state, nil
}

// setupSteps are the setup steps with engine support (T-PLAY-004); NewGame refuses any other.
var setupSteps = map[string]bool{"opening-blocks": true, "central-core-row": true, "face-down-arms": true, "face-down-ring": true}

var winConditions = map[string]bool{"all-control-markers-placed": true, "all-control-markers-assigned": true, "team-all-control-markers-assigned": true}

// loseConditions is the loss each automated rival brings.
var loseConditions = map[string]string{chaosID: "chaos-wins", outbreakID: "outbreak-reaches-core"}

// validateModeRecipe checks the parts of a mode recipe that need each other; anything else fails before play.
func validateModeRecipe(mode domain.Mode) error {
	for _, condition := range mode.Lose {
		if mode.Rival == nil || loseConditions[mode.Rival.Kind] != condition {
			return fmt.Errorf("unsupported lose condition %q", condition)
		}
	}
	if containsString(mode.Setup, "face-down-arms") && (mode.Rival == nil || mode.Rival.Kind != outbreakID) {
		return fmt.Errorf("the Cybernet arms need the Outbreak rival")
	}
	if containsString(mode.Setup, "face-down-ring") && !containsString(mode.Setup, "opening-blocks") {
		return fmt.Errorf("the face-down ring follows the opening blocks")
	}
	return nil
}

// startingPawns gives each seat its starting pawns from the shuffled starters: one, one of each pack, or one of the
// seat's team pack.
func startingPawns(gd *domain.GameData, starters []string, n int) ([][]string, error) {
	packs, own := []domain.Expansion{}, map[domain.Expansion][]string{}
	for _, pawn := range gd.Pawns {
		if pawn.IsStarter && !slices.Contains(packs, pawn.Expansion) {
			packs = append(packs, pawn.Expansion)
		}
	}
	for _, id := range starters {
		pawn, _ := gd.PawnByID(id)
		own[pawn.Expansion] = append(own[pawn.Expansion], id)
	}
	seats := make([][]string, n)
	for i := range seats {
		from, at := packs, i
		switch {
		case gd.Mode.Teams:
			from, at = packs[i%len(packs):i%len(packs)+1], i/len(packs)
		case gd.Mode.Starters == "":
			seats[i] = []string{starters[i]}
			continue
		}
		for _, pack := range from {
			if at >= len(own[pack]) {
				return nil, fmt.Errorf("not enough starter pawns for %d players", n)
			}
			seats[i] = append(seats[i], own[pack][at])
		}
	}
	return seats, nil
}

// dealOpeningHands applies the (asymmetric) opening deal by seat order.
func dealOpeningHands(s *domain.GameState, mode domain.Mode) {
	for i, p := range s.Players {
		count := mode.MaxHandSize
		if i < len(mode.StartingHand) {
			count = mode.StartingHand[i]
		}
		for j := 0; j < count; j++ {
			if card, ok := draw(s); ok {
				p.Hand = append(p.Hand, card)
			}
		}
	}
}

// draw pops one card from the deck, reshuffling the discard pile if the deck is
// empty. Returns false only if no cards exist anywhere.
func draw(s *domain.GameState) (string, bool) {
	if len(s.Deck) == 0 {
		if len(s.Discard) == 0 {
			return "", false
		}
		s.Deck = s.Discard
		s.Discard = []string{}
		s.RNG.Shuffle(s.Deck)
	}
	last := len(s.Deck) - 1
	card := s.Deck[last]
	s.Deck = s.Deck[:last]
	return card, true
}

// Apply validates and applies a single action, dispatching on its Type to the
// matching resolver. PlayerID defaults to the current player when empty. This is
// the engine's single reducer entry point (state Ã— action â†’ state).
func applyResult(s *domain.GameState, gd *domain.GameData, a Action, eventSinks ...*[]EngineEvent) (any, error) {
	effects := phaseEventSink(eventSinks)
	pid := a.PlayerID
	if pid == "" {
		pid = s.CurrentPlayerPtr().ID
	}
	coord := func() (domain.Coord, error) {
		if a.Coord == nil {
			return domain.Coord{}, fmt.Errorf("action %q requires a coord", a.Type)
		}
		return *a.Coord, nil
	}

	switch a.Type {
	case ActRollMovement:
		return BeginRolledMovement(s, gd, a)
	case ActRollDelete:
		extra, err := discardForSkulls(s, gd, a, pid)
		if err != nil {
			return nil, err
		}
		return rollDelete(s, gd, a.PawnID, a.CardID, a.Joint, pid, extra)
	case ActAssignDelete:
		return nil, AssignDelete(s, gd, a.TargetIDs, effects)
	case ActAssignThreatAttack:
		return AssignThreatAttack(s, gd, a.TargetIDs)
	case ActCollectThreat:
		return nil, CollectThreat(s, gd, a.PawnID, a.TargetID)
	case ActRecycle:
		p := s.CurrentPlayerPtr()
		if !handContainsAll(p, a.CardIDs) {
			return nil, fmt.Errorf("cards are not available to recycle")
		}
		for _, id := range a.CardIDs {
			_ = consumeCard(s, p, id, true)
		}
		if err := recycle(s, gd, p); err != nil {
			return nil, err
		}
		s.Phase = domain.PhaseEnd
		checkWin(s)
		return nil, nil
	case ActPass:
		return nil, nil
	case ActPlaceMarker:
		p := s.PlayerByID(pid)
		if p == nil {
			return nil, fmt.Errorf("unknown player %q", pid)
		}
		if p.MarkersRemaining() <= 0 {
			return nil, fmt.Errorf("player %s has no control markers left", p.ID)
		}
		p.ControlMarkersPlaced++
		checkWin(s)
		return nil, nil
	case ActMoveHex:
		result, err := MoveHexWithOption(s, gd, a.PawnID, a.Dir, a.MovementIndex)
		return result, err
	case ActMoveSteps:
		result, err := MoveStepsWithOption(s, gd, a.PawnID, a.Path, a.MovementIndex)
		return result, err
	case ActDelete:
		extra, err := discardForSkulls(s, gd, a, pid)
		if err != nil {
			return nil, err
		}
		result, err := deleteWithEvents(s, gd, a.PawnID, a.TargetID, a.ExtraSkulls+extra, effects)
		return result, err
	case ActDeleteArea:
		result, err := deleteAreaWithEvents(s, gd, a.PawnID, a.ExtraSkulls, effects)
		return result, err
	case ActDeleteMulti:
		extra, err := discardForSkulls(s, gd, a, pid)
		if err != nil {
			return nil, err
		}
		result, err := deleteMultiWithEvents(s, gd, a.PawnID, a.TargetIDs, a.ExtraSkulls+extra, effects)
		return result, err
	case ActIcebreakBlk:
		c, err := coord()
		if err != nil {
			return nil, err
		}
		result, err := IcebreakBlock(s, gd, a.PawnID, c, a.ExtraRollDice, effects)
		return result, err
	case ActIcebreakPawn:
		result, err := icebreakPawn(s, gd, a.PawnID, a.TargetID, a.ExtraRollDice, true, effects)
		return result, err
	case ActSearch:
		if gd.RegressionFixture != "provisional-v1" {
			if a.CardID != "" {
				return nil, fmt.Errorf("free Search cannot use a hand card")
			}
			return nil, beginSearch(s, gd, pid, a.PawnID, "", a.Coord, effects)
		}
		result, err := Search(s, gd, a.PawnID, a.Dir, a.Rotation)
		return result, err
	case ActReboot:
		result, err := rebootAction(s, gd, a, pid)
		return result, err
	case ActPlayDelete:
		extra, err := discardForSkulls(s, gd, a, pid)
		if err != nil {
			return nil, err
		}
		result, err := PlayDelete(s, gd, pid, a.CardID, a.PawnID, a.TargetID, a.ExtraSkulls+extra, effects)
		return result, err
	case ActPlayDeleteMulti:
		extra, err := discardForSkulls(s, gd, a, pid)
		if err != nil {
			return nil, err
		}
		return PlayDeleteMulti(s, gd, pid, a.CardID, a.PawnID, a.TargetIDs, a.ExtraSkulls+extra, effects)
	case ActPlayDeleteArea:
		result, err := PlayDeleteArea(s, gd, pid, a.CardID, a.PawnID, a.ExtraSkulls, effects)
		return result, err
	case ActPlayMove:
		result, err := PlayMove(s, gd, pid, a.CardID, a.PawnID, a.Path)
		return result, err
	case ActPlayIcebreakBlk:
		c, err := coord()
		if err != nil {
			return nil, err
		}
		result, err := PlayIcebreakBlock(s, gd, pid, a.CardID, a.PawnID, c, a.ExtraRollDice, effects)
		return result, err
	case ActPlayIcebreakPawn:
		result, err := PlayIcebreakPawn(s, gd, pid, a.CardID, a.PawnID, a.TargetID, a.ExtraRollDice, effects)
		return result, err
	case ActPlaySearch:
		if gd.RegressionFixture != "provisional-v1" {
			if a.CardID == "" {
				return nil, fmt.Errorf("Search requires one action card from the controller's hand")
			}
			return nil, beginSearch(s, gd, pid, a.PawnID, a.CardID, a.Coord, effects)
		}
		result, err := PlaySearch(s, gd, pid, a.CardID, a.PawnID, a.Dir, a.Rotation)
		return result, err
	case ActPlayRebootCard:
		return playRebootCardAction(s, gd, a, pid)
	case ActPlayReboot:
		result, err := playRebootAction(s, gd, a, pid)
		return result, err
	case ActAttachPawn:
		return nil, AttachToPawn(s, gd, pid, a.CardID, a.TargetID, a.SlotRef)
	case ActAttachEnemy:
		return nil, attachToEnemyWithEvents(s, gd, pid, a.CardID, a.PawnID, a.TargetID, a.SlotRef, effects)
	case ActAttachBlock:
		c, err := coord()
		if err != nil {
			return nil, err
		}
		return nil, AttachToBlock(s, gd, pid, a.CardID, a.PawnID, c, a.Dir, effects)
	case ActDiscardAttachment:
		pawn := s.Cybernet.PawnByID(a.PawnID)
		if pawn != nil {
			for i, att := range pawn.Attachments {
				if att.CardID != a.CardID {
					continue
				}
				if rules := attachRules(gd, []domain.Attachment{att}); len(rules) > 0 && rules[0].Discardable {
					DiscardPawnAttachment(s, gd, pawn, i, effects)
					return nil, nil
				}
				break
			}
		}
		return nil, fmt.Errorf("this attached card cannot be discarded by choice")
	case ActCompleteMission:
		return nil, completeByChoice(s, gd, a, effects)
	case ActHirePawn:
		return nil, hirePawn(s, gd, pid, a.PawnID, a.TargetID, effects)
	case ActReroll:
		return rerollAttack(s, gd, pid)
	case ActActivateAttachment:
		if pawn := s.Cybernet.PawnByID(a.PawnID); pawn != nil {
			if a.CardID == "" {
				return nil, sacrificePawnAttack(s, gd, pawn, pid, effects)
			}
			if activatedMissionCard(gd, pawn, a.CardID) {
				return nil, sacrificeCargo(s, gd, pawn, a.CardID, effects)
			}
		}
		return nil, ActivateSacrificeAttack(s, gd, pid, a.PawnID, a.CardID, effects)
	default:
		return nil, fmt.Errorf("unknown action %q", a.Type)
	}
}

// discardForSkulls discards the declared hand cards for extra skulls on this Delete (Sara Jane) and returns the skulls.
func discardForSkulls(s *domain.GameState, gd *domain.GameData, a Action, playerID string) (int, error) {
	if len(a.CardIDs) == 0 {
		return 0, nil
	}
	each := 0
	if pawn := s.Cybernet.PawnByID(a.PawnID); pawn != nil {
		for _, rule := range attachRules(gd, pawn.Attachments) {
			each += rule.SkullsPerDiscard
		}
	}
	if each == 0 {
		return 0, fmt.Errorf("this pawn gains no skulls from discarded cards")
	}
	for _, id := range a.CardIDs {
		if err := consumeCard(s, s.PlayerByID(playerID), id, true); err != nil {
			return 0, err
		}
	}
	return each * len(a.CardIDs), nil
}

// Apply is the compatibility reducer entry point. It deliberately does not
// preserve phase-free dispatch only for explicit historical fixtures. Source
// states delegate to ApplyWithEvents for phase and active-player authority.
func Apply(s *domain.GameState, gd *domain.GameData, a Action) error {
	if s.RulesVersion != "" || s.PendingChoice != nil || s.PendingPhase != "" || a.Type == ActResolveChoice {
		result := ApplyWithEvents(s, gd, a)
		if !result.Accepted {
			return fmt.Errorf("%s", result.Error)
		}
		return nil
	}
	backup := CloneState(s)
	_, err := applyResult(s, gd, a)
	if err != nil {
		*s = *backup
	}
	return err
}

type stateWatch struct {
	controlCardMarkers []domain.ControlCardMarker
	useMarkers         []UseMarkerAllocation
	reserve            []string
	controlCardOwners  map[string]string
	discard            []string
	hands              map[string][]string
	markers            map[string]int
	pawnOwners         map[string]string
	blockOwners        map[string]string
	bonusIcons         map[string]string
	eliminated         map[string]bool
	winnerID           string
}

func watchState(s *domain.GameState) stateWatch {
	w := stateWatch{controlCardMarkers: append([]domain.ControlCardMarker{}, s.ControlCardMarkers...), useMarkers: UseMarkerAllocations(s), reserve: append([]string{}, s.Reserve...), controlCardOwners: map[string]string{}, discard: append([]string{}, s.Discard...), hands: map[string][]string{}, markers: map[string]int{}, pawnOwners: map[string]string{}, blockOwners: map[string]string{}, bonusIcons: map[string]string{}, eliminated: map[string]bool{}, winnerID: s.WinnerID}
	for _, card := range s.ControlCards {
		w.controlCardOwners[card.CardID] = card.OwnerID
	}
	for _, p := range s.Players {
		w.hands[p.ID] = append([]string{}, p.Hand...)
		w.markers[p.ID] = p.ControlMarkersPlaced
	}
	for _, pawn := range s.Cybernet.Pawns {
		w.pawnOwners[pawn.PawnID] = pawn.OwnerID
	}
	for _, block := range s.Cybernet.Blocks {
		w.blockOwners[fmt.Sprintf("%d,%d", block.Coord.Q, block.Coord.R)] = block.OwnerID
	}
	for _, icon := range s.Cybernet.BonusIcons {
		w.bonusIcons[icon.Key] = icon.CollectedBy
	}
	for _, pawnID := range s.Eliminated {
		w.eliminated[pawnID] = true
	}
	return w
}

func addedCards(before, after []string) []string {
	counts := map[string]int{}
	for _, card := range before {
		counts[card]++
	}
	out := []string{}
	for _, card := range after {
		if counts[card] > 0 {
			counts[card]--
			continue
		}
		out = append(out, card)
	}
	return out
}

func deltaEvents(s *domain.GameState, before stateWatch) []EngineEvent {
	events := UseMarkerEvents(s, before.useMarkers)
	for _, player := range s.Players {
		for _, cardID := range addedCards(before.hands[player.ID], player.Hand) {
			events = append(events, EngineEvent{Type: EventDraw, PlayerID: player.ID, CardID: cardID})
		}
		if before.markers[player.ID] != player.ControlMarkersPlaced {
			events = append(events, EngineEvent{Type: EventControlChanged, PlayerID: player.ID, Element: "block", ElementID: "markers", ToOwnerID: fmt.Sprintf("%d", player.ControlMarkersPlaced)})
		}
	}
	for _, m := range before.controlCardMarkers {
		found := false
		for _, now := range s.ControlCardMarkers {
			if m.CardID == now.CardID && m.PlayerID == now.PlayerID {
				found = true
			}
		}
		if !found {
			events = append(events, EngineEvent{Type: "control-marker-returned", PlayerID: m.PlayerID, CardID: m.CardID, Element: "control-card", ElementID: m.CardID})
		}
	}
	for _, pawn := range s.Cybernet.Pawns {
		if old, ok := before.pawnOwners[pawn.PawnID]; !ok {
			event := EngineEvent{Type: EventPawnPlaced, Element: "pawn", ElementID: pawn.PawnID, ToOwnerID: pawn.OwnerID}
			if pawn.OwnerID == "" {
				coord := pawn.Coord
				event.Coord = &coord
				event.SpaceID = pawn.SpaceID
			}
			events = append(events, event)
		} else if old != pawn.OwnerID {
			events = append(events, EngineEvent{Type: EventControlChanged, Element: "pawn", ElementID: pawn.PawnID, FromOwnerID: old, ToOwnerID: pawn.OwnerID})
		}
	}
	for _, m := range s.ControlCardMarkers {
		found := false
		for _, old := range before.controlCardMarkers {
			if m.CardID == old.CardID && m.PlayerID == old.PlayerID {
				found = true
			}
		}
		if !found {
			events = append(events, EngineEvent{Type: "control-marker-placed", PlayerID: m.PlayerID, CardID: m.CardID, Element: "control-card", ElementID: m.CardID})
		}
	}
	for _, block := range s.Cybernet.Blocks {
		key := fmt.Sprintf("%d,%d", block.Coord.Q, block.Coord.R)
		if old, ok := before.blockOwners[key]; ok && old != block.OwnerID {
			events = append(events, EngineEvent{Type: EventControlChanged, Element: "block", ElementID: key, FromOwnerID: old, ToOwnerID: block.OwnerID})
		}
	}
	for _, icon := range s.Cybernet.BonusIcons {
		previous, existed := before.bonusIcons[icon.Key]
		if !existed {
			events = append(events, EngineEvent{Type: EventBonusIconCreated, Element: "bonus-icon", ElementID: icon.Key})
			if icon.CounterPlaced {
				events = append(events, EngineEvent{Type: EventBonusCounterPlaced, Element: "bonus-icon", ElementID: icon.Key, Amount: 1})
			}
		}
		if previous == "" && icon.CollectedBy != "" {
			events = append(events, EngineEvent{Type: EventBonusCollected, PlayerID: icon.CollectedBy, Element: "bonus-icon", ElementID: icon.Key})
		}
	}
	for _, pawnID := range s.Eliminated {
		if !before.eliminated[pawnID] {
			events = append(events, EngineEvent{Type: EventElimination, PawnID: pawnID})
		}
	}
	for _, pawnID := range s.Reserve {
		if !containsString(before.reserve, pawnID) {
			if _, ok := before.pawnOwners[pawnID]; ok && s.Cybernet.PawnByID(pawnID) == nil {
				events = append(events, EngineEvent{Type: EventElimination, PawnID: pawnID}, EngineEvent{Type: "pawn-returned-to-reserve", PawnID: pawnID})
			}
		}
	}
	for _, cardID := range addedCards(before.discard, s.Discard) {
		events = append(events, EngineEvent{Type: "card-discarded", CardID: cardID})
	}

	for _, card := range s.ControlCards {
		if owner := before.controlCardOwners[card.CardID]; owner != "" && card.OwnerID == "" {
			e := EngineEvent{Type: "control-card-released", PlayerID: owner, CardID: card.CardID}
			if card.Subject.Kind == "pawn" {
				e.PawnID = card.Subject.ID
			}
			events = append(events, e)
		}
	}
	if before.winnerID == "" && s.WinnerID != "" {
		events = append(events, EngineEvent{Type: EventWinnerDeclared, PlayerID: s.WinnerID})
	}
	return events
}

// appendUnreportedDeltas preserves operation order without duplicating semantic records.
func appendUnreportedDeltas(events, deltas []EngineEvent) []EngineEvent {
	reported := append([]EngineEvent{}, events...)
	for _, delta := range deltas {
		found := -1
		for i, event := range reported {
			if delta.Type == EventDraw && (event.Type == "card-stolen" || event.Type == "deck-searched") && event.PlayerID == delta.PlayerID && event.CardID == delta.CardID || event.Type == delta.Type && (event.PlayerID == delta.PlayerID || delta.Type == "card-discarded" && delta.PlayerID == "") && event.CardID == delta.CardID && event.PawnID == delta.PawnID && event.ElementID == delta.ElementID {
				found = i
				break
			}
		}
		if found >= 0 {
			reported = append(reported[:found], reported[found+1:]...)
		} else {
			events = append(events, delta)
		}
	}
	return events
}

func rollFrom(result any) []int {
	switch value := result.(type) {
	case MovementRollResult:
		return value.Roll
	case PublicAttackResult:
		return value.Roll
	case DeleteResult:
		return value.Roll
	case DeleteAreaResult:
		return value.Roll
	case DeleteMultiResult:
		return value.Roll
	case IcebreakResult:
		return value.Roll
	default:
		return nil
	}
}

// CloneState copies board, hands, counters and the exact RNG stream for previews.
func CloneState(s *domain.GameState) *domain.GameState {
	encoded, err := json.Marshal(s)
	if err != nil {
		panic(err)
	}
	var copy domain.GameState
	if err := json.Unmarshal(encoded, &copy); err != nil {
		panic(err)
	}
	rng := *s.RNG
	copy.RNG = &rng
	for _, p := range copy.Players {
		if p.OncePerTurnUsed == nil {
			p.OncePerTurnUsed = map[string]bool{}
		}
	}
	return &copy
}

func validateLiveAction(s *domain.GameState, gd *domain.GameData, a Action) (string, error) {
	if s.PendingAttack != nil && a.Type != ActAssignDelete && a.Type != ActReroll {
		return "", fmt.Errorf("assign the attack dice first")
	}
	if s.PendingThreats != nil && a.Type != ActRollDelete && a.Type != ActAssignDelete && a.Type != ActAssignThreatAttack && a.Type != ActReroll {
		return "", fmt.Errorf("resolve the threat combat first")
	}
	if s.WinnerID != "" {
		return "", fmt.Errorf("the match has finished")
	}
	if a.Type == ActPlaceMarker {
		return "", fmt.Errorf("control markers are placed by Icebreaker, not as a free action")
	}
	if a.ExtraSkulls != 0 || a.ExtraRollDice != 0 {
		return "", fmt.Errorf("combat modifiers must come from game effects")
	}
	p := s.CurrentPlayerPtr()
	if a.PlayerID != "" {
		p = s.PlayerByID(a.PlayerID)
	}
	if p == nil {
		return "", fmt.Errorf("unknown acting player")
	}
	if a.Type == ActDelete || a.Type == ActDeleteMulti || a.Type == ActDeleteArea || a.Type == ActPlayDelete || a.Type == ActPlayDeleteMulti || a.Type == ActPlayDeleteArea {
		actor := s.Cybernet.PawnByID(a.PawnID)
		target := s.Cybernet.PawnByID(a.TargetID)
		ranged := actor != nil && target != nil && actor.Coord != target.Coord && deleteReach(gd, actor) != nil
		if actor != nil && !ranged {
			for _, t := range threatsAt(s, actor.Coord) {
				if t.Status != "eliminated" {
					return "", fmt.Errorf("use a public Delete roll to resolve threat combat")
				}
			}
		}
	}
	if a.Type == ActPlayMove || a.Type == ActMoveSteps {
		if !moveIsStealth(s, gd, a) && !wakesNoThreats(gd, a.PawnID, s.Cybernet.PawnByID(a.PawnID)) {
			for i, step := range a.Path {
				if i == len(a.Path)-1 {
					break
				}
				for _, t := range threatsAt(s, step.Coord) {
					if threatAnswers(gd, *t) {
						return "", fmt.Errorf("movement must stop at the first threatening block")
					}
				}
			}
		}
	}
	if a.PawnID != "" && a.Type != ActReboot && a.Type != ActPlayReboot && a.Type != ActPlayRebootCard {
		pawn := s.Cybernet.PawnByID(a.PawnID)
		if pawn == nil || pawn.OwnerID != p.ID {
			return "", fmt.Errorf("only the active player's pawns may act")
		}
	}
	abilities := map[ActionType]string{ActSearch: "search", ActDelete: "delete", ActDeleteArea: "delete", ActDeleteMulti: "delete", ActIcebreakBlk: "icebreaker", ActIcebreakPawn: "icebreaker", ActReboot: "reboot"}
	if name := abilities[a.Type]; name != "" {
		pawn, ok := gd.PawnByID(a.PawnID)
		var atts []domain.Attachment
		if placed := s.Cybernet.PawnByID(a.PawnID); placed != nil {
			atts = placed.Attachments
		}
		if !ok {
			return "", fmt.Errorf("this ability requires a card activation")
		}
		ability := effectiveAbility(gd, pawn, atts, name)
		if name == "delete" && gd.RegressionFixture != "provisional-v1" {
			if _, err := requireDeleteActivation(gd, pawn, atts, "once-per-turn"); err != nil {
				return "", err
			}
		} else if (ability == nil || ability.Activation != "once-per-turn") && !(name == "icebreaker" && AttachedFreeIcebreaker(gd, pawn, atts)) {
			return "", fmt.Errorf("this ability requires a card activation")
		}
	}
	if a.Type == ActMoveHex || a.Type == ActMoveSteps {
		pawn, ok := gd.PawnByID(a.PawnID)
		placed := s.Cybernet.PawnByID(a.PawnID)
		if !ok || placed == nil {
			return "", fmt.Errorf("unknown moving pawn")
		}
		option, err := MovementOptionAt(gd, pawn, placed.Attachments, a.MovementIndex)
		if err != nil {
			return "", err
		}
		if option.Movement.Activation == "card" {
			card := cardByID(gd, a.CardID)
			if !cardInHand(p, a.CardID) || card == nil || card.Movement <= 0 {
				return "", fmt.Errorf("this movement requires a movement card in hand")
			}
			return a.CardID, nil
		}
		if gd.RegressionFixture != "provisional-v1" && a.CardID != "" {
			return "", fmt.Errorf("free movement cannot also spend an action card")
		}
	}
	return "", nil
}

// moveIsStealth reports whether the declared movement is stealth: a stealth ability, or a stealth card on a
// card-activated stealth badge.
func moveIsStealth(s *domain.GameState, gd *domain.GameData, a Action) bool {
	placed := s.Cybernet.PawnByID(a.PawnID)
	def, ok := gd.PawnByID(a.PawnID)
	if placed == nil || !ok {
		return false
	}
	if a.Type == ActPlayMove {
		return cardMoveIsStealth(gd, placed, a.CardID)
	}
	option, err := MovementOptionAt(gd, def, placed.Attachments, a.MovementIndex)
	return err == nil && option.Stealth
}

// ApplyWithEvents enforces live action authority and rolls back rejected actions.
func ApplyWithEvents(s *domain.GameState, gd *domain.GameData, a Action) TransitionResult {
	if s.PlayedCardOwners != nil {
		valid := len(s.PlayedCardOwners) == len(s.PlayedCards)
		for _, id := range s.PlayedCardOwners {
			valid = valid && s.PlayerByID(id) != nil
		}
		if !valid {
			return TransitionResult{Phase: s.Phase, Error: "played card ownership does not match physical cards", Events: []EngineEvent{}}
		}
	}
	if _, err := BonusCounterPool(s); err != nil {
		return TransitionResult{Phase: s.Phase, Error: err.Error(), Events: []EngineEvent{}}
	}
	if a.AttachmentID != "" && (a.Type != ActResolveChoice || s.PendingChoice == nil || s.PendingChoice.Kind != "space-discard") {
		return TransitionResult{Phase: s.Phase, Error: "attachmentId is only valid for a pending space discard", Events: []EngineEvent{}}
	}
	if a.SlotRef != "" && a.Type != ActAttachPawn && a.Type != ActAttachEnemy {
		return TransitionResult{Accepted: false, Phase: s.Phase, Error: "slotRef is only valid for pawn attachment actions", Events: []EngineEvent{}}
	}
	if s.PendingChoice != nil || a.Type == ActResolveChoice {
		return applyPendingChoice(s, gd, a)
	}
	playerID := a.PlayerID
	if playerID == "" {
		playerID = s.CurrentPlayerPtr().ID
	}
	permission, assignment := PermittedAbilityTurn(s, gd, a), permittedAttackAssignment(s, a)
	phaseCombat := s.PendingPhase != "" && (s.PendingAttack != nil || s.PendingThreats != nil) && (a.Type == ActRollDelete || a.Type == ActAssignDelete || a.Type == ActAssignThreatAttack || a.Type == ActReroll)
	if !permission && !assignment && !phaseCombat && ((a.Type == ActRecycle && s.Phase != domain.PhaseRecycle) || (a.Type != ActRecycle && s.Phase != domain.PhaseAction)) {
		message := fmt.Sprintf("actions are only accepted during the action phase (current: %s)", s.Phase)
		return TransitionResult{Phase: s.Phase, Error: message, Events: []EngineEvent{{Type: EventValidationFail, PlayerID: playerID, ActionType: a.Type, Message: message}}}
	}
	if (s.PendingAttack != nil && !assignment) || (playerID != s.CurrentPlayerPtr().ID && !permission && !assignment) {
		message := "only the active player may act"
		return TransitionResult{Phase: s.Phase, Error: message, Events: []EngineEvent{{Type: EventValidationFail, PlayerID: playerID, ActionType: a.Type, Message: message}}}
	}
	before := watchState(s)
	backup := CloneState(s)
	movementCard, err := validateLiveAction(s, gd, a)
	if err != nil {
		return TransitionResult{Phase: s.Phase, Error: err.Error(), Events: []EngineEvent{{Type: EventValidationFail, PlayerID: playerID, ActionType: a.Type, Message: err.Error()}}}
	}
	effects := []EngineEvent{}
	moving := a.Type == ActPlayMove || a.Type == ActMoveSteps || a.Type == ActMoveHex
	stealth, from := moving && moveIsStealth(s, gd, a), domain.Coord{}
	if mover := s.Cybernet.PawnByID(a.PawnID); moving && mover != nil {
		from = mover.Coord
	}
	result, err := applyResult(s, gd, a, &effects)
	if err != nil {
		*s = *backup
		return TransitionResult{Phase: s.Phase, Error: err.Error(), Events: []EngineEvent{{Type: EventValidationFail, PlayerID: playerID, ActionType: a.Type, Message: err.Error()}}}
	}
	if movementCard != "" {
		consumeCard(s, s.CurrentPlayerPtr(), movementCard)
	}
	if moving && (gd.RegressionFixture == "provisional-v1" || a.Type == ActMoveHex || len(a.Path) > 0) {
		placed := s.Cybernet.PawnByID(a.PawnID)
		path := a.Path
		if len(path) == 0 {
			path = []SpaceRef{{Coord: placed.Coord, SpaceID: placed.SpaceID}}
		}
		err := missionMoved(s, gd, a.PawnID, from, path, &effects)
		if err == nil && s.WinnerID == "" {
			AwakenThreats(s, gd, a.PawnID, stealth)
			err = OfferSpaceEffect(s, gd, a.PawnID)
		}
		if err != nil {
			*s = *backup
			return TransitionResult{Phase: s.Phase, Error: err.Error(), Events: []EngineEvent{{Type: EventValidationFail, PlayerID: playerID, ActionType: a.Type, Message: err.Error()}}}
		}
	}
	if gd.RegressionFixture == "provisional-v1" && (a.Type == ActSearch || a.Type == ActPlaySearch) {
		for _, b := range s.Cybernet.Blocks {
			if err := DeployThreats(s, gd, b.Coord); err != nil {
				*s = *backup
				return TransitionResult{Phase: s.Phase, Error: err.Error(), Events: []EngineEvent{}}
			}
		}
	}
	err = ResumePhaseEffects(s, gd, &effects)
	if err == nil {
		err = settleMissions(s, gd, &effects)
		shareTeamMarkers(s, gd)
	}
	if err != nil {
		*s = *backup
		return TransitionResult{Phase: s.Phase, Error: err.Error(), Events: []EngineEvent{{Type: EventValidationFail, PlayerID: playerID, ActionType: a.Type, Message: err.Error()}}}
	}
	ReconcileControlledBonus(s, gd, &effects)
	events := []EngineEvent{{Type: EventActionAccepted, PlayerID: playerID, ActionType: a.Type}}
	for _, event := range UseMarkerEvents(s, before.useMarkers) {
		if event.Type == "ability-use-marked" {
			events = append(events, event)
		}
	}
	if roll := rollFrom(result); len(roll) > 0 {
		events = append(events, EngineEvent{Type: EventRoll, PlayerID: playerID, ActionType: a.Type, Roll: roll})
	}
	events = append(events, effects...)
	events = appendUnreportedDeltas(events, deltaEvents(s, before))
	if s.Phase != backup.Phase {
		events = append(events, EngineEvent{Type: EventPhaseAdvanced, PlayerID: playerID, FromPhase: backup.Phase, ToPhase: s.Phase})
	}
	if s.PendingChoice != nil {
		events = append(events, EngineEvent{Type: EventChoiceRequired, PlayerID: s.PendingChoice.PlayerID, ElementID: s.PendingChoice.ID, CardID: s.PendingChoice.CardID})
	}
	return TransitionResult{Accepted: true, Phase: s.Phase, Events: events}
}

// AdvancePhase advances exactly one live turn phase and runs mandatory phase work.
func AdvancePhase(s *domain.GameState, gd *domain.GameData) TransitionResult {
	if _, err := BonusCounterPool(s); err != nil {
		return TransitionResult{Phase: s.Phase, Error: err.Error(), Events: []EngineEvent{}}
	}
	if s.WinnerID != "" {
		return TransitionResult{Phase: s.Phase, Error: "the match has finished", Events: []EngineEvent{{Type: "validation-failed", Message: "the match has finished"}}}
	}
	if s.PendingAttack != nil || s.PendingThreats != nil {
		return TransitionResult{Phase: s.Phase, Error: "resolve combat before ending the phase", Events: []EngineEvent{}}
	}
	if s.PendingChoice != nil {
		return TransitionResult{Phase: s.Phase, Error: "resolve the pending decision first", Events: []EngineEvent{}}
	}
	backup := CloneState(s)
	before, from := watchState(s), s.Phase
	var err error
	effects := []EngineEvent{}
	switch s.Phase {
	case domain.PhaseBeginning:
		if s.PendingSetup != nil {
			err = fmt.Errorf("finish placing the opening blocks first")
			break
		}
		if s.PendingPhase == "" {
			err = advanceSurvival(s, gd, &effects)
		}
		if err != nil || s.WinnerID != "" {
			break
		}
		if SkipsBeginningPhase(s, gd) {
			s.Phase = domain.PhaseAction
		} else {
			err = StartPhaseEffects(s, gd, "beginning", &effects)
		}
	case domain.PhaseAction:
		err = StartPhaseEffects(s, gd, "action", &effects)
	case domain.PhaseRecycle:
		err = recycle(s, gd, s.CurrentPlayerPtr())
		if err == nil {
			s.Phase = domain.PhaseEnd
			checkWin(s)
		}
	case domain.PhaseEnd:
		clearTraversed(s, gd)
		over := true
		if rivalPlays(s) {
			s.Rival.Acting = true
			over, err = continueRival(s, gd, &effects)
		}
		if err == nil && over {
			passTurn(s)
		}
	}
	if err == nil {
		err = settleMissions(s, gd, &effects)
		shareTeamMarkers(s, gd)
	}
	if err != nil {
		*s = *backup
		return TransitionResult{Phase: s.Phase, Error: err.Error(), Events: []EngineEvent{{Type: "validation-failed", Message: err.Error()}}}
	}
	ReconcileControlledBonus(s, gd, &effects)
	events := append([]EngineEvent{}, effects...)
	if s.RulesVersion != "" {
		events = appendUnreportedDeltas(events, deltaEvents(s, before))
	}
	if s.Phase != from {
		events = append(events, EngineEvent{Type: EventPhaseAdvanced, PlayerID: s.CurrentPlayerPtr().ID, FromPhase: from, ToPhase: s.Phase})
	}
	if s.RulesVersion == "" {
		events = appendUnreportedDeltas(events, deltaEvents(s, before))
	}
	if s.PendingChoice != nil {
		events = append(events, EngineEvent{Type: EventChoiceRequired, PlayerID: s.PendingChoice.PlayerID, ElementID: s.PendingChoice.ID, CardID: s.PendingChoice.CardID})
	}
	return TransitionResult{Accepted: true, Phase: s.Phase, Events: events}
}

// passTurn begins the next player's turn.
func passTurn(s *domain.GameState) {
	s.CurrentPlayer = (s.CurrentPlayer + 1) % len(s.Players)
	s.Turn++
	s.Phase = domain.PhaseBeginning
}

// RunTurn executes the four phases of the current player's turn, applying the
// given action-phase actions in order, then advances to the next player.
func RunTurn(s *domain.GameState, gd *domain.GameData, actions []Action) error {
	// Preserve the old convenience API while delegating to the live phase API.
	if s.PendingChoice != nil {
		return fmt.Errorf("resolve the pending decision first")
	}
	s.Phase = domain.PhaseBeginning
	if result := AdvancePhase(s, gd); !result.Accepted {
		return fmt.Errorf("%s", result.Error)
	}
	if s.PendingChoice != nil || s.PendingAttack != nil || s.PendingThreats != nil {
		return nil
	}
	for _, a := range actions {
		if s.WinnerID != "" {
			break
		}
		if err := Apply(s, gd, a); err != nil {
			return err
		}
	}

	if s.WinnerID != "" {
		return nil
	}
	if result := AdvancePhase(s, gd); !result.Accepted {
		return fmt.Errorf("%s", result.Error)
	}
	if s.PendingChoice != nil || s.PendingAttack != nil || s.PendingThreats != nil {
		return nil
	}
	if result := AdvancePhase(s, gd); !result.Accepted {
		return fmt.Errorf("%s", result.Error)
	}
	if s.PendingChoice != nil || s.PendingAttack != nil || s.PendingThreats != nil {
		return nil
	}
	AdvancePhase(s, gd)
	return nil
}

// recycle brings a player's hand to exactly MaxHandSize (draw up / discard down).
func recycle(s *domain.GameState, gd *domain.GameData, p *domain.Player) error {
	if s.RulesVersion != "" && s.PlayedCardOwners != nil {
		if len(s.PlayedCardOwners) != len(s.PlayedCards) {
			return fmt.Errorf("played card ownership does not match physical cards")
		}
		kept, owners := []string{}, []string{}
		for i, id := range s.PlayedCards {
			if s.PlayedCardOwners[i] == p.ID {
				s.Discard = append(s.Discard, id)
			} else {
				kept = append(kept, id)
				owners = append(owners, s.PlayedCardOwners[i])
			}
		}
		s.PlayedCards = kept
		s.PlayedCardOwners = owners
		if len(kept) == 0 {
			s.PlayedCardOwners = nil
		}
	} else {
		s.Discard = append(s.Discard, s.PlayedCards...)
		s.PlayedCards = []string{}
	}
	drawModifier, _ := PlayerAttachmentModifiers(s, gd, p.ID)
	profile, err := HandSizeProfileFor(s, gd, p.ID)
	if err != nil {
		return err
	}
	maxHandSize := profile.Maximum
	draws := maxHandSize - len(p.Hand) + drawModifier
	if draws < 0 {
		draws = 0
	}
	for i := 0; i < draws; i++ {
		card, ok := draw(s)
		if !ok {
			break
		}
		p.Hand = append(p.Hand, card)
	}
	for len(p.Hand) > maxHandSize {
		last := len(p.Hand) - 1
		s.Discard = append(s.Discard, p.Hand[last])
		p.Hand = p.Hand[:last]
	}
	return nil
}

// checkWin sets WinnerID for the first player who has placed all markers.
func checkWin(s *domain.GameState) {
	if s.WinnerID != "" {
		return
	}
	for _, p := range s.Players {
		if p.ControlMarkersPlaced >= p.ControlMarkersTotal {
			s.WinnerID = p.ID
			return
		}
	}
}

// Winner returns the winning player's id, or "" if the game is ongoing.
func Winner(s *domain.GameState) string {
	return s.WinnerID
}

func rebootTarget(a Action) ([]SpaceRef, error) {
	if a.Coord == nil && a.SpaceID == "" {
		return nil, nil
	}
	if a.Coord == nil || a.SpaceID == "" {
		return nil, fmt.Errorf("select a complete Reboot destination")
	}
	return []SpaceRef{{Coord: *a.Coord, SpaceID: a.SpaceID}}, nil
}
func rebootAction(s *domain.GameState, gd *domain.GameData, a Action, pid string) (*domain.PawnOnBoard, error) {
	d, err := rebootTarget(a)
	if err != nil {
		return nil, err
	}
	return Reboot(s, gd, a.PawnID, pid, d...)
}
func playRebootCardAction(s *domain.GameState, gd *domain.GameData, a Action, pid string) (*domain.PawnOnBoard, error) {
	d, err := rebootTarget(a)
	if err != nil {
		return nil, err
	}
	return PlayRebootCard(s, gd, pid, a.CardID, a.PawnID, d...)
}
func playRebootAction(s *domain.GameState, gd *domain.GameData, a Action, pid string) (*domain.PawnOnBoard, error) {
	d, err := rebootTarget(a)
	if err != nil {
		return nil, err
	}
	return PlayReboot(s, gd, pid, a.CardIDs, a.PawnID, d...)
}
