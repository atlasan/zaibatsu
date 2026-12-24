// Test helper: take one physical copy of an action card out of the deck or, failing that, any hand, so a fixture
// can place it elsewhere without duplicating it. Mirror: hazardDeckTake in impl/go/internal/engine/op_discard_all_hands_test.go.
import type {GameState} from "../src/domain/types.ts";

export function pullCard(s:GameState,id:string):void{
 const at=s.deck.indexOf(id);
 if(at>=0){s.deck.splice(at,1);return;}
 for(const p of s.players){const k=p.hand.indexOf(id);if(k>=0){p.hand.splice(k,1);return;}}
 throw new Error(`${id} is neither in the deck nor in a hand`);
}
