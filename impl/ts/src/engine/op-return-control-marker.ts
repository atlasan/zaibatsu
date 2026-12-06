// Effect op return-control-marker (ADR-0027): blocked until Cybernet marker removal is resolved (T-RULES-025).
// Catalog: spec/engine/ops.json (return-control-marker). Mirror: impl/go/internal/engine/op_return_control_marker.go.
import {defineOp} from "./ops-define.ts";

export const op=defineOp({
  id:"return-control-marker",status:"blocked",class:"primitive",suspends:"never",params:["amount","text"],
  bindings:[{surface:"block",kind:"return-control-marker",triggers:["inCybernet","underControl"]}],
  resolve:()=>{throw new Error("Cybernet marker removal is unresolved; Hacktivism remains provisional");},
});
