// Effect op discard-all-attachments (ADR-0027): every pawn in the Cybernet, in board order, discards all of its
// attached cards, the phase source included; paid counters return to each pawn's controller (Zero-Day Attack,
// beginning of the turn, SR-CARD-022). Attach-phase kind discard-all-attachments.
// Catalog: spec/engine/ops.json (discard-all-attachments). Mirror: impl/go/internal/engine/op_discard_all_attachments.go.
import {defineOp} from "./ops-define.ts";
import {discardAttachments} from "./attach.ts";

export const op=defineOp({
  id:"discard-all-attachments",status:"implemented",class:"primitive",suspends:"never",params:[],
  bindings:[{surface:"attach-phase",kind:"discard-all-attachments",triggers:["begin-turn"]}],
  resolve:(ctx)=>{
    for(const pob of ctx.state.cybernet.pawns){
      const cards=(pob.attachments??[]).map(a=>a.cardId);discardAttachments(ctx.state,pob);
      for(const cardId of cards)ctx.events.push({type:"card-discarded",pawnId:pob.pawnId,cardId});
    }
    return undefined;
  },
});
