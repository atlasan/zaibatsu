// Effect op activate-block-effect (ADR-0027): discard the attachment carrying this phase effect, then activate the
// in-Cybernet effect of the block its pawn occupies (Deja Vu, beginning of the turn, SR-CARD-031). A block effect
// that needs a decision pauses the phase until it is answered. On Arms Industry whose counter was already placed it
// does nothing more (ADR-0045). Attach-phase kind activate-block-effect.
// Catalog: spec/engine/ops.json (activate-block-effect). Mirror: impl/go/internal/engine/op_activate_block_effect.go.
import {defineOp} from "./ops-define.ts";
import {applyBlockEffectForTrigger} from "./effects.ts";
import {discardSource} from "./phase-effects.ts";
import {blockBonusPlaced} from "./block-bonus.ts";

export const op=defineOp({
  id:"activate-block-effect",status:"implemented",class:"primitive",suspends:"never",params:[],
  bindings:[{surface:"attach-phase",kind:"activate-block-effect",triggers:["begin-turn"]}],
  resolve:(ctx,e)=>{
    const pawn=ctx.state.cybernet.pawnById(e.phase!.pawnId);
    discardSource(ctx.state,ctx.data,e.phase!,ctx.events);
    // Arms Industry's single counter is placed once per match; a re-activation adds nothing (ADR-0045).
    if(pawn && blockBonusPlaced(ctx.state,ctx.data,pawn.coord))return undefined;
    return pawn?applyBlockEffectForTrigger(ctx.state,ctx.data,pawn.coord,"inCybernet",ctx.events):undefined;
  },
});
