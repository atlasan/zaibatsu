// Mirrors impl/go/internal/engine/shadowraiders_mode_boundary_test.go.
import {afterEach,expect,test} from "bun:test";
import {loadGameData} from "../src/data/index.ts";
import {newGame} from "../src/engine/index.ts";
import {copyCanonical,removeTempRepos,specData,writeManifestV2} from "./pack-repo.ts";

afterEach(removeTempRepos);

test("Outbreak loads but newGame rejects its setup",()=>{
  // Mirrors TestOutbreakModeLoadsButNewGameRejectsSetup: the pack loader recomposes Outbreak's play set
  // ([speedrunners, shadowraiders]), so its content loads (the Speedrunners blocks plus the Guard threat), but the mode
  // stays non-executable: newGame rejects its first setup step until T-PLAY-002 transcribes Central Core 02 and the
  // Outbreak markers. Loads a temporary copy of the canonical data under a v2 manifest (T-DATA-036 writes the
  // canonical one).
  const root=copyCanonical();
  writeManifestV2(root);
  const data=loadGameData(specData(root),"shadowraiders","outbreak");
  expect(data.blocks.length).toBeGreaterThan(0);
  expect((data.threats??[]).map(threat=>threat.id)).toEqual(["guard"]);
  expect(data.mode.id).toBe("outbreak");
  expect(()=>newGame({data,playerNames:["Solo"],seed:1,allowProvisional:true})).toThrow(new Error(`unsupported mode setup step "central-core-02"`));
});
