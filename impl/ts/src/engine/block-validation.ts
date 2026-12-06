// Whole-block constructor validators as an ordered list (ADR-0027, T-DATA-007).
// Mirrors impl/go/internal/engine/block_validation.go. Validators police every block whatever kinds it
// uses, so cross-kind field checks and the place/collect pair rule hold for any content. An op only
// names its owning validator.
import type {Block,GameData} from "../domain/types.ts";
import {validateBlockDefenseSpaces} from "./defense.ts";
import {validateSpaceArrows} from "./space-arrows.ts";
import {validateBlockAttack} from "./block-attacks.ts";
import {validateBlockDetach} from "./block-detach.ts";
import {validateHandSizeSpaces} from "./hand-size.ts";
import {validateMarkerHandDiscard} from "./block-hand-discards.ts";
import {validateControllerCore} from "./reboot-destinations.ts";
import {validateControlledPlacement} from "./controlled-placement.ts";
import {validateSpaceEffects} from "./space-effects.ts";
import {validateBlockSacrifices} from "./block-sacrifices.ts";
import {validateGlobalBonusEffect} from "./bonus-pool.ts";
import {validateBlockBonus} from "./block-bonus.ts";

export interface BlockContentValidator{
  /** The TS validator name; equals catalog op.validator.ts for each op in `ops`. */
  readonly name:string;
  /** Catalog ops whose validator this is (empty for space-level validators). */
  readonly ops:readonly string[];
  /** Throws the validator's error. */
  readonly run:(block:Block,gd:GameData,strict:boolean)=>void;
}

const validator=(name:string,ops:readonly string[],run:BlockContentValidator["run"]):BlockContentValidator=>Object.freeze({name,ops:Object.freeze([...ops]),run});

/** The TS constructor order newGame has always used. The Go list keeps its own current order; aligning them is T-DATA-008. */
export const BLOCK_CONTENT_VALIDATORS:readonly BlockContentValidator[]=Object.freeze([
  validator("validateBlockDefenseSpaces",[],(block,_gd,strict)=>validateBlockDefenseSpaces(block,strict)),
  validator("validateSpaceArrows",[],block=>validateSpaceArrows(block)),
  validator("validateBlockAttack",["attack-pawn"],block=>validateBlockAttack(block)),
  validator("validateBlockDetach",["discard-pawn-attachments"],block=>validateBlockDetach(block)),
  validator("validateHandSizeSpaces",[],block=>validateHandSizeSpaces(block)),
  validator("validateMarkerHandDiscard",["discard-hands-above-markers"],block=>validateMarkerHandDiscard(block)),
  validator("validateControllerCore",["controller-core"],block=>validateControllerCore(block)),
  validator("validateControlledPlacement",["place-controlled-pawn"],(block,gd)=>validateControlledPlacement(block,gd)),
  validator("validateSpaceEffects",[],(block,_gd,strict)=>validateSpaceEffects(block,strict)),
  validator("validateBlockSacrifices",["sacrifice-per-player"],(block,_gd,strict)=>validateBlockSacrifices(block,strict)),
  validator("validateGlobalBonusEffect",["gain-bonus-all-players"],(block,_gd,strict)=>validateGlobalBonusEffect(block,strict)),
  validator("validateBlockBonus",["collect-block-bonus","place-block-bonus"],(block,_gd,strict)=>validateBlockBonus(block,strict)),
]);

/** Runs every validator for the block in list order; throws the first error. `strict` is official construction. */
export function validateBlockContent(block:Block,gd:GameData,strict:boolean):void{
  for(const v of BLOCK_CONTENT_VALIDATORS)v.run(block,gd,strict);
}
