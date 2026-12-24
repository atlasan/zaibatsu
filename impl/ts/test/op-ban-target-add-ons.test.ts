import {expect,test} from "bun:test";
import {runOpVectors} from "./ops-vectors.ts";
import {loadDefault} from "../src/data/index.ts";
import {applyActionWithEvents,newGame,snapshot} from "../src/engine/index.ts";
import {pullCard} from "./physical-card.ts";
// Spammer (SR-CARD-016, ADR-0032). Mirrors impl/go/internal/engine/op_ban_target_add_ons_test.go.
test("op ban-target-add-ons: catalog vectors",()=>{expect(runOpVectors("ban-target-add-ons")).toEqual([]);});
// Player 1 holds Spammer; player 2's pawn, in the same block, wears Combat Armour (three counters paid).
function spammer(){
 const gd=loadDefault("speedrunners"),s=newGame({allowProvisional:true,data:gd,playerNames:["A","B"],seed:42});s.phase="action";
 for(const id of ["spammer","combat-armour","selective-disclosure"])pullCard(s,id);
 s.players[0]!.hand.push("spammer");s.players[1]!.hand.push("selective-disclosure");
 const actor=s.players[0]!.pawnId,target=s.players[1]!.pawnId;
 s.cybernet.pawnById(target)!.attachments=[{cardId:"combat-armour",slot:"armor",slotRef:"pawn:armor",bonusPaid:3}];
 for(const p of s.players)p.bonusCounters=0;
 return {gd,s,actor,target};
}
test("op ban-target-add-ons: Spammer discards every attachment, itself included, then bans Add-ons",()=>{
 const f=spammer();
 expect(f.gd.cards.find(c=>c.id==="spammer")).toMatchObject({type:"add-on",class:["malware"],copies:1,movement:1,activates:["icebreaker"],attach:{as:"enemy",slot:"add-on"},effects:[{kind:"ban-target-add-ons",trigger:"on-attach"}],assetRefs:["sp-en-action-cards-p02-c07"]});
 const r=applyActionWithEvents(f.s,f.gd,{type:"attach-enemy",pawnId:f.actor,targetId:f.target,cardId:"spammer"});
 expect(r.accepted).toBe(true);
 const pawn=f.s.cybernet.pawnById(f.target)!;
 expect(pawn.attachments??[]).toEqual([]);expect(pawn.addOnsBanned).toBe(true);
 expect([...f.s.discard].sort()).toEqual(["combat-armour","spammer"]);expect(f.s.players[1]!.bonusCounters).toBe(3);
 expect(JSON.parse(snapshot(f.s)).pawns.find((p:{pawnId:string})=>p.pawnId===f.target).addOnsBanned).toBe(true);
});
test("op ban-target-add-ons: a banned pawn refuses Add-ons but accepts other attachment types",()=>{
 const f=spammer();
 expect(applyActionWithEvents(f.s,f.gd,{type:"attach-enemy",pawnId:f.actor,targetId:f.target,cardId:"spammer"}).accepted).toBe(true);
 f.s.currentPlayer=1;f.s.discard.splice(f.s.discard.indexOf("combat-armour"),1);f.s.players[1]!.hand.push("combat-armour");
 const before=snapshot(f.s);
 const refused=applyActionWithEvents(f.s,f.gd,{type:"attach-pawn",targetId:f.target,cardId:"selective-disclosure"});
 expect(refused.accepted).toBe(false);expect(refused.error).toContain("can no longer attach Add-on cards");expect(snapshot(f.s)).toBe(before);
 expect(applyActionWithEvents(f.s,f.gd,{type:"attach-pawn",targetId:f.target,cardId:"combat-armour"}).accepted).toBe(true);
 expect(f.s.cybernet.pawnById(f.target)!.attachments!.map(a=>a.cardId)).toEqual(["combat-armour"]);
});
