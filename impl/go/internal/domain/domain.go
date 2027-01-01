// Package domain holds the Zaibatsu entity types and game state — pure data and
// logic with no I/O. It mirrors impl/ts/src/domain. See DOCS/domain-model.md and
// DOCS/parity.md.
package domain

import (
	"bytes"
	"encoding/json"
	"fmt"
)

// Expansion is a content pack id (ADR-0028): the spec/data/<id>/ directory whose pack.json declares a record
// (Block, Pawn, ControlCard Expansion), or a pack a mode plays (Mode.Expansions, the play set). It is open: any id
// matching pack.schema.json's packId pattern, not a closed list of games (T-DATA-032). The constants name the two
// official packs that ship today; nothing in the engine branches on them. Mirrors TS `Expansion = PackId`.
type Expansion string

const (
	ExpSpeedrunners  Expansion = "speedrunners"
	ExpShadowraiders Expansion = "shadowraiders"
)

// Phase is a step of a player's turn. See DOCS/turn-flow.md.
type Phase string

const (
	PhaseBeginning Phase = "beginning"
	PhaseAction    Phase = "action"
	PhaseRecycle   Phase = "recycle"
	PhaseEnd       Phase = "end"
)

// IceValue is defense against Icebreaker: low=3 dice, medium=2, high=1, black=Black ICE.
type IceValue string

const (
	IceNone   IceValue = "none"
	IceLow    IceValue = "low"
	IceMedium IceValue = "medium"
	IceHigh   IceValue = "high"
	IceBlack  IceValue = "black"
)

// DefenseDie is one die of a pawn's defense. A match on an unshielded die eliminates the pawn.
type DefenseDie struct {
	Value    int  `json:"value"`
	Shielded bool `json:"shielded"`
}

// SpaceModifier tweaks a space's behavior (defense / hand-size / attack).
type SpaceModifier struct {
	Kind   string       `json:"kind"`
	Amount int          `json:"amount,omitempty"`
	Dice   []DefenseDie `json:"dice,omitempty"`
}

// Space is a cell on a block that pawns occupy.
// SpaceLocation is a normalized visual/source position in the block crop; it has no movement semantics.
type SpaceLocation struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

// SpaceGridCell is one axial coordinate on the source-layout pointy-hex grid.
type SpaceGridCell struct {
	Q int `json:"q"`
	R int `json:"r"`
}

// SpaceFootprint describes printed source-layout coverage; it never changes runtime movement or capacity.
type SpaceFootprint struct {
	Shape string          `json:"shape"`
	Cells []SpaceGridCell `json:"cells"`
}

// SpaceCapacity is an explicit finite capacity or UnlimitedCapacity. Zero means legacy/unset.
type ExplicitSpaceCapacity int

const UnlimitedCapacity ExplicitSpaceCapacity = -1

func (c *ExplicitSpaceCapacity) UnmarshalJSON(data []byte) error {
	if string(data) == `"unlimited"` {
		*c = UnlimitedCapacity
		return nil
	}
	var value int
	if err := json.Unmarshal(data, &value); err != nil || value < 1 {
		return fmt.Errorf("space capacity must be a positive integer or unlimited")
	}
	*c = ExplicitSpaceCapacity(value)
	return nil
}
func (c ExplicitSpaceCapacity) MarshalJSON() ([]byte, error) {
	if c == UnlimitedCapacity {
		return []byte(`"unlimited"`), nil
	}
	if c < 1 {
		return []byte("null"), nil
	}
	return json.Marshal(int(c))
}

// Space is a gameplay location on a block. ZoneIDs are standardized source-aligned placement hexes;
// neighbors are inferred candidates for future step movement.
type SpaceEffect struct {
	Kind     string `json:"kind"`
	CardType string `json:"cardType"`
	Scope    string `json:"scope"`
	Optional bool   `json:"optional"`
}
type Space struct {
	Effect       *SpaceEffect          `json:"effect,omitempty"`
	ID           string                `json:"id"`
	Type         string                `json:"type"`
	ZoneIDs      []string              `json:"zoneIds,omitempty"`
	Capacity     ExplicitSpaceCapacity `json:"capacity,omitempty"`
	CapacityNote string                `json:"capacityNote,omitempty"`
	// DisplayShape is source-facing/editor metadata only; it has no runtime behavior.
	DisplayShape string          `json:"displayShape,omitempty"`
	Neighbors    []string        `json:"neighbors,omitempty"`
	PawnID       string          `json:"pawnId,omitempty"`
	EffectID     string          `json:"effectId,omitempty"`
	ThreatID     string          `json:"threatId,omitempty"`
	Location     *SpaceLocation  `json:"location,omitempty"`
	Footprint    *SpaceFootprint `json:"footprint,omitempty"`
	Modifier     *SpaceModifier  `json:"modifier,omitempty"`
	// Direction restricts pawn exit to a single edge (0=top, clockwise); nil = unrestricted.
	Direction *int `json:"direction,omitempty"`
	// CountsAsCore makes the space a Central Core for anyone (Pirate Radio): Reboot may land here.
	CountsAsCore bool `json:"countsAsCore,omitempty"`
}

// BlockEffect is a block effect: a bare source effect-id (legacy string form) or
// a typed action (kind + optional amount/target/text). It round-trips back to a
// bare string when only the id is set, keeping existing data byte-identical.
type BlockEffect struct {
	MarkerThreshold        int    `json:"markerThreshold,omitempty"`
	Scope                  string `json:"scope,omitempty"`
	Optional               bool   `json:"optional,omitempty"`
	MinimumControlledPawns int    `json:"minimumControlledPawns,omitempty"`
	ID                     string `json:"-"`
	Kind                   string `json:"kind,omitempty"`
	Amount                 int    `json:"amount,omitempty"`
	Target                 string `json:"target,omitempty"`
	Text                   string `json:"text,omitempty"`
	// Node is set (and every other field empty) when the slot holds an effect vocabulary node
	// (T-DATA-011); see EffectNode.
	Node *EffectNode `json:"-"`
}

