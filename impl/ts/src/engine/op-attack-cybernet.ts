// Effect op attack-cybernet (ADR-0027): discard the attachment carrying this phase effect, then roll `amount`
// skulls once and apply that one roll to every pawn in the Cybernet (Tsar Bomba, beginning of the turn,
// SR-CARD-023; area attacks, rulebook p.23). Attach-phase kind attack-cybernet.
// A defeated pawn that could prevent its elimination is refused: the simultaneous prevention order is unresolved.
// Catalog: spec/engine/ops.json (attack-cybernet). Mirror: impl/go/internal/engine/op_attack_cybernet.go.
import {defineOp} from "./ops-define.ts";
import {discardSource} from "./phase-effects.ts";
import {attackRoll,defeats,eliminatePawn} from "./combat.ts";
import {defenseProfile} from "./defense.ts";
import {preventionCards} from "./prevention.ts";
import {pawnById} from "../domain/types.ts";

export const op=defineOp({
  id:"attack-cybernet",status:"implemented",class:"primitive",suspends:"never",params:["amount"],
  bindings:[{surface:"attach-phase",kind:"attack-cybernet",triggers:["begin-turn"]}],
  resolve:(ctx,e)=>{
    const s=ctx.state,gd=ctx.data,phase=e.phase!;
    discardSource(s,gd,phase,ctx.events);
    const roll=attackRoll(s.rng,phase.amount!);
    ctx.events.push({type:"roll",playerId:ctx.actor,cardId:phase.cardId,roll:[...roll]});
    const defeated:string[]=[];
    for(const pawn of s.cybernet.pawns){
      if(!pawnById(gd,pawn.pawnId))continue;
      if(defeats(roll,defenseProfile(s,gd,pawn))){
        if(preventionCards(s,gd,pawn.pawnId).length)throw new Error("a Cybernet-wide attack against a pawn that may prevent its elimination is unresolved; this combination remains provisional");
        defeated.push(pawn.pawnId);
      }
    }
    for(const pawnId of defeated)eliminatePawn(s,pawnId,gd,"attack",ctx.events);
    return undefined;
  },
});
