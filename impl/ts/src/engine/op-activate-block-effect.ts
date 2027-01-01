// Effect op activate-block-effect (ADR-0027): discard the attachment carrying this phase effect, then activate the
// in-Cybernet effect of the block its pawn occupies (Deja Vu, beginning of the turn, SR-CARD-031). A block effect
// that needs a decision pauses the phase until it is answered. On Arms Industry whose counter was already placed it
// does nothing more (ADR-0045); the same holds for a block whose pawn cannot enter. Attach-phase kind activate-block-effect.
// Catalog: spec/engine/ops.json (activate-block-effect). Mirror: impl/go/internal/engine/op_activate_block_effect.go.
import {defineOp} from "./ops-define.ts";
import {applyBlockEffectForTrigger} from "./effects.ts";
import {discardSource} from "./phase-effects.ts";
import {blockBonusPlaced} from "./block-bonus.ts";
import {canEndOn} from "./movement.ts";
import {blockById,type GameData,type GameState} from "../domain/types.ts";
import type {Coord} from "../domain/hex.ts";

/** Whether the block places its printed pawn, but that one physical pawn is not in the reserve or its space is taken. */
function blockPawnSpent(s:GameState,gd:GameData,coord:Coord):boolean {
  const block=blockById(gd,s.cybernet.at(coord)?.blockId??""),effect=block?.effects?.inCybernet;
  if(typeof effect!=="object" || effect.kind!=="place-neutral-pawn")return false;
  const pawnId=effect.target??"",space=block!.spaces?.find(item=>item.type==="pawn" && item.pawnId===pawnId);
  return !s.reserve?.includes(pawnId) || !!space && !!canEndOn(gd,s.cybernet,coord,space.id,pawnId);
}

export const op=defineOp({
  id:"activate-block-effect",status:"implemented",class:"primitive",suspends:"never",params:[],
  bindings:[{surface:"attach-phase",kind:"activate-block-effect",triggers:["begin-turn"]}],
  resolve:(ctx,e)=>{
    const pawn=ctx.state.cybernet.pawnById(e.phase!.pawnId);
    discardSource(ctx.state,ctx.data,e.phase!,ctx.events);
    // Arms Industry's single counter is placed once per match; a re-activation adds nothing (ADR-0045).
    if(pawn && blockBonusPlaced(ctx.state,ctx.data,pawn.coord))return undefined;
    if(pawn && blockPawnSpent(ctx.state,ctx.data,pawn.coord))return undefined;
    return pawn?applyBlockEffectForTrigger(ctx.state,ctx.data,pawn.coord,"inCybernet",ctx.events):undefined;
  },
});
