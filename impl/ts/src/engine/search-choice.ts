import {bonusPlacementError} from "./bonus.ts";
import {abilityUseSpent,spendAbilityUse} from "./use-markers.ts";
import {blockById,pawnById,currentPlayer,type Block,type GameData,type GameState,type PendingChoice} from "../domain/types.ts";
import {coordEqual,neighbor,type Coord} from "../domain/hex.ts";
import {adjacentFaceDown,setBlock} from "./cybernet-layouts.ts";
import {effectiveAbility,abilityUsedKey} from "./combat.ts";
import {canPlace,edgeHasSpace,validPlacements} from "./placement.ts";
import {applyBlockEffectForTrigger,effectLeaves} from "./effects.ts";
import {boundOp} from "./ops-registry.ts";
import {deployThreats} from "./threats.ts";
import {checkWin} from "./win.ts";
import type {Action,EngineEvent} from "./index.ts";

/** No placement effect, or a typed one whose bound op declares it search-eligible (T-DATA-006). String-form ids, reserved kinds and effect nodes (T-DATA-011) are unsupported. */
export function supportsSearchBlockEffect(block:Block):boolean {
  const effect=block.effects?.inCybernet;
  if(!effect)return true;
  if(typeof effect==="string" || effect.kind===undefined)return false;
  return !!boundOp("block",effect.kind)?.eligible?.({use:"search",block,effect});
}

/** Public eligibility only: never inspect the identity/topology of the hidden tile. */
export function searchDeclarationError(s:GameState,gd:GameData,playerId:string,pawnId:string,cardId?:string,flip?:Coord):string|undefined {
  if(s.winnerId || s.phase!=="action" || s.pendingChoice || s.pendingPhase || s.pendingAttack || s.pendingThreats) return "Search cannot begin during pending resolution or outside the action phase";
  const player=s.players.find(p=>p.id===playerId),placed=s.cybernet.pawnById(pawnId),pawn=pawnById(gd,pawnId);
  if(!player || player.id!==currentPlayer(s).id || !placed || !pawn || placed.ownerId!==playerId) return "only the active player's controlled pawn may Search";
  const ability=effectiveAbility(gd,pawn,placed.attachments,"search");
  if(!ability || ability.activation==="none") return "the pawn cannot activate Search";
  if(!["card","once-per-turn"].includes(ability.activation)) return "unsupported Search activation";
  if(ability.activation==="card" && (!cardId || !player.hand.includes(cardId) || !gd.cards.some(card=>card.id===cardId))) return "Search requires one action card from the controller's hand";
  if(ability.activation==="once-per-turn" && (cardId || abilityUseSpent(s,gd,player,pawnId,"search"))) return "free Search is already spent or cannot use a hand card";
  if(flip) return adjacentFaceDown(s,placed.coord).some(at=>coordEqual(at,flip))?undefined:"Search turns up only a face-down block beside the pawn's block";
  if(!s.blockPile.length) return "no blocks left in the pile";
  const reference=s.cybernet.at(placed.coord),block=reference&&blockById(gd,reference.blockId);
  if(!reference || !block || ![0,1,2,3,4,5].some(dir=>edgeHasSpace(block,reference.rotation,dir) && !s.cybernet.occupied(neighbor(placed.coord,dir)))) return "the reference block has no open connecting side";
}

/** Commit activation, then draw/reveal into an explicit physical block zone. flip names an adjacent face-down block to
 * turn up instead (Shadowraiders p.29). */
export function beginSearch(s:GameState,gd:GameData,playerId:string,pawnId:string,cardId?:string,events:EngineEvent[]=[],flip?:Coord):void {
  const error=searchDeclarationError(s,gd,playerId,pawnId,cardId,flip);if(error) throw new Error(error);
  const placed=s.cybernet.pawnById(pawnId)!,player=s.players.find(p=>p.id===playerId)!;
  const blockId=flip?s.cybernet.faceDownAt(flip)!.blockId:s.blockPile.at(-1)!,block=blockById(gd,blockId);
  if(!block || block.edges?.length!==6 || !block.edges.some(Boolean) || s.cybernet.blocks.some(b=>b.blockId===blockId)) throw new Error("unsupported drawn block topology or duplicate physical block");
  if(cardId) {player.hand.splice(player.hand.indexOf(cardId),1);s.discard.push(cardId);events.push({type:"card-discarded",cardId});}
  else spendAbilityUse(s,gd,player,pawnId,"search");
  if(!flip) s.blockPile.pop();
  s.decisionSerial=(s.decisionSerial??0)+1;const id=`search-${s.decisionSerial}`;
  s.pendingChoice={id,playerId,kind:flip?"flip-block":"place-block",effectId:id,pawnId,cardId:cardId??"",blockId,reference:{...flip??placed.coord}};
  events.push({type:"block-drawn",playerId,pawnId,element:"block",elementId:blockId,coord:{...flip??placed.coord}});
}

