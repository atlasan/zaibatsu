import {expect,test} from "bun:test";
import {readFileSync,writeFileSync} from "node:fs";
import {runOpVectors} from "./ops-vectors.ts";
import {loadDefault} from "../src/data/index.ts";
import {newRng} from "../src/domain/rng.ts";
import {advancePhase,applyActionWithEvents,availableActions,cloneGameState,newGame,snapshot,type Action} from "../src/engine/index.ts";
import {attackRoll,defeats} from "../src/engine/combat.ts";
import {defenseProfile} from "../src/engine/defense.ts";
import {pullCard} from "./physical-card.ts";
// Rods from God (SR-CARD-024). Mirrors impl/go/internal/engine/op_attack_chosen_block_test.go.
test("op attack-chosen-block: catalog vectors",()=>{expect(runOpVectors("attack-chosen-block")).toEqual([]);});
// Player 1's pawn carries Rods from God (two counters paid); player 1's turn begins and opens the choice. The seed is
// then the first whose one-skull roll defeats player 2's pawn.
function rodsFromGod(){
 const gd=loadDefault("speedrunners"),s=newGame({allowProvisional:true,data:gd,playerNames:["A","B"],seed:42});
 pullCard(s,"rods-from-god");
 s.cybernet.pawnById(s.players[0]!.pawnId)!.attachments=[{cardId:"rods-from-god",slot:"add-on",bonusPaid:2}];
 for(const p of s.players)p.bonusCounters=0;
 const begun=advancePhase(s,gd);if(!begun.accepted)throw new Error(begun.error);
 const target=s.cybernet.pawnById(s.players[1]!.pawnId)!;
 for(let seed=1;seed<500;seed++){
  const probe=cloneGameState(s);probe.rng=newRng(seed);
  if(defeats(attackRoll(probe.rng,1),defenseProfile(probe,gd,probe.cybernet.pawnById(target.pawnId)!))){s.rng=newRng(seed);break;}
 }
 const attack:Action={type:"resolve-choice",playerId:"p1",choiceId:s.pendingChoice!.id,optionId:"attack",coord:{...target.coord}};
 return {gd,s,begun,attack,target:target.pawnId};
}
function evidence(){
 const f=rodsFromGod(),pending=JSON.parse(snapshot(f.s)),options=availableActions(f.s,f.gd),r=applyActionWithEvents(f.s,f.gd,f.attack);
 if(!r.accepted)throw new Error(r.error);
 return {opened:f.begun.events,pending,options,after:JSON.parse(snapshot(f.s)),events:r.events};
}
test("op attack-chosen-block: Rods from God offers every placed block, then attacks the chosen one",()=>{
 const f=rodsFromGod();
 expect(f.gd.cards.find(c=>c.id==="rods-from-god")).toMatchObject({type:"add-on",class:["explosive"],copies:1,movement:3,activates:["delete"],attach:{as:"pawn",slot:"add-on",cost:2,phaseEffects:[{trigger:"begin-turn",kind:"attack-chosen-block",amount:1}]},assetRefs:["sp-en-action-cards-p05-c08"]});
 expect(f.s.pendingChoice).toMatchObject({kind:"attack-block",playerId:"p1",cardId:"rods-from-god"});expect(f.s.phase).toBe("beginning");
 expect(availableActions(f.s,f.gd)).toEqual([{action:{type:"resolve-choice",choiceId:f.s.pendingChoice!.id},responses:f.s.cybernet.blocks.map(b=>({type:"resolve-choice",playerId:"p1",choiceId:f.s.pendingChoice!.id,optionId:"attack",coord:{...b.coord}}))}]);
 const before=snapshot(f.s);
 for(const bad of [{...f.attack,optionId:"discard"},{...f.attack,coord:undefined},{...f.attack,coord:{q:9,r:9}},{...f.attack,spaceId:"core"},{...f.attack,choiceId:"stale"},{...f.attack,playerId:"p2"}] as Action[]){
  expect(applyActionWithEvents(f.s,f.gd,bad).accepted).toBe(false);expect(snapshot(f.s)).toBe(before);
 }
 const onBlock=f.s.cybernet.pawns.filter(p=>p.coord.q===f.attack.coord!.q && p.coord.r===f.attack.coord!.r).map(p=>p.pawnId);
 const r=applyActionWithEvents(f.s,f.gd,f.attack);expect(r.accepted).toBe(true);
 const eliminated=r.events.filter(e=>e.type==="elimination").map(e=>e.pawnId!);
 expect(eliminated).toContain(f.target);expect(eliminated.every(id=>onBlock.includes(id))).toBe(true);
 expect(f.s.discard[0]).toBe("rods-from-god");expect(f.s.players[0]!.bonusCounters).toBe(2);expect(f.s.pendingChoice).toBeUndefined();expect(f.s.phase).toBe("action");
});
test("op attack-chosen-block: shared golden evidence",()=>{
  const url=new URL("../../../golden/op-attack-chosen-block.json",import.meta.url),value=evidence();
  if(process.env.UPDATE_GOLDEN==="1")writeFileSync(url,JSON.stringify(value));
  expect(value).toEqual(JSON.parse(readFileSync(url,"utf8")));
});
