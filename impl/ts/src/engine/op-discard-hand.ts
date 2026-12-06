// Effect op discard-hand (ADR-0027): discard the controller's whole hand (Rootkit, end of the action phase).
// Attach-phase kind discard-hand (T-DATA-017).
// Catalog: spec/engine/ops.json (discard-hand). Mirror: impl/go/internal/engine/op_discard_hand.go.
import {defineOp} from "./ops-define.ts";

export const op=defineOp({
  id:"discard-hand",status:"implemented",class:"primitive",suspends:"never",params:[],
  bindings:[{surface:"attach-phase",kind:"discard-hand",triggers:["begin-turn","end-action"]}],
  resolve:(ctx)=>{
    const s=ctx.state,owner=s.players.find(p=>p.id===ctx.actor)!;
    for(const cardId of owner.hand) ctx.events.push({type:"card-discarded",cardId});
    s.discard.push(...owner.hand);owner.hand=[];
    return undefined;
  },
});
