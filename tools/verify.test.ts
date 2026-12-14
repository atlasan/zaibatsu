import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repoRoot } from "./ingest-lib.ts";
import { GROUPS, HOOK_MARKER, RECIPE, hookPath, installHook, main, parseRecipe, uninstallHook, resolveProgram, selectGroups } from "./verify.ts";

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
    expect(() => parseRecipe("steps:\n  - name: 'bogus: x'\n    run: bun test\n")).toThrow(/unknown group "bogus"/);
    expect(() => parseRecipe("steps:\n  - name: 'docs: x'\n    run: bun a && bun b\n")).toThrow(/plain command/);
  });

  test("groups and aliases expand; default is everything but install", () => {
    expect([...selectGroups([])]).not.toContain("install");
    expect([...selectGroups(["quick"])].sort()).toEqual(["engines", "python", "types"]);
    expect([...selectGroups(["docs", "docs"])]).toEqual(["docs"]);
    expect(() => selectGroups(["bogus"])).toThrow(/unknown group/);
  });

  test("non-special programs pass through unchanged", () => {
    expect(resolveProgram("bun", repoRoot, () => "/bin/bun")).toBe("bun");
    expect(resolveProgram("go", repoRoot, () => "/usr/bin/go")).toBe("go");
  });
});

describe("pre-commit hook", () => {
  const repos: string[] = [];
  const tempRepo = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "verify-hook-"));
    repos.push(dir);
    expect(Bun.spawnSync(["git", "init", "-q"], { cwd: dir }).exitCode).toBe(0);
    return dir;
  };
  afterAll(() => { for (const dir of repos) rmSync(dir, { recursive: true, force: true }); });

  test("installs an executable hook that runs docs types lint, and removes it again", () => {
    const repo = tempRepo();
    const path = installHook(repo);
    expect(path).toBe(hookPath(repo));
    const text = readFileSync(path, "utf8");
    expect(text).toContain(HOOK_MARKER);
    expect(text).toContain("bun tools/verify.ts docs types lint");
    if (process.platform !== "win32") expect(statSync(path).mode & 0o111).not.toBe(0);
    expect(installHook(repo)).toBe(path); // reinstalling our own hook is fine
    expect(uninstallHook(repo)).toBe(true);
    expect(existsSync(path)).toBe(false);
    expect(uninstallHook(repo)).toBe(false);
  });

  test("refuses to overwrite or remove a hook it did not write", () => {
    const repo = tempRepo();
    const path = hookPath(repo);
    Bun.spawnSync(["mkdir", "-p", join(path, "..")]);
    writeFileSync(path, "#!/bin/sh\necho mine\n");
    expect(() => installHook(repo)).toThrow(/not written by this tool/);
    expect(() => uninstallHook(repo)).toThrow(/not written by this tool/);
    expect(readFileSync(path, "utf8")).toContain("echo mine");
  });

  test("main wires the flags and reports errors through the exit code", async () => {
    const repo = tempRepo();
    expect(await main(["--install-hook"], repo)).toBe(0);
    expect(await main(["--uninstall-hook"], repo)).toBe(0);
    expect(await main(["--install-hook"], mkdtempSync(join(tmpdir(), "not-a-repo-")))).toBe(1);
  });
});
