import {expect,test} from "bun:test";
import {loadDefault} from "../src/data/index.ts";
import {newGame,officialBundle} from "../src/engine/index.ts";
// ADR-0044. Mirrors impl/go/internal/engine/official_bundle_test.go.

test("official bundle: the official mode starts from exactly the printed inventory",()=>{
 const gd=loadDefault("speedrunners"),bundle=officialBundle(gd);
 for(const c of bundle.cards){expect(c.provisional).toBeFalsy();expect(c.assetRefs?.length).toBeGreaterThan(0);}
 for(const b of bundle.blocks){expect(b.provisional).toBeFalsy();expect(b.assetRefs?.length).toBeGreaterThan(0);}
 for(const p of bundle.pawns)expect(p.provisional).toBeFalsy();
 expect([bundle.blocks.length,bundle.cards.reduce((n,c)=>n+Math.max(c.copies??1,1),0),bundle.pawns.length,bundle.controlCards!.length]).toEqual([24,54,16,18]);
 expect(gd.blocks.length).not.toBe(bundle.blocks.length);expect(gd.cards.length).not.toBe(bundle.cards.length);expect(gd.pawns.length).not.toBe(bundle.pawns.length);
 for(const [n,markers] of [[2,10],[3,8],[4,6]] as const){
  const s=newGame({data:gd,playerNames:["A","B","C","D"].slice(0,n),seed:42,rollStartingPlayer:true});
  for(const p of s.players)expect(p.controlMarkersTotal).toBe(markers);
  expect(s.deck.length+s.players.reduce((k,p)=>k+p.hand.length,0)).toBe(54);expect(s.blockPile.length).toBe(23);expect(s.deck).not.toContain("move-1");
 }
});

test("official bundle: unaccepted printed content refuses the official mode",()=>{
 const gd=loadDefault("speedrunners"),printed=gd.cards.findIndex(c=>c.assetRefs?.length);
 expect(()=>officialBundle({...gd,cards:gd.cards.map((c,i)=>i===printed?{...c,provisional:true}:c)})).toThrow(/official mode requires non-provisional content/);
 expect(()=>officialBundle({...gd,controlCards:gd.controlCards!.map((c,i)=>i===0?{...c,provisional:true}:c)})).toThrow(/official mode requires non-provisional content/);
});

test("official bundle: Shadowraiders starts from exactly the printed inventory",()=>{
 const gd=loadDefault("shadowraiders"),bundle=officialBundle(gd);
 for(const r of [...bundle.blocks,...bundle.cards,...bundle.pawns]) {expect(r.provisional).toBeFalsy();expect(r.assetRefs?.length).toBeGreaterThan(0);}
 expect([bundle.blocks.length,bundle.cards.reduce((n,c)=>n+Math.max(c.copies??1,1),0),bundle.pawns.length,bundle.controlCards!.length,bundle.threats!.length]).toEqual([24,54,16,18,13]);
 for(const n of [2,3,4]){
  const s=newGame({data:gd,playerNames:["A","B","C","D"].slice(0,n),seed:42,rollStartingPlayer:true});
  for(const p of s.players)expect(p.controlMarkersTotal).toBe(8);
  expect(s.deck.length+s.players.reduce((k,p)=>k+p.hand.length,0)).toBe(54);
 }
});
