import {attachedCard} from "./attached-card.ts";
import type {Attachment} from "../domain/pawn_board.ts";
import {pawnById,playerById,type GameData,type GameState} from "../domain/types.ts";
import {availableBonusCounters} from "./bonus-pool.ts";
import {loseCounters} from "./board-effects.ts";
import type {EngineEvent} from "./index.ts";
import {newAttachmentInstance} from "./use-markers.ts";

/**
 * Keeps controlledBonus counters in step with who controls each attachment (SR-CARD-006, ADR-0036). An attachment is
 * controlled by its pawn's or block's controller. A grant whose holder no longer controls that attachment ends first:
 * the holder returns one free counter to the reserve, or nothing if every counter is spent, and no paid cost is
 * undone. Then each controlled attachment without a grant takes one counter from the reserve when the reserve has one;
 * with an empty reserve it waits and is granted on a later reconcile.
 * A controlled pawn that brings counters itself (Deviser B) holds one grant per counter. With threat tokens in play the
 * counter is a token drawn from the pile, and a returned one goes back to it (Shadowraiders p.5).
 * Mirror: impl/go/internal/engine/controlled_bonus.go.
 */
export function reconcileControlledBonus(s:GameState,gd:GameData,events:EngineEvent[]):void {
  if(!s.rulesVersion || s.bonusCounterSupply===undefined) return;
  const wanted:Array<{instance:string;card:string;owner:string}>=[];
  const collect=(owner:string,atts:Attachment[]|undefined)=>{
    for(const att of atts??[]){
      const card=attachedCard(gd,att);
      if(!card?.attach || (card.attach.controlledBonus??0)<1 || !owner) continue;
      att.instanceId??=newAttachmentInstance(s);
      wanted.push({instance:att.instanceId,card:att.cardId,owner});
    }
  };
  for(const pawn of s.cybernet.pawns) {
    const amount=pawn.ownerId?pawnById(gd,pawn.pawnId)?.controlledBonus??0:0,card=s.controlCards?.find(c=>c.subject.kind==="pawn" && c.subject.id===pawn.pawnId)?.cardId??pawn.pawnId;
    for(let n=1;n<=amount;n++) wanted.push({instance:`pawn:${pawn.pawnId}:${n}`,card,owner:pawn.ownerId});
    collect(pawn.ownerId,pawn.attachments);
  }
  for(const block of s.cybernet.blocks) collect(block.ownerId??"",block.attachments);
  const controller=new Map(wanted.map(h=>[h.instance,h.owner]));
  const kept=[];
  for(const grant of s.controlledBonusGrants??[]){
    if(controller.get(grant.instanceId)===grant.playerId){kept.push(grant);continue;}
    const p=playerById(s,grant.playerId);
    if(p && p.bonusCounters>0){loseCounters(s,p.id,1);events.push({type:"bonus-withdrawn",playerId:grant.playerId,cardId:grant.cardId,amount:1});}
  }
  s.controlledBonusGrants=kept;
  for(const h of wanted){
    if(s.controlledBonusGrants.some(grant=>grant.instanceId===h.instance)) continue;
    let reserve=0;try{reserve=availableBonusCounters(s,1);}catch{continue;}
    if(!reserve && !s.mixedCounters) continue;
    if(s.mixedCounters?!reserve:gd.threats?.some(t=>t.type==="token")) {
      const token=s.threatPile?.pop();if(!token) continue;
      if(s.mixedCounters) s.bonusCounterSupply!++;
      (s.collectedTokens??=[]).push(token);
    }
    playerById(s,h.owner)!.bonusCounters++;
    s.controlledBonusGrants.push({instanceId:h.instance,cardId:h.card,playerId:h.owner});
    events.push({type:"bonus-awarded",playerId:h.owner,cardId:h.card,amount:1});
  }
  if(!s.controlledBonusGrants.length) delete s.controlledBonusGrants;
}
