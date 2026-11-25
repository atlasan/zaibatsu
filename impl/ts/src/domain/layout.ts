// Block layouts are data, not code: spec/data/block-layouts.json is the single
// source for a block's placement zones, their adjacency and which ring zone each
// local entrance opens onto. Mirrors impl/go/internal/domain/layout.go. See
// DOCS/domain-model.md ("Block layouts").

import type { Block } from "./types.ts";
import { deriveBoundarySpaces } from "./pawn_board.ts";

/** The layout assumed when a block omits layoutId. */
export const STANDARD_BLOCK_LAYOUT_ID = "standard-seven-zone-2-3-2-pointy";

/** One block entrance; its array position is the local edge index (0 = E1, clockwise). */
export interface LayoutEdge {
  id: string;
  zoneId: string;
}

/** One standardized placement zone and the zones it touches. */
export interface LayoutZone {
  id: string;
  touches: string[];
}

/** Engine-relevant subset of a block layout record; render coordinates stay in the data file. */
export interface BlockLayout {
  id: string;
  edges: LayoutEdge[];
  zones: LayoutZone[];
}

/** The entrance -> ring-zone mapping indexed by local edge. */
export function layoutEdgeZones(layout: BlockLayout): string[] {
  return layout.edges.map((edge) => edge.zoneId);
}

export function layoutHasZone(layout: BlockLayout, id: string): boolean {
  return layout.zones.some((zone) => zone.id === id);
}

export function layoutById(layouts: BlockLayout[], id: string): BlockLayout | undefined {
  return layouts.find((layout) => layout.id === id);
}

/** The block's declared layout, defaulting to the standard one. */
export function blockLayoutId(block: Block): string {
  return block.layoutId || STANDARD_BLOCK_LAYOUT_ID;
}

/**
 * Checks every block against the declared layouts (known layout, six entrances,
 * known zones) and fills each block's derived boundary map from its own
 * layout's entrance mapping. Mirrors ResolveBlockLayouts in Go.
 */
export function resolveBlockLayouts(blocks: Block[], layouts: BlockLayout[]): void {
  for (const block of blocks) {
    const id = blockLayoutId(block);
    const layout = layoutById(layouts, id);
    if (!layout) throw new Error(`block ${block.id}: unknown layoutId "${id}"`);
    if (layout.edges.length !== 6) throw new Error(`layout ${layout.id}: want 6 entrances, got ${layout.edges.length}`);
    for (const space of block.spaces ?? []) {
      for (const zone of space.zoneIds ?? []) {
        if (!layoutHasZone(layout, zone)) throw new Error(`block ${block.id}/${space.id}: zone "${zone}" is not in layout ${layout.id}`);
      }
    }
    for (const zone of block.nonPlayableZoneIds ?? []) {
      if (!layoutHasZone(layout, zone)) throw new Error(`block ${block.id}: non-playable zone "${zone}" is not in layout ${layout.id}`);
    }
    deriveBoundarySpaces(block, layoutEdgeZones(layout));
  }
}
