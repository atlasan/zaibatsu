import type {Attachment} from "../domain/pawn_board.ts";
import {playerById,type GameData,type GameState} from "../domain/types.ts";
import {availableBonusCounters} from "./bonus-pool.ts";
import type {EngineEvent} from "./index.ts";
import {newAttachmentInstance} from "./use-markers.ts";

/**
 * Keeps controlledBonus counters in step with who controls each attachment (SR-CARD-006, ADR-0036). An attachment is
 * controlled by its pawn's or block's controller. A grant whose holder no longer controls that attachment ends first:
 * the holder returns one free counter to the reserve, or nothing if every counter is spent, and no paid cost is
 * undone. Then each controlled attachment without a grant takes one counter from the reserve when the reserve has one;
 * with an empty reserve it waits and is granted on a later reconcile.
 * Mirror: impl/go/internal/engine/controlled_bonus.go.
 */
export function reconcileControlledBonus(s:GameState,gd:GameData,events:EngineEvent[]):void {
  if(!s.rulesVersion || s.bonusCounterSupply===undefined) return;
  const wanted:Array<{instance:string;card:string;owner:string}>=[];
  const collect=(owner:string,atts:Attachment[]|undefined)=>{
    for(const att of atts??[]){
      const card=gd.cards.find(c=>c.id===att.cardId);
      if(!card?.attach || (card.attach.controlledBonus??0)<1 || !owner) continue;
      att.instanceId??=newAttachmentInstance(s);
      wanted.push({instance:att.instanceId,card:att.cardId,owner});
    }
  };
  for(const pawn of s.cybernet.pawns) collect(pawn.ownerId,pawn.attachments);
  for(const block of s.cybernet.blocks) collect(block.ownerId??"",block.attachments);
  const controller=new Map(wanted.map(h=>[h.instance,h.owner]));
  const kept=[];
  for(const grant of s.controlledBonusGrants??[]){
    if(controller.get(grant.instanceId)===grant.playerId){kept.push(grant);continue;}
    const p=playerById(s,grant.playerId);
    if(p && p.bonusCounters>0){p.bonusCounters--;events.push({type:"bonus-withdrawn",playerId:grant.playerId,cardId:grant.cardId,amount:1});}
  }
  s.controlledBonusGrants=kept;
  for(const h of wanted){
    if(s.controlledBonusGrants.some(grant=>grant.instanceId===h.instance)) continue;
    try{if(!availableBonusCounters(s,1))continue;}catch{continue;}
    playerById(s,h.owner)!.bonusCounters++;
    s.controlledBonusGrants.push({instanceId:h.instance,cardId:h.card,playerId:h.owner});
    events.push({type:"bonus-awarded",playerId:h.owner,cardId:h.card,amount:1});
  }
  if(!s.controlledBonusGrants.length) delete s.controlledBonusGrants;
}
