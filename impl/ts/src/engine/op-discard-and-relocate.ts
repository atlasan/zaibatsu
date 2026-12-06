// Effect op discard-and-relocate (ADR-0027): discard the attachment and relocate its pawn to a chosen available
// space under the authored threat mode (Jetpack). Attach-phase kind discard-and-relocate; it opens a relocate-pawn
// choice whose destinations are phaseChoiceTargets (T-DATA-017).
// Catalog: spec/engine/ops.json (discard-and-relocate). Mirror: impl/go/internal/engine/op_discard_and_relocate.go.
import {defineOp,type OpChoiceOutcome,type OpContext,type OpEffect} from "./ops-define.ts";
import type {PendingChoice} from "../domain/types.ts";
import type {Action} from "./index.ts";
import {cloneGameState} from "./index.ts";
import {discardSource,openPhaseChoice,phaseChoiceTargets,threatening} from "./phase-effects.ts";
import {spaceStopError} from "./space-effects.ts";
import {canEndOn,movementEntryError} from "./movement.ts";
import {awakenThreats} from "./threats.ts";

function resolveRelocation(ctx:OpContext,e:OpEffect,choice:PendingChoice,a:Action):OpChoiceOutcome{
  const s=ctx.state,gd=ctx.data,events=ctx.events,effect=e.phase!,coord=a.coord,spaceId=a.spaceId;
  if (a.optionId !== "relocate" || !coord || !spaceId || a.cardIds?.length) throw new Error("choose one destination space for the relocation");
  if (!Number.isInteger(coord.q) || !Number.isInteger(coord.r)) throw new Error("relocation requires whole board coordinates");
  if (!effect.threatMode && threatening(s,coord)) throw new Error("relocation versus threats interpretation is unresolved");
  const capacity=canEndOn(gd,s.cybernet,coord,spaceId,choice.pawnId);
  if (capacity) throw new Error(capacity);
  const pawn=s.cybernet.pawnById(choice.pawnId);
  if (!pawn || pawn.ownerId!==choice.playerId) throw new Error("the relocating pawn is unavailable");
  if(effect.threatMode!=="placement") {
    const preview=cloneGameState(s);discardSource(preview,gd,effect,[]);
    const restriction=movementEntryError(gd,preview.cybernet,choice.pawnId,pawn.coord,coord);
    if(restriction) throw new Error(effect.threatMode?restriction:"relocation versus movement restrictions interpretation is unresolved");
  }
  const stopError=spaceStopError(s,gd,pawn.pawnId,{coord,spaceId});if(effect.threatMode!=="placement" && stopError) throw new Error(stopError);
  if(!effect.threatMode && gd.blocks.find(b=>b.id===s.cybernet.at(coord)?.blockId)?.spaces?.find(sp=>sp.id===spaceId)?.effect) throw new Error("relocation versus effect-space stopping is unresolved");
  const normalStop=effect.threatMode==="normal-movement" && (pawn.coord.q!==coord.q || pawn.coord.r!==coord.r || pawn.spaceId!==spaceId);
  discardSource(s,gd,effect,events);
  pawn.coord={...coord};pawn.spaceId=spaceId;
  events.push({type:"pawn-relocated",pawnId:pawn.pawnId,coord:{...coord},spaceId});
  if (effect.threatMode === "normal-movement") awakenThreats(s,gd,pawn.pawnId);
  return normalStop?{stoppedPawn:choice.pawnId}:{};
}

export const op=defineOp({
  id:"discard-and-relocate",status:"implemented",class:"primitive",suspends:"pending-choice",params:["threatMode"],
  bindings:[{surface:"attach-phase",kind:"discard-and-relocate",triggers:["begin-turn","end-action"]}],
  resolve:(ctx,e)=>{openPhaseChoice(ctx,e,"relocate-pawn");return undefined;},
  // targets is wrapped: an op module never reads an imported value at module top level (ADR-0027).
  choices:{"relocate-pawn":{targets:(s,gd)=>phaseChoiceTargets(s,gd),resolve:resolveRelocation}},
});
