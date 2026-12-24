// Black Cube skips the beginning phase (SR-CARD-028, provisional). Mirror: impl/go/internal/engine/black_cube_test.go.
import {test,expect} from "bun:test";
import {loadDefault} from "../src/data/index.ts";
import {advancePhase,newGame} from "../src/engine/index.ts";
import {pullCard} from "./physical-card.ts";

// Player 1's pawn carries Black Cube and Cardboard Box (a begin-turn discard), plus a spent native use marker.
function cube(){
 const gd=loadDefault("speedrunners"),s=newGame({allowProvisional:true,data:gd,playerNames:["A","B"],seed:42});
 for(const id of ["black-cube","cardboard-box"])pullCard(s,id);
 const pawnId=s.players[0]!.pawnId;
 s.cybernet.pawnById(pawnId)!.attachments=[{cardId:"black-cube",slot:"add-on"},{cardId:"cardboard-box",slot:"armor",bonusPaid:1}];
 s.nativeUseMarkers=[{pawnId,ability:"move",uses:1}];
 return {gd,s,pawnId};
}

test("Black Cube: bilingual provisional record",()=>{
 const f=cube(),card=f.gd.cards.find(c=>c.id==="black-cube")!;
 expect(card).toEqual({id:"black-cube",name:"Black Cube",type:"add-on",copies:1,movement:3,activates:["delete"],attach:{as:"pawn",slot:"add-on",skipsBeginningPhase:true},assetRefs:["sp-en-action-cards-p05-c04"],provisional:true,summary:card.summary});
});

test("Black Cube: the controller's beginning phase is skipped whole until the cube is gone",()=>{
 const f=cube(),r=advancePhase(f.s,f.gd);
 expect(r.accepted).toBe(true);expect(r.events).toEqual([{type:"phase-advanced",playerId:"p1",fromPhase:"beginning",toPhase:"action"}]);
 expect(f.s.cybernet.pawnById(f.pawnId)!.attachments?.map(a=>a.cardId)).toEqual(["black-cube","cardboard-box"]);
 expect(f.s.nativeUseMarkers).toEqual([{pawnId:f.pawnId,ability:"move",uses:1}]);
 const g=cube();g.s.cybernet.pawnById(g.pawnId)!.attachments=g.s.cybernet.pawnById(g.pawnId)!.attachments!.slice(1);
 expect(advancePhase(g.s,g.gd).accepted).toBe(true);
 expect(g.s.cybernet.pawnById(g.pawnId)!.attachments).toEqual([]);expect(g.s.nativeUseMarkers??[]).toEqual([]);
});
