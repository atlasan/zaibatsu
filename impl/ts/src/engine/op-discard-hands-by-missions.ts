// Effect op discard-hands-by-missions (ADR-0027): players with at least `markerThreshold` completed Mission cards discard their hands (Shooter).
// Catalog: spec/engine/ops.json (discard-hands-by-missions). Mirror: impl/go/internal/engine/op_discard_hands_by_missions.go.
import {defineOp} from "./ops-define.ts";
import {boardEffectMatches,discardHandsByMissions} from "./board-effects.ts";

export const op=defineOp({
  id:"discard-hands-by-missions",status:"implemented",class:"primitive",suspends:"never",params:["markerThreshold","text"],
  bindings:[{surface:"block",kind:"discard-hands-by-missions",triggers:["inCybernet"]}],
  eligible:({block,effect})=>boardEffectMatches(block,effect,"inCybernet"),
  resolve:(ctx,e)=>{discardHandsByMissions(ctx,e.block!.markerThreshold!);return {kind:"discard-hands-by-missions"};},
});
