// Effect op place-additional-control-marker (ADR-0027): the new controller places one more marker on the block.
// Catalog: spec/engine/ops.json (place-additional-control-marker). Mirror: impl/go/internal/engine/op_place_additional_control_marker.go.
import {defineOp} from "./ops-define.ts";
import {placeAdditionalControlMarker} from "./block-extra-markers.ts";

export const op=defineOp({
  id:"place-additional-control-marker",status:"implemented",class:"primitive",suspends:"never",params:["amount","text"],
  bindings:[{surface:"block",kind:"place-additional-control-marker",triggers:["underControl"]}],
  resolve:(ctx,e)=>{placeAdditionalControlMarker(ctx.state,ctx.coord!,e.block!,ctx.events);return {kind:"extra-control-marker"};},
});
