// Builtin effect ops and `when` predicates (ADR-0027). `bun tools/scaffold.ts op <id>` inserts sorted lines
// between the ops markers. Rule: never read an imported value at module top level; builtinOps() and
// builtinPredicates() are called lazily by ops-registry.ts.
import type {OpDef,PredicateDef} from "./ops-define.ts";
// ops:imports:begin
import {op as activateBlockEffect} from "./op-activate-block-effect.ts";
import {op as areaAttack} from "./op-area-attack.ts";
import {op as attackChosenBlock} from "./op-attack-chosen-block.ts";
import {op as attackCybernet} from "./op-attack-cybernet.ts";
import {op as attackPawn} from "./op-attack-pawn.ts";
import {op as banTargetAddOns} from "./op-ban-target-add-ons.ts";
import {op as choice} from "./op-choice.ts";
import {op as collectBlockBonus} from "./op-collect-block-bonus.ts";
import {op as controllerCore} from "./op-controller-core.ts";
import {op as discardAllAttachments} from "./op-discard-all-attachments.ts";
import {op as discardAllHands} from "./op-discard-all-hands.ts";
import {op as discardAndRelocate} from "./op-discard-and-relocate.ts";
import {op as discardCards} from "./op-discard-cards.ts";
import {op as discardHand} from "./op-discard-hand.ts";
import {op as discardHandsAboveMarkers} from "./op-discard-hands-above-markers.ts";
import {op as discardHandsByMissions} from "./op-discard-hands-by-missions.ts";
import {op as discardOrSacrifice} from "./op-discard-or-sacrifice.ts";
import {op as discardPawnAttachments} from "./op-discard-pawn-attachments.ts";
import {op as discardPerControlledPawn} from "./op-discard-per-controlled-pawn.ts";
import {op as discardPhaseSource} from "./op-discard-phase-source.ts";
import {op as drawCards} from "./op-draw-cards.ts";
import {op as discardToReboot} from "./op-discard-to-reboot.ts";
import {op as eliminatePawns} from "./op-eliminate-pawns.ts";
import {op as forEach} from "./op-for-each.ts";
import {op as gainBonus} from "./op-gain-bonus.ts";
import {op as gainBonusAllPlayers} from "./op-gain-bonus-all-players.ts";
import {op as gainControlCard} from "./op-gain-control-card.ts";
import {op as gainTargetControl} from "./op-gain-target-control.ts";
import {op as loseBonus} from "./op-lose-bonus.ts";
import {op as optional} from "./op-optional.ts";
import {op as placeAdditionalControlMarker} from "./op-place-additional-control-marker.ts";
import {op as placeBlockBonus} from "./op-place-block-bonus.ts";
import {op as placeControlledPawn} from "./op-place-controlled-pawn.ts";
import {op as placeNeutralPawn} from "./op-place-neutral-pawn.ts";
import {op as placeOnControlCard} from "./op-place-on-control-card.ts";
import {op as placePawn} from "./op-place-pawn.ts";
import {op as preventByDiscardingSelf} from "./op-prevent-by-discarding-self.ts";
import {op as releasePawns} from "./op-release-pawns.ts";
import {op as relocatePawns} from "./op-relocate-pawns.ts";
import {op as returnControlMarker} from "./op-return-control-marker.ts";
import {op as sacrificeAndDraw} from "./op-sacrifice-and-draw.ts";
import {op as sacrificeAttachedPawn} from "./op-sacrifice-attached-pawn.ts";
import {op as sacrificePerPlayer} from "./op-sacrifice-per-player.ts";
import {op as searchActionDeck} from "./op-search-action-deck.ts";
import {op as seedEventSpaces} from "./op-seed-event-spaces.ts";
import {op as sequence} from "./op-sequence.ts";
import {op as spaceAttackBonus} from "./op-space-attack-bonus.ts";
import {op as spaceDefense} from "./op-space-defense.ts";
import {op as spaceDiscardAttachment} from "./op-space-discard-attachment.ts";
import {op as spaceHandSize} from "./op-space-hand-size.ts";
import {op as spaceIceBonus} from "./op-space-ice-bonus.ts";
import {op as stealRandomCard} from "./op-steal-random-card.ts";
import {op as takeCompletedMission} from "./op-take-completed-mission.ts";
// ops:imports:end
// One predicate-<id>.ts per `when` predicate (T-DATA-013), sorted by id.
import {predicate as actorControlsPawns} from "./predicate-actor-controls-pawns.ts";

export function builtinOps():readonly OpDef[]{
  return [
    // ops:list:begin
    activateBlockEffect,
    areaAttack,
    attackChosenBlock,
    attackCybernet,
    attackPawn,
    banTargetAddOns,
    choice,
    collectBlockBonus,
    controllerCore,
    discardAllAttachments,
    discardAllHands,
    discardAndRelocate,
    discardCards,
    discardHand,
    discardHandsAboveMarkers,
    discardHandsByMissions,
    discardOrSacrifice,
    discardPawnAttachments,
    discardPerControlledPawn,
    discardPhaseSource,
    discardToReboot,
    drawCards,
    eliminatePawns,
    forEach,
    gainBonus,
    gainBonusAllPlayers,
    gainControlCard,
    gainTargetControl,
    loseBonus,
    optional,
    placeAdditionalControlMarker,
    placeBlockBonus,
    placeControlledPawn,
    placeNeutralPawn,
    placeOnControlCard,
    placePawn,
    preventByDiscardingSelf,
    releasePawns,
    relocatePawns,
    returnControlMarker,
    sacrificeAndDraw,
    sacrificeAttachedPawn,
    sacrificePerPlayer,
    searchActionDeck,
    seedEventSpaces,
    sequence,
    spaceAttackBonus,
    spaceDefense,
    spaceDiscardAttachment,
    spaceHandSize,
    spaceIceBonus,
    stealRandomCard,
    takeCompletedMission,
    // ops:list:end
  ];
}

export function builtinPredicates():readonly PredicateDef[]{
  return [
    actorControlsPawns,
  ];
}