// UnmarshalJSON decodes a block effect: a legacy string id, a typed {kind, ...} descriptor, or a
// vocabulary node when the object has an "op" key (strict decode). A "use" key is
// ErrUnexpandedBehaviour.
func (e *BlockEffect) UnmarshalJSON(b []byte) error {
	b = bytes.TrimSpace(b)
	if len(b) > 0 && b[0] == '"' {
		return json.Unmarshal(b, &e.ID)
	}
	use, op, err := effectObjectForm(b)
	if err != nil {
		return err
	}
	if use {
		return ErrUnexpandedBehaviour
	}
	if op {
		node, err := DecodeEffectNode(b)
		if err != nil {
			return err
		}
		*e = BlockEffect{Node: node}
		return nil
	}
	type raw BlockEffect
	return json.Unmarshal(b, (*raw)(e))
}

func (e BlockEffect) MarshalJSON() ([]byte, error) {
	if e.Node != nil {
		return json.Marshal(e.Node)
	}
	if e.Kind == "" {
		return json.Marshal(e.ID)
	}
	type raw BlockEffect
	return json.Marshal(raw(e))
}

// BlockEffects holds effects fired at placement / on gaining control. Each is a
// legacy effect-id string or a typed BlockEffect.
type BlockEffects struct {
	InCybernet   *BlockEffect `json:"inCybernet,omitempty"`
	UnderControl *BlockEffect `json:"underControl,omitempty"`
}

// CardEffect is a typed operation performed by an action card with an explicit
// trigger/timing.
type CardEffect struct {
	Kind    string `json:"kind"`
	Amount  int    `json:"amount,omitempty"`
	Target  string `json:"target,omitempty"`
	Text    string `json:"text,omitempty"`
	Trigger string `json:"trigger,omitempty"`
	// Node is set when the effect is an effect vocabulary node (T-DATA-011); Kind is then empty and
	// Trigger mirrors Node.Trigger. See EffectNode.
	Node *EffectNode `json:"-"`
}

// Block is a hexagonal Cybernet tile.
type SpaceArrow struct {
	From string `json:"from"`
	To   string `json:"to"`
}
type Block struct {
	SpaceArrows        []SpaceArrow `json:"spaceArrows,omitempty"`
	NonPlayableZoneIDs []string     `json:"nonPlayableZoneIds,omitempty"`
	ID                 string       `json:"id"`
	Name               string       `json:"name"`
	Expansion          Expansion    `json:"expansion"`
	LayoutID           string       `json:"layoutId,omitempty"`
	IsCentralCore      bool         `json:"isCentralCore,omitempty"`
	IceValue           IceValue     `json:"iceValue,omitempty"`
	// IceFaces are the specific 1-6 die faces a successful Icebreak must match.
	// When present the engine uses these instead of deriving from IceValue.
	IceFaces []int `json:"iceFaces,omitempty"`
	// DirectionDice is the die face printed at each edge, E1 to E6 (Central Core 02): it picks a random direction
	// (Shadowraiders p.9).
	DirectionDice []int `json:"directionDice,omitempty"`
	// BlackIce marks a block whose failed Icebreak eliminates the attacker.
	BlackIce bool   `json:"blackIce,omitempty"`
	Edges    []bool `json:"edges,omitempty"`
	// BoundarySpaces is derived from each open entrance's mapped ring zone; it is not hand-authored.
	BoundarySpaces [][]string   `json:"boundarySpaces,omitempty"`
	BonusFragments int          `json:"bonusFragments,omitempty"`
	BonusCorners   []bool       `json:"bonusCorners,omitempty"`
	Spaces         []Space      `json:"spaces,omitempty"`
	AssetRefs      []string     `json:"assetRefs,omitempty"`
	Effects        BlockEffects `json:"effects,omitempty"`
	Provisional    bool         `json:"provisional,omitempty"`
}

// Movement describes how a pawn moves.
type Movement struct {
	Type       string `json:"type"`
	Steps      int    `json:"steps,omitempty"`
	Activation string `json:"activation"`
	// Stealth marks a badge that gives stealth movement (Shadowraiders p.12).
	Stealth bool `json:"stealth,omitempty"`
}

// ClassSkulls are extra Delete dice that may only be assigned to a target of the class.
type ClassSkulls struct {
	Class  string `json:"class"`
	Skulls int    `json:"skulls"`
}

// DeleteRange lets Delete target any pawn in the Cybernet; MaxSkulls limits the dice of such an attack (0: no limit).
type DeleteRange struct {
	Scope     string `json:"scope"`
	MaxSkulls int    `json:"maxSkulls,omitempty"`
}

// Ability is a pawn ability with its activation mode.
type Ability struct {
	Ability    string `json:"ability"`
	Activation string `json:"activation"`
	Skulls     int    `json:"skulls,omitempty"`
	// NoSkulls records a printed badge with an explicit zero strength (Deviser D): it attacks only with skulls from
	// other sources. An ability without the field keeps the default of one.
	NoSkulls bool `json:"-"`
}

type abilityFields Ability

// UnmarshalJSON keeps an authored zero apart from an absent strength.
func (a *Ability) UnmarshalJSON(b []byte) error {
	var raw struct {
		abilityFields
		Skulls *int `json:"skulls"`
	}
	decoder := json.NewDecoder(bytes.NewReader(b))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&raw); err != nil {
		return err
	}
	*a = Ability(raw.abilityFields)
	if raw.Skulls != nil {
		a.Skulls, a.NoSkulls = *raw.Skulls, *raw.Skulls == 0
	}
	return nil
}

