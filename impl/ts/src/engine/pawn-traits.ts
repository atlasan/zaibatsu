// Printed pawn and attachment traits that change how other rules read a pawn (Shadowraiders rulebook pp.11-13 and the
// control and action cards): stealth, quiet movement, dice limited to a target class, ranged Delete, area immunity.
// Mirror: impl/go/internal/engine/pawn_traits.go.
import type {PawnOnBoard} from "../domain/pawn_board.ts";
import {pawnById,type Attach,type ClassSkulls,type DefenseDie,type DeleteRange,type GameData,type GameState,type Threat,type ThreatOnBoard} from "../domain/types.ts";
import {activeMissionTag,attachedCard,type AttachedRef} from "./attached-card.ts";
import {effectivePawnClasses} from "./attach.ts";

export function attachRules(gd:GameData,atts:readonly AttachedRef[]|undefined):Attach[] {
  return (atts??[]).flatMap(att=>attachedCard(gd,att)?.attach??[]);
}

/** A stealth step on a movement card is stealth only for a pawn with a card-activated stealth badge (p.12). */
export function cardMoveIsStealth(gd:GameData,pawn:PawnOnBoard,cardId:string|undefined):boolean {
  if(!gd.cards.find(card=>card.id===cardId)?.movementStealth) return false;
  const movement=pawnById(gd,pawn.pawnId)?.movement,rules=attachRules(gd,pawn.attachments);
  return !rules.some(rule=>rule.blocksStealth) && (!!movement?.stealth && movement.activation==="card" || rules.some(rule=>rule.grantsStealth && !rule.grantsMovement?.length));
}

/** The pawn's movement and Delete wake no threats (Merc B, Cyberninja, Masamune). */
export function wakesNoThreats(gd:GameData,pawnId:string,pawn:PawnOnBoard|undefined):boolean {
  const definition=pawnById(gd,pawnId);
  return definition?.special==="does-not-activate-threats" || !!definition?.wakesNoThreats || attachRules(gd,pawn?.attachments).some(rule=>rule.wakesNoThreats);
}

/** A mark's attack die, defense and class come from the Mark tag of its mission card (p.17). */
export function threatDefinition(gd:GameData,threat:ThreatOnBoard):(Threat&{class?:string[]})|undefined {
  if(!threat.id.startsWith("mark:")) return gd.threats?.find(t=>t.id===threat.threatId);
  const tag=gd.cards.find(card=>card.id===threat.threatId)?.mission?.tags.find(t=>t.kind==="mark");
  return tag && {id:threat.threatId,name:tag.name,type:"mark",...(tag.attackDie?{attackDie:tag.attackDie}:{}),...(tag.defense?{defense:tag.defense}:{}),...(tag.class?{class:tag.class}:{})};
}
/** Whether a threat still answers in its block: Chaos' sections without an attack die, and defeated threats, do not (p.20). */
export const threatAnswers=(gd:GameData,threat:ThreatOnBoard):boolean=>threat.status!=="eliminated" && !(threatDefinition(gd,threat)?.type==="chaos" && !threatDefinition(gd,threat)!.attackDie);

export function threatHasClass(gd:GameData,threat:ThreatOnBoard,name:string):boolean {
  const definition=threatDefinition(gd,threat);
  return !!definition && (definition.type===name || !!definition.class?.includes(name));
}
export function targetHasClass(s:GameState,gd:GameData,id:string,name:string):boolean {
  const pawn=s.cybernet.pawnById(id),threat=(s.threats??[]).find(t=>t.id===id);
  return pawn?effectivePawnClasses(gd,pawn).includes(name):!!threat && threatHasClass(gd,threat,name);
}

/** One class per extra Delete die the pawn gains while such a target is present, native dice first. */
export function limitedDice(gd:GameData,pawn:PawnOnBoard,present:(name:string)=>boolean):string[] {
  const extra:ClassSkulls[]=[...pawnById(gd,pawn.pawnId)?.skullsAgainst??[],...attachRules(gd,pawn.attachments).flatMap(rule=>rule.skullsAgainst??[])];
  return extra.filter(entry=>present(entry.class)).flatMap(entry=>Array.from({length:entry.skulls},()=>entry.class));
}

/** The widest Cybernet-wide Delete the pawn has: an unlimited one wins over a limited one. */
export function deleteReach(gd:GameData,pawn:PawnOnBoard):DeleteRange|undefined {
  const native=pawnById(gd,pawn.pawnId)?.deleteRange;
  const ranges=[...(native?[native]:[]),...attachRules(gd,pawn.attachments).flatMap(rule=>rule.deleteRange??[])];
  return ranges.find(range=>range.maxSkulls===undefined) ?? ranges.sort((a,b)=>b.maxSkulls!-a.maxSkulls!)[0];
}

/** Whether the pawn ignores an area attack whose source has these classes (Hardsuits). */
export function ignoresAttack(gd:GameData,pawn:PawnOnBoard,classes:readonly string[]):boolean {
  return classes.length>0 && attachRules(gd,pawn.attachments).some(rule=>rule.ignoresClassAttacks?.some(name=>classes.includes(name)));
}

/** Sets the shielding of the named faces. */
export function overlayDice(dice:DefenseDie[],changes:readonly DefenseDie[]):DefenseDie[] {
  return changes.length?dice.map(die=>({...die,shielded:changes.findLast(change=>change.value===die.value)?.shielded??die.shielded})):dice;
}

/** The active cargo of a mission attachment, if any. */
export function activeCargo(gd:GameData,att:AttachedRef):boolean {
  return activeMissionTag(gd.cards.find(card=>card.id===att.cardId),att)?.kind==="cargo";
}
