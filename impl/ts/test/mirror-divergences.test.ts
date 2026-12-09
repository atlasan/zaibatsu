import {test,expect} from "bun:test";
import {readFileSync} from "node:fs";
import {loadDefault} from "../src/data/index.ts";
import {newGame,firstOpenSpace,gainPawnControl} from "../src/engine/index.ts";
import {boundOp} from "../src/engine/ops-registry.ts";
type BlockEffectObject=Record<string,unknown>;
import {placeControlledPawn} from "../src/engine/controlled-placement.ts";

// Mirrors mirror_divergences_test.go (T-DATA-015, T-DATA-016); golden/mirror-divergences.json is shared.
const golden=JSON.parse(readFileSync(new URL("../../../golden/mirror-divergences.json",import.meta.url),"utf8"));

function fixture() {
 const gd=loadDefault("speedrunners"),s=newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});
 const base={name:"Synthetic",expansion:"speedrunners" as const,edges:[true,true,true,true,true,true],boundarySpaces:Array.from({length:6},()=>["a"]),provisional:true};
 gd.blocks.push({...base,id:"fixture-open",spaces:[{id:"a",type:"normal",neighbors:["b"]},{id:"b",type:"special",capacity:"unlimited",neighbors:["a"]}]},{...base,id:"fixture-full",spaces:[{id:"a",type:"normal"}]});
 s.cybernet.blocks.push({blockId:"fixture-open",coord:{q:1,r:0},rotation:0},{blockId:"fixture-full",coord:{q:2,r:0},rotation:0});
 for(const p of s.cybernet.pawns){p.coord={q:9,r:9};p.spaceId="x";}
 return {gd,s,mover:s.cybernet.pawns[0]!,other:s.cybernet.pawns[1]!};
}

test("firstOpenSpace takes the first space in block order that capacity allows (T-DATA-015, SR-PAWN-011)",()=>{
 const got:Record<string,string>={},run=(name:string,setup:(f:ReturnType<typeof fixture>)=>void,q:number)=>{const f=fixture();setup(f);got[name]=firstOpenSpace(f.gd,f.s.cybernet,{q,r:0},f.mover.pawnId)??"";};
 run("free",()=>{},1);
 run("occupied",f=>{f.other.coord={q:1,r:0};f.other.spaceId="a";},1);
 run("self",f=>{f.mover.coord={q:1,r:0};f.mover.spaceId="a";},1);
 run("full",f=>{f.other.coord={q:2,r:0};f.other.spaceId="a";},2);
 run("noBlock",()=>{},5);
 expect(got).toEqual(golden.firstOpenSpace);
});

function guard(f:ReturnType<typeof fixture>,coord:{q:number;r:number},pawnId:string|undefined) {
 try{placeControlledPawn(f.s,f.gd,coord,pawnId,[]);}catch(e){return (e as Error).message;}
 return "";
}

test("controlled placement guards report the shared messages in the shared order (T-DATA-016)",()=>{
 const got:Record<string,string>={};
 const owned=()=>{const f=fixture();f.s.rulesVersion="source-v25";f.s.cybernet.at({q:1,r:0})!.ownerId=f.s.players[0]!.id;return f;};
 let f=owned();got.noBlock=guard(f,{q:5,r:0},f.mover.pawnId);
 f=owned();f.s.rulesVersion=undefined as never;got.noRules=guard(f,{q:1,r:0},f.mover.pawnId);
 f=owned();f.s.cybernet.at({q:1,r:0})!.ownerId="";got.unowned=guard(f,{q:1,r:0},f.mover.pawnId);
 f=owned();got.unknownPawn=guard(f,{q:1,r:0},"no-such-pawn");
 f=owned();got.noSpaceOrCard=guard(f,{q:1,r:0},f.mover.pawnId);
 expect(got).toEqual(golden.controlledPlacementGuards);
});

test("gainPawnControl rejects an unsupported control-marker effect before a duplicate allocation (T-DATA-016)",()=>{
 const f=fixture(),id=f.mover.pawnId;f.s.rulesVersion="source-v25";
 f.gd.pawns.find(p=>p.id===id)!.controlMarkerEffect={kind:"unbound-kind",amount:1} as never;
 f.s.controlCards=[{cardId:"fixture-card",ownerId:"",subject:{kind:"pawn",id},zone:"common"}];
 f.s.controlCardMarkers=[{playerId:f.s.players[0]!.id,cardId:"fixture-card",amount:1},{playerId:f.s.players[1]!.id,cardId:"fixture-card",amount:1}];
 expect(()=>gainPawnControl(f.s,f.gd,id,f.s.players[0]!.id)).toThrow(golden.gainPawnControlGuardOrder);
});

test("block op predicates read an empty target as absent, as Go does (T-DATA-016)",()=>{
 const block=fixture().gd.blocks[0]!,got:Record<string,boolean[]>={};
 for(const kind of ["gain-bonus-all-players","discard-per-controlled-pawn","place-block-bonus","area-attack","sacrifice-per-player"] as const) {
  const op=boundOp("block",kind)!,base={kind,amount:kind==="discard-per-controlled-pawn"?undefined:1,minimumControlledPawns:kind==="sacrifice-per-player"?1:undefined} as never as BlockEffectObject;
  got[kind]=[op.eligible!({use:"search",block,effect:base} as never),op.eligible!({use:"search",block,effect:{...base,target:""}} as never),op.eligible!({use:"search",block,effect:{...base,target:"x"}} as never)];
 }
 for(const [kind,r] of Object.entries(got)) expect([kind,r[0],r[1],r[2]]).toEqual([kind,true,true,false]);
});
