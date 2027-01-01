import { describe, expect, test } from "bun:test";
import { backlogSummary, collectStatus, render } from "./status.ts";

describe("status", () => {
  test("backlog sections count boxes and open ids by area", () => {
    const summary = backlogSummary([
      "## Now", "- [x] done", "- [~] (go) **T-RULES-1: a**", "- [ ] **T-DATA-2: b**", "- [ ] plain",
      "## Later", "- [ ] **T-PLAY-3: c**",
    ].join("\n"));
    expect(summary.sections).toEqual([{ title: "Now", todo: 2, doing: 1, done: 1 }, { title: "Later", todo: 1, doing: 0, done: 0 }]);
    expect(summary.openByArea).toEqual({ RULES: 1, DATA: 1, untagged: 1, PLAY: 1 });
  });

  test("the repository status collects and renders", () => {
    const status = collectStatus();
    expect(status.coverage.total).toBeGreaterThan(0);
    expect(status.queue.total).toBeGreaterThanOrEqual(0);
    expect(status.mirrors.go.src).toBeGreaterThan(0);
    expect(status.mirrors.ts.src).toBeGreaterThan(0);
    expect(render(status).some((line) => line.startsWith("rules coverage:"))).toBe(true);
  });
});
