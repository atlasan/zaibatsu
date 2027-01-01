import {activatedMissionCard,completableMissions} from "./missions.ts";
import {attachRules,cardMoveIsStealth,deleteReach} from "./pawn-traits.ts";
import {hireCost} from "./mercenaries.ts";
import {canReroll,icebreakRerollResponses} from "./rerolls.ts";
import {openingResponses} from "./opening-blocks.ts";
import {hasSkulls} from "./threats.ts";
import {movementRerollResponse} from "./movement-choice.ts";
import {deleteImmune} from "./combat.ts";
import {takeMissionResponses} from "./completed-missions.ts";
import {permittedAbilityTurn} from "./ability-turns.ts";
import {blockDetachResponses} from "./block-detach.ts";
import {blockAttackResponses} from "./block-attacks.ts";
import {effectChoiceResponses} from "./effect-choice.ts";
import {rebootDestinations} from "./reboot-destinations.ts";
import {blockSacrificeOptions} from "./block-sacrifices.ts";
import {blockDiscardChoice} from "./block-discards.ts";
import {abilityUseSpent} from "./use-markers.ts";
import {rolledMovementError,movementChoicePreview} from "./movement-choice.ts";
import {CHAOS,chaosFaces} from "./rival.ts";
import {adjacentFaceDown} from "./cybernet-layouts.ts";
import {flipResponses,searchDeclarationError,searchPlacementResponses} from "./search-choice.ts";
import {deleteActivationOptions} from "./delete-profile.ts";
import { currentPlayer, pawnById, type GameData, type GameState, type Movement } from "../domain/types.ts";
import { neighbor } from "../domain/hex.ts";
import { applyActionWithEvents, cloneGameState, type Action } from "./index.ts";
import { effectiveAbility } from "./combat.ts";
import { effectiveMovementOptions, canActivateMovementOption, stepTargets, movementStepModifier, type SpaceRef } from "./movement.ts";
import { validSearchPlacements } from "./abilities.ts";
import { choiceOp } from "./ops-registry.ts";
import { availableAttachmentSlots } from "./attachment-slots.ts";
import { targetIceNullified } from "./attach.ts";
import { attachedFreeIcebreaker, icebreaksAdjacent } from "./icebreaker.ts";
import { sacrificeAttackCard } from "./sacrifice-attack.ts";
import { PHASE_ORDER_CHOICE_KIND, phaseOrderResponses } from "./phase-effects.ts";
import { blockAttachmentSides } from "./block-attachment-space.ts";

export interface AvailableAction {
  action: Action;
  unresolvedTargets?:Array<{pawnId:string;reason:string}>;
  movement?: Movement;
  targets?: SpaceRef[];
  responses?: Action[];
  maxSteps?: number;
  /** Extra skulls per hand card the caller names in cardIds (Sara Jane). */
  skullsPerDiscard?: number;
  directions?: number[];
}

/** Engine-owned action templates. Paths and dice assignments are completed by the caller.
 * The query never resolves a random outcome, changes state, or advances the live RNG. */
