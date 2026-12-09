// Phase 6 proof (T-DATA-042): the homebrew pack spec/data/neon-heist, built only with the Phase 3 tools, loads and
// plays with no engine, loader or tool change. Mirrors impl/go/internal/engine/homebrew_pack_test.go.
import {expect,test} from "bun:test";
import {loadDefault,loadMode} from "../src/data/index.ts";
import type {GameData} from "../src/domain/types.ts";
import {applyCardEffectsForTrigger} from "../src/engine/effects.ts";
import {newGame} from "../src/engine/index.ts";

// The neon-heist-* records of the play collections. Modes is not one: it lists every mode available in the loaded
// closure (D11), so a neon-heist root still offers neon-heist-run.
const homebrewRecordIds=(data:GameData):string[]=>[
  ...data.blocks,...data.pawns,...data.cards,...(data.controlCards??[]),
].map(record=>record.id).filter(id=>id.startsWith("neon-heist-"));

test("homebrew pack loads without engine changes",()=>{
  // Mirrors TestHomebrewPackLoadsWithoutEngineChanges: neon-heist-run plays [speedrunners, neon-heist]: the 25
  // Speedrunners blocks plus the extend neon-heist-data-vault (owned by neon-heist), and the Speedrunners cards plus
  // neon-heist-payday, whose {use: neon-heist-payout} reference expands to the implemented gain-bonus card op.
  // Official play never sees the pack (ADR-0028 D3). Loads the canonical data.
  const data=loadMode("neon-heist","neon-heist-run");
  expect(data.mode.id).toBe("neon-heist-run");
  expect(data.blocks).toHaveLength(26);
  const vault=data.blocks.find(block=>block.id==="neon-heist-data-vault");
  expect(vault).toMatchObject({name:"Neon Heist Data Vault",expansion:"neon-heist",provisional:true});
  expect(vault?.assetRefs??[]).toEqual([]);
  const payday=data.cards.find(card=>card.id==="neon-heist-payday");
  expect(payday?.provisional).toBe(true);
  expect(payday?.effects).toEqual([{kind:"gain-bonus",amount:2}]);
  expect(loadDefault("neon-heist").mode.id).toBe("neon-heist-run");

  // newGame accepts it under allowProvisional (the experimental profile). The mode being provisional is not enough:
  // strict construction rejects any mode that plays the canonical Speedrunners blocks, as it rejects
  // speedrunners-quick-match, through the block placement effect check.
  expect(()=>newGame({data,playerNames:["Ana","Bo"],seed:1})).toThrow("unsupported block placement effects in official content");
  const s=newGame({data,playerNames:["Ana","Bo"],seed:1,allowProvisional:true});
  // The card's expanded effect (default trigger on-play) resolves through the existing gain-bonus op: two counters
  // from the reserve.
  const player=s.players[0]!,before=player.bonusCounters;
  expect(applyCardEffectsForTrigger(s,data,player.id,"neon-heist-payday","on-play")).toEqual([{kind:"gain-bonus",playerId:player.id,amount:2}]);
  expect(s.players[0]!.bonusCounters).toBe(before+2);

  // Official play never sees the homebrew pack, even when it is the load root (ADR-0028 D3).
  for(const official of [loadDefault("speedrunners"),loadMode("neon-heist","speedrunners-quick-match")]){
    expect(homebrewRecordIds(official)).toEqual([]);
    expect(official.blocks).toHaveLength(25);
    expect(official.mode.id.startsWith("neon-heist-")).toBe(false);
  }
});
