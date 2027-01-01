// Effect op discard-all-attachments (ADR-0027): every pawn in the Cybernet, in board order, discards all of its
// attached cards, the phase source included; paid counters return to each pawn's controller (Zero-Day Attack,
// beginning of the turn, SR-CARD-022; Formatting, on placement). Attach-phase and block kind discard-all-attachments.
// Catalog: spec/engine/ops.json (discard-all-attachments). Mirror: impl/go/internal/engine/op_discard_all_attachments.go.
import {defineOp} from "./ops-define.ts";
import {boardEffectMatches,detachAll} from "./board-effects.ts";

export const op=defineOp({
  id:"discard-all-attachments",status:"implemented",class:"primitive",suspends:"never",params:["text"],
  bindings:[{surface:"attach-phase",kind:"discard-all-attachments",triggers:["begin-turn"]},{surface:"block",kind:"discard-all-attachments",triggers:["inCybernet"]}],
  eligible:({block,effect})=>boardEffectMatches(block,effect,"inCybernet"),
  resolve:(ctx,e)=>{
    for(const pawn of ctx.state.cybernet.pawns)detachAll(ctx,pawn);
    return e.block?{kind:"discard-all-attachments"}:undefined;
  },
});
