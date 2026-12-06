package engine

import (
	"fmt"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

type BlockEffectTrigger string

const (
	BlockEffectInCybernet   BlockEffectTrigger = "inCybernet"
	BlockEffectUnderControl BlockEffectTrigger = "underControl"
)

type EffectResolution struct {
	PlayerIDs []string            `json:"playerIds,omitempty"`
	Kind      string              `json:"kind"`
	Result    *DeleteAreaResult   `json:"result,omitempty"`
	Pawn      *domain.PawnOnBoard `json:"pawn,omitempty"`
	PlayerID  string              `json:"playerId,omitempty"`
	Amount    int                 `json:"amount,omitempty"`
}

func placePawnEffect(s *domain.GameState, gd *domain.GameData, playerID string, coord domain.Coord, pawnID string) (*EffectResolution, error) {
	if s.RulesVersion != "" && containsString(s.OutOfGame, pawnID) {
		return nil, nil
	}
	if pawnID == "" || s.PlayerByID(playerID) == nil {
		return nil, nil
	}
	if _, ok := gd.PawnByID(pawnID); !ok || s.Cybernet.PawnByID(pawnID) != nil {
		return nil, nil
	}
	spaceID := firstOpenSpace(gd, s.Cybernet, coord, pawnID)
	if spaceID == "" {
		return nil, nil
	}
	for i, eliminatedID := range s.Eliminated {
		if eliminatedID == pawnID {
			s.Eliminated = append(s.Eliminated[:i], s.Eliminated[i+1:]...)
			break
		}
	}
	pawn := &domain.PawnOnBoard{PawnID: pawnID, OwnerID: playerID, Coord: coord, SpaceID: spaceID}
	for i, id := range s.Reserve {
		if id == pawnID {
			s.Reserve = append(s.Reserve[:i], s.Reserve[i+1:]...)
			break
		}
	}
	s.Cybernet.PlacePawn(pawn)
	if err := GainPawnControl(s, gd, pawnID, playerID); err != nil {
		return nil, err
	}
	return &EffectResolution{Kind: "place-pawn", Pawn: pawn}, nil
}

// applyTypedBlockEffect dispatches a typed block effect through the op registry (ADR-0027).
// A kind with no bound op (reserved or unknown) fails closed (T-DATA-009); NewGame already
// rejects it in content, so this guards direct callers.
func applyTypedBlockEffect(s *domain.GameState, gd *domain.GameData, coord domain.Coord, trigger BlockEffectTrigger, effect *domain.BlockEffect, sinks ...*[]EngineEvent) (*EffectResolution, error) {
	if effect == nil {
		return nil, nil
	}
	op := boundOp(OpSurfaceBlock, effect.Kind)
	if op == nil {
		return nil, fmt.Errorf("unsupported block effect %q", effect.Kind)
	}
	ctx := &OpContext{State: s, Data: gd, Surface: OpSurfaceBlock, Trigger: string(trigger), Coord: &coord, Events: phaseEventSink(sinks)}
	if placed := s.Cybernet.At(coord); placed != nil {
		ctx.SourceID, ctx.Actor = placed.BlockID, placed.OwnerID
	}
	return op.Resolve(ctx, OpEffect{Block: effect})
}

func PlaceNeutralPawn(s *domain.GameState, gd *domain.GameData, coord domain.Coord, pawnID string) (*EffectResolution, error) {
	if s.RulesVersion == "" {
		return nil, fmt.Errorf("neutral block placement requires source rules")
	}
	var spaces []domain.Space
	if placed := s.Cybernet.At(coord); placed != nil {
		if block, ok := gd.BlockByID(placed.BlockID); ok {
			for _, space := range block.Spaces {
				if space.Type == "pawn" && space.PawnID == pawnID {
					spaces = append(spaces, space)
				}
			}
		}
	}
	if _, ok := gd.PawnByID(pawnID); pawnID == "" || !ok || len(spaces) != 1 {
		return nil, fmt.Errorf("neutral placement requires one matching printed pawn space and a known pawn")
	}
	if s.Cybernet.PawnByID(pawnID) != nil || !containsString(s.Reserve, pawnID) || containsString(s.Eliminated, pawnID) || containsString(s.OutOfGame, pawnID) {
		return nil, fmt.Errorf("neutral placement requires the physical pawn in reserve")
	}
	cards := []domain.ControlCardState{}
	for _, card := range s.ControlCards {
		if card.Subject.Kind == "pawn" && card.Subject.ID == pawnID {
			cards = append(cards, card)
		}
	}
	if len(cards) != 1 || cards[0].OwnerID != "" || cards[0].Zone != "common" {
		return nil, fmt.Errorf("neutral placement requires its physical control card in the common area")
	}
	if err := CanEndOn(gd, s.Cybernet, coord, spaces[0].ID, pawnID); err != nil {
		return nil, err
	}
	pawn := &domain.PawnOnBoard{PawnID: pawnID, Coord: coord, SpaceID: spaces[0].ID}
	kept := []string{}
	for _, id := range s.Reserve {
		if id != pawnID {
			kept = append(kept, id)
		}
	}
	s.Reserve = kept
	s.Cybernet.PlacePawn(pawn)
	SetPawnControl(s, pawnID, "")
	return &EffectResolution{Kind: "place-pawn", Pawn: pawn}, nil
}

func ApplyBlockEffect(s *domain.GameState, gd *domain.GameData, coord domain.Coord, effect *domain.BlockEffect, sinks ...*[]EngineEvent) (*EffectResolution, error) {
	return applyBlockEffectAt(s, gd, coord, "", effect, sinks...)
}

// applyBlockEffectAt is ApplyBlockEffect with the slot that triggered it ("" for a direct call).
func applyBlockEffectAt(s *domain.GameState, gd *domain.GameData, coord domain.Coord, trigger BlockEffectTrigger, effect *domain.BlockEffect, sinks ...*[]EngineEvent) (*EffectResolution, error) {
	if effect == nil || effect.Kind == "" {
		return nil, nil
	}
	return applyTypedBlockEffect(s, gd, coord, trigger, effect, sinks...)
}

func ApplyBlockEffectForTrigger(s *domain.GameState, gd *domain.GameData, coord domain.Coord, trigger BlockEffectTrigger, sinks ...*[]EngineEvent) (*EffectResolution, error) {
	placed := s.Cybernet.At(coord)
	if placed == nil {
		return nil, nil
	}
	block, ok := gd.BlockByID(placed.BlockID)
	if !ok {
		return nil, nil
	}
	switch trigger {
	case BlockEffectInCybernet:
		return applyBlockEffectAt(s, gd, coord, trigger, block.Effects.InCybernet, sinks...)
	case BlockEffectUnderControl:
		return applyBlockEffectAt(s, gd, coord, trigger, block.Effects.UnderControl, sinks...)
	default:
		return nil, nil
	}
}

func cardEffectsForTrigger(gd *domain.GameData, cardID, trigger string) []domain.CardEffect {
	card := cardByID(gd, cardID)
	if card == nil {
		return nil
	}
	out := []domain.CardEffect{}
	for _, effect := range card.Effects {
		effectTrigger := effect.Trigger
		if effectTrigger == "" {
			effectTrigger = "on-play"
		}
		if effectTrigger == trigger {
			out = append(out, effect)
		}
	}
	return out
}

// applyCardEffect dispatches one authored card effect through the op registry (ADR-0027).
// A delegated kind (gain-target-control, resolved by attach.go) is skipped; any other kind with no
// bound op (reserved or unknown) fails closed (T-DATA-009).
func applyCardEffect(s *domain.GameState, gd *domain.GameData, playerID, cardID, trigger string, coord *domain.Coord, effect domain.CardEffect) (*EffectResolution, error) {
	op := boundOp(OpSurfaceCard, effect.Kind)
	if op == nil {
		if delegatedOpKinds[opBindingKey{OpSurfaceCard, effect.Kind}] != "" {
			return nil, nil
		}
		return nil, fmt.Errorf("unsupported card effect %q", effect.Kind)
	}
	ctx := &OpContext{State: s, Data: gd, Surface: OpSurfaceCard, Trigger: trigger, SourceID: cardID, Actor: playerID, Coord: coord, Events: phaseEventSink(nil)}
	return op.Resolve(ctx, OpEffect{Card: &effect})
}

func ApplyCardEffectsForTrigger(s *domain.GameState, gd *domain.GameData, playerID, cardID, trigger string, coord *domain.Coord) ([]*EffectResolution, error) {
	effects := cardEffectsForTrigger(gd, cardID, trigger)
	out := make([]*EffectResolution, 0, len(effects))
	for _, effect := range effects {
		resolution, err := applyCardEffect(s, gd, playerID, cardID, trigger, coord, effect)
		if err != nil {
			return nil, err
		}
		if resolution != nil {
			out = append(out, resolution)
		}
	}
	return out, nil
}
