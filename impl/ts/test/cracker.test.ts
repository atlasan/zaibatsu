import {expect,test} from "bun:test";
import {loadDefault} from "../src/data/index.ts";
import {neighbor,opposite} from "../src/domain/hex.ts";
import {blockById} from "../src/domain/types.ts";
import {newGame} from "../src/engine/index.ts";
import {icebreakBlock} from "../src/engine/icebreaker.ts";
import {edgeHasSpace,placeBlock} from "../src/engine/placement.ts";
// SR-PAWN-015. Mirrors impl/go/internal/engine/cracker_test.go.

function game(){
  const gd=loadDefault("speedrunners"),s=newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});s.phase="action";
  return {gd,s};
}

test("Cracker: printed record",()=>{
  const {gd}=game(),pawn=gd.pawns.find(pawn=>pawn.id==="cracker")!;
  expect(pawn).toMatchObject({class:[],movement:{type:"steps",activation:"card"},abilities:[{ability:"icebreaker",activation:"card"}],slots:["add-on","gadget","armor"],icebreakerModifier:{faces:[6],opponentBlockRollDice:1}});
  expect(pawn.provisional).toBeUndefined();expect(pawn.iceFaces).toBeUndefined();expect(pawn.defense.every(die=>die.shielded===(die.value<=2))).toBe(true);
  expect(gd.controlCards!.some(card=>card.id==="cracker-control" && card.subject.id==="cracker")).toBe(true);
});

function crackerOnBlock(blockOwner:string|undefined):number[]{
  const {gd,s}=game(),coord=neighbor({q:0,r:0},0),haven=blockById(gd,"data-haven")!;
  let rot=0;while(!edgeHasSpace(haven,rot,opposite(0)))rot++;
  placeBlock(s,{q:0,r:0},0,gd,"data-haven",rot);
  if(blockOwner)s.cybernet.at(coord)!.ownerId=blockOwner;
  s.cybernet.placePawn({pawnId:"cracker",ownerId:s.players[0]!.id,coord,spaceId:"a"});
  return icebreakBlock(s,gd,"cracker",coord).roll;
}

test("Cracker: adds a die only against another player's block",()=>{
  expect(crackerOnBlock(undefined)).toHaveLength(1);
  expect(crackerOnBlock("p2")).toHaveLength(2);
});
