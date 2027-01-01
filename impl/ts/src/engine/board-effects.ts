// Whole-board block effects printed on Shadowraiders blocks (T-DATA-052): their shared descriptor table, pawn filter
// and state changes. Each op-*.ts file only names its binding and calls one function here.
// Mirror: impl/go/internal/engine/board_effects.go.
import {blockById,type Block,type GameData,type GameState} from "../domain/types.ts";
import type {Coord} from "../domain/hex.ts";
import type {PawnOnBoard} from "../domain/pawn_board.ts";
import type {OpContext,TypedBlockEffect} from "./ops-define.ts";
import type {EngineEvent} from "./index.ts";
import {discardAttachments,effectivePawnClasses} from "./attach.ts";
import {eliminatePawn} from "./combat.ts";
import {setPawnControl} from "./control.ts";
import {draw} from "./deck.ts";
import {preventionCards} from "./prevention.ts";
import {deployThreats} from "./threats.ts";
import {pawnById} from "../domain/types.ts";

/** One accepted descriptor: the slot, the exact scope and which positive amount, target and threshold it takes. */
interface Shape{kind:string;slot:"inCybernet"|"underControl";scope?:string;amount?:true;target?:true;threshold?:true;}
export const BOARD_EFFECT_SHAPES:readonly Shape[]=[
  {kind:"attack-cybernet",slot:"inCybernet",scope:"controlled-pawns",amount:true},
  {kind:"discard-all-attachments",slot:"inCybernet"},
  {kind:"discard-hands-by-missions",slot:"inCybernet",threshold:true},
  {kind:"draw-cards",slot:"inCybernet",scope:"all-players",amount:true},
  {kind:"draw-cards",slot:"underControl",scope:"controlled-pawns",amount:true},
  {kind:"eliminate-pawns",slot:"inCybernet",scope:"with-attachments"},
  {kind:"lose-bonus",slot:"inCybernet",scope:"all-players",amount:true},
  {kind:"release-pawns",slot:"inCybernet",scope:"with-ice"},
  {kind:"relocate-pawns",slot:"inCybernet",target:true},
  {kind:"seed-event-spaces",slot:"inCybernet"},
  {kind:"take-completed-mission",slot:"underControl"},
];
/** Whether a block effect kind is described by BOARD_EFFECT_SHAPES. */
export const isBoardEffect=(kind:string|undefined):boolean=>BOARD_EFFECT_SHAPES.some(s=>s.kind===kind);

/** The block's one unlimited special space, where a relocation lands. */
function landingSpace(block:Block):string|undefined{
  const spaces=(block.spaces??[]).filter(sp=>sp.type==="special" && sp.capacity==="unlimited");
  return spaces.length===1?spaces[0]!.id:undefined;
}
export function boardEffectMatches(block:Block,e:TypedBlockEffect,slot:string):boolean{
  const positive=(value:number|undefined,wanted?:true)=>wanted?Number.isInteger(value) && value!>=1:value===undefined;
  return e.optional===undefined && e.minimumControlledPawns===undefined
    && BOARD_EFFECT_SHAPES.some(s=>s.kind===e.kind && s.slot===slot && (e.scope??"")===(s.scope??"") && positive(e.amount,s.amount) && positive(e.markerThreshold,s.threshold) && !!e.target===!!s.target)
    && (e.kind!=="relocate-pawns" || !!landingSpace(block));
}
export function validateBoardEffects(block:Block):void{
  for(const slot of ["inCybernet","underControl"] as const){
    const e=block.effects?.[slot];
    if(!e || typeof e==="string" || e.kind===undefined || !isBoardEffect(e.kind))continue;
    if(!boardEffectMatches(block,e,slot))throw new Error(`unsupported "${e.kind}" block effect descriptor`);
  }
}

/** The pawns in the Cybernet that match a printed condition, in board order. */
export function pawnsMatching(s:GameState,gd:GameData,filter:{scope?:string;className?:string}):PawnOnBoard[]{
  return s.cybernet.pawns.filter(p=>{
    const definition=pawnById(gd,p.pawnId);if(!definition)return false;
    if(filter.className!==undefined)return effectivePawnClasses(gd,p).some(c=>c.toLowerCase()===filter.className!.toLowerCase());
    if(filter.scope==="with-ice")return !!definition.iceFaces?.length;
    if(filter.scope==="with-attachments")return !!p.attachments?.length;
    if(filter.scope==="controlled-pawns")return s.players.some(player=>player.id===p.ownerId);
    throw new Error(`unknown pawn filter "${filter.scope}"`);
  });
}

/** Discards every card attached to a pawn; paid counters return to its controller. */
export function detachAll(ctx:{state:GameState;events:EngineEvent[]},pawn:PawnOnBoard):void{
  const cards=(pawn.attachments??[]).map(a=>a.cardId);discardAttachments(ctx.state,pawn);
  for(const cardId of cards)ctx.events.push({type:"card-discarded",pawnId:pawn.pawnId,cardId});
}

