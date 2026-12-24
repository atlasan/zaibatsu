import {expect,test} from "bun:test";
import {loadDefault} from "../src/data/index.ts";
import {neighbor,opposite} from "../src/domain/hex.ts";
import {blockById} from "../src/domain/types.ts";
import {applyActionWithEvents,newGame} from "../src/engine/index.ts";
import {blockAttachmentSides,blockAttachmentSpaceId} from "../src/engine/block-attachment-space.ts";
import {edgeHasSpace,placeBlock} from "../src/engine/placement.ts";
// SR-CARD-032 / SR-PAWN-014 (ADR-0035). Mirrors impl/go/internal/engine/chatsubo_test.go.

function game(){
  const gd=loadDefault("speedrunners"),s=newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});s.phase="action";
  return {gd,s,pawnId:s.players[0]!.pawnId};
}

test("ChatsuBo and Automata: printed records",()=>{
  const {gd}=game(),card=gd.cards.find(card=>card.id==="chatsubo")!,pawn=gd.pawns.find(pawn=>pawn.id==="automata")!;
  expect(card).toMatchObject({name:"ChatsuBo",type:"block",attach:{as:"block"},movement:2,activates:["delete"],effects:[{kind:"place-pawn",target:"automata",trigger:"on-attach"}]});
  expect(card.provisional).toBeUndefined();expect(card.attach?.cost).toBeUndefined();
  expect(pawn).toMatchObject({name:"Automata",class:["cyborg"],iceFaces:[1,6],slots:["add-on","weapon","armor"],movement:{type:"d6",activation:"once-per-turn"},abilities:[{ability:"delete",activation:"card",skulls:1}]});
  expect(pawn.provisional).toBeUndefined();expect(pawn.defense.every(die=>die.shielded===(die.value<=4))).toBe(true);
});

test("ChatsuBo: places Automata on the added space under the player's control",()=>{
  const {gd,s,pawnId}=game(),coord=neighbor({q:0,r:0},0),haven=blockById(gd,"data-haven")!;
  let rot=0;while(!edgeHasSpace(haven,rot,opposite(0)))rot++;
  placeBlock(s,{q:0,r:0},0,gd,"data-haven",rot);
  const pawn=s.cybernet.pawnById(pawnId)!;pawn.coord=coord;pawn.spaceId="a";
  const player=s.players[0]!.id;s.players[0]!.hand=["chatsubo"];
  const side=blockAttachmentSides(gd,s.cybernet,coord)[0]!;
  expect(applyActionWithEvents(s,gd,{type:"attach-block",playerId:player,cardId:"chatsubo",pawnId,coord,dir:side}).accepted).toBe(true);
  expect(s.cybernet.pawnById("automata")).toMatchObject({ownerId:player,coord,spaceId:blockAttachmentSpaceId("chatsubo")});
  expect(s.controlCards!.some(card=>card.subject.id==="automata" && card.zone==="control" && card.ownerId===player)).toBe(true);
  expect(s.players[0]!.hand).toEqual([]);
});