// MarshalJSON writes the authored zero back.
func (a Ability) MarshalJSON() ([]byte, error) {
	if !a.NoSkulls {
		return json.Marshal(abilityFields(a))
	}
	return json.Marshal(struct {
		abilityFields
		Skulls int `json:"skulls"`
	}{abilityFields(a), 0})
}

type MovementGrant struct {
	Type    string `json:"type"`
	Amount  int    `json:"amount,omitempty"`
	Stealth bool   `json:"stealth,omitempty"`
}

type AbilityUse struct {
	Ability    string `json:"ability"`
	PerTurn    int    `json:"perTurn,omitempty"`
	Dice       string `json:"dice,omitempty"`
	Activation string `json:"activation,omitempty"`
}

type IceModifier struct {
	Faces     []int `json:"faces,omitempty"`
	DeltaDice int   `json:"deltaDice,omitempty"`
	Black     bool  `json:"black,omitempty"`
}

// IcebreakerModifier belongs to the actor, never the target's innate ICE.
type IcebreakerModifier struct {
	Faces           []int `json:"faces,omitempty"`
	RollDice        int   `json:"rollDice,omitempty"`
	Black           bool  `json:"black,omitempty"`
	IgnoresBlackIce bool  `json:"ignoresBlackIce,omitempty"`
	// OpponentBlockRollDice adds dice only when icebreaking a block another player controls (Cracker, SR-PAWN-015).
	OpponentBlockRollDice int `json:"opponentBlockRollDice,omitempty"`
}

// Pawn is an agent: piece (position) + control card (attributes).
type ControlMarkerEffect struct {
	Kind   string `json:"kind"`
	Amount int    `json:"amount"`
}
type ControlCardMarker struct {
	PlayerID string `json:"playerId"`
	CardID   string `json:"cardId"`
	Amount   int    `json:"amount"`
}
type PawnPhaseEffect struct {
	Trigger  string `json:"trigger"`
	Kind     string `json:"kind"`
	Amount   int    `json:"amount"`
	Scope    string `json:"scope"`
	Target   string `json:"target"`
	Optional bool   `json:"optional"`
}

// ControlCardPhaseEffect is a held block control card's printed beginning-of-turn effect (Google ex Machina,
// SR-BOARD-029).
type ControlCardPhaseEffect struct {
	Trigger  string `json:"trigger"`
	Kind     string `json:"kind"`
	Optional bool   `json:"optional"`
}
type Pawn struct {
	AbilityTurn         string               `json:"abilityTurn,omitempty"`
	PhaseEffects        []PawnPhaseEffect    `json:"phaseEffects,omitempty"`
	ControlMarkerEffect *ControlMarkerEffect `json:"controlMarkerEffect,omitempty"`
	ID                  string               `json:"id"`
	Name                string               `json:"name"`
	Expansion           Expansion            `json:"expansion"`
	LayoutID            string               `json:"layoutId,omitempty"`
	Class               []string             `json:"class"`
	Defense             []DefenseDie         `json:"defense"`
	Movement            Movement             `json:"movement"`
	Abilities           []Ability            `json:"abilities,omitempty"`
	IceValue            IceValue             `json:"iceValue,omitempty"`
	IceFaces            []int                `json:"iceFaces,omitempty"`
	IcebreakerModifier  *IcebreakerModifier  `json:"icebreakerModifier,omitempty"`
	Slots               []string             `json:"slots,omitempty"`
	Special             string               `json:"special,omitempty"`
	IsStarter           bool                 `json:"isStarter,omitempty"`
	Color               string               `json:"color,omitempty"`
	// MercCost is the bonus counters a player pays to hire this mercenary; stealing it costs one more than its card
	// holds (Shadowraiders p.11).
	MercCost int `json:"mercCost,omitempty"`
	// WakesNoThreats: the pawn's movement and Delete activate no threats.
	WakesNoThreats bool          `json:"wakesNoThreats,omitempty"`
	SkullsAgainst  []ClassSkulls `json:"skullsAgainst,omitempty"`
	DeleteRange    *DeleteRange  `json:"deleteRange,omitempty"`
	// SacrificeAttack is activated: sacrifice this pawn, then attack each pawn left in its block.
	SacrificeAttack *SacrificeAttack `json:"sacrificeAttack,omitempty"`
	// ControlledBonus is the bonus counters its controller holds while controlling this pawn.
	ControlledBonus int `json:"controlledBonus,omitempty"`
	// ControllerDefense changes defense faces on every pawn its controller controls.
	ControllerDefense []DefenseDie `json:"controllerDefense,omitempty"`
	// HandModifier changes the controller's hand size.
	HandModifier int          `json:"handModifier,omitempty"`
	Provisional  bool         `json:"provisional,omitempty"`
	AssetRefs    []string     `json:"assetRefs,omitempty"`
	Artwork      *PawnArtwork `json:"artwork,omitempty"`
}

// PawnArtwork is a source sheet window used only by clients; it has no rule effect.
type PawnArtwork struct {
	AssetID  string      `json:"assetId"`
	Width    int         `json:"width"`
	Height   int         `json:"height"`
	Rect     ArtworkRect `json:"rect"`
	Rotation int         `json:"rotation,omitempty"`
}
type ArtworkRect struct {
	X      int `json:"x"`
	Y      int `json:"y"`
	Width  int `json:"width"`
	Height int `json:"height"`
}

