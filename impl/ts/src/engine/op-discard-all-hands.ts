// Effect op discard-all-hands (ADR-0027): discard the attachment carrying this phase effect, then every player,
// in seat order, discards their whole hand (Financial Crisis, beginning of the turn, SR-CARD-022).
// Attach-phase kind discard-all-hands. Catalog: spec/engine/ops.json (discard-all-hands).
// Mirror: impl/go/internal/engine/op_discard_all_hands.go.
import {defineOp} from "./ops-define.ts";
import {discardSource} from "./phase-effects.ts";

export const op=defineOp({
  id:"discard-all-hands",status:"implemented",class:"primitive",suspends:"never",params:[],
  bindings:[{surface:"attach-phase",kind:"discard-all-hands",triggers:["begin-turn"]}],
  resolve:(ctx,e)=>{
    const s=ctx.state;discardSource(s,ctx.data,e.phase!,ctx.events);
    for(const p of s.players){for(const cardId of p.hand)ctx.events.push({type:"card-discarded",playerId:p.id,cardId});s.discard.push(...p.hand);p.hand=[];}
    return undefined;
  },
});
