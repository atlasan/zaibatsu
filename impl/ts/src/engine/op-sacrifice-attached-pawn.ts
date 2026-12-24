// Effect op sacrifice-attached-pawn (ADR-0027): sacrifice the pawn carrying the attachment whose phase effect this
// is; elimination cleanup discards its attachments, the source included (Berserker, beginning of the turn,
// SR-CARD-026). Attach-phase kind sacrifice-self.
// Catalog: spec/engine/ops.json (sacrifice-attached-pawn). Mirror: impl/go/internal/engine/op_sacrifice_attached_pawn.go.
import {defineOp} from "./ops-define.ts";
import {sacrifice} from "./phase-effects.ts";

export const op=defineOp({
  id:"sacrifice-attached-pawn",status:"implemented",class:"primitive",suspends:"never",params:[],
  bindings:[{surface:"attach-phase",kind:"sacrifice-self",triggers:["begin-turn"]}],
  resolve:(ctx,e)=>{sacrifice(ctx.state,ctx.data,e.phase!.pawnId,ctx.events);return undefined;},
});
