// Effect op attack-pawn (ADR-0027): the source block's controller may attack one adjacent-block pawn.
// Catalog: spec/engine/ops.json (attack-pawn). Mirror: impl/go/internal/engine/op_attack_pawn.go.
import {defineOp} from "./ops-define.ts";
import {beginBlockAttack} from "./block-attacks.ts";

export const op=defineOp({
  id:"attack-pawn",status:"implemented",class:"primitive",suspends:"pending-choice",params:["amount","optional","scope","text"],
  bindings:[{surface:"block",kind:"attack-pawn",triggers:["underControl"]}],
  resolve:(ctx,e)=>{beginBlockAttack(ctx.state,ctx.data,ctx.coord!,e.block!);return {kind:"pending-block-attack"};},
});
