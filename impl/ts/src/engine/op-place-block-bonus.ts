// Effect op place-block-bonus (ADR-0027): put one reserve bonus counter on the placed block.
// Catalog: spec/engine/ops.json (place-block-bonus). Mirror: impl/go/internal/engine/op_place_block_bonus.go.
import {defineOp} from "./ops-define.ts";
import {placeBlockBonus} from "./block-bonus.ts";

export const op=defineOp({
  id:"place-block-bonus",status:"implemented",
  bindings:[{surface:"block",kind:"place-block-bonus",triggers:["inCybernet"]}],
  resolve:(ctx)=>{placeBlockBonus(ctx.state,ctx.data,ctx.coord!,ctx.events);return {kind:"block-bonus"};},
});
