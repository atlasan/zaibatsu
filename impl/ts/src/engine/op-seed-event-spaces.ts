// Effect op seed-event-spaces (ADR-0027): a threat token goes on every empty event space in the Cybernet (Edgezone).
// Catalog: spec/engine/ops.json (seed-event-spaces). Mirror: impl/go/internal/engine/op_seed_event_spaces.go.
import {defineOp} from "./ops-define.ts";
import {boardEffectMatches,seedEventSpaces} from "./board-effects.ts";

export const op=defineOp({
  id:"seed-event-spaces",status:"implemented",class:"primitive",suspends:"never",params:["text"],
  bindings:[{surface:"block",kind:"seed-event-spaces",triggers:["inCybernet"]}],
  eligible:({block,effect})=>boardEffectMatches(block,effect,"inCybernet"),
  resolve:(ctx)=>{
    const placed=seedEventSpaces(ctx.state,ctx.data,ctx.state.cybernet.blocks.map(b=>b.coord));
    if(placed)ctx.events.push({type:"threats-placed",amount:placed,element:"block",elementId:ctx.sourceId});
    return {kind:"seed-event-spaces"};
  },
});
