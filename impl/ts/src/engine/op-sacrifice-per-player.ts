// Effect op sacrifice-per-player (ADR-0027): each qualifying player must sacrifice one controlled pawn.
// Catalog: spec/engine/ops.json (sacrifice-per-player). Mirror: impl/go/internal/engine/op_sacrifice_per_player.go.
import {defineOp} from "./ops-define.ts";
import {beginBlockSacrifices} from "./block-sacrifices.ts";

export const op=defineOp({
  id:"sacrifice-per-player",status:"implemented",
  bindings:[{surface:"block",kind:"sacrifice-per-player",triggers:["inCybernet"]}],
  resolve:(ctx,e)=>{beginBlockSacrifices(ctx.state,ctx.data,ctx.coord!,e.block!);return {kind:"pending-sacrifice"};},
});
