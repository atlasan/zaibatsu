// Effect op optional (ADR-0027, T-DATA-014): a composer that lets the context actor resolve one of its `options`
// effect nodes or decline. It opens a PendingChoice of kind "effect-choice" addressed by the node's own address; the
// responses are `skip` and `option:<index>` for every option whose `when` holds and whose demand the bonus reserve
// covers. With no option offered it resolves to undefined. Options must never suspend. Shared logic:
// effect-choice.ts. Catalog: spec/engine/ops.json (optional). Mirror: impl/go/internal/engine/op_optional.go.
import {defineOp} from "./ops-define.ts";
import {beginEffectChoice} from "./effect-choice.ts";

export const op=defineOp({
  id:"optional",status:"implemented",class:"composer",suspends:"pending-choice",params:["options"],
  nodeParams:["options"],
  bindings:[],
  resolve:(ctx,e)=>beginEffectChoice(ctx,e,"optional"),
});
