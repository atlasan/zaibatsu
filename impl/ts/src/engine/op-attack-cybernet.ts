// Effect op attack-cybernet (ADR-0027): discard the attachment carrying this phase effect, then roll `amount`
// skulls once and apply that one roll to every pawn in the Cybernet (Tsar Bomba, beginning of the turn,
// SR-CARD-023; area attacks, rulebook p.23). Attach-phase kind attack-cybernet.
// A defeated pawn that could prevent its elimination is refused: the simultaneous prevention order is unresolved.
// Catalog: spec/engine/ops.json (attack-cybernet). Mirror: impl/go/internal/engine/op_attack_cybernet.go.
import {defineOp,type OpContext} from "./ops-define.ts";
import {discardSource} from "./phase-effects.ts";
import {attackRoll,defeats,eliminatePawn} from "./combat.ts";
import {defenseProfile} from "./defense.ts";
import {preventionCards} from "./prevention.ts";
import {pawnById} from "../domain/types.ts";
import type {Coord} from "../domain/hex.ts";

export const op=defineOp({
  id:"attack-cybernet",status:"implemented",class:"primitive",suspends:"never",params:["amount"],
  bindings:[{surface:"attach-phase",kind:"attack-cybernet",triggers:["begin-turn"]}],
  resolve:(ctx,e)=>{
    const phase=e.phase!;discardSource(ctx.state,ctx.data,phase,ctx.events);
    phaseAreaAttack(ctx,phase.cardId,phase.amount!);
    return undefined;
  },
});

/**
 * One area attack from an attach-phase effect (rulebook p.23): one seeded roll of skulls, a roll event for the
 * actor and card, then every known pawn the roll defeats is eliminated in board order. The area is the whole
 * Cybernet without coord, else the pawns on that block. A defeated pawn that could prevent its elimination is
 * refused: the simultaneous prevention order is unresolved (PREVENTION-SIMULTANEOUS).
 */
export function phaseAreaAttack(ctx:OpContext,cardId:string,skulls:number,coord?:Coord):void{
  const s=ctx.state,gd=ctx.data,roll=attackRoll(s.rng,skulls);
  ctx.events.push({type:"roll",playerId:ctx.actor,cardId,roll:[...roll]});
  const defeated:string[]=[];
  for(const pawn of s.cybernet.pawns){
    if(!pawnById(gd,pawn.pawnId) || coord && (pawn.coord.q!==coord.q || pawn.coord.r!==coord.r))continue;
    if(defeats(roll,defenseProfile(s,gd,pawn)))defeated.push(pawn.pawnId);
  }
  // One protected casualty gets its prevention decision, which pauses the phase (ADR-0034). Two cannot arise from
  // official content (one Dummy); synthetic data that tries stays refused (PREVENTION-SIMULTANEOUS).
  if(defeated.filter(pawnId=>preventionCards(s,gd,pawnId).length).length>1)throw new Error("simultaneous elimination-prevention ordering is unresolved; this combination remains provisional");
  for(const pawnId of defeated)eliminatePawn(s,pawnId,gd,"attack",ctx.events);
}