export function availableActions(s: GameState, gd: GameData,viewerId?:string): AvailableAction[] {
  if (s.winnerId) return [];
  if(!s.pendingChoice && !s.pendingAttack && !s.pendingThreats && !s.pendingPhase && gd.regressionFixture!=="provisional-v1" && (s.phase!=="action" || !!viewerId && viewerId!==s.players[s.currentPlayer]?.id)) return [...(s.phase==="recycle" && (!viewerId || viewerId===s.players[s.currentPlayer]!.id)?[{action:{type:"recycle" as const}}]:[]),...outsideTurnOptions(s,gd,viewerId??s.players[s.currentPlayer]!.id)];
  if(viewerId && !s.pendingBlockSacrifices && !s.pendingBlockDiscards && viewerId!==(s.pendingChoice?.playerId??s.pendingAttack?.playerId??s.players[s.currentPlayer]?.id)) return [];
  if(s.pendingBlockSacrifices) {const id=viewerId??s.pendingChoice?.playerId,d=s.pendingBlockSacrifices.decisions.find(d=>d.playerId===id && !d.submitted);if(!d)return [];const o=blockSacrificeOptions(s,gd,d.id);return [{action:{type:"resolve-choice",playerId:d.playerId,choiceId:d.id,optionId:"sacrifice"},...(o.responses.length?{responses:o.responses}:{}),...(o.unresolvedTargets.length?{unresolvedTargets:o.unresolvedTargets}:{})}];}
  if(s.pendingBlockDiscards) {const id=viewerId??s.pendingChoice?.playerId,d=s.pendingBlockDiscards.decisions.find(d=>d.playerId===id && !d.submitted);return d?[{action:{type:"resolve-choice",playerId:d.playerId,choiceId:d.id,optionId:"discard"}}]:[];}
  if(s.pendingChoice?.kind===PHASE_ORDER_CHOICE_KIND)return [{action:{type:"resolve-choice",choiceId:s.pendingChoice.id},responses:phaseOrderResponses(s)}];
  if(s.pendingChoice?.kind==="block-detach")return [{action:{type:"resolve-choice",choiceId:s.pendingChoice.id},responses:blockDetachResponses(s,gd)}];
  if(s.pendingChoice?.kind==="take-mission")return [{action:{type:"resolve-choice",choiceId:s.pendingChoice.id},responses:takeMissionResponses(s)}];
  if(s.pendingChoice?.kind==="icebreak-reroll")return [{action:{type:"resolve-choice",choiceId:s.pendingChoice.id},responses:icebreakRerollResponses(s)}];
  if(s.pendingChoice?.kind==="opening-block")return [{action:{type:"resolve-choice",choiceId:s.pendingChoice.id},responses:openingResponses(s,gd)}];
  if(s.pendingChoice?.kind==="flip-block")return [{action:{type:"resolve-choice",choiceId:s.pendingChoice.id},responses:flipResponses(s)}];
  if(s.pendingChoice?.kind==="block-attack")return [{action:{type:"resolve-choice",choiceId:s.pendingChoice.id},responses:blockAttackResponses(s,gd)}];
  if(s.pendingChoice?.kind==="effect-choice")return [{action:{type:"resolve-choice",choiceId:s.pendingChoice.id},responses:effectChoiceResponses(s,gd)}];
  // a registry op's choice offers exactly its responses (steal-card, T-DATA-018; space-discard, T-DATA-019;
  // prevent-elimination, T-DATA-021), or nothing when they cannot be listed, as Go AvailableActions does
  const opResponses=s.pendingChoice ? choiceOp(s.pendingChoice.kind)?.choice.responses : undefined;
  if(s.pendingChoice && opResponses) {let responses:Action[];try {responses=opResponses(s,gd);} catch {return [];}return [{action:{type:"resolve-choice",choiceId:s.pendingChoice.id},responses}];}
  if(s.pendingChoice?.kind==="move-path") {const preview=movementChoicePreview(s,gd),responses:Action[]=[...(preview.canFinish?[{type:"resolve-choice" as const,playerId:s.pendingChoice.playerId,choiceId:s.pendingChoice.id,optionId:"move" as const}]:[]),...movementRerollResponse(s,gd)];return [{action:{type:"resolve-choice",choiceId:s.pendingChoice.id,optionId:"move"},...(preview.nextTargets.length?{targets:preview.nextTargets}:{}),...(preview.budget?{maxSteps:preview.budget}:{}),...(responses.length?{responses}:{})}];}
  // a registry op's choice publishes its targets (relocate-pawn, T-DATA-017)
  if (s.pendingChoice) {const targets=choiceOp(s.pendingChoice.kind)?.choice.targets;return [{action:{type:"resolve-choice",choiceId:s.pendingChoice.id},...(targets ? {targets:targets(s,gd)} : {}),...(s.pendingChoice.kind === "place-block"?{responses:searchPlacementResponses(s,gd)}:{})}];}
  if (s.pendingAttack) {const other=s.pendingAttack.playerId!==s.players[s.currentPlayer]?.id?{playerId:s.pendingAttack.playerId}:{};return [{ action: { type: "assign-delete",...other } },...(canReroll(s,gd,s.pendingAttack.playerId)?[{action:{type:"reroll" as const,...other}}]:[])];}
  if (s.pendingThreats?.stage === "retaliation") return [{ action: { type: "assign-threat-attack" } }];
  if (s.phase === "recycle") return [{ action: { type: "recycle" } }];
  if (s.phase !== "action" && !(s.pendingPhase && s.pendingThreats)) return [];
  const p = currentPlayer(s), out: AvailableAction[] = [];
  const add = (action: Action) => out.push({ action });
  if (s.pendingThreats?.stage === "response") add({type:"assign-threat-attack"});
  if (!s.pendingThreats) add({type:"pass"});
  const hand = [...new Set(p.hand)];
  const probe = (action: Action) => {
    if (applyActionWithEvents(cloneGameState(s), gd, action).accepted) add(action);
  };
  for (const placed of s.cybernet.pawns.filter(pawn => pawn.ownerId === p.id)) {
    const pawn = pawnById(gd, placed.pawnId);
    if (!pawn) continue;
    if (!s.pendingThreats) {
      for (const [movementIndex, option] of effectiveMovementOptions(gd,pawn,placed.attachments).entries()) {
        if(gd.regressionFixture!=="provisional-v1" && option.rolledPerTurn) continue;
        const copy = cloneGameState(s);
        if (canActivateMovementOption(copy,currentPlayer(copy),pawn.id,option)) continue;
        const cards = option.movement.activation === "card" ? hand.filter(id => (gd.cards.find(card=>card.id===id)?.movement ?? 0)>0) : [undefined];
        for (const cardId of cards) {
          const type = option.movement.type === "hex" ? "move-hex" : cardId && movementIndex===0 ? "play-move" : "move-steps";
          const action: Action = {type,pawnId:pawn.id,...(cardId?{cardId}:{}),...(movementIndex?{movementIndex}:{})};
          if(gd.regressionFixture!=="provisional-v1" && ["d6","2d6"].includes(option.movement.type)) {const rolled:Action={...action,type:"roll-movement"};if(!rolledMovementError(s,gd,rolled)) out.push({action:rolled,movement:option.movement});continue;}
          if (option.movement.type === "hex") {
            const directions=[0,1,2,3,4,5].filter(dir=>s.cybernet.at(neighbor(placed.coord,dir)) && applyActionWithEvents(cloneGameState(s),gd,{...action,dir}).accepted);
            if (directions.length) out.push({action,movement:option.movement,directions});
          } else {
            const movement = cardId && movementIndex===0 ? {type:"steps" as const,steps:gd.cards.find(card=>card.id===cardId)!.movement!,activation:"card" as const} : option.movement;
            const maximum=Math.max(0,(movement.type==="d6"?6:movement.type==="2d6"?12:movement.steps??0)+movementStepModifier(gd,placed,cardId && movementIndex===0 ? cardMoveIsStealth(gd,placed,cardId) : option.stealth));
            const targets=stepTargets(gd,s.cybernet,placed.coord,placed.spaceId,pawn.id);
            if(gd.regressionFixture!=="provisional-v1") {
              const canStop=applyActionWithEvents(cloneGameState(s),gd,action).accepted;
              if(canStop || maximum>0 && targets.length) out.push({action,movement,...(maximum>0 && targets.length?{targets}:{}),...(maximum?{maxSteps:maximum}:{}),...(canStop?{responses:[action]}:{})});
            } else if (maximum>0 && targets.length) out.push({action,movement,targets,maxSteps:maximum});
          }
        }
      }
      if(gd.regressionFixture!=="provisional-v1" && (pawn.movement.activation==="once-per-turn" || ["d6","2d6"].includes(pawn.movement.type)) && effectiveMovementOptions(gd,pawn,placed.attachments).length) {
        const targets=stepTargets(gd,s.cybernet,placed.coord,placed.spaceId,pawn.id);for(const cardId of hand) {const steps=gd.cards.find(c=>c.id===cardId)?.movement??0;if(steps<=0) continue;const maximum=Math.max(0,steps+movementStepModifier(gd,placed,cardMoveIsStealth(gd,placed,cardId))),action:Action={type:"play-move",pawnId:pawn.id,cardId},canStop=applyActionWithEvents(cloneGameState(s),gd,action).accepted;if(canStop || maximum>0 && targets.length) out.push({action,movement:{type:"steps",steps,activation:"card"},...(maximum>0 && targets.length?{targets}:{}),...(maximum?{maxSteps:maximum}:{}),...(canStop?{responses:[action]}:{})});}
      }
      // Any movement-valued card may also activate a separately granted card move.
      const search=effectiveAbility(gd,pawn,placed.attachments,"search");
      if (search && search.activation!=="none" && !(search.activation==="once-per-turn" && abilityUseSpent(s,gd,p,pawn.id,"search"))) {
        const cards=search.activation==="card"?hand:[undefined];
        if(gd.regressionFixture!=="provisional-v1") {
          for(const cardId of cards) for(const at of [undefined,...adjacentFaceDown(s,placed.coord)]) if(!searchDeclarationError(s,gd,p.id,pawn.id,cardId,at)) add({type:cardId?"play-search":"search",pawnId:pawn.id,...(cardId?{cardId}:{}),...(at?{coord:at}:{})});
        } else try {
          for (const placement of validSearchPlacements(s,gd,pawn.id)) for (const cardId of cards) add({type:cardId?"play-search":"search",pawnId:pawn.id,...(cardId?{cardId}:{}),dir:placement.dir,rotation:placement.rotation});
        } catch { /* No legal placement or exhausted pile. */ }
      }
    }
    const targets=s.cybernet.pawns.filter(other=>other.pawnId!==pawn.id && other.coord.q===placed.coord.q && other.coord.r===placed.coord.r);
    const threats=(s.threats??[]).filter(t=>t.coord.q===placed.coord.q && t.coord.r===placed.coord.r && t.status!=="eliminated");
    const reach=deleteReach(gd,placed),perDiscard=attachRules(gd,placed.attachments).reduce((sum,rule)=>sum+(rule.skullsPerDiscard??0),0);
    const far=reach && !s.pendingThreats?s.cybernet.pawns.filter(other=>(other.coord.q!==placed.coord.q || other.coord.r!==placed.coord.r) && !deleteImmune(gd,other)):[];
    const addDelete=(action:Action)=>out.push({action,...(perDiscard?{skullsPerDiscard:perDiscard}:{})});
    for(const del of deleteActivationOptions(gd,pawn,placed.attachments)) {
    if (!hasSkulls(s,gd,pawn.id) && !perDiscard) continue;
    if (del && del.activation!=="none" && !(del.activation==="once-per-turn" && abilityUseSpent(s,gd,p,pawn.id,"delete")) && (targets.length||threats.length||far.length)) {
      for (const cardId of del.activation==="card"?hand.filter(id=>gd.cards.find(c=>c.id===id)?.activates?.includes("delete")):[undefined]) {
        for (const target of far) addDelete({type:cardId?"play-delete":"delete",pawnId:pawn.id,targetId:target.pawnId,...(cardId?{cardId}:{})});
        if (!targets.length && !threats.length) continue;
        addDelete({type:"roll-delete",pawnId:pawn.id,...(cardId?{cardId}:{})});
        if(gd.regressionFixture!=="provisional-v1" && threats.length && s.cybernet.pawns.filter(other=>other.ownerId===p.id && other.coord.q===placed.coord.q && other.coord.r===placed.coord.r && hasSkulls(s,gd,other.pawnId)).length>1) addDelete({type:"roll-delete",pawnId:pawn.id,joint:true,...(cardId?{cardId}:{})});
        if (!threats.length && !s.pendingThreats) for (const target of targets) addDelete({type:cardId?"play-delete":"delete",pawnId:pawn.id,targetId:target.pawnId,...(cardId?{cardId}:{})});
      }
    }
    }
    if (s.pendingThreats) continue;
    // Activated sacrifice attacks of attached cards, in attachment order (Kamikaze, SR-CARD-030).
    for (const att of placed.attachments ?? []) if (sacrificeAttackCard(gd,placed,att.cardId) || activatedMissionCard(gd,placed,att.cardId)) add({type:"activate-attachment",pawnId:pawn.id,cardId:att.cardId});
    if (pawn.sacrificeAttack) add({type:"activate-attachment",pawnId:pawn.id});
    for (const att of placed.attachments ?? []) if (attachRules(gd,[att])[0]?.discardable) add({type:"discard-attachment",pawnId:pawn.id,cardId:att.cardId});
    for (const action of completableMissions(s,gd,placed)) add(action);
    for (const target of targets) {const cost=hireCost(s,gd,p.id,target.pawnId);if (cost!==undefined && cost<=p.bonusCounters) add({type:"hire-pawn",pawnId:pawn.id,targetId:target.pawnId});}
    const pawnsOnly=attachRules(gd,placed.attachments).some(rule=>rule.icebreakerTargets==="pawns");
    const ice=effectiveAbility(gd,pawn,placed.attachments,"icebreaker");
    const iceCards:(string|undefined)[]=ice && ice.activation!=="none" && !(ice.activation==="once-per-turn" && abilityUseSpent(s,gd,p,pawn.id,"icebreaker"))?(ice.activation==="card"?hand.filter(id=>gd.cards.find(c=>c.id===id)?.activates?.includes("icebreaker")):[undefined]):[];
    // An attachment's free once-per-turn Icebreaker sits beside card activation (SR-CARD-027).
    if (attachedFreeIcebreaker(gd,pawn,placed.attachments) && !abilityUseSpent(s,gd,p,pawn.id,"icebreaker")) iceCards.push(undefined);
    if (iceCards.length) {
      for (const cardId of iceCards) {
        // Navi also reaches the placed blocks adjacent to the pawn's own, in direction order (SR-CARD-029).
        const blocks=pawnsOnly?[]:[placed.coord,...(icebreaksAdjacent(gd,placed)?[0,1,2,3,4,5].map(dir=>neighbor(placed.coord,dir)):[])];
        for (const at of blocks) {
          const block=s.cybernet.at(at), def=gd.blocks.find(b=>b.id===block?.blockId);
          if (block && block.ownerId!==p.id && def && ((def.iceFaces?.length??0)>0 || (def.iceValue && def.iceValue!=="none")) && !targetIceNullified(gd,block.attachments) && p.controlMarkersPlaced<p.controlMarkersTotal) add({type:cardId?"play-icebreak-block":"icebreak-block",pawnId:pawn.id,coord:at,...(cardId?{cardId}:{})});
        }
        if (chaosFaces(s,placed.coord).length) add({type:cardId?"play-icebreak-pawn":"icebreak-pawn",pawnId:pawn.id,targetId:CHAOS,...(cardId?{cardId}:{})});
        for (const target of targets) {
          const def=pawnById(gd,target.pawnId);
          if (target.ownerId!==p.id && def && ((def.iceFaces?.length??0)>0 || (def.iceValue && def.iceValue!=="none")) && !targetIceNullified(gd,target.attachments)) add({type:cardId?"play-icebreak-pawn":"icebreak-pawn",pawnId:pawn.id,targetId:target.pawnId,...(cardId?{cardId}:{})});
        }
      }
    }
    for (const threat of s.threats??[]) if (threat.status==="eliminated") probe({type:"collect-threat",pawnId:pawn.id,targetId:threat.id});
    for (const cardId of hand) {
      const attach=gd.cards.find(c=>c.id===cardId)?.attach;
      if (attach?.as==="pawn") {
        if(gd.regressionFixture==="provisional-v1") probe({type:"attach-pawn",cardId,targetId:pawn.id});
        else for(const slot of availableAttachmentSlots(gd,placed,attach.slot)) probe({type:"attach-pawn",cardId,targetId:pawn.id,slotRef:slot.ref});
      }
      if (attach?.as==="block") {
        if (gd.regressionFixture==="provisional-v1") probe({type:"attach-block",cardId,pawnId:pawn.id,coord:placed.coord});
        else for (const side of blockAttachmentSides(gd,s.cybernet,placed.coord)) probe({type:"attach-block",cardId,pawnId:pawn.id,coord:placed.coord,dir:side});
      }
      if (attach?.as==="enemy") for (const target of targets) {
        if(gd.regressionFixture==="provisional-v1") probe({type:"attach-enemy",cardId,pawnId:pawn.id,targetId:target.pawnId});
        else for(const slot of availableAttachmentSlots(gd,target,attach.slot)) probe({type:"attach-enemy",cardId,pawnId:pawn.id,targetId:target.pawnId,slotRef:slot.ref});
      }
    }
  }
  if (!s.pendingThreats) for (const pawnId of s.eliminated) {
    const destinations=gd.regressionFixture==="provisional-v1"?[undefined]:rebootDestinations(s,gd,p.id,pawnId);
    for(const destination of destinations) {
      const target=destination?{coord:destination.coord,spaceId:destination.spaceId}:{};
      if(pawnById(gd,pawnId)?.abilities?.some(a=>a.ability==="reboot" && a.activation==="once-per-turn"))probe({type:"reboot",pawnId,...target});
      for (const cardId of hand.filter(id=>gd.cards.find(c=>c.id===id)?.activates?.includes("reboot"))) probe({type:"play-reboot-card",cardId,pawnId,...target});
      if (p.hand.length>=4) probe({type:"play-reboot",cardIds:p.hand.slice(0,4),pawnId,...target});
    }
  }
  return structuredClone(out);
}

function outsideTurnOptions(s:GameState,gd:GameData,viewerId:string):AvailableAction[] {
 const index=s.players.findIndex(p=>p.id===viewerId);if(index<0)return [];
 const candidate=cloneGameState(s);candidate.currentPlayer=index;candidate.phase="action";
 return availableActions(candidate,gd).flatMap(option=>{
  const action={...option.action,playerId:viewerId};
  if(!permittedAbilityTurn(s,gd,action))return [];
  if(!applyActionWithEvents(cloneGameState(s),gd,action).accepted)return [];
  return [{...option,action,...(option.responses?{responses:option.responses.map(a=>({...a,playerId:viewerId}))}:{})}];
 });
}