// Attach describes how an action card may attach to a game element, and what it
// confers on the target (grants/removes abilities, plus a special effect text).
type DeleteAttribute struct {
	Skulls     int    `json:"skulls"`
	Activation string `json:"activation,omitempty"`
}

type Attach struct {
	IcebreakerModifier    *IcebreakerModifier    `json:"icebreakerModifier,omitempty"`
	ControllerHand        string                 `json:"controllerHand,omitempty"`
	Delete                *DeleteAttribute       `json:"delete,omitempty"`
	EliminationPrevention *EliminationPrevention `json:"eliminationPrevention,omitempty"`
	PhaseEffects          []PhaseEffect          `json:"phaseEffects,omitempty"`
	As                    string                 `json:"as"`
	Slot                  string                 `json:"slot,omitempty"`
	Class                 []string               `json:"class,omitempty"`
	ForbiddenDestinations []string               `json:"forbiddenDestinations,omitempty"`
	ForbiddenClasses      []string               `json:"forbiddenClasses,omitempty"`
	Grants                []string               `json:"grants,omitempty"`
	Removes               []string               `json:"removes,omitempty"`
	// ControlledBonus is the bonus counters the controller holds while controlling the attachment (ADR-0036).
	ControlledBonus        int              `json:"controlledBonus,omitempty"`
	GrantsMovement         []MovementGrant  `json:"grantsMovement,omitempty"`
	GrantsStealth          bool             `json:"grantsStealth,omitempty"`
	IgnoresDirectionArrows bool             `json:"ignoresDirectionArrows,omitempty"`
	DeleteImmune           bool             `json:"deleteImmune,omitempty"`
	SkipsBeginningPhase    bool             `json:"skipsBeginningPhase,omitempty"`
	IcebreakAdjacent       bool             `json:"icebreakAdjacent,omitempty"`
	SacrificeAttack        *SacrificeAttack `json:"sacrificeAttack,omitempty"`
	MovementModifier       int              `json:"movementModifier,omitempty"`
	GrantsSlot             []string         `json:"grantsSlot,omitempty"`
	AbilityUses            []AbilityUse     `json:"abilityUses,omitempty"`
	IceModifier            *IceModifier     `json:"iceModifier,omitempty"`
	DefenseOverride        []DefenseDie     `json:"defenseOverride,omitempty"`
	NullifiesIce           bool             `json:"nullifiesIce,omitempty"`
	DrawModifier           int              `json:"drawModifier,omitempty"`
	HandModifier           int              `json:"handModifier,omitempty"`
	EffectText             string           `json:"effectText,omitempty"`
	EffectTrigger          string           `json:"effectTrigger,omitempty"`
	Cost                   int              `json:"cost,omitempty"`
	AttackModifier         int              `json:"attackModifier,omitempty"`
	// StealthModifier adds steps to each stealth movement (Invisible Serum).
	StealthModifier int `json:"stealthModifier,omitempty"`
	// BlocksStealth: the pawn cannot use stealth movement (p.12).
	BlocksStealth bool `json:"blocksStealth,omitempty"`
	// DefenseModifier lists the defense faces this attachment changes, after any armor.
	DefenseModifier []DefenseDie  `json:"defenseModifier,omitempty"`
	SkullsAgainst   []ClassSkulls `json:"skullsAgainst,omitempty"`
	// SkullsPerDiscard is the extra Delete dice per action card discarded from hand when the roll is declared (Sara Jane).
	SkullsPerDiscard int          `json:"skullsPerDiscard,omitempty"`
	DeleteRange      *DeleteRange `json:"deleteRange,omitempty"`
	WakesNoThreats   bool         `json:"wakesNoThreats,omitempty"`
	// IgnoresClassAttacks: area attacks whose source has one of these classes do not affect the pawn (Hardsuits).
	IgnoresClassAttacks []string `json:"ignoresClassAttacks,omitempty"`
	// FreeCostClasses: the controller attaches cards of these classes to their pawns without paying (Runner B).
	FreeCostClasses []string `json:"freeCostClasses,omitempty"`
	// Discardable: the controller may discard the card as a free action (Runners A, C and D).
	Discardable bool `json:"discardable,omitempty"`
	// IcebreakerTargets "pawns": the pawn may only Icebreak pawns (Glitch).
	IcebreakerTargets string `json:"icebreakerTargets,omitempty"`
}

// MissionLocation is a mission's printed location; exactly one field is set.
type MissionLocation struct {
	Block     string `json:"block,omitempty"`
	WithClass string `json:"withClass,omitempty"`
	RivalPawn bool   `json:"rivalPawn,omitempty"`
}

// MissionTag is one printed tag. Grants are the attributes it gives the attached pawn while it is active.
type MissionTag struct {
	Kind      string       `json:"kind"`
	Name      string       `json:"name"`
	Class     []string     `json:"class,omitempty"`
	AttackDie int          `json:"attackDie,omitempty"`
	Defense   []DefenseDie `json:"defense,omitempty"`
	Grants    *Attach      `json:"grants,omitempty"`
}

type MissionObjective struct {
	Kind       string `json:"kind"`
	To         string `json:"to,omitempty"`
	AllThreats bool   `json:"allThreats,omitempty"`
	Unit       string `json:"unit,omitempty"`
	Count      int    `json:"count,omitempty"`
	Class      string `json:"class,omitempty"`
	StarterOf  string `json:"starterOf,omitempty"`
	StopEarly  bool   `json:"stopEarly,omitempty"`
	Turns      int    `json:"turns,omitempty"`
	Counters   int    `json:"counters,omitempty"`
}

type MissionRewardRule struct {
	Medals        int    `json:"medals,omitempty"`
	MedalsByCount []int  `json:"medalsByCount,omitempty"`
	PawnID        string `json:"pawnId,omitempty"`
}

