// Mirrors impl/go/internal/data/layout_test.go.
import { expect, test } from "bun:test";
import { loadDefault } from "../src/data/index.ts";
import { deriveBoundarySpaces } from "../src/domain/pawn_board.ts";
import { STANDARD_BLOCK_LAYOUT_ID, layoutById, layoutEdgeZones, resolveBlockLayouts, type BlockLayout } from "../src/domain/layout.ts";
import type { Block } from "../src/domain/types.ts";

function probeBlock(layoutId: string): Block {
  return {
    id: "probe", name: "Probe", expansion: "speedrunners", layoutId,
    edges: [true, true, false, false, false, false],
    spaces: [{ id: "north", type: "normal", zoneIds: ["a"] }, { id: "east", type: "normal", zoneIds: ["b"] }],
  };
}

test("loaded blocks use the declared layout entrances", () => {
  const data = loadDefault("speedrunners");
  const layout = layoutById(data.layouts ?? [], STANDARD_BLOCK_LAYOUT_ID)!;
  expect(layout).toBeDefined();
  expect(layoutEdgeZones(layout)).toEqual(["h3", "h4", "h5", "h6", "h7", "h2"]);
  for (const block of data.blocks) {
    expect(block.boundarySpaces?.length).toBe(6);
    const derived: Block = { id: block.id, name: block.name, expansion: block.expansion, edges: block.edges, spaces: block.spaces };
    deriveBoundarySpaces(derived, layoutEdgeZones(layout));
    if (!block.provisional) expect(block.boundarySpaces).toEqual(derived.boundarySpaces!);
  }
});

test("resolveBlockLayouts derives from each block's own layout", () => {
  const layouts: BlockLayout[] = [{
    id: "probe-layout",
    edges: [{ id: "e1", zoneId: "b" }, { id: "e2", zoneId: "a" }, { id: "e3", zoneId: "a" }, { id: "e4", zoneId: "a" }, { id: "e5", zoneId: "a" }, { id: "e6", zoneId: "a" }],
    zones: [{ id: "a", touches: ["b"] }, { id: "b", touches: ["a"] }],
  }];
  const blocks = [probeBlock("probe-layout")];
  resolveBlockLayouts(blocks, layouts);
  expect(blocks[0]!.boundarySpaces).toEqual([["east"], ["north"], [], [], [], []]);
});

test("resolveBlockLayouts rejects undeclared layouts and zones", () => {
  const layouts = loadDefault("speedrunners").layouts ?? [];
  expect(() => resolveBlockLayouts([probeBlock("missing-layout")], layouts)).toThrow(/unknown layoutId/);
  expect(() => resolveBlockLayouts([probeBlock(STANDARD_BLOCK_LAYOUT_ID)], layouts)).toThrow(/is not in layout/);
  const plain: Block = { id: "plain", name: "Plain", expansion: "speedrunners", edges: [true, false, false, false, false, false], spaces: [{ id: "s", type: "normal", zoneIds: ["h3"] }] };
  resolveBlockLayouts([plain], layouts);
  expect(plain.boundarySpaces![0]).toEqual(["s"]);
});
