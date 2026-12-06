// Effect op controller-core (ADR-0027): the controller may use the block's special space as a Core.
// Catalog: spec/engine/ops.json (controller-core). Mirror: impl/go/internal/engine/op_controller_core.go.
import {defineOp} from "./ops-define.ts";

export const op=defineOp({
  id:"controller-core",status:"implemented",class:"primitive",suspends:"never",params:["target","text"],
  bindings:[{surface:"block",kind:"controller-core",triggers:["underControl"]}],
  resolve:()=>({kind:"controller-core"}),
});
