// Effect op sacrifice-and-draw (ADR-0027): sacrifice the pawn, then its controller draws `amount` action cards,
// recycling the discard when the deck runs out (Electric Sheep). Attach-phase kind sacrifice-and-draw (T-DATA-017).
// Catalog: spec/engine/ops.json (sacrifice-and-draw). Mirror: impl/go/internal/engine/op_sacrifice_and_draw.go.
import {defineOp} from "./ops-define.ts";
import {draw} from "./deck.ts";
import {sacrifice} from "./phase-effects.ts";

export const op=defineOp({
  id:"sacrifice-and-draw",status:"implemented",class:"primitive",suspends:"never",params:["amount"],
  bindings:[{surface:"attach-phase",kind:"sacrifice-and-draw",triggers:["begin-turn","end-action"]}],
  resolve:(ctx,e)=>{
    const s=ctx.state,effect=e.phase!,owner=s.players.find(p=>p.id===ctx.actor)!;
    sacrifice(s,ctx.data,effect.pawnId,ctx.events);
    for (let index = 0; index < effect.amount!; index++) {
      const cardId = draw(s);
      if (cardId === undefined) break;
      owner.hand.push(cardId);ctx.events.push({type:"draw",playerId:owner.id,cardId});
    }
    return undefined;
  },
});
