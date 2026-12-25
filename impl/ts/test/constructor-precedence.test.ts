// Constructor precedence across mirrors (T-DATA-008). Mirrors impl/go/internal/engine/constructor_precedence_test.go.
import {expect,test} from "bun:test";
import {loadDefault} from "../src/data/index.ts";
import type {Block} from "../src/domain/types.ts";
import {newGame} from "../src/engine/index.ts";
import {BLOCK_CONTENT_VALIDATORS} from "../src/engine/block-validation.ts";
import {supportsSearchBlockEffect} from "../src/engine/search-choice.ts";

// Breaks two whole-block validators that the mirrors used to run in opposite order: controlled placement (an
// unknown pawn) and defense spaces (dice with a numeric amount). The Go twin decodes the same literal.
const PRECEDENCE_BLOCK_JSON=`{"id":"precedence-fixture","spaces":[{"id":"s1","type":"normal","modifier":{"kind":"defense","amount":1,"dice":[{"value":1,"shielded":true}]}}],"effects":{"underControl":{"kind":"place-controlled-pawn","target":"no-such-pawn"}}}`;

const errorOf=(run:()=>unknown):string|undefined=>{try{run();return undefined;}catch(error){return (error as Error).message;}};

test("constructor precedence: multi-violation content reports the same first error",()=>{
  // Mirrors TestConstructorPrecedenceMultiViolation: each fixture first proves both violations fire on their own.
  {
    const gd=loadDefault("speedrunners"),block=JSON.parse(PRECEDENCE_BLOCK_JSON) as Block;
    const failing=BLOCK_CONTENT_VALIDATORS.filter(v=>errorOf(()=>v.run(block,gd,false))!==undefined).map(v=>v.name);
    expect(failing).toEqual(["validateControlledPlacement","validateBlockDefenseSpaces"]);
    gd.blocks.push(block);
    expect(errorOf(()=>newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42}))).toBe("controlled placement requires under-control timing, a known pawn, one matching space and physical control card");
  }
  {
    const gd=loadDefault("speedrunners"),attach=gd.cards.find(card=>card.id==="dummy")?.attach;
    if(!attach?.eliminationPrevention)throw new Error("canonical dummy card with elimination prevention");
    const cfg={data:gd,allowProvisional:true,playerNames:["A","B"],seed:42},prevention=attach.eliminationPrevention,preventionKind=prevention.kind;
    prevention.kind="unknown-handler" as never;
    expect(errorOf(()=>newGame(cfg))).toBe("unsupported elimination prevention handler");
    prevention.kind=preventionKind;
    attach.phaseEffects=[{trigger:"never",kind:"discard-self"} as never];
    expect(errorOf(()=>newGame(cfg))).toBe(`unsupported phase trigger "never"`);
    prevention.kind="unknown-handler" as never;
    expect(errorOf(()=>newGame(cfg))).toBe("unsupported elimination prevention handler");
  }
  {
    const gd=loadDefault("speedrunners");
    // Keep blocks the official Search whitelist accepts, so the official checks reach the player count.
    gd.blocks=gd.blocks.filter(block=>supportsSearchBlockEffect(block));
    // A printed pawn that is not accepted refuses the official mode; an unsourced pilot record would only be left out (ADR-0044).
    const printed=gd.pawns.findIndex(pawn=>pawn.assetRefs?.length);
    gd.pawns=gd.pawns.map((pawn,i)=>i===printed?{...pawn,provisional:true}:pawn);
    expect(errorOf(()=>newGame({data:gd,allowProvisional:true,playerNames:["A"],seed:42}))).toBe(`mode "speedrunners" supports 2-4 players, got 1`);
    expect(errorOf(()=>newGame({data:gd,playerNames:["A","B"],seed:42}))).toBe("official mode requires non-provisional content; use an explicit experimental profile or source-review fixture");
    expect(errorOf(()=>newGame({data:gd,playerNames:["A"],seed:42}))).toBe(`mode "speedrunners" supports 2-4 players, got 1`);
  }
});
