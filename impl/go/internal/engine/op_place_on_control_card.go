package engine

import "github.com/zaibatsu/zaibatsu-go/internal/domain"

// Effect op place-on-control-card (ADR-0027): gaining control of the pawn places one control marker on its
// physical control card, counting toward victory (Idoru). Control-marker kind place-on-control-card (T-DATA-022).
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

// placeOnControlCard allocates one of the new controller's markers to the pawn's control card and declares
// victory when it was that player's last marker. GainPawnControl has already checked the single control card,
// the zone synchronization, the previous allocation and the controller's marker supply, and changed control.
func placeOnControlCard(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
	s, cardID := ctx.State, e.ControlMarker.CardID
	s.ControlCardMarkers = append(s.ControlCardMarkers, domain.ControlCardMarker{PlayerID: ctx.Actor, CardID: cardID, Amount: 1})
	s.PlayerByID(ctx.Actor).ControlMarkersPlaced++
	*ctx.Events = append(*ctx.Events, EngineEvent{Type: "control-marker-placed", PlayerID: ctx.Actor, CardID: cardID, Element: "control-card", ElementID: cardID})
	checkWin(s)
	return nil, nil
}
