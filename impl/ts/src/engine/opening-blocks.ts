// The opening placement of a mode that starts with several blocks (Shadowraiders rulebook p.7, SH-SETUP-004). Players
// place in turn order from player one: the direction die picks a side of the Core, the drawn block goes at that end of
// the Cybernet, and the placing player chooses a legal rotation.
// Mirror: impl/go/internal/engine/opening_blocks.go.
import {neighbor,opposite} from "../domain/hex.ts";
import {blockById,type GameData,type GameState} from "../domain/types.ts";
import type {Action,EngineEvent} from "./index.ts";
import {applyBlockEffectForTrigger} from "./effects.ts";
import {edgeHasSpace} from "./placement.ts";
import {layRing,setBlock} from "./cybernet-layouts.ts";
import {diceCore,dieDirection} from "./rival.ts";
import {deployThreats} from "./threats.ts";

/** Rotations that connect the block and leave a space on its far side. A block without opposite spaces only connects. */
const legalRotations=(gd:GameData,blockId:string,dir:number):number[]=>{
  const block=blockById(gd,blockId)!,connected=[0,1,2,3,4,5].filter(rotation=>edgeHasSpace(block,rotation,opposite(dir)));
  const through=connected.filter(rotation=>edgeHasSpace(block,rotation,dir));
  return through.length?through:connected;
};

/** Rolls, draws and asks the placing player for a rotation, or ends the setup. */
export function continueOpening(s:GameState,gd:GameData):void {
  const setup=s.pendingSetup;if(!setup) return;
  if(!setup.blocksLeft) {
    delete s.pendingSetup;s.currentPlayer=0;
    if(gd.mode.setup?.includes("face-down-ring")) layRing(s,gd);
    return;
  }
  const dir=dieDirection(s,gd,s.rng.intn(6)+1);let at=diceCore(s,gd)!.coord;
  while(s.cybernet.at(neighbor(at,dir))) at=neighbor(at,dir);
  // A face-down block on the way is turned up instead of drawing a new one (p.41).
  const blockId=s.cybernet.faceDownAt(neighbor(at,dir))?.blockId??s.blockPile.pop();
  if(!blockId || !legalRotations(gd,blockId,dir).length) throw new Error("the opening needs a block with a space");
  s.currentPlayer=setup.seat;s.decisionSerial=(s.decisionSerial??0)+1;const id=`opening-${s.decisionSerial}`;
  s.pendingChoice={id,playerId:s.players[setup.seat]!.id,kind:"opening-block",effectId:id,pawnId:"",cardId:"",blockId,reference:{...at},amount:dir+1};
}

export function openingResponses(s:GameState,gd:GameData):Action[] {
  const choice=s.pendingChoice;if(choice?.kind!=="opening-block") return [];
  const dir=choice.amount!-1;
  return legalRotations(gd,choice.blockId!,dir).map(rotation=>({type:"resolve-choice",playerId:choice.playerId,choiceId:choice.id,optionId:`place:${dir}:${rotation}`}));
}
export function resolveOpening(s:GameState,gd:GameData,a:Action,events:EngineEvent[]):void {
  const choice=s.pendingChoice;
  if(choice?.kind!=="opening-block" || a.choiceId!==choice.id || !openingResponses(s,gd).some(option=>option.optionId===a.optionId)) throw new Error("choose a legal rotation for the opening block");
  const [,dir,rotation]=a.optionId!.split(":").map(Number);
  const placed=setBlock(s,gd,neighbor(choice.reference!,dir!),choice.blockId!,rotation!);
  delete s.pendingChoice;
  events.push({type:"block-placed",playerId:choice.playerId,element:"block",elementId:placed.blockId,coord:{...placed.coord}});
  applyBlockEffectForTrigger(s,gd,placed.coord,"inCybernet",events);
  deployThreats(s,gd,placed.coord);
  const setup=s.pendingSetup!;setup.blocksLeft--;setup.seat=(setup.seat+1)%s.players.length;
}