export function searchPlacementResponses(s:GameState,gd:GameData):Action[] {
  const choice=s.pendingChoice;if(choice?.kind!=="place-block" || !choice.reference || !choice.blockId) return [];
  // Offer only responses resolveSearchPlacement can accept: an unsupported placement effect rejects every one.
  const block=blockById(gd,choice.blockId);if(block && !supportsSearchBlockEffect(block)) return [];
  return validPlacements(s.cybernet,gd,choice.reference,choice.blockId).filter(p=>!bonusPlacementError(s,gd,{blockId:choice.blockId!,coord:neighbor(choice.reference!,p.dir),rotation:p.rotation})).map(p=>({type:"resolve-choice",playerId:choice.playerId,choiceId:choice.id,optionId:`place:${p.dir}:${p.rotation}`}));
}

/** The turned block stays where it is, in any rotation (p.29). */
export function flipResponses(s:GameState):Action[] {
  const choice=s.pendingChoice;if(choice?.kind!=="flip-block") return [];
  return [0,1,2,3,4,5].map(rotation=>({type:"resolve-choice",playerId:choice.playerId,choiceId:choice.id,optionId:`flip:${rotation}`}));
}
export function resolveFlip(s:GameState,gd:GameData,a:Action,events:EngineEvent[]):void {
  const choice=s.pendingChoice;
  if(choice?.kind!=="flip-block" || a.choiceId!==choice.id || !flipResponses(s).some(r=>r.optionId===a.optionId)) throw new Error("choose a rotation for the turned block");
  enterBlock(s,gd,choice,choice.reference!,Number(a.optionId!.slice(5)),events);
}

/** A failed placement keeps the already-paid activation and the same revealed tile. */
export function resolveSearchPlacement(s:GameState,gd:GameData,a:Action,events:EngineEvent[]=[]):void {
  const choice=s.pendingChoice,match=/^place:([0-5]):([0-5])$/.exec(a.optionId??"");
  if(choice?.kind!=="place-block" || a.choiceId!==choice.id || !choice.reference || !choice.blockId || !match) throw new Error("choose a current Search placement response");
  if(a.cardId || a.cardIds?.length || a.targetId || a.targetIds?.length || a.coord || a.spaceId || a.path?.length || a.pawnId && a.pawnId!==choice.pawnId) throw new Error("a Search placement cannot change targets or pay another cost");
  const pawn=s.cybernet.pawnById(choice.pawnId);
  if(!pawn || pawn.ownerId!==choice.playerId || pawn.coord.q!==choice.reference.q || pawn.coord.r!==choice.reference.r) throw new Error("the Search reference pawn is unavailable");
  const block=blockById(gd,choice.blockId);
  if(block && !supportsSearchBlockEffect(block)) throw new Error("unsupported drawn block placement effect");
  const funding=bonusPlacementError(s,gd,{blockId:choice.blockId,coord:neighbor(choice.reference,Number(match[1])),rotation:Number(match[2])});if(funding)throw new Error(funding);
  if(canPlace(s.cybernet,gd,choice.reference,Number(match[1]),choice.blockId,Number(match[2]))) throw new Error(canPlace(s.cybernet,gd,choice.reference,Number(match[1]),choice.blockId,Number(match[2])));
  enterBlock(s,gd,choice,neighbor(choice.reference,Number(match[1])),Number(match[2]),events);
}

/** The searched block enters the Cybernet: its bonus icons, its effect and its threats. */
function enterBlock(s:GameState,gd:GameData,choice:PendingChoice,coord:Coord,rotation:number,events:EngineEvent[]):void {
  const bonusKeys=new Set(s.cybernet.bonusIcons.map(icon=>icon.key));
  const pb=setBlock(s,gd,coord,choice.blockId!,rotation);
  delete s.pendingChoice;
  events.push({type:"block-placed",playerId:choice.playerId,pawnId:choice.pawnId,element:"block",elementId:pb.blockId,coord:{...pb.coord}});
  for(const icon of s.cybernet.bonusIcons) if(!bonusKeys.has(icon.key)) {events.push({type:"bonus-icon-created",element:"bonus-icon",elementId:icon.key});if(icon.counterPlaced)events.push({type:"bonus-counter-placed",element:"bonus-icon",elementId:icon.key,amount:1});}
  const result=applyBlockEffectForTrigger(s,gd,pb.coord,"inCybernet",events);
  // Caller events per primitive leaf: a single resolution is its own leaf; a sequence reports each step (T-DATA-011).
  for(const leaf of effectLeaves(result)){
    if(leaf.kind==="area-attack") events.push({type:"roll",playerId:choice.playerId,actionType:"resolve-choice",roll:[...leaf.result.roll]});
    if(leaf.kind==="gain-bonus-all-players")for(const playerId of leaf.playerIds)events.push({type:"bonus-awarded",playerId,element:"block",elementId:pb.blockId,amount:leaf.amount});
  }
  checkWin(s);
  if(!s.winnerId && !s.pendingBlockSacrifices && !s.pendingBlockDiscards) deployThreats(s,gd,pb.coord);
}
