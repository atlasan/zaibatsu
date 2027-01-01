// One repeated dice roll per turn for the holder of a control card that allows it (Arkadia, SH-BOARD-005). A roll that
// waits for an assignment or a path is repeated while it waits; a failed Icebreak waits for the decision itself.
// Mirror: impl/go/internal/engine/rerolls.go.
import {playerById,type GameData,type GameState} from "../domain/types.ts";
import type {Coord} from "../domain/hex.ts";
import type {Action,EngineEvent} from "./index.ts";
import {attackRoll} from "./combat.ts";
import {settleIcebreakReroll} from "./icebreaker.ts";

export function canReroll(s:GameState,gd:GameData,playerId:string):boolean {
  return !!s.rulesVersion && !playerById(s,playerId)?.oncePerTurnUsed.reroll && (s.controlCards??[]).some(card=>card.ownerId===playerId && card.zone==="control" && !!gd.controlCards?.find(def=>def.id===card.cardId)?.rerollPerTurn);
}
export function spendReroll(s:GameState,gd:GameData,playerId:string):void {
  if(!canReroll(s,gd,playerId)) throw new Error("no dice reroll is available this turn");
  playerById(s,playerId)!.oncePerTurnUsed.reroll=true;
}

/** Repeats the whole attack roll before its dice are assigned. */
export function rerollAttack(s:GameState,gd:GameData,playerId:string):{roll:number[]} {
  const attack=s.pendingAttack;
  if(!attack || attack.playerId!==playerId) throw new Error("no attack roll to repeat");
  spendReroll(s,gd,playerId);attack.roll=attackRoll(s.rng,attack.roll.length);
  return {roll:[...attack.roll]};
}

export function offerIcebreakReroll(s:GameState,gd:GameData,playerId:string,pawnId:string,coord:Coord,icebreak:{faces:number[];dice:number;black:boolean;targetId?:string}):boolean {
  if(!canReroll(s,gd,playerId)) return false;
  s.decisionSerial=(s.decisionSerial??0)+1;const id=`reroll-${s.decisionSerial}`;
  s.pendingChoice={id,playerId,kind:"icebreak-reroll",effectId:id,pawnId,cardId:"",reference:{...coord},icebreak};
  return true;
}
export function icebreakRerollResponses(s:GameState):Action[] {
  const choice=s.pendingChoice;
  if(choice?.kind!=="icebreak-reroll") return [];
  return (["reroll","keep"] as const).map(optionId=>({type:"resolve-choice",playerId:choice.playerId,choiceId:choice.id,optionId}));
}
export function resolveIcebreakReroll(s:GameState,gd:GameData,a:Action,events:EngineEvent[]):void {
  const choice=s.pendingChoice;
  if(choice?.kind!=="icebreak-reroll" || a.choiceId!==choice.id || !["reroll","keep"].includes(a.optionId??"")) throw new Error("repeat the Icebreaker roll or keep it");
  delete s.pendingChoice;
  let roll:number[]|undefined;
  if(a.optionId==="reroll") {
    spendReroll(s,gd,choice.playerId);roll=attackRoll(s.rng,choice.icebreak!.dice);
    events.push({type:"roll",playerId:choice.playerId,pawnId:choice.pawnId,roll:[...roll]});
  }
  settleIcebreakReroll(s,gd,choice,roll,events);
}
