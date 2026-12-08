// Mirrors impl/go/internal/engine/shadowraiders_mode_boundary_test.go.
import {expect,test} from "bun:test";
import {loadMode} from "../src/data/index.ts";
import {newGame} from "../src/engine/index.ts";

test("Outbreak loads but newGame rejects its setup",()=>{
  // Mirrors TestOutbreakModeLoadsButNewGameRejectsSetup: the pack loader recomposes Outbreak's play set
  // ([speedrunners, shadowraiders]), so its content loads (the Speedrunners blocks plus the Guard threat), but the mode
  // stays non-executable: newGame rejects its first setup step until T-PLAY-002 transcribes Central Core 02 and the
  // Outbreak markers. Loads the canonical data, whose manifest is v2 (T-DATA-036).
  const data=loadMode("shadowraiders","outbreak");
  expect(data.blocks.length).toBeGreaterThan(0);
  expect((data.threats??[]).map(threat=>threat.id)).toEqual(["guard"]);
  expect(data.mode.id).toBe("outbreak");
  expect(()=>newGame({data,playerNames:["Solo"],seed:1,allowProvisional:true})).toThrow(new Error(`unsupported mode setup step "central-core-02"`));
});
