// Whole-board block effects of the Shadowraiders blocks (SH-BOARD-003). Mirror: impl/go/internal/engine/board_effects_test.go.
import {expect,test} from "bun:test";
import {runScenarios} from "./scenario.ts";
import {runOpVectors} from "./ops-vectors.ts";

test("whole-board effects: catalog vectors",()=>{
  for(const id of ["discard-hands-by-missions","draw-cards","eliminate-pawns","lose-bonus","release-pawns","relocate-pawns","seed-event-spaces","take-completed-mission"])expect(runOpVectors(id)).toEqual([]);
});
test("whole-board effects: shared golden",()=>{expect(runScenarios("board-effects.json",name=>!name.startsWith("NORAD"))).toEqual([]);});
test("NORAD: takes a completed mission",()=>{expect(runScenarios("board-effects.json",name=>name.startsWith("NORAD"))).toEqual([]);});
