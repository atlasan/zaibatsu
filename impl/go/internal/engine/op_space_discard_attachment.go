package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect op space-discard-attachment (ADR-0027): a pawn stopping on the space may discard one of its
// attachments of the authored card type, or decline (Antro). Space-effect kind discard-attachment; it opens
// and answers choice space-discard (T-DATA-019).
// Catalog: spec/engine/ops.json (space-discard-attachment). Mirror: impl/ts/src/engine/op-space-discard-attachment.ts.
func init() {
	registerOp(OpDef{
		ID: "space-discard-attachment", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsPendingChoice,
		Params:   []string{"cardType", "optional", "scope"},
		Bindings: []OpBinding{{Surface: OpSurfaceSpaceEffect, Kind: "discard-attachment", Triggers: []string{"on-stop"}}},
		Resolve:  openSpaceDiscard,
		Choices:  map[string]OpChoice{"space-discard": {Responses: SpaceEffectResponses, Resolve: resolveSpaceDiscard}},
	})
}

// openSpaceDiscard opens the space-discard choice for the stopping pawn's controller, then lists its
// responses so invalid physical identities reject within the atomic command boundary.
func openSpaceDiscard(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
	s, stop := ctx.State, e.Space
	s.DecisionSerial++
	id := fmt.Sprintf("space-%d", s.DecisionSerial)
	coord := *ctx.Coord
	s.PendingChoice = &domain.PendingChoice{ID: id, PlayerID: ctx.Actor, Kind: "space-discard", EffectID: id, PawnID: stop.PawnID, BlockID: ctx.SourceID, SpaceID: stop.SpaceID, Reference: &coord}
	_, err := SpaceEffectResponses(s, ctx.Data)
	return nil, err
}

// resolveSpaceDiscard answers the open space-discard choice: decline, or discard the chosen physical
// attachment (with the cards in its granted slots) from the chosen pawn.
func resolveSpaceDiscard(ctx *OpContext, _ OpEffect, _ *domain.PendingChoice, a Action) (OpChoiceOutcome, error) {
	s, gd, events := ctx.State, ctx.Data, ctx.Events
	if a.CardID != "" || len(a.CardIDs) > 0 || a.PawnID != "" || len(a.TargetIDs) > 0 || a.Coord != nil || a.SpaceID != "" || len(a.Path) > 0 || a.SlotRef != "" || a.Joint || a.MovementIndex != 0 || a.Dir != 0 || a.Rotation != 0 || a.ExtraSkulls != 0 || a.ExtraRollDice != 0 {
		return OpChoiceOutcome{}, fmt.Errorf("choose only the current optional space response")
	}
	responses, err := SpaceEffectResponses(s, gd)
	if err != nil {
		return OpChoiceOutcome{}, err
	}
	var selected *Action
	for i := range responses {
		r := &responses[i]
		if r.OptionID == a.OptionID && r.TargetID == a.TargetID && r.AttachmentID == a.AttachmentID {
			selected = r
			break
		}
	}
	if selected == nil {
		return OpChoiceOutcome{}, fmt.Errorf("choose a current physical attachment or decline the space effect")
	}
	if selected.OptionID == "discard" {
		target := s.Cybernet.PawnByID(selected.TargetID)
		for i, a := range target.Attachments {
			if a.InstanceID == selected.AttachmentID {
				DiscardPawnAttachment(s, gd, target, i, events)
				break
			}
		}
	}
	return OpChoiceOutcome{}, nil
}
