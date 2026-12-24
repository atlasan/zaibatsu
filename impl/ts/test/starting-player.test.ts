import {expect,test} from "bun:test";
import {newRng} from "../src/domain/rng.ts";
import {rollStartingPlayer,startingSeatOrder} from "../src/engine/index.ts";
// SR-SETUP-005 / ADR-0033. Mirrors impl/go/internal/engine/starting_player_test.go.
test("starting player: the highest roll starts and play passes left",()=>{
 expect(rollStartingPlayer(newRng(42),4)).toEqual({rounds:[[6,4,2,5]],start:0});
 expect(startingSeatOrder(["A","B","C","D"],2)).toEqual(["C","D","A","B"]);
});
test("starting player: players tied for the highest roll reroll among themselves",()=>{
 expect(rollStartingPlayer(newRng(1),4)).toEqual({rounds:[[2,2,2,1],[5,5,4,0],[1,4,0,0]],start:1});
});
