// Effect op take-completed-mission (ADR-0027): the block's controller takes another player's completed Mission card and replaces its
// control markers with their own (NORAD). It opens choice take-mission (completed-missions.ts).
// Catalog: spec/engine/ops.json (take-completed-mission). Mirror: impl/go/internal/engine/op_take_completed_mission.go.
import {defineOp} from "./ops-define.ts";
import {beginTakeMission} from "./completed-missions.ts";

export const op=defineOp({
  id:"take-completed-mission",status:"implemented",class:"primitive",suspends:"pending-choice",params:["text"],
  bindings:[{surface:"block",kind:"take-completed-mission",triggers:["underControl"]}],
  resolve:(ctx)=>{beginTakeMission(ctx);return {kind:"take-completed-mission"};},
});
