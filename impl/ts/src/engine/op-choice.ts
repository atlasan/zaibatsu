// Effect op choice (ADR-0027, T-DATA-014): a composer that asks the context actor to pick one of its `options`
// effect nodes. It opens a PendingChoice of kind "effect-choice" addressed by the node's own address; the responses
// are `option:<index>` for every option whose `when` holds and whose demand the bonus reserve covers, and the choice
// cannot be declined. With no option offered it resolves to undefined. Options must never suspend. Shared logic:
// effect-choice.ts. Catalog: spec/engine/ops.json (choice). Mirror: impl/go/internal/engine/op_choice.go.
import {defineOp} from "./ops-define.ts";
import {beginEffectChoice} from "./effect-choice.ts";

export const op=defineOp({
  id:"choice",status:"implemented",class:"composer",suspends:"pending-choice",params:["options"],
  nodeParams:["options"],
  bindings:[],
  resolve:(ctx,e)=>beginEffectChoice(ctx,e,"choice"),
});
