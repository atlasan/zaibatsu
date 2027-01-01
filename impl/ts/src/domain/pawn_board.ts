// Pawn positions and space occupancy on the Cybernet. Mirrors
// impl/go/internal/domain/pawn_board.go. See DOCS/domain-model.md and
// DOCS/rules/speedrunners/board-and-movement.md ("SR-BOARD-001", "SR-MOVE-002").

import type { Block, Space } from "./types.ts";
import type { Coord } from "./hex.ts";

/**
 * An action card attached to a pawn or block, occupying a slot and optionally
 * holding bonus counters paid to attach it. See DOCS/rules/speedrunners/pawns-abilities-and-cards.md
 * ("Attaching cards").
 */
export interface Attachment {
  instanceId?:string;
  useMarkers?:import("./types.ts").UseMarker[];
  cardId: string;
  slot?: string;
  /** Stable physical location: pawn:add-on, then /weapon for granted slots. */
  slotRef?: string;
  bonusPaid?: number;
  /** The mission tag at the slot, 1-based; absent while the mission is inactive (Shadowraiders pp.15-16). */
  missionTag?: number;
  /** Eliminations or turns counted toward the mission. */
  missionCount?: number;
  /** Blocks or spaces a traverse mission entered this turn. */
  missionVisited?: string[];
  /** Grid direction of the block edge a block attachment sits against (ADR-0035); the card covers that neighbour. */
  side?: number;
}

/** A pawn instance positioned in the Cybernet. */
export interface PawnOnBoard {
  pawnId: string;
  ownerId: string; // player id, or "" if free of player control
  coord: Coord;
  spaceId: string;
  attachments?: Attachment[];
  /** Bars Add-on attachments while the pawn stays on the board (Spammer, ADR-0032). */
  addOnsBanned?: true;
}

/** Historical type-level occupancy query. Source capacity uses physical slot queries. */
export function slotFilled(pob: PawnOnBoard, slot: string): boolean {
  return (pob.attachments ?? []).some((a) => a.slot === slot);
}

/** Capacity of special / pawn spaces (no pawn limit). */
export const UNLIMITED = -1;

/** How many pawns a space of the given type may hold. -1 (UNLIMITED) = no limit. */
export function spaceCapacity(spaceType: string): number {
  switch (spaceType) {
    case "normal": case "effect": return 1;
    case "double": return 2; // legacy data only
    case "special": case "pawn": return UNLIMITED;
    default: return 1;
  }
}

/** Explicit source-reviewed capacity takes precedence over legacy type defaults. */
export function spaceCapacityFor(space: Space): number {
  if (space.capacity !== undefined) return space.capacity === "unlimited" ? UNLIMITED : space.capacity;
  return spaceCapacity(space.type);
}

/** The space definition with the given id on a block, or undefined. */
export function blockSpace(block: Block, id: string) {
  return block.spaces?.find((s) => s.id === id);
}

/**
 * Fills block.boundarySpaces (indexed by local edge) from the open edges and each
 * space's zoneIds via the layout's entrance->zone mapping (edgeZones, see
 * layoutEdgeZones). A closed edge yields an empty list. No-op when
 * boundarySpaces is already the full 6. Mirrors Block.DeriveBoundarySpaces in Go.
 */
export function deriveBoundarySpaces(block: Block, edgeZones: readonly string[]): void {
  if (block.boundarySpaces && block.boundarySpaces.length === 6) return;
  const out: string[][] = [];
  for (let e = 0; e < 6; e++) {
    const list: string[] = [];
    if (block.edges && block.edges.length > e && block.edges[e] && e < edgeZones.length) {
      const zone = edgeZones[e];
      for (const sp of block.spaces ?? []) {
        if ((sp.zoneIds ?? []).some((z) => z === zone)) list.push(sp.id);
      }
    }
    out.push(list);
  }
  block.boundarySpaces = out;
}
