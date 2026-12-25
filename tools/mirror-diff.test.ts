import { describe, expect, test } from "bun:test";
import { firstDivergence, jsonPathDiff, parseList, streamWinner } from "./mirror-diff.ts";

describe("mirror-diff", () => {
  test("identical streams do not diverge", () => {
    expect(firstDivergence('{"step":0}\n{"step":1}\n', '{"step":0}\n{"step":1}\n')).toBeNull();
  });

  test("reports the first diverging step with JSON paths", () => {
    const go = '{"step":0,"state":{"a":1}}\n{"step":1,"state":{"deck":["x","y"],"p":{"q-r":1}}}\n{"step":2}';
    const ts = '{"step":0,"state":{"a":1}}\n{"step":1,"state":{"deck":["x"],"p":{"q-r":2}}}\n{"step":3}';
    expect(firstDivergence(go, ts)).toEqual({
      step: 1,
      line: 2,
      diffs: [
        { path: "$.state.deck[1]", go: "y", ts: undefined },
        { path: '$.state.p["q-r"]', go: 1, ts: 2 },
      ],
    });
  });

  test("a stream that ends early diverges at the missing line", () => {
    expect(firstDivergence('{"step":0}\n{"step":1}', '{"step":0}')?.line).toBe(2);
  });

  test("missing keys and type changes are leaf diffs", () => {
    expect(jsonPathDiff({ a: [1], b: 1 }, { a: { 0: 1 }, c: 1 }).map((d) => d.path)).toEqual(["$.a", "$.b", "$.c"]);
  });

  test("reads the winner from a stream's last state", () => {
    expect(streamWinner('{"step":0,"state":{"winnerId":""}}\n{"step":1,"state":{"winnerId":"p2"}}\n')).toBe("p2");
    expect(streamWinner('{"step":0,"state":{}}\n{"kind":"stuck","step":1}\n')).toBeNull();
  });

  test("parses seed lists", () => {
    expect(parseList("1-3,9")).toEqual([1, 2, 3, 9]);
    expect(() => parseList("x")).toThrow();
  });
});