type MissionAlternative struct {
	Kind  string `json:"kind"`
	Class string `json:"class"`
}

type MissionSacrifice struct {
	Kind   string `json:"kind"`
	Skulls int    `json:"skulls,omitempty"`
}

// MissionRule is the typed rule of a Mission card (Shadowraiders pp.14-19, ADR-0047).
type MissionRule struct {
	Location           *MissionLocation    `json:"location,omitempty"`
	Tags               []MissionTag        `json:"tags"`
	Objective          MissionObjective    `json:"objective"`
	Reward             *MissionRewardRule  `json:"reward,omitempty"`
	Alternative        *MissionAlternative `json:"alternative,omitempty"`
	Sacrifice          *MissionSacrifice   `json:"sacrifice,omitempty"`
	AfterAttack        *SacrificeAttack    `json:"afterAttack,omitempty"`
	ThenDeliver        string              `json:"thenDeliver,omitempty"`
	RewardToEliminator bool                `json:"rewardToEliminator,omitempty"`
	StealOnElimination int                 `json:"stealOnElimination,omitempty"`
}

// ActionCard is a multi-use card from the shared action deck.
type ActionCard struct {
	Type     string   `json:"type,omitempty"`
	Class    []string `json:"class,omitempty"`
	ID       string   `json:"id"`
	Name     string   `json:"name"`
	Copies   int      `json:"copies,omitempty"`
	Movement int      `json:"movement,omitempty"`
	// MovementStealth: the printed steps are stealth steps for a pawn with a card-activated stealth badge (p.12).
	MovementStealth bool         `json:"movementStealth,omitempty"`
	Mission         *MissionRule `json:"mission,omitempty"`
	Activates       []string     `json:"activates,omitempty"`
	Effects         []CardEffect `json:"effects,omitempty"`
	Attach          *Attach      `json:"attach,omitempty"`
	AssetRefs       []string     `json:"assetRefs,omitempty"`
	Summary         string       `json:"summary,omitempty"`
	Provisional     bool         `json:"provisional,omitempty"`
}

// ControlCard is a physical card that controls a pawn or block.
type ControlCard struct {
	ID        string      `json:"id"`
	Name      string      `json:"name"`
	Expansion Expansion   `json:"expansion"`
	LayoutID  string      `json:"layoutId,omitempty"`
	Subject   CardSubject `json:"subject"`
	// HandSize is the printed signed hand-size change for the player holding a block control card (SR-BOARD-028).
	HandSize     int                      `json:"handSize,omitempty"`
	PhaseEffects []ControlCardPhaseEffect `json:"phaseEffects,omitempty"`
	// RerollPerTurn: the holder may repeat one of their own dice rolls once per turn (Arkadia).
	RerollPerTurn int  `json:"rerollPerTurn,omitempty"`
	IsStarter     bool `json:"isStarter,omitempty"`
	Provisional   bool `json:"provisional,omitempty"`
}

type CardSubject struct {
	Kind string `json:"kind"`
	ID   string `json:"id"`
}

// Threat is a Shadowraiders hostile entity. Resolution remains an engine concern.
type Threat struct {
	ID          string       `json:"id"`
	Name        string       `json:"name"`
	Type        string       `json:"type"`
	AttackDie   int          `json:"attackDie,omitempty"`
	Defense     []DefenseDie `json:"defense,omitempty"`
	Copies      int          `json:"copies,omitempty"`
	Effects     []string     `json:"effects,omitempty"`
	Provisional bool         `json:"provisional,omitempty"`
}

// MissionCard holds data for a Shadowraiders mission and its normalized reward.
type MissionCard struct {
	ID          string        `json:"id"`
	Name        string        `json:"name"`
	Tags        []string      `json:"tags"`
	Cost        int           `json:"cost,omitempty"`
	Reward      MissionReward `json:"reward"`
	Provisional bool          `json:"provisional,omitempty"`
}

type MissionReward struct {
	Medals int    `json:"medals,omitempty"`
	PawnID string `json:"pawnId,omitempty"`
}

// Mode is a playable game mode definition.
type Mode struct {
	BonusCounterSupply  *int        `json:"bonusCounterSupply,omitempty"`
	ID                  string      `json:"id"`
	Name                string      `json:"name"`
	Expansions          []Expansion `json:"expansions,omitempty"`
	Players             PlayerRange `json:"players"`
	AllowedPlayerCounts []int       `json:"allowedPlayerCounts,omitempty"`
	SourceID            string      `json:"sourceId,omitempty"`
	// Setup lists setup steps with a registered handler, in order (T-PLAY-004).
	Setup []string `json:"setup,omitempty"`
	// CentralCores are the Central Core blocks in play when the packs hold more than one.
	CentralCores []string `json:"centralCores,omitempty"`
	// NoBonusIcons: printed bonus corners form no icons (Shadowraiders p.8).
	NoBonusIcons   bool           `json:"noBonusIcons,omitempty"`
	ControlMarkers map[string]int `json:"controlMarkers"`
	MaxHandSize    int            `json:"maxHandSize,omitempty"`
	StartingHand   []int          `json:"startingHand,omitempty"`
	Win            []string       `json:"win,omitempty"`
	Lose           []string       `json:"lose,omitempty"`
	Notes          string         `json:"notes,omitempty"`
	Provisional    bool           `json:"provisional,omitempty"`
	// Components are the records a pack lends to the mode, by collection; a pack without an entry lends all of them
	// (Outbreak, p.35).
	Components map[string]map[string][]string `json:"components,omitempty"`
	// Starters "one-per-pack": every player starts with one starter of each pack in play (Strategic Alliance, p.42).
	Starters string `json:"starters,omitempty"`
	// Teams: two equal teams, one per pack, each sharing one marker supply (Cyber-Revolution, p.42).
	Teams bool `json:"teams,omitempty"`
	// MixedCounters: collected threat tokens add to the bonus counters instead of being all of them (Total War, p.39).
	MixedCounters bool       `json:"mixedCounters,omitempty"`
	Rival         *RivalRule `json:"rival,omitempty"`
}

