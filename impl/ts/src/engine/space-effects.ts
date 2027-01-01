import {attachedCard} from "./attached-card.ts";
import {blockById,playerById,type Block,type GameData,type GameState,type Space} from "../domain/types.ts";
import type {Coord} from "../domain/hex.ts";
import type {Action,EngineEvent} from "./index.ts";
import type {SpaceRef} from "./movement.ts";
import type {OpContext} from "./ops-define.ts";
import {boundOp,choiceOp} from "./ops-registry.ts";

/**
 * Rejects unsupported or malformed space stop effects. The kind must have an op bound on the space-effect surface
 * (T-DATA-019); the other fields must match the space-discard-attachment catalog params.
 */
export function validateSpaceEffects(block:Block,strict=false):void {
 for(const space of block.spaces??[]) {
  const effect=space.effect;
  if(effect && (space.type!=="effect" || !boundOp("space-effect",effect.kind) || !["add-on","gadget","weapon","armor","mission"].includes(effect.cardType) || effect.scope!=="cybernet" || effect.optional!==true)) throw new Error("unsupported or malformed optional space effect");
  // ADR-0043 settles Antro's target scope and stop timing, so official content accepts typed effect spaces; an
  // untyped one still needs source review.
  if(strict && !effect && space.type==="effect") throw new Error("an official effect space needs a typed stop effect");
 }
}

/** Public stop eligibility; neither the live pawn nor its RNG is changed. */
export function spaceStopError(s:GameState,gd:GameData,pawnId:string,destination?:SpaceRef):string|undefined {
 if(!s.rulesVersion || gd.regressionFixture) return;
 const pawn=s.cybernet.pawnById(pawnId);if(!pawn) return "the stopping pawn is unavailable";
 const coord=destination?.coord??pawn.coord,spaceId=destination?.spaceId??pawn.spaceId,placed=s.cybernet.at(coord),block=blockById(gd,placed?.blockId??""),space=block?.spaces?.find(sp=>sp.id===spaceId);
 if(!space?.effect && space?.type!=="effect") return;
 try {if(block)validateSpaceEffects(block);} catch(error) {return (error as Error).message;}
 if(!space?.effect) return "untyped effect space requires source review";
 // A threat on the block does not block the stop (ADR-0043): the optional space choice resolves first and the
 // threat combat the same stop awakened continues after it.
 if(s.pendingAttack) return "resolve the pending attack before stopping on an effect space";
}

function context(s:GameState,gd:GameData):{space:Space;pawnId:string} {
 const choice=s.pendingChoice,pawn=choice && s.cybernet.pawnById(choice.pawnId);
 if(choice?.kind!=="space-discard" || !pawn || pawn.ownerId!==choice.playerId || !choice.reference || pawn.coord.q!==choice.reference.q || pawn.coord.r!==choice.reference.r || pawn.spaceId!==choice.spaceId) throw new Error("the pending stopping pawn or effect space is unavailable");
 const block=blockById(gd,s.cybernet.at(pawn.coord)?.blockId??"");
 if(!block || block.id!==choice.blockId) throw new Error("the pending effect block is unavailable");
 validateSpaceEffects(block);const space=block.spaces!.find(sp=>sp.id===pawn.spaceId)!;
 if(!space?.effect) throw new Error("the pending space effect is unavailable");
 return {space,pawnId:pawn.pawnId};
}

export function spaceEffectResponses(s:GameState,gd:GameData):Action[] {
 const choice=s.pendingChoice;if(choice?.kind!=="space-discard") return [];
 const {space}=context(s,gd),base={type:"resolve-choice" as const,playerId:choice.playerId,choiceId:choice.id},responses:Action[]=[{...base,optionId:"skip"}],seen=new Set<string>();
 for(const pawn of s.cybernet.pawns) for(const attachment of pawn.attachments??[]) {
  if((attachedCard(gd,attachment)?.type??attachedCard(gd,attachment)?.attach?.slot)!==space.effect!.cardType) continue;
  if(!attachment.instanceId || seen.has(attachment.instanceId)) throw new Error("space effects require unique physical attachment ids");
  seen.add(attachment.instanceId);responses.push({...base,optionId:"discard",targetId:pawn.pawnId,attachmentId:attachment.instanceId});
 }
 return responses;
}

/** Called once after positive movement completes, never at intermediate or zero steps. */
export function offerSpaceEffect(s:GameState,gd:GameData,pawnId:string):void {
 if(!s.rulesVersion || gd.regressionFixture) return;
 const error=spaceStopError(s,gd,pawnId);if(error) throw new Error(error);
 const pawn=s.cybernet.pawnById(pawnId)!,block=blockById(gd,s.cybernet.at(pawn.coord)?.blockId??""),space=block?.spaces?.find(sp=>sp.id===pawn.spaceId);if(!space?.effect) return;
 if(s.pendingChoice || s.pendingBlockDiscards || !playerById(s,pawn.ownerId)) throw new Error("resolve pending work before offering a controlled space effect");
 // Surface hook (T-DATA-019): the stop effect resolves through the op bound to its kind, which opens its choice
 // (space-discard-attachment). validateSpaceEffects (via spaceStopError) already required the binding.
 const op=boundOp("space-effect",space.effect.kind);if(!op) throw new Error("unsupported or malformed optional space effect");
 // offerSpaceEffect has no event sink: a space-effect op emits nothing when it opens its choice.
 op.resolve(spaceOpContext(s,gd,block!.id,pawn.ownerId,pawn.coord,[]),{space:{effect:space.effect,pawnId,spaceId:pawn.spaceId}});
}

/**
 * The OpContext of a space stop effect (T-DATA-019): the block holding the space is the source, the stopping pawn's
 * controller the actor and the block coordinate (copied) the coordinate. Mirror: spaceOpContext in space_effects.go.
 */
function spaceOpContext(s:GameState,gd:GameData,blockId:string,actor:string,coord:Coord|undefined,events:EngineEvent[]):OpContext {
 return {state:s,data:gd,surface:"space-effect",trigger:"on-stop",sourceId:blockId,actor,...(coord?{coord:{...coord}}:{}),events};
}

/**
 * The space-effect choice shell (T-DATA-019): checks the open choice is current and answered by an op bound on
 * space-effect, runs that op's OpChoice (space-discard-attachment answers space-discard) and closes the choice.
 * resolveOpChoice then resumes the phase. Mirror: ResolveSpaceEffect in space_effects.go.
 */
export function resolveSpaceEffect(s:GameState,gd:GameData,a:Action,events:EngineEvent[]=[]):void {
 const choice=s.pendingChoice;
 if(!choice || a.choiceId!==choice.id) throw new Error("choose only the current optional space response");
 const answered=choiceOp(choice.kind);
 if(!answered || !answered.op.bindings.some(b=>b.surface==="space-effect")) throw new Error("choose only the current optional space response");
 const effect=blockById(gd,choice.blockId??"")?.spaces?.find(sp=>sp.id===choice.spaceId)?.effect;
 answered.choice.resolve(spaceOpContext(s,gd,choice.blockId??"",choice.playerId,choice.reference,events),{space:{...(effect?{effect}:{}),pawnId:choice.pawnId,spaceId:choice.spaceId??""}},choice,a);
 delete s.pendingChoice;
}
