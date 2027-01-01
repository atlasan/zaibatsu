// Shadowraiders missions, pawns and cards (SH-MISSION-*, SH-PAWN-*, SH-BOARD-004/005).
// Mirror: impl/go/internal/engine/shadowraiders_cards_test.go.
import {expect,test} from "bun:test";
import {runScenarios} from "./scenario.ts";
import {runOpVectors} from "./ops-vectors.ts";

const play=(group:string)=>runScenarios("shadowraiders-missions.json",name=>name.startsWith(group));
test("op discard-to-reboot: catalog vectors",()=>{expect(runOpVectors("discard-to-reboot")).toEqual([]);});
test("Maas Biolabs: discards a card to Reboot",()=>{expect(play("Maas Biolabs")).toEqual([]);});
test("Shadowraiders missions: shared golden",()=>{expect(play("Mission")).toEqual([]);});
test("Shadowraiders pawns and cards: shared golden",()=>{expect(play("Card")).toEqual([]);});
test("Shadowraiders opening blocks: shared golden",()=>{expect(play("Opening")).toEqual([]);});