// RivalRule holds an automated rival's printed numbers and components (Shadowraiders pp.26-38).
type RivalRule struct {
	Kind string `json:"kind"`
	// Markers are the Outbreak markers in play; for Chaos, the blocks that win the match.
	Markers int `json:"markers"`
	Hand    int `json:"hand"`
	// IceTokens is the ICE value of each Black ICE token.
	IceTokens []int `json:"iceTokens"`
	// Skulls and Reward are Chaos' Delete skulls and the medals for its capture.
	Skulls int `json:"skulls,omitempty"`
	Reward int `json:"reward,omitempty"`
	// Arm is the number of blocks between an Outbreak marker's start and the Core.
	Arm int `json:"arm,omitempty"`
}

// PlayerRange is a mode's supported player count.
type PlayerRange struct {
	Min int `json:"min"`
	Max int `json:"max"`
}

// GameData is the loaded, validated content the engine plays with.
type GameData struct {
	RegressionFixture string
	Blocks            []Block
	Pawns             []Pawn
	Cards             []ActionCard
	Mode              Mode
	ControlCards      []ControlCard
	Threats           []Threat
	Missions          []MissionCard
	Modes             []Mode
	// Layouts are the declared block layouts from spec/data/block-layouts.json.
	Layouts []BlockLayout
}

// BlockByID returns the block definition with the given id.
func (gd *GameData) BlockByID(id string) (*Block, bool) {
	for i := range gd.Blocks {
		if gd.Blocks[i].ID == id {
			return &gd.Blocks[i], true
		}
	}
	return nil, false
}

// CentralCore returns the single Central Core block definition.
func (gd *GameData) CentralCore() (*Block, bool) {
	for i := range gd.Blocks {
		if gd.Blocks[i].IsCentralCore {
			return &gd.Blocks[i], true
		}
	}
	return nil, false
}

// PawnByID returns the pawn definition with the given id.
func (gd *GameData) PawnByID(id string) (*Pawn, bool) {
	for i := range gd.Pawns {
		if gd.Pawns[i].ID == id {
			return &gd.Pawns[i], true
		}
	}
	return nil, false
}

// Player is a Zaibatsu — one participant.
type Player struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Color  string `json:"color"`
	PawnID string `json:"pawnId"`
	// Team is the pack whose starters this player's team controls, in a team mode.
	Team                 string   `json:"team,omitempty"`
	ControlMarkersTotal  int      `json:"controlMarkersTotal"`
	ControlMarkersPlaced int      `json:"controlMarkersPlaced"`
	BonusCounters        int      `json:"bonusCounters"`
	Hand                 []string `json:"hand"`
	MaxHandSize          int      `json:"maxHandSize"`
	// OncePerTurnUsed tracks abilities spent this turn (cleared each beginning phase).
	OncePerTurnUsed map[string]bool `json:"oncePerTurnUsed,omitempty"`
}

// MarkersRemaining is how many control markers the player has left to place.
func (p *Player) MarkersRemaining() int {
	return p.ControlMarkersTotal - p.ControlMarkersPlaced
}

