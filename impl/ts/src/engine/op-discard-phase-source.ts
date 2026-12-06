// Effect op discard-phase-source (ADR-0027): discard the attachment that carries this phase effect from its pawn,
// refunding paid counters (Selective Disclosure). Attach-phase kind discard-self (T-DATA-017).
// Catalog: spec/engine/ops.json (discard-phase-source). Mirror: impl/go/internal/engine/op_discard_phase_source.go.
import {defineOp} from "./ops-define.ts";
import {discardSource} from "./phase-effects.ts";

export const op=defineOp({
  id:"discard-phase-source",status:"implemented",class:"primitive",suspends:"never",params:[],
  bindings:[{surface:"attach-phase",kind:"discard-self",triggers:["begin-turn","end-action"]}],
  resolve:(ctx,e)=>{discardSource(ctx.state,ctx.data,e.phase!,ctx.events);return undefined;},
});
