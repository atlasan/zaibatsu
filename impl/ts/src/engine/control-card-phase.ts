// Control-card-phase surface (SR-BOARD-029): a held block control card's printed beginning-of-turn effect.
// Mirror: impl/go/internal/engine/control_card_phase.go.
import type {ControlCard,GameData,GameState,PendingEffect} from "../domain/types.ts";
import type {Action,EngineEvent} from "./index.ts";
import {boundOp,choiceOp} from "./ops-registry.ts";
import {phaseOpContext} from "./phase-effects.ts";

/** Rejects unsupported printed control-card phase effects: at most one, on a block control card, at the beginning of the turn, optional, with an op bound on the control-card-phase surface. */
export function validateControlCardPhaseEffects(card:ControlCard):void {
 const effects=card.phaseEffects??[];
 if(effects.length>1)throw new Error("unsupported multiple control-card phase effects");
 for(const e of effects)if(card.subject.kind!=="block" || e.trigger!=="begin-turn" || e.optional!==true || !boundOp("control-card-phase",e.kind))throw new Error("unsupported control-card phase effect");
}

/** Queues the beginning effects of the control cards the current player holds. */
export function controlCardPhaseEffects(s:GameState,gd:GameData,phase:"beginning"|"action"):PendingEffect[] {
 if(phase!=="beginning" || !s.rulesVersion)return [];
 const current=s.players[s.currentPlayer]!.id,out:PendingEffect[]=[];
 for(const held of s.controlCards??[]) {
  if(held.ownerId!==current || held.zone!=="control")continue;
  const def=gd.controlCards?.find(c=>c.id===held.cardId);
  for(const [i,e] of (def?.phaseEffects??[]).entries())if(e.trigger==="begin-turn")out.push({trigger:e.trigger,kind:e.kind,id:`${s.turn}:${phase}:${def!.id}:control:${i}`,playerId:current,pawnId:"",cardId:def!.id,source:"control-card",...(e.optional?{optional:true as const}:{})});
 }
 return out;
}

/** Whether the effect's player still holds the printed card. */
export function controlCardPhaseSourceAvailable(s:GameState,gd:GameData,e:PendingEffect):boolean {
 if(!(s.controlCards??[]).some(c=>c.cardId===e.cardId && c.ownerId===e.playerId && c.zone==="control"))return false;
 return (gd.controlCards?.find(c=>c.id===e.cardId)?.phaseEffects??[]).some(p=>p.kind===e.kind && p.trigger===e.trigger);
}

/** The control-card-phase choice shell: checks the open choice is current and answered by the op bound to the pending effect's kind, runs that op's OpChoice and retires the effect; resolveOpChoice then resumes the phase. */
export function resolveControlCardPhase(s:GameState,gd:GameData,a:Action,events:EngineEvent[]):void {
 const choice=s.pendingChoice,e=s.pendingEffects?.[0];
 if(!choice || a.choiceId!==choice.id || !e)throw new Error("unknown or stale control-card choice");
 const answered=choiceOp(choice.kind);
 if(!answered || e.source!=="control-card" || choice.effectId!==e.id || boundOp("control-card-phase",e.kind)!==answered.op || !controlCardPhaseSourceAvailable(s,gd,e))throw new Error("unknown or stale control-card choice");
 answered.choice.resolve(phaseOpContext(s,gd,e,events),{phase:e},choice,a);
 delete s.pendingChoice;s.pendingEffects!.shift();
}
