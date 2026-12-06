// Builtin effect ops (ADR-0027). `bun tools/scaffold.ts op <id>` inserts sorted lines between the markers.
// Rule: never read an imported value at module top level; builtinOps() is called lazily by ops-registry.ts.
import type {OpDef} from "./ops-define.ts";
// ops:imports:begin
import {op as areaAttack} from "./op-area-attack.ts";
import {op as attackPawn} from "./op-attack-pawn.ts";
import {op as collectBlockBonus} from "./op-collect-block-bonus.ts";
import {op as controllerCore} from "./op-controller-core.ts";
import {op as discardHandsAboveMarkers} from "./op-discard-hands-above-markers.ts";
import {op as discardPawnAttachments} from "./op-discard-pawn-attachments.ts";
import {op as discardPerControlledPawn} from "./op-discard-per-controlled-pawn.ts";
import {op as gainBonus} from "./op-gain-bonus.ts";
import {op as gainBonusAllPlayers} from "./op-gain-bonus-all-players.ts";
import {op as placeBlockBonus} from "./op-place-block-bonus.ts";
import {op as placeControlledPawn} from "./op-place-controlled-pawn.ts";
import {op as placeNeutralPawn} from "./op-place-neutral-pawn.ts";
import {op as placePawn} from "./op-place-pawn.ts";
import {op as returnControlMarker} from "./op-return-control-marker.ts";
import {op as sacrificePerPlayer} from "./op-sacrifice-per-player.ts";
import {op as sequence} from "./op-sequence.ts";
// ops:imports:end

export function builtinOps():readonly OpDef[]{
  return [
    // ops:list:begin
    areaAttack,
    attackPawn,
    collectBlockBonus,
    controllerCore,
    discardHandsAboveMarkers,
    discardPawnAttachments,
    discardPerControlledPawn,
    gainBonus,
    gainBonusAllPlayers,
    placeBlockBonus,
    placeControlledPawn,
    placeNeutralPawn,
    placePawn,
    returnControlMarker,
    sacrificePerPlayer,
    sequence,
    // ops:list:end
  ];
}
