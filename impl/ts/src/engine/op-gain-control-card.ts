// Effect op gain-control-card (ADR-0027): the block's controller takes the block's control card.
// Catalog: spec/engine/ops.json (gain-control-card). Mirror: impl/go/internal/engine/op_gain_control_card.go.
import {defineOp} from "./ops-define.ts";
import {gainBlockControlCard} from "./block-control-card.ts";

export const op=defineOp({
  id:"gain-control-card",status:"implemented",class:"primitive",suspends:"never",params:["text"],
  bindings:[{surface:"block",kind:"gain-control-card",triggers:["underControl"]}],
  resolve:(ctx,e)=>{gainBlockControlCard(ctx.state,ctx.coord!,ctx.events);return {kind:"block-control-card"};},
});
