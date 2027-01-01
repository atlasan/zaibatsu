// Effect op draw-cards (ADR-0027): every player draws `amount` cards, or the controller draws `amount` for each pawn they control in the
// Cybernet (Akasen, Senso-Red).
// Catalog: spec/engine/ops.json (draw-cards). Mirror: impl/go/internal/engine/op_draw_cards.go.
import {defineOp} from "./ops-define.ts";
import {boardEffectMatches,drawForPlayer,fromActivePlayer,pawnsMatching} from "./board-effects.ts";

export const op=defineOp({
  id:"draw-cards",status:"implemented",class:"primitive",suspends:"never",params:["amount","scope","text"],
  bindings:[{surface:"block",kind:"draw-cards",triggers:["inCybernet","underControl"]}],
  eligible:({block,effect})=>boardEffectMatches(block,effect,"inCybernet"),
  resolve:(ctx,e)=>{
    const amount=e.block!.amount!;
    if(e.block!.scope==="all-players")for(const p of fromActivePlayer(ctx.state))drawForPlayer(ctx,p.id,amount);
    else drawForPlayer(ctx,ctx.actor,amount*pawnsMatching(ctx.state,ctx.data,{scope:"controlled-pawns"}).filter(p=>p.ownerId===ctx.actor).length);
    return {kind:"draw-cards"};
  },
});
