// Effect op return-control-marker (ADR-0027, ADR-0039): every player with a placed control marker sacrifices one.
// Catalog: spec/engine/ops.json (return-control-marker). Mirror: impl/go/internal/engine/op_return_control_marker.go.
import {defineOp} from "./ops-define.ts";
import {beginMarkerSacrifices} from "./marker-sacrifices.ts";

export const op=defineOp({
  id:"return-control-marker",status:"implemented",class:"primitive",suspends:"batch",params:["amount","text"],
  bindings:[{surface:"block",kind:"return-control-marker",triggers:["inCybernet"]}],
  eligible:({effect})=>effect.amount===1,
  resolve:(ctx,e)=>{if(ctx.trigger==="underControl")throw new Error("unsupported control-marker sacrifice descriptor");beginMarkerSacrifices(ctx.state,ctx.data,ctx.coord!,e.block!);return {kind:"pending-sacrifice"};},
});
