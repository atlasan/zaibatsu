// Effect op search-action-deck (ADR-0027): at the beginning of their turn the holder of the source control card may
// take any one card from the action deck into their hand, then shuffles the deck, or declines (Google ex Machina,
// SR-BOARD-029). Control-card-phase kind search-action-deck; it opens and answers choice search-deck.
// Catalog: spec/engine/ops.json (search-action-deck). Mirror: impl/go/internal/engine/op_search_action_deck.go.
import {defineOp,type OpChoiceOutcome,type OpContext,type OpEffect} from "./ops-define.ts";
import type {GameData,GameState,PendingChoice} from "../domain/types.ts";
import type {Action} from "./index.ts";
import {openPhaseChoice} from "./phase-effects.ts";
import {controlCardPhaseSourceAvailable} from "./control-card-phase.ts";
import {controllerHandRevealed} from "./player-view.ts";

/** Decline plus one response per distinct action-deck card id, in id order. */
function searchDeckResponses(s:GameState,gd:GameData):Action[] {
 const choice=s.pendingChoice,e=s.pendingEffects?.[0];
 if(choice?.kind!=="search-deck" || s.phase!=="beginning" || s.pendingPhase!=="beginning" || choice.playerId!==s.players[s.currentPlayer]?.id || e?.source!=="control-card" || choice.effectId!==e.id || !controlCardPhaseSourceAvailable(s,gd,e))return [];
 const base={type:"resolve-choice" as const,choiceId:choice.id,playerId:choice.playerId};
 return [{...base,optionId:"skip" as const},...[...new Set(s.deck)].sort().map(cardId=>({...base,optionId:"search" as const,cardId}))];
}

/** Answers the open search-deck choice: decline without reading randomness, or move the chosen card from the action deck to the holder's hand and shuffle the deck with the seeded RNG. */
function resolveSearchDeck(ctx:OpContext,_e:OpEffect,choice:PendingChoice,a:Action):OpChoiceOutcome {
 const s=ctx.state,gd=ctx.data,events=ctx.events;
 if(a.cardIds?.length || a.targetIds?.length || a.targetId || a.coord || a.spaceId || a.path?.length || a.pawnId || (a.movementIndex??0)!==0 || (a.dir??0)!==0 || (a.rotation??0)!==0 || (a.extraSkulls??0)!==0 || (a.extraRollDice??0)!==0 || a.joint)throw new Error("a deck search takes one action-deck card and nothing else");
 if(!searchDeckResponses(s,gd).some(r=>r.optionId===a.optionId && (r.cardId??"")===(a.cardId??"")))throw new Error("select a card in the action deck or decline");
 if(a.optionId==="search") {
  const cardId=a.cardId!,player=s.players.find(p=>p.id===choice.playerId)!;
  s.deck.splice(s.deck.indexOf(cardId),1);player.hand.push(cardId);s.rng.shuffle(s.deck);
  events.push({type:"deck-searched",playerId:player.id,cardId,...(controllerHandRevealed(s,gd,player.id)?{cardRevealed:true}:{})});
 }
 return {};
}

export const op=defineOp({
  id:"search-action-deck",status:"implemented",class:"primitive",suspends:"pending-choice",params:["optional"],
  bindings:[{surface:"control-card-phase",kind:"search-action-deck",triggers:["begin-turn"]}],
  resolve:(ctx,e)=>{openPhaseChoice(ctx,e,"search-deck");return undefined;},
  choices:{"search-deck":{responses:(s,gd)=>searchDeckResponses(s,gd),resolve:resolveSearchDeck}},
});
