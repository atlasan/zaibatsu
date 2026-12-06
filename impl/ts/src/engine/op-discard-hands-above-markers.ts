// Effect op discard-hands-above-markers (ADR-0027): players above the marker threshold discard their hands.
// Catalog: spec/engine/ops.json (discard-hands-above-markers). Mirror: impl/go/internal/engine/op_discard_hands_above_markers.go.
import {defineOp} from "./ops-define.ts";
import {discardHandsAboveMarkers} from "./block-hand-discards.ts";

export const op=defineOp({
  id:"discard-hands-above-markers",status:"implemented",class:"primitive",suspends:"never",params:["markerThreshold","text"],
  bindings:[{surface:"block",kind:"discard-hands-above-markers",triggers:["underControl"]}],
  resolve:(ctx,e)=>{discardHandsAboveMarkers(ctx.state,ctx.data,ctx.coord!,e.block!,ctx.events);return {kind:"marker-hand-discard"};},
});