/**
 * Frees a pawn from player control: its attached cards are discarded and its control card returns to the common area.
 * A control marker on the card stays, as after an elimination (ADR-0037).
 */
export function releasePawn(ctx:{state:GameState;events:EngineEvent[]},pawn:PawnOnBoard):void{
  const s=ctx.state,previous=pawn.ownerId;if(!previous)return;
  detachAll(ctx,pawn);
  const card=s.controlCards?.find(c=>c.subject.kind==="pawn" && c.subject.id===pawn.pawnId);
  setPawnControl(s,pawn.pawnId,"");
  if(card)ctx.events.push({type:"control-card-released",playerId:previous,cardId:card.cardId,pawnId:pawn.pawnId});
}

/** Draws up to amount cards for a player, recycling the discard pile when the deck runs out. */
export function drawForPlayer(ctx:OpContext,playerId:string,amount:number):void{
  const player=ctx.state.players.find(p=>p.id===playerId)!;let drawn=0;
  while(drawn<amount){const cardId=draw(ctx.state);if(cardId===undefined)break;player.hand.push(cardId);ctx.events.push({type:"draw",playerId,cardId});drawn++;}
}

/** Players in turn order from the active player. */
export const fromActivePlayer=(s:GameState):GameState["players"]=>s.players.map((_,i)=>s.players[(s.currentPlayer+i)%s.players.length]!);

/**
 * A player loses up to amount free counters. A counter that is a collected threat token goes back to the token pile,
 * which is shuffled so later draws stay random (rulebook pp.5, 9); the earliest collected token returns first.
 */
export function loseCounters(s:GameState,playerId:string,amount:number):number{
  const player=s.players.find(p=>p.id===playerId)!,lost=Math.min(amount,player.bonusCounters);
  player.bonusCounters-=lost;
  const tokens=(s.collectedTokens??[]).splice(0,lost);
  if(!s.collectedTokens?.length)delete s.collectedTokens;
  if(s.mixedCounters)s.bonusCounterSupply!-=tokens.length;
  if(tokens.length){s.threatPile=[...(s.threatPile??[]),...tokens];s.rng.shuffle(s.threatPile);}
  return lost;
}

/** Places a token on every event space without one, including spaces whose token was collected earlier. */
export function seedEventSpaces(s:GameState,gd:GameData,coords:readonly Coord[]):number{
  const before=s.threats?.length??0;
  for(const coord of coords){
    const block=blockById(gd,s.cybernet.at(coord)?.blockId??"");if(!block)throw new Error("unknown event-space block");
    const keys=new Set((block.spaces??[]).filter(sp=>sp.type==="event").map(sp=>`${coord.q},${coord.r}:${sp.id}`));
    if(s.clearedEvents){s.clearedEvents=s.clearedEvents.filter(key=>!keys.has(key));if(!s.clearedEvents.length)delete s.clearedEvents;}
    deployThreats(s,gd,coord);
  }
  return (s.threats?.length??0)-before;
}

/** Puts every pawn of a class on the source block's unlimited special space. It is a placement, not a movement. */
export function relocateToBlock(ctx:OpContext,className:string):void{
  const s=ctx.state,block=blockById(ctx.data,ctx.sourceId),spaceId=block && landingSpace(block);
  if(!block || !spaceId)throw new Error("a relocation needs one unlimited special landing space");
  for(const pawn of pawnsMatching(s,ctx.data,{className})){
    if(pawn.coord.q===ctx.coord!.q && pawn.coord.r===ctx.coord!.r && pawn.spaceId===spaceId)continue;
    pawn.coord={...ctx.coord!};pawn.spaceId=spaceId;
    ctx.events.push({type:"pawn-relocated",pawnId:pawn.pawnId,coord:{...pawn.coord},spaceId});
  }
}

/**
 * Eliminates pawns chosen by one printed effect. One pawn that may prevent it gets its decision; two at once stay
 * refused, as for an area attack (ADR-0034, PREVENTION-SIMULTANEOUS).
 */
export function eliminateTogether(ctx:OpContext,pawnIds:readonly string[]):void{
  if(pawnIds.filter(id=>preventionCards(ctx.state,ctx.data,id).length).length>1)throw new Error("simultaneous elimination-prevention ordering is unresolved; this combination remains provisional");
  for(const id of pawnIds)eliminatePawn(ctx.state,id,ctx.data,"attack",ctx.events);
}

/** Players with at least threshold completed Mission cards discard their hands. */
export function discardHandsByMissions(ctx:OpContext,threshold:number):void{
  const s=ctx.state;
  for(const p of s.players){
    if((s.completedMissions??[]).filter(m=>m.ownerId===p.id).length<threshold)continue;
    ctx.events.push({type:"block-hand-discarded",playerId:p.id,...(p.hand.length?{amount:p.hand.length}:{}),element:"block",elementId:ctx.sourceId});
    for(const cardId of p.hand){s.discard.push(cardId);ctx.events.push({type:"card-discarded",playerId:p.id,cardId});}
    p.hand=[];
  }
}
