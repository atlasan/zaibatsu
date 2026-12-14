import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { findSpecDir, loadRegression } from "../src/data/index.ts";
import { newRng } from "../src/domain/rng.ts";
import { canonicalJson, canonicalState, newGame, runTurn, winner } from "../src/engine/index.ts";

// Canonical JSON and the setup RNG protocol. Mirrors
// impl/go/internal/engine/canonical_test.go. See DOCS/parity.md
// ("Differential parity harness", "Setup RNG protocol").

const data = loadRegression("speedrunners");
const readGolden = (name: string) => readFileSync(join(dirname(dirname(findSpecDir())), "golden", name), "utf8").trim();

describe("canonical JSON", () => {
  test("sorts keys and keeps array order", () => {
    const raw = JSON.parse('{"b":1,"a":{"z":[3,{"y":"","x":0}],"c":"<&>\\n\\u0001"},"10":true,"2":false,"n":null}');
    expect(canonicalJson(raw)).toBe('{"10":true,"2":false,"a":{"c":"<&>\\n\\u0001","z":[3,{"x":0,"y":""}]},"b":1,"n":null}');
    expect(canonicalJson(raw, true)).toBe('{"10":true,"a":{"c":"<&>\\n\\u0001","z":[3,{}]},"b":1}');
  });

  test("action encoding matches across zero fields", () => {
    expect(canonicalJson({ type: "move-hex", pawnId: "p", dir: 0, movementIndex: 0 }, true)).toBe('{"pawnId":"p","type":"move-hex"}');
  });

  test("game1 canonical state matches the shared golden", () => {
    const s = newGame({ data, playerNames: ["Arasaka", "Militech"], seed: 42 });
    for (let guard = 0; !winner(s); guard++) {
      if (guard > 10000) throw new Error("game did not terminate");
      runTurn(s, data, [{ type: "place-marker" }]);
    }
    expect(canonicalState(s)).toBe(readGolden("game1.canonical.json"));
  });
});

describe("setup RNG protocol", () => {
  test("newGame consumes the seed stream in the documented order", () => {
    for (const n of [2, 3, 4]) {
      const s = newGame({ data, playerNames: ["A", "B", "C", "D"].slice(0, n), seed: 42 });
      const rng = newRng(42);
      const starters = data.pawns.filter((p) => p.isStarter).map((p) => p.id);
      rng.shuffle(starters);
      const deck = data.cards.flatMap((c) => Array.from({ length: Math.max(c.copies ?? 1, 1) }, () => c.id));
      rng.shuffle(deck);
      const pile = data.blocks.filter((b) => !b.isCentralCore).map((b) => b.id);
      rng.shuffle(pile);
      expect(data.threats ?? []).toHaveLength(0);
      s.players.forEach((p, i) => {
        expect(p.pawnId).toBe(starters[i]!);
        const count = i < (data.mode.startingHand?.length ?? 0) ? data.mode.startingHand![i]! : (data.mode.maxHandSize ?? 5);
        expect(p.hand).toEqual(Array.from({ length: count }, () => deck.pop()!));
      });
      expect(s.deck).toEqual(deck);
      expect(s.blockPile).toEqual(pile);
      expect(s.rng.clone().intn(1 << 30)).toBe(rng.intn(1 << 30));
    }
  });
});
