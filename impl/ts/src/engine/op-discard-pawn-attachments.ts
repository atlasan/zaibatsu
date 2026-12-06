// Effect op discard-pawn-attachments (ADR-0027): the controller picks a pawn whose attachments are all discarded.
// Catalog: spec/engine/ops.json (discard-pawn-attachments). Mirror: impl/go/internal/engine/op_discard_pawn_attachments.go.
import {defineOp} from "./ops-define.ts";
import {beginBlockDetach} from "./block-detach.ts";

export const op=defineOp({
  id:"discard-pawn-attachments",status:"implemented",class:"primitive",suspends:"pending-choice",params:["scope","text"],
  bindings:[{surface:"block",kind:"discard-pawn-attachments",triggers:["underControl"]}],
  resolve:(ctx)=>{beginBlockDetach(ctx.state,ctx.data,ctx.coord!);return {kind:"pending-block-detach"};},
});
