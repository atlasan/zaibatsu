// The card an attachment stands for. A mission card's active tag adds its class and attributes to the attached pawn
// (Shadowraiders rulebook pp.15-16, ADR-0047), so every rule that reads an attachment asks here.
// Mirror: impl/go/internal/engine/attached_card.go.
import type {ActionCard,GameData,MissionTag} from "../domain/types.ts";

/** The parts of an attachment that select its card and tag. */
export interface AttachedRef {cardId:string;missionTag?:number;}

export function activeMissionTag(card:ActionCard|undefined,att:AttachedRef):MissionTag|undefined {
  return att.missionTag ? card?.mission?.tags[att.missionTag-1] : undefined;
}

export function attachedCard(gd:GameData,att:AttachedRef):ActionCard|undefined {
  const card=gd.cards.find(c=>c.id===att.cardId),tag=activeMissionTag(card,att);
  if(!card || !tag || tag.kind==="mark") return card; // a mark's class and dice belong to the mark, not the pawn
  return {...card,...(tag.class?{class:tag.class}:{}),attach:{...card.attach!,...tag.grants}};
}
