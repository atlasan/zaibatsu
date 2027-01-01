// Loader characterization (T-DATA-030): what each public loader entry point returns today, recorded before the
// content-pack loader work (ADR-0028 plan, Phase 3) touches any loader. Mirrors
// impl/go/internal/data/characterization_test.go (TestLoaderCharacterization).
//
// golden/loader-characterization.json is written by TS only:
//   UPDATE_GOLDEN=1 bun test impl/ts/src/data/characterization.test.ts
// It is never refreshed during the content-pack migration: a diff means a loader changed behaviour.
import {expect,test} from "bun:test";
import {readFileSync,writeFileSync} from "node:fs";
import type {GameData,Threat} from "../domain/types.ts";
import {loadDefault,loadMode,loadRegression,loadThreats} from "./index.ts";

const goldenUrl=new URL("../../../../golden/loader-characterization.json",import.meta.url);

const ids=(records:readonly {id:string}[]|undefined)=>(records??[]).map((record)=>record.id);

/** Id lists per collection, the selected mode and the regression marker; field order matches the Go mirror. */
function gameDataSummary(data:GameData){
  return {
    blocks:ids(data.blocks),
    pawns:ids(data.pawns),
    cards:ids(data.cards),
    controlCards:ids(data.controlCards),
    threats:ids(data.threats),
    missions:ids(data.missions),
    layouts:ids(data.layouts),
    mode:data.mode.id,
    modeProvisional:data.mode.provisional===true,
    modes:ids(data.modes),
    regressionFixture:data.regressionFixture??"",
  };
}

const threatsSummary=(threats:Threat[])=>({threats:ids(threats)});

/** The characterized calls, in golden order. `args` are the call's arguments as written in both mirrors. */
function evidence(){
  return {
    $comment:"Loader characterization (T-DATA-030). Written by UPDATE_GOLDEN=1 bun test impl/ts/src/data/characterization.test.ts; asserted by TestLoaderCharacterization (Go) and \"loader characterization\" (TS). Never refreshed during the content-pack migration (T-DATA-030..042): a diff means a loader changed behaviour.",
    calls:[
      {fn:"loadDefault",args:["speedrunners"],result:gameDataSummary(loadDefault("speedrunners"))},
      {fn:"loadMode",args:["speedrunners","speedrunners-quick-match"],result:gameDataSummary(loadMode("speedrunners","speedrunners-quick-match"))},
      {fn:"loadRegression",args:["speedrunners"],result:gameDataSummary(loadRegression("speedrunners"))},
      {fn:"loadRegression",args:["speedrunners","speedrunners-quick-match"],result:gameDataSummary(loadRegression("speedrunners","speedrunners-quick-match"))},
      {fn:"loadThreats",args:["shadowraiders"],result:threatsSummary(loadThreats("shadowraiders"))},
      {fn:"loadThreats",args:["shadowraiders",true],result:threatsSummary(loadThreats("shadowraiders",true))},
    ],
  };
}

test("loader characterization",()=>{
  // Mirrors TestLoaderCharacterization.
  const value=evidence();
  if(process.env.UPDATE_GOLDEN==="1")writeFileSync(goldenUrl,`${JSON.stringify(value,null,2)}\n`);
  expect(value).toEqual(JSON.parse(readFileSync(goldenUrl,"utf8")));
});

test("loader characterization: today's boundaries",()=>{
  // Mirrors TestLoaderCharacterizationBoundaries. Facts the content-pack plan relies on (addendum S0 (b)).
  expect(loadThreats("shadowraiders").map((threat)=>threat.id)).toEqual(["guard","rhino","gui-shen","pushka","tk-352","token-4-2","token-4-3","token-5-3","token-5-4","chaos-a","chaos-b","chaos-c","chaos-d"]);
  expect(loadDefault("speedrunners").threats??[]).toEqual([]);
  expect(loadDefault("speedrunners").regressionFixture).toBeUndefined();
  expect(loadRegression("speedrunners").regressionFixture).toBe("provisional-v1");
});
