package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect op discard-and-relocate (ADR-0027): discard the attachment and relocate its pawn to a chosen
// available space under the authored threat mode (Jetpack). Attach-phase kind discard-and-relocate; it opens
// a relocate-pawn choice whose destinations are PhaseChoiceTargets (T-DATA-017).
// Catalog: spec/engine/ops.json (discard-and-relocate). Mirror: impl/ts/src/engine/op-discard-and-relocate.ts.
func init() {
	registerOp(OpDef{
		ID: "discard-and-relocate", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsPendingChoice,
		Params:   []string{"threatMode"},
		Bindings: []OpBinding{{Surface: OpSurfaceAttachPhase, Kind: "discard-and-relocate", Triggers: []string{"begin-turn", "end-action"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			openPhaseChoice(ctx, e, "relocate-pawn")
			return nil, nil
		},
		Choices: map[string]OpChoice{"relocate-pawn": {Targets: PhaseChoiceTargets, Resolve: resolvePhaseRelocation}},
	})
}

func resolvePhaseRelocation(ctx *OpContext, e OpEffect, choice *domain.PendingChoice, a Action) (OpChoiceOutcome, error) {
	s, gd, events, effect := ctx.State, ctx.Data, ctx.Events, *e.Phase
	coord, spaceID := a.Coord, a.SpaceID
	if a.OptionID != "relocate" || coord == nil || spaceID == "" || len(a.CardIDs) > 0 {
		return OpChoiceOutcome{}, fmt.Errorf("choose one destination space for the relocation")
	}
	if effect.ThreatMode == "" && threatening(s, *coord) {
		return OpChoiceOutcome{}, fmt.Errorf("relocation versus threats interpretation is unresolved")
	}
	if err := CanEndOn(gd, s.Cybernet, *coord, spaceID, choice.PawnID); err != nil {
		return OpChoiceOutcome{}, err
	}
	pawn := s.Cybernet.PawnByID(choice.PawnID)
	if pawn == nil || pawn.OwnerID != choice.PlayerID {
		return OpChoiceOutcome{}, fmt.Errorf("the relocating pawn is unavailable")
	}
	if effect.ThreatMode != "placement" {
		preview := CloneState(s)
		discardPhaseSource(preview, gd, effect, &[]EngineEvent{})
		if err := MovementEntryError(gd, preview.Cybernet, choice.PawnID, pawn.Coord, *coord); err != nil {
			if effect.ThreatMode == "" {
				return OpChoiceOutcome{}, fmt.Errorf("relocation versus movement restrictions interpretation is unresolved")
			}
			return OpChoiceOutcome{}, err
		}
	}
	if effect.ThreatMode != "placement" {
		if err := SpaceStopError(s, gd, pawn.PawnID, SpaceRef{Coord: *coord, SpaceID: spaceID}); err != nil {
			return OpChoiceOutcome{}, err
		}
	}
	if effect.ThreatMode == "" {
		if placed := s.Cybernet.At(*coord); placed != nil {
			if b, ok := gd.BlockByID(placed.BlockID); ok {
				if sp := b.Space(spaceID); sp != nil && sp.Effect != nil {
					return OpChoiceOutcome{}, fmt.Errorf("relocation versus effect-space stopping is unresolved")
				}
			}
		}
	}
	outcome := OpChoiceOutcome{}
	if effect.ThreatMode == "normal-movement" && (pawn.Coord != *coord || pawn.SpaceID != spaceID) {
		outcome.StoppedPawn = choice.PawnID
	}
	discardPhaseSource(s, gd, effect, events)
	pawn.Coord = *coord
	pawn.SpaceID = spaceID
	copyCoord := *coord
	*events = append(*events, EngineEvent{Type: "pawn-relocated", PawnID: pawn.PawnID, Coord: &copyCoord, SpaceID: spaceID})
	if effect.ThreatMode == "normal-movement" {
		AwakenThreats(s, gd, pawn.PawnID, false)
	}
	return outcome, nil
}
