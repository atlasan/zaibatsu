// Hex geometry for the Cybernet. Blocks are hexagonal tiles connected edge to
// edge. Mirrors impl/go/internal/domain/hex.go exactly — same direction ordering,
// edge-facing convention, and rotation convention (the parity/determinism
// contract in DOCS/parity.md). See DOCS/domain-model.md ("Cybernet").
//
// Coordinates are axial (q, r). The six edges of a hex are indexed 0..5 and each
// edge i faces grid direction i. HEX_DIRECTIONS[i] is the delta to the neighbor
// across edge i. The neighbor's edge facing back is opposite(i).

import type { Attachment, PawnOnBoard } from "./pawn_board.ts";

export interface Coord {
  q: number;
  r: number;
}

/** Neighbor deltas per edge/grid direction. Shared with the Go mirror; do not reorder. */
export const HEX_DIRECTIONS: readonly Coord[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

/** Returns the coordinate across edge/direction dir (0..5). */
export function neighbor(c: Coord, dir: number): Coord {
  const d = HEX_DIRECTIONS[(((dir % 6) + 6) % 6)]!;
  return { q: c.q + d.q, r: c.r + d.r };
}

/** Returns the edge that faces back across a shared border. */
export function opposite(dir: number): number {
  return (((dir % 6) + 6 + 3) % 6);
}

/** Stable string key for a coordinate (map keys / equality). */
export function coordKey(c: Coord): string {
  return `${c.q},${c.r}`;
}

export function coordEqual(a: Coord, b: Coord): boolean {
  return a.q === b.q && a.r === b.r;
}

/**
 * A block instance positioned in the Cybernet with a rotation. A block's local
 * edge e faces grid direction (e + rotation) mod 6.
 */
export interface BlockBonusCounter {collectedBy?:string;}

export interface PlacedBlock {
  bonusCounter?:BlockBonusCounter;
  blockId: string;
  rotation: number;
  coord: Coord;
  /** Player controlling this block (via Icebreaker), or undefined if uncontrolled. */
  ownerId?: string;
  /** The owner's additional control markers on this block beyond the ordinary one (Freeside, SR-BOARD-027). They return with it when control changes. */
  extraMarkers?: number;
  /** Action cards attached to this block. */
  attachments?: Attachment[];
}

/** A block no player has seen yet, at its place in the Cybernet. */
export interface FaceDownBlock {
  blockId: string;
  coord: Coord;
}

/** A formed bonus icon keyed by the three incident block coordinates. */
export interface BonusIcon {
  counterPlaced?:boolean;
  key: string;
  coords: Coord[];
  /** Empty until a player collects the counter from this icon. */
  collectedBy?: string;
}

/**
 * The growing hex layout of placed blocks and the pawns on them. Both are stored
 * in insertion order (deterministic iteration); lookups scan the small arrays.
 */
export class Cybernet {
  blocks: PlacedBlock[] = [];
  pawns: PawnOnBoard[] = [];
  bonusIcons: BonusIcon[] = [];
  /** Blocks lying face down (Shadowraiders pp.28-29): no pawn enters them and nothing on them is in play. */
  faceDown: FaceDownBlock[] = [];

  at(c: Coord): PlacedBlock | undefined {
    return this.blocks.find((pb) => coordEqual(pb.coord, c));
  }

  faceDownAt(c: Coord): FaceDownBlock | undefined {
    return this.faceDown.find((b) => coordEqual(b.coord, c));
  }

  /** A block, face down too, or a card attached to a neighbouring block's side, holds cell c (ADR-0035). */
  occupied(c: Coord): boolean {
    return this.at(c) !== undefined || this.faceDownAt(c) !== undefined || this.blocks.some((pb) => (pb.attachments ?? []).some((att) => att.side !== undefined && coordEqual(neighbor(pb.coord, att.side), c)));
  }

  pawnById(pawnId: string): PawnOnBoard | undefined {
    return this.pawns.find((p) => p.pawnId === pawnId);
  }

  pawnsAt(c: Coord): PawnOnBoard[] {
    return this.pawns.filter((p) => coordEqual(p.coord, c));
  }

  spaceOccupants(c: Coord, spaceId: string): PawnOnBoard[] {
    return this.pawns.filter((p) => coordEqual(p.coord, c) && p.spaceId === spaceId);
  }

  placePawn(p: PawnOnBoard): void {
    this.pawns.push(p);
  }

  /** Removes the board pawn with the given id; returns whether it was present. */
  removePawn(pawnId: string): boolean {
    const i = this.pawns.findIndex((p) => p.pawnId === pawnId);
    if (i < 0) return false;
    this.pawns.splice(i, 1);
    return true;
  }
}

export function newCybernet(): Cybernet {
  return new Cybernet();
}
