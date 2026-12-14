import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findGofmt, main, unformattedGoFiles } from "./check-gofmt.ts";

const gofmt = findGofmt();
const dir = mkdtempSync(join(tmpdir(), "gofmt-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("check-gofmt", () => {
  test.skipIf(!gofmt)("passes formatted files and fails unformatted ones", async () => {
    writeFileSync(join(dir, "ok.go"), "package x\n");
    expect(await unformattedGoFiles([dir], gofmt!)).toEqual([]);
    expect(await main([dir])).toBe(0);
    writeFileSync(join(dir, "bad.go"), "package x\nfunc  f( ){}\n");
    expect(await unformattedGoFiles([dir], gofmt!)).toEqual([join(dir, "bad.go")]);
    expect(await main([dir])).toBe(1);
  });
});
