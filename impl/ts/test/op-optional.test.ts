// Effect op `optional` (ADR-0027, T-DATA-014). Mirrors impl/go/internal/engine/op_optional_test.go; the shared
// golden and the address, construction and dispatch tests live in op-choice.test.ts.
import {expect,test} from "bun:test";
import {loadDefault} from "../src/data/index.ts";
import type {CardEffectEntry,GameData} from "../src/domain/types.ts";
import {applyCardEffectsForTrigger} from "../src/engine/effects.ts";
import {applyActionWithEvents,bonusCounterPool,effectChoiceResponses,newGame,type Action} from "../src/engine/index.ts";

const NODE_CARD="move-1";
const optionalCardNode:CardEffectEntry={op:"optional",trigger:"on-play",params:{options:[{op:"gain-bonus",params:{amount:2}},{op:"sequence",params:{steps:[{op:"gain-bonus"},{op:"place-pawn",params:{target:"cracker"}}]}}]}};

function optionalData():GameData{
  const gd=loadDefault("speedrunners");
  return {...gd,cards:gd.cards.map(c=>c.id===NODE_CARD?{...c,effects:[{kind:"gain-bonus",amount:1,trigger:"end-turn"},optionalCardNode] as CardEffectEntry[]}:c)};
}
const responseOptions=(actions:readonly Action[]):string=>actions.map(a=>a.optionId).join(",");

test("op optional: skip or resolve one option",()=>{
  // Mirrors TestOpOptionalSkipOrResolve: a card optional is addressed by its effect index, offers `skip` and every
  // affordable option, closes on `skip` without effect, and resolves one option for the playing player.
  const gd=optionalData(),s=newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});
  expect(applyCardEffectsForTrigger(s,gd,"p2",NODE_CARD,"on-play")).toEqual([{kind:"pending-effect-choice"}]);
  const c=s.pendingChoice!;
  expect(c).toEqual({id:c.id,playerId:"p2",kind:"effect-choice",effectId:"card:move-1:on-play#/effects/1",pawnId:"",cardId:NODE_CARD});
  expect(responseOptions(effectChoiceResponses(s,gd))).toBe("skip,option:0,option:1");
  const before=s.players[1]!.bonusCounters;
  const skipped=applyActionWithEvents(s,gd,{type:"resolve-choice",playerId:"p2",choiceId:c.id,optionId:"skip"});
  expect([skipped.accepted,s.pendingChoice,s.players[1]!.bonusCounters]).toEqual([true,undefined,before]);
  expect(skipped.events[0]).toEqual({type:"choice-resolved",playerId:"p2",cardId:NODE_CARD,elementId:c.id});
  applyCardEffectsForTrigger(s,gd,"p2",NODE_CARD,"on-play");
  const wrongPlayer=applyActionWithEvents(s,gd,{type:"resolve-choice",choiceId:s.pendingChoice!.id,optionId:"option:0"});
  expect([wrongPlayer.accepted,wrongPlayer.error]).toEqual([false,"only the pending choice's player may resolve it"]);
  const chosen=applyActionWithEvents(s,gd,{type:"resolve-choice",playerId:"p2",choiceId:s.pendingChoice!.id,optionId:"option:0"});
  expect([chosen.accepted,s.players[1]!.bonusCounters]).toEqual([true,before+2]);
  // An option that would not resolve is not offered (a dry run): with one counter left, only the sequence (one
  // counter and Cracker) remains; with none, no option does and the optional does not open.
  s.players[0]!.bonusCounters+=bonusCounterPool(s)!.reserve-1;
  applyCardEffectsForTrigger(s,gd,"p2",NODE_CARD,"on-play");
  expect(responseOptions(effectChoiceResponses(s,gd))).toBe("skip,option:1");
  delete s.pendingChoice;
  s.players[0]!.bonusCounters++;
  expect([applyCardEffectsForTrigger(s,gd,"p2",NODE_CARD,"on-play"),s.pendingChoice]).toEqual([[],undefined]);
});
