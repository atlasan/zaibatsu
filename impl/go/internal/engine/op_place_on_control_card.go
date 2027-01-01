package engine

import "github.com/zaibatsu/zaibatsu-go/internal/domain"

// Effect op place-on-control-card (ADR-0027): gaining control of the pawn places its printed number of
// control markers on its physical control card, counting toward victory (Idoru one, Deviser C two). Control-marker kind place-on-control-card (T-DATA-022).
// Catalog: spec/engine/ops.json (place-on-control-card). Mirror: impl/ts/src/engine/op-place-on-control-card.ts.
func init() {
	registerOp(OpDef{
		ID: "place-on-control-card", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"amount"},
		Bindings: []OpBinding{{Surface: OpSurfaceControlMarker, Kind: "place-on-control-card", Triggers: []string{"on-control"}}},
		Resolve:  placeOnControlCard,
	})
}

// placeOnControlCard allocates the printed markers, or all that remain, of the new controller's markers to the pawn's
// control card and declares victory when that was the last one. GainPawnControl has already checked the single control card,
// the zone synchronization, the previous allocation and the controller's marker supply, and changed control.
func placeOnControlCard(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
	s, cardID := ctx.State, e.ControlMarker.CardID
	player := s.PlayerByID(ctx.Actor)
	amount := min(e.ControlMarker.Effect.Amount, player.MarkersRemaining())
	s.ControlCardMarkers = append(s.ControlCardMarkers, domain.ControlCardMarker{PlayerID: ctx.Actor, CardID: cardID, Amount: amount})
	player.ControlMarkersPlaced += amount
	event := EngineEvent{Type: "control-marker-placed", PlayerID: ctx.Actor, CardID: cardID, Element: "control-card", ElementID: cardID}
	if amount > 1 {
		event.Amount = amount
	}
	*ctx.Events = append(*ctx.Events, event)
	checkWin(s)
	return nil, nil
}
