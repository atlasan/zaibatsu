// Effect op attack-cybernet (ADR-0027): discard the attachment carrying this phase effect, then roll `amount`
// skulls once and apply that one roll to every pawn in the Cybernet (Tsar Bomba, beginning of the turn,
// SR-CARD-023; area attacks, rulebook p.23). On a block it attacks every player-controlled pawn (Triad).
// A defeated pawn that could prevent its elimination is refused: the simultaneous prevention order is unresolved.
// Catalog: spec/engine/ops.json (attack-cybernet). Mirror: impl/go/internal/engine/op_attack_cybernet.go.
import {defineOp,type OpContext} from "./ops-define.ts";
import {discardSource} from "./phase-effects.ts";
import {ignoresAttack} from "./pawn-traits.ts";
import {withAttackCredit} from "./missions.ts";
import {attackRoll,defeats,eliminatePawn} from "./combat.ts";
import {defenseProfile} from "./defense.ts";
import {preventionCards} from "./prevention.ts";
import {boardEffectMatches} from "./board-effects.ts";
import {pawnById} from "../domain/types.ts";
import {areaHitsChaos} from "./rival.ts";
import type {Coord} from "../domain/hex.ts";

export const op=defineOp({
  id:"attack-cybernet",status:"implemented",class:"primitive",suspends:"never",params:["amount","scope","text"],
  bindings:[{surface:"attach-phase",kind:"attack-cybernet",triggers:["begin-turn"]},{surface:"block",kind:"attack-cybernet",triggers:["inCybernet"]}],
  eligible:({block,effect})=>boardEffectMatches(block,effect,"inCybernet"),
  resolve:(ctx,e)=>{
    if(e.block){phaseAreaAttack(ctx,"",e.block.amount!,undefined,true);return {kind:"attack-cybernet"};}
    const phase=e.phase!;discardSource(ctx.state,ctx.data,phase,ctx.events);
    withAttackCredit(ctx.state,ctx.data,{playerId:ctx.actor,pawnIds:[]},()=>phaseAreaAttack(ctx,phase.cardId,phase.amount!,undefined,false,ctx.data.cards.find(c=>c.id===phase.cardId)?.class));
    return undefined;
  },
});

/**
 * One area attack from an attach-phase effect (rulebook p.23): one seeded roll of skulls, a roll event for the
 * actor and card, then every known pawn the roll defeats is eliminated in board order. The area is the whole
 * Cybernet without coord, else the pawns on that block; controlledOnly spares pawns without a controller, and a pawn
 * that ignores one of the source's classes is unaffected. A defeated pawn that could prevent its elimination is
 * refused: the simultaneous prevention order is unresolved (PREVENTION-SIMULTANEOUS).
 */
export function phaseAreaAttack(ctx:OpContext,cardId:string,skulls:number,coord?:Coord,controlledOnly=false,classes:readonly string[]=[]):void{
  const s=ctx.state,gd=ctx.data,roll=attackRoll(s.rng,skulls);
  ctx.events.push({type:"roll",...(ctx.actor?{playerId:ctx.actor}:{}),...(cardId?{cardId}:{element:ctx.surface==="block"?"block" as const:"pawn" as const,elementId:ctx.sourceId}),roll:[...roll]});
  const defeated:string[]=[];
  for(const pawn of s.cybernet.pawns){
    if(!pawnById(gd,pawn.pawnId) || controlledOnly && !s.players.some(p=>p.id===pawn.ownerId) || coord && (pawn.coord.q!==coord.q || pawn.coord.r!==coord.r))continue;
    if(!ignoresAttack(gd,pawn,classes) && defeats(roll,defenseProfile(s,gd,pawn)))defeated.push(pawn.pawnId);
  }
  // One protected casualty gets its prevention decision, which pauses the phase (ADR-0034). Two cannot arise from
  // official content (one Dummy); synthetic data that tries stays refused (PREVENTION-SIMULTANEOUS).
  if(defeated.filter(pawnId=>preventionCards(s,gd,pawnId).length).length>1)throw new Error("simultaneous elimination-prevention ordering is unresolved; this combination remains provisional");
  if(!controlledOnly)areaHitsChaos(s,gd,roll,coord,ctx.events);
  for(const pawnId of defeated)eliminatePawn(s,pawnId,gd,"attack",ctx.events);
}