// GameState is the full, replayable state of a game.
type UseMarker struct {
	Ability string `json:"ability"`
	Uses    int    `json:"uses"`
}
type NativeUseMarker struct {
	PawnID  string `json:"pawnId"`
	Ability string `json:"ability"`
	Uses    int    `json:"uses"`
}
type BlockSacrificeDecision struct {
	ID               string   `json:"id"`
	PlayerID         string   `json:"playerId"`
	CandidatePawnIDs []string `json:"candidatePawnIds"`
	Submitted        bool     `json:"submitted"`
	PawnID           string   `json:"pawnId,omitempty"`
	// Marker batches (Hacktivism, ADR-0039) list each player's placed Cybernet markers instead of pawns.
	CandidateMarkerIDs []string `json:"candidateMarkerIds,omitempty"`
	MarkerID           string   `json:"markerId,omitempty"`
}
type PendingBlockSacrifices struct {
	BlockID   string                   `json:"blockId"`
	Coord     Coord                    `json:"coord"`
	Decisions []BlockSacrificeDecision `json:"decisions"`
	// Kind is "marker" for a control-marker sacrifice batch; empty means pawns.
	Kind string `json:"kind,omitempty"`
}
type BlockDiscardDecision struct {
	ID        string   `json:"id"`
	PlayerID  string   `json:"playerId"`
	Amount    int      `json:"amount"`
	Submitted bool     `json:"submitted"`
	CardIDs   []string `json:"cardIds,omitempty"`
}
type PendingBlockDiscards struct {
	BlockID   string                 `json:"blockId"`
	Coord     Coord                  `json:"coord"`
	Decisions []BlockDiscardDecision `json:"decisions"`
}
type GameState struct {
	BonusCounterSupply     *int                    `json:"bonusCounterSupply,omitempty"`
	PendingBlockSacrifices *PendingBlockSacrifices `json:"pendingBlockSacrifices,omitempty"`
	PendingBlockDiscards   *PendingBlockDiscards   `json:"pendingBlockDiscards,omitempty"`
	ControlCardMarkers     []ControlCardMarker     `json:"controlCardMarkers,omitempty"`
	NativeUseMarkers       []NativeUseMarker       `json:"nativeUseMarkers,omitempty"`
	UnresolvedUseCards     []Attachment            `json:"unresolvedUseCards,omitempty"`
	AttachmentSerial       int                     `json:"attachmentSerial,omitempty"`
	OutOfGame              []string                `json:"outOfGame,omitempty"`
	// StartingRoll is the recorded starting-player roll when setup ran it (SR-SETUP-005, ADR-0033).
	StartingRoll *StartingRoll `json:"startingRoll,omitempty"`
	// ControlledBonusGrants records each controlledBonus counter currently held, by attachment instance (ADR-0036).
	ControlledBonusGrants []ControlledBonusGrant `json:"controlledBonusGrants,omitempty"`
	PendingEliminations   []PendingElimination   `json:"pendingEliminations,omitempty"`
	DecisionSerial        int                    `json:"decisionSerial,omitempty"`
	RulesVersion          string                 `json:"rulesVersion,omitempty"`
	Reserve               []string               `json:"reserve,omitempty"`
	PendingPhase          string                 `json:"pendingPhase,omitempty"`
	PendingEffects        []PendingEffect        `json:"pendingEffects,omitempty"`
	PendingChoice         *PendingChoice         `json:"pendingChoice,omitempty"`
	// EffectContinuations is the effect continuation stack (T-DATA-024), innermost frame last: the
	// remainder of the effect resolutions an open effect choice suspended. Empty unless an effect choice
	// opened inside a composer, a card trigger's effect list or a successful Icebreak.
	EffectContinuations []EffectContinuation `json:"effectContinuations,omitempty"`
	Players             []*Player            `json:"players"`
	CurrentPlayer       int                  `json:"currentPlayer"`
	Turn                int                  `json:"turn"`
	Phase               Phase                `json:"phase"`
	Deck                []string             `json:"deck"`
	Discard             []string             `json:"discard"`
	PlayedCards         []string             `json:"playedCards"`
	PlayedCardOwners    []string             `json:"playedCardOwners,omitempty"`
	ControlCards        []ControlCardState   `json:"controlCards,omitempty"`
	Threats             []ThreatOnBoard      `json:"threats,omitempty"`
	ThreatPile          []string             `json:"threatPile,omitempty"`
	ClearedEvents       []string             `json:"clearedEvents,omitempty"`
	// CollectedTokens are collected threat tokens in collection order: they are players' bonus counters until a
	// loss returns them to the pile (Shadowraiders p.5).
	CollectedTokens []string `json:"collectedTokens,omitempty"`
	// CompletedMissions are the completed Mission cards in front of their owners, in completion order, with the
	// control markers on them (Shadowraiders p.19).
	CompletedMissions []CompletedMission `json:"completedMissions,omitempty"`
	// PendingSetup holds the opening blocks still to place and the seat that places next (Shadowraiders p.7).
	PendingSetup *PendingSetup `json:"pendingSetup,omitempty"`
	// Rival is the automated rival of a solitaire mode (pp.26-38).
	Rival *RivalState `json:"rival,omitempty"`
	// MixedCounters: collected threat tokens add to the counter supply (Total War, p.39).
	MixedCounters bool `json:"mixedCounters,omitempty"`
	// AttackCredit is who made the attack being resolved, kept while a prevention decision holds one of its eliminations.
	AttackCredit   *AttackCredit        `json:"attackCredit,omitempty"`
	PendingAttack  *PendingAttack       `json:"pendingAttack,omitempty"`
	PendingThreats *PendingThreatCombat `json:"pendingThreats,omitempty"`
	BlockPile      []string             `json:"blockPile"`
	Cybernet       *Cybernet            `json:"cybernet"`
	// Eliminated holds pawn ids removed from the Cybernet. A Reboot re-enters one
	// at the Central Core under the rebooting player's control.
	Eliminated []string `json:"eliminated"`
	WinnerID   string   `json:"winnerId,omitempty"`
	RNG        *RNG     `json:"-"`
}

type PhaseEffect struct {
	Trigger    string `json:"trigger"`
	Kind       string `json:"kind"`
	Amount     int    `json:"amount,omitempty"`
	ThreatMode string `json:"threatMode,omitempty"`
}
type PendingEffect struct {
	PhaseEffect
	ID       string `json:"id"`
	PlayerID string `json:"playerId"`
	PawnID   string `json:"pawnId"`
	CardID   string `json:"cardId"`
	Source   string `json:"source,omitempty"`
	Scope    string `json:"scope,omitempty"`
	Target   string `json:"target,omitempty"`
	Optional bool   `json:"optional,omitempty"`
	// Chosen marks the effect the active player picked to resolve next (ADR-0029).
	Chosen bool `json:"chosen,omitempty"`
}
type EliminationPrevention struct {
	Kind string `json:"kind"`
}

type PendingElimination struct {
	ID       string `json:"id"`
	PawnID   string `json:"pawnId"`
	PlayerID string `json:"playerId"`
	Cause    string `json:"cause"`
}

type MovementOrigin struct {
	Coord   Coord  `json:"coord"`
	SpaceID string `json:"spaceId"`
}
type PendingMovement struct {
	Roll          []int          `json:"roll"`
	Budget        int            `json:"budget"`
	Origin        MovementOrigin `json:"origin"`
	MovementIndex int            `json:"movementIndex"`
	MovementKey   string         `json:"movementKey"`
	Stealth       bool           `json:"stealth"`
}

