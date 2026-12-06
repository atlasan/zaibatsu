// Effect op sacrifice-per-player (ADR-0027): each qualifying player must sacrifice one controlled pawn.
// Catalog: spec/engine/ops.json (sacrifice-per-player). Mirror: impl/go/internal/engine/op_sacrifice_per_player.go.
import {defineOp} from "./ops-define.ts";
import {beginBlockSacrifices} from "./block-sacrifices.ts";

export const op=defineOp({
  id:"sacrifice-per-player",status:"implemented",class:"primitive",suspends:"batch",params:["amount","minimumControlledPawns","text"],
  bindings:[{surface:"block",kind:"sacrifice-per-player",triggers:["inCybernet"]}],
  // T-DATA-006: search clause moved verbatim from the supportsSearchBlockEffect whitelist.
  eligible:({effect})=>effect.amount===1 && Number.isInteger(effect.minimumControlledPawns) && effect.minimumControlledPawns!>=1 && effect.target===undefined,
  resolve:(ctx,e)=>{beginBlockSacrifices(ctx.state,ctx.data,ctx.coord!,e.block!);return {kind:"pending-sacrifice"};},
});
