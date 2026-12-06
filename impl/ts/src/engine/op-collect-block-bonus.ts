// Effect op collect-block-bonus (ADR-0027): the controller collects the block's physical bonus counter once.
// Catalog: spec/engine/ops.json (collect-block-bonus). Mirror: impl/go/internal/engine/op_collect_block_bonus.go.
import {defineOp} from "./ops-define.ts";
import {collectBlockBonus} from "./block-bonus.ts";

export const op=defineOp({
  id:"collect-block-bonus",status:"implemented",class:"primitive",suspends:"never",params:["text"],
  bindings:[{surface:"block",kind:"collect-block-bonus",triggers:["underControl"]}],
  resolve:(ctx)=>{collectBlockBonus(ctx.state,ctx.data,ctx.coord!,ctx.events);return {kind:"block-bonus"};},
});
