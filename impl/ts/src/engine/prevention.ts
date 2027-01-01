import {attachedCard} from "./attached-card.ts";
import type { GameData, GameState, PendingElimination } from "../domain/types.ts";
import type { Action, EngineEvent } from "./index.ts";
import type { OpContext, OpPrevention } from "./ops-define.ts";
import { boundOp, choiceOp } from "./ops-registry.ts";

/**
 * The pawn's attached cards, once each in attachment order, whose elimination prevention kind has an op bound on the
 * elimination-prevention surface (T-DATA-021). Mirror: PreventionCards in prevention.go.
 */
export function preventionCards(s: GameState, gd: GameData, pawnId: string): string[] {
  return [...new Set((s.cybernet.pawnById(pawnId)?.attachments ?? [])
    .filter(attachment => {const kind=attachedCard(gd,attachment)?.attach?.eliminationPrevention?.kind;return kind!==undefined && !!boundOp("elimination-prevention",kind);})
    .map(attachment => attachment.cardId))];
}

/**
 * Opens only the replacement window named by a typed attachment: the prevention of the first attached prevention card
 * resolves through the op bound to its kind (surface hook, T-DATA-021), which holds the pawn's cleanup behind its choice.
 */
export function offerEliminationPrevention(s: GameState, gd: GameData, pawnId: string, cause: PendingElimination["cause"]): boolean {
  const cards = preventionCards(s,gd,pawnId);
  if (!cards.length) return false;
  if (cause === "sacrifice") return false; // a sacrifice is a chosen cost, not a preventable elimination (ADR-0034)
  if (s.pendingChoice || s.pendingEliminations?.length) throw new Error("simultaneous elimination-prevention ordering is unresolved; this combination remains provisional");
  const pawn = s.cybernet.pawnById(pawnId)!;
  if (!s.players.some(player => player.id === pawn.ownerId)) throw new Error("the prevention decision needs a controlling player");
  const prevention=gd.cards.find(card=>card.id===cards[0])!.attach!.eliminationPrevention!;
  // offerEliminationPrevention has no event sink: an elimination-prevention op emits nothing when it opens its choice.
  boundOp("elimination-prevention",prevention.kind)!.resolve(preventionOpContext(s,gd,cards[0]!,pawn.ownerId,[]),{prevention:{effect:prevention,pawnId,cause,cardIds:cards}});
  return true;
}

/**
 * The OpContext of an elimination prevention (T-DATA-021): the prevention card is the source and the threatened pawn's
 * controller the actor; there is no coordinate. Mirror: preventionOpContext in prevention.go.
 */
function preventionOpContext(s:GameState,gd:GameData,cardId:string,actor:string,events:EngineEvent[]):OpContext {
  return {state:s,data:gd,surface:"elimination-prevention",trigger:"on-elimination",sourceId:cardId,actor,events};
}

/**
 * The open prevent-elimination choice's responses: prevent with each attached prevention card, then allow. The
 * prevent-by-discarding-self op choice offers them (T-DATA-021).
 */
export function preventionResponses(s: GameState, gd: GameData): Action[] {
  const choice=s.pendingChoice;
  if (choice?.kind!=="prevent-elimination") return [];
  return [
    ...preventionCards(s,gd,choice.pawnId).map(cardId=>({type:"resolve-choice" as const,choiceId:choice.id,playerId:choice.playerId,optionId:"prevent" as const,cardId})),
    {type:"resolve-choice",choiceId:choice.id,playerId:choice.playerId,optionId:"allow"},
  ];
}

/**
 * The elimination-prevention choice shell (T-DATA-021): checks the open choice is current, holds the pending
 * elimination and is answered by an op bound on elimination-prevention, runs that op's OpChoice
 * (prevent-by-discarding-self answers prevent-elimination) and closes the choice and the pending elimination.
 * resolveOpChoice then resumes the phase. Authority is checked by the shared live choice adapter.
 */
export function resolveEliminationChoice(s: GameState, gd: GameData, action: Action, events: EngineEvent[]): void {
  const choice=s.pendingChoice, pending=s.pendingEliminations?.[0];
  if (!choice || choice.id!==action.choiceId || pending?.id!==choice.effectId) throw new Error("unknown or stale elimination choice");
  const answered=choiceOp(choice.kind);
  if (!answered?.op.bindings.some(b=>b.surface==="elimination-prevention")) throw new Error("unknown or stale elimination choice");
  const effect=gd.cards.find(card=>card.id===choice.cardId)?.attach?.eliminationPrevention;
  const prevention:OpPrevention={...(effect?{effect}:{}),pawnId:choice.pawnId,cause:pending.cause,cardIds:choice.cardIds??[]};
  answered.choice.resolve(preventionOpContext(s,gd,choice.cardId,choice.playerId,events),{prevention},choice,action);
  delete s.pendingChoice;
  delete s.pendingEliminations;
  delete s.attackCredit;
}
