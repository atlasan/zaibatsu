import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "./ingest-lib.ts";
import { GROUPS, RECIPE, parseRecipe, resolveProgram, selectGroups } from "./verify.ts";

const recipe = readFileSync(join(repoRoot, RECIPE), "utf8");

describe("verify recipe", () => {
  test("the committed recipe parses and every group has a step", () => {
    const steps = parseRecipe(recipe);
    for (const group of GROUPS) expect(steps.some((step) => step.group === group)).toBe(true);
    expect(steps.find((step) => step.run === "go test ./...")?.cwd).toBe("impl/go");
  });

  test("setup steps are skipped and names carry the group", () => {
    const steps = parseRecipe(`jobs:\n  verify:\n    steps:\n      - uses: actions/checkout@v4\n      - name: 'docs: check'\n        run: bun tools/x.ts --check\n`);
    expect(steps).toEqual([{ group: "docs", title: "check", run: "bun tools/x.ts --check", cwd: "." }]);
  });

  test("unnamed, unknown-group and shell-syntax steps are rejected", () => {
    expect(() => parseRecipe("steps:\n  - run: bun test\n")).toThrow(/needs a name/);
    expect(() => parseRecipe("steps:\n  - name: 'lint: x'\n    run: bun test\n")).toThrow(/unknown group "lint"/);
    expect(() => parseRecipe("steps:\n  - name: 'docs: x'\n    run: bun a && bun b\n")).toThrow(/plain command/);
  });

  test("groups and aliases expand; default is everything but install", () => {
    expect([...selectGroups([])]).not.toContain("install");
    expect([...selectGroups(["quick"])].sort()).toEqual(["engines", "python", "types"]);
    expect([...selectGroups(["docs", "docs"])]).toEqual(["docs"]);
    expect(() => selectGroups(["lint"])).toThrow(/unknown group/);
  });

  test("non-special programs pass through unchanged", () => {
    expect(resolveProgram("bun", repoRoot, () => "/bin/bun")).toBe("bun");
    expect(resolveProgram("go", repoRoot, () => "/usr/bin/go")).toBe("go");
  });
});
