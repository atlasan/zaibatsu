// The solitaire, Total War and alternate modes of Shadowraiders (SH-MODE-003..008).
// Mirror: impl/go/internal/engine/shadowraiders_modes_test.go.
import {expect,test} from "bun:test";
import {loadMode} from "../src/data/index.ts";
import {newGame,playerView} from "../src/engine/index.ts";
import {runScenarios} from "./scenario.ts";

const play=(group:string)=>runScenarios("shadowraiders-modes.json",name=>name.startsWith(group));
test("starting layouts and teams: shared golden",()=>{expect(play("Setup")).toEqual([]);});
test("Chaos: shared golden",()=>{expect(play("Chaos")).toEqual([]);});
test("Outbreak: shared golden",()=>{expect(play("Outbreak")).toEqual([]);});
test("Cyber-Revolution teams: shared golden",()=>{expect(play("Teams")).toEqual([]);});
test("a mode recipe with missing parts is refused",()=>{
  const start=(mode:string,change:object)=>()=>{const data=loadMode("shadowraiders",mode);data.mode={...data.mode,...change} as typeof data.mode;newGame({data,playerNames:["P1"],seed:1,allowProvisional:true});};
  expect(start("chaos",{lose:["outbreak-reaches-core"]})).toThrow('unsupported lose condition "outbreak-reaches-core"');
  expect(start("chaos",{setup:["face-down-ring"]})).toThrow("the face-down ring follows the opening blocks");
  expect(start("chaos",{setup:["face-down-arms"]})).toThrow("the Cybernet arms need the Outbreak rival");
  expect(start("chaos",{setup:["central-core-row","opening-blocks"]})).toThrow("the Core row needs two Central Cores");
  expect(start("chaos",{win:["team-all-control-markers-assigned"]})).toThrow('unsupported win condition');
});
test("the player view hides face-down blocks and the rival's cards",()=>{
  const data=loadMode("shadowraiders","outbreak"),state=newGame({data,playerNames:["P1"],seed:1,allowProvisional:true}),view=playerView(state,data,"p1");
  expect(view.faceDown).toHaveLength(18);expect(Object.keys(view.faceDown![0]!)).toEqual(["q","r"]);
  expect(view.rival).toEqual({kind:"outbreak",hand:5,steps:[0,0,0,0,0,0]});
  const chaos=loadMode("shadowraiders","chaos");
  expect(playerView(newGame({data:chaos,playerNames:["P1"],seed:1,allowProvisional:true}),chaos,"p1").rival).toMatchObject({kind:"chaos",hand:5,icePile:6});
});
test("Outbreak takes only Central Core 02 from Shadowraiders",()=>{
  const data=loadMode("shadowraiders","outbreak");
  expect([data.blocks.filter(b=>b.expansion==="shadowraiders").map(b=>b.id),data.pawns.some(p=>p.expansion==="shadowraiders"),data.threats]).toEqual([["central-core-02"],false,[]]);
});
