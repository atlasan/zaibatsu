import {pawnById,type GameData,type GameState,type Pawn,type PendingEffect} from "../domain/types.ts";
import type {Action,EngineEvent} from "./index.ts";
import {boundOp,choiceOp} from "./ops-registry.ts";
import {phaseOpContext} from "./phase-effects.ts";

/**
 * Rejects unsupported native pawn phase effects before execution. The kind must have an op bound on the pawn-phase
 * surface (T-DATA-018); the other fields must equal the steal-random-card catalog params.
 */
export function validatePawnPhaseEffects(pawn:Pawn,gd:GameData,strict=false):void {
 if(strict && pawn.phaseEffects?.length)throw new Error("native phase-effect ordering is unresolved in official content");
 if((pawn.phaseEffects?.length??0)>1)throw new Error("unsupported multiple native pawn phase effects");
 for(const effect of pawn.phaseEffects??[]) {
  if(effect.trigger!=="begin-turn" || !boundOp("pawn-phase",effect.kind) || effect.amount!==1 || effect.scope!=="cybernet" || effect.target!=="another-pawn" || effect.optional!==true)throw new Error("unsupported native pawn phase effect");
  if(gd.controlCards?.filter(c=>c.subject.kind==="pawn" && c.subject.id===pawn.id).length!==1)throw new Error("native pawn phase effects require one physical control card");
 }
}

export function pawnPhaseEffects(s:GameState,gd:GameData,phase:"beginning"|"action"):PendingEffect[] {
 if(phase!=="beginning")return [];
 return s.cybernet.pawns.filter(p=>p.ownerId===s.players[s.currentPlayer]!.id).flatMap(placed=>{
  const pawn=pawnById(gd,placed.pawnId);if(!pawn)return [];validatePawnPhaseEffects(pawn,gd);
  return (pawn.phaseEffects??[]).map((e,i)=>({...e,id:`${s.turn}:${phase}:${placed.pawnId}:native:${i}`,playerId:placed.ownerId,pawnId:placed.pawnId,cardId:"",source:"pawn" as const}));
 });
}

export function pawnPhaseSourceAvailable(s:GameState,gd:GameData,e:PendingEffect):boolean {
 const placed=s.cybernet.pawnById(e.pawnId);
 return e.kind==="steal-random-card" && e.amount===1 && e.scope==="cybernet" && e.target==="another-pawn" && e.optional===true && !!placed && placed.ownerId===e.playerId && !!s.controlCards?.some(c=>c.subject.kind==="pawn" && c.subject.id===e.pawnId && c.zone==="control" && c.ownerId===e.playerId) && !!pawnById(gd,e.pawnId)?.phaseEffects?.some(p=>p.kind===e.kind && p.trigger===e.trigger);
}

/** Public eligible targets depend on pawn control and hand counts, never card identity. */
export function pawnTheftResponses(s:GameState,gd:GameData):Action[] {
 const choice=s.pendingChoice,e=s.pendingEffects?.[0];
 if(s.phase!=="beginning" || s.pendingPhase!=="beginning" || choice?.playerId!==s.players[s.currentPlayer]?.id || choice?.kind!=="steal-card" || e?.source!=="pawn" || choice.effectId!==e.id || !pawnPhaseSourceAvailable(s,gd,e))return [];
 const base={type:"resolve-choice" as const,choiceId:choice.id,playerId:choice.playerId};
 return [{...base,optionId:"skip"},...s.cybernet.pawns.filter(p=>p.pawnId!==choice.pawnId && pawnById(gd,p.pawnId) && s.players.some(owner=>owner.id===p.ownerId && owner.hand.length>0)).map(p=>({...base,optionId:"steal" as const,targetId:p.pawnId}))];
}

/**
 * The pawn-phase choice shell (T-DATA-018): checks the open choice is current and answered by the op bound to the
 * pending effect's kind, runs that op's OpChoice (steal-random-card answers steal-card) and retires the effect.
 * resolveOpChoice then resumes the phase. Mirror: ResolvePawnTheft in pawn_phase_effects.go.
 */
export function resolvePawnTheft(s:GameState,gd:GameData,a:Action,events:EngineEvent[]):void {
 const choice=s.pendingChoice,e=s.pendingEffects?.[0];
 if(!choice || a.choiceId!==choice.id || !e)throw new Error("unknown or stale pawn theft choice");
 const answered=choiceOp(choice.kind);
 if(!answered || e.source!=="pawn" || boundOp("pawn-phase",e.kind)!==answered.op || !pawnPhaseSourceAvailable(s,gd,e))throw new Error("unknown or stale pawn theft choice");
 answered.choice.resolve(phaseOpContext(s,gd,e,events),{phase:e},choice,a);
 delete s.pendingChoice;s.pendingEffects!.shift();
}