// EffectContinuation is one frame of the effect continuation stack (T-DATA-024): what remains of an effect
// resolution after a child suspended on an effect choice. Kind is "sequence" or "for-each" (Address is
// the composer's node address) or "card-effects" (Address is "card:<cardId>:<trigger>#/effects", the
// card's effect list for that trigger). Actor and Coord are the context the remainder resolves in. Next
// is the next step index (sequence), the next position in the trigger's effect list (card-effects) or
// the next entry of Iterations (for-each), which lists every iteration the for-each planned.
type EffectContinuation struct {
	Kind       string            `json:"kind"`
	Address    string            `json:"address"`
	Actor      string            `json:"actor"`
	Coord      *Coord            `json:"coord,omitempty"`
	Next       int               `json:"next"`
	Iterations []EffectIteration `json:"iterations,omitempty"`
}

// EffectIteration is one planned for-each iteration: the actor it binds and the step index it resolves.
type EffectIteration struct {
	Actor string `json:"actor"`
	Step  int    `json:"step"`
}

type PendingChoice struct {
	ID        string           `json:"id"`
	PlayerID  string           `json:"playerId"`
	Kind      string           `json:"kind"`
	EffectID  string           `json:"effectId"`
	PawnID    string           `json:"pawnId"`
	CardID    string           `json:"cardId"`
	Amount    int              `json:"amount,omitempty"`
	CardIDs   []string         `json:"cardIds,omitempty"`
	BlockID   string           `json:"blockId,omitempty"`
	SpaceID   string           `json:"spaceId,omitempty"`
	Reference *Coord           `json:"reference,omitempty"`
	Movement  *PendingMovement `json:"movement,omitempty"`
	// Icebreak is the failed Icebreak an open reroll decision holds (Arkadia).
	Icebreak *PendingIcebreak `json:"icebreak,omitempty"`
}

type PendingIcebreak struct {
	Faces    []int  `json:"faces"`
	Dice     int    `json:"dice"`
	Black    bool   `json:"black"`
	TargetID string `json:"targetId,omitempty"`
}

type RivalState struct {
	Kind string   `json:"kind"`
	Hand []string `json:"hand"`
	// Acting is set while the rival's turn runs, across the decisions it causes.
	Acting bool `json:"acting,omitempty"`
	// Chaos: its block, the blocks it controls, the Black ICE tokens on its megacard and those still face down.
	Coord   *Coord     `json:"coord,omitempty"`
	Markers []Coord    `json:"markers,omitempty"`
	Ice     []RivalIce `json:"ice,omitempty"`
	IcePile []int      `json:"icePile,omitempty"`
	// Steps taken by the Outbreak marker of each die value.
	Steps      []int  `json:"steps,omitempty"`
	CapturedBy string `json:"capturedBy,omitempty"`
	Medals     int    `json:"medals,omitempty"`
}

// RivalIce is a Black ICE token on a section of Chaos' megacard.
type RivalIce struct {
	Section string `json:"section"`
	Value   int    `json:"value"`
}

type PendingSetup struct {
	BlocksLeft int `json:"blocksLeft"`
	Seat       int `json:"seat"`
}

type AttackCredit struct {
	PlayerID string   `json:"playerId"`
	PawnIDs  []string `json:"pawnIds"`
}

type CompletedMission struct {
	CardID  string `json:"cardId"`
	OwnerID string `json:"ownerId"`
	Markers int    `json:"markers"`
}

type ThreatOnBoard struct {
	ID       string `json:"id"`
	ThreatID string `json:"threatId"`
	Coord    Coord  `json:"coord"`
	SpaceID  string `json:"spaceId"`
	Status   string `json:"status"`
}
type PendingAttack struct {
	PlayerID    string   `json:"playerId"`
	AttackerIDs []string `json:"attackerIds"`
	Coord       Coord    `json:"coord"`
	Roll        []int    `json:"roll"`
	// DieClasses is, per die, the target class it is limited to, or ""; nil when no die is limited.
	DieClasses []string `json:"dieClasses,omitempty"`
}
type PendingThreatCombat struct {
	Coord       Coord    `json:"coord"`
	AttackerIDs []string `json:"attackerIds"`
	Stage       string   `json:"stage"`
}

// CurrentPlayerPtr returns the player whose turn it is.
func (s *GameState) CurrentPlayerPtr() *Player {
	return s.Players[s.CurrentPlayer]
}

// PlayerByID returns the player with the given id, or nil.
func (s *GameState) PlayerByID(id string) *Player {
	for _, p := range s.Players {
		if p.ID == id {
			return p
		}
	}
	return nil
}

// ControlCardState places a physical card in a player control zone or the common area.
type ControlCardState struct {
	Subject CardSubject `json:"subject"`
	CardID  string      `json:"cardId"`
	OwnerID string      `json:"ownerId"`
	Zone    string      `json:"zone,omitempty"`
	// BonusPaid is the counters a player paid for the mercenary (Shadowraiders p.11).
	BonusPaid int `json:"bonusPaid,omitempty"`
}

// SacrificeAttack is an attached card's activated "Sacrifice this pawn: attack each pawn in this block" (Kamikaze,
// SR-CARD-030, provisional).
type SacrificeAttack struct {
	Skulls int `json:"skulls"`
}

// StartingRoll records the printed starting-player procedure (SR-SETUP-005, ADR-0033): every player rolls one die,
// the highest roll starts and play passes left. Players tied for the highest roll reroll among themselves until
// one is highest. Rounds holds one entry per table seat for each round; a seat that did not roll in a round holds 0.
// Start is the table seat that won; it becomes the first player.
type StartingRoll struct {
	Rounds [][]int `json:"rounds"`
	Start  int     `json:"start"`
}

// ControlledBonusGrant is one bonus counter a player holds because they control an attachment with controlledBonus
// (ADR-0036). InstanceID names the physical attachment; the grant ends when that player stops controlling it.
type ControlledBonusGrant struct {
	InstanceID string `json:"instanceId"`
	CardID     string `json:"cardId"`
	PlayerID   string `json:"playerId"`
}
