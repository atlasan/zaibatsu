"""Read block spaces from the vector paths of the source PDFs (T-VISION-002).

The block sheets hold no raster art: every ring, wall and hexagon is a path. A
path keeps the part of an outline that a banner covers in print, so a space is
found by asking how much of each shape in the known vocabulary is traced by
curves that run *along* it. Artwork that merely crosses an outline does not
count (the tangent test).

Results are proposals for review. Nothing here writes ``spec/data``.
"""

from __future__ import annotations

import itertools
import json
import math
import os
from typing import Iterable, NamedTuple

import numpy as np

from .detect import EDGE_ZONE_IDS, STANDARD_ZONE_ANCHORS

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CATALOG = os.path.join(ROOT, "DOCS", "artifacts", "source-catalog.json")
# The dark teal that fills every base hexagon.
BASE_FILL = (0.0, 0.32, 0.35)
TANGENT_TOLERANCE = 0.12
RING_TOLERANCE = 0.008
OUTLINE_BINS = 60
MIN_COVERAGE = 0.5
ZONES = tuple(STANDARD_ZONE_ANCHORS)
TOUCHING = [(a, b) for a, b in itertools.combinations(ZONES, 2)
            if math.dist(STANDARD_ZONE_ANCHORS[a], STANDARD_ZONE_ANCHORS[b]) < 0.75]


class Shape(NamedTuple):
    zones: tuple[str, ...]
    kind: str
    coverage: float
    radius: float


class Tile(NamedTuple):
    asset: str
    points: np.ndarray  # x, y, tangent x, tangent y; tile units (inradius 1)
    page: int
    rect: tuple[float, float, float, float]


def source_path(artifact: str) -> str | None:
    """The original PDF of a catalogued artifact, or None when it is not on disk."""
    with open(CATALOG, encoding="utf-8") as handle:
        entry = next((item for item in json.load(handle)["assets"] if item["id"] == artifact), None)
    if entry is None:
        raise ValueError(f"unknown source artifact {artifact}")
    for path in (entry["path"], os.path.join(ROOT, entry["path"]), os.path.join(ROOT, "DOCS", "Original", entry["path"])):
        if os.path.exists(path):
            return path
    return None


def _sample(drawing: dict) -> np.ndarray:
    """Points about one PDF unit apart along a drawing, each with its unit tangent."""
    out = []
    for item in drawing["items"]:
        if item[0] == "l":
            a, b = np.array(item[1]), np.array(item[2])
            length = math.hypot(*(b - a))
            steps = max(2, int(length))
            xy = a + (b - a) * np.linspace(0, 1, steps)[:, None]
            out.append(np.hstack([xy, np.tile((b - a) / (length or 1), (steps, 1))]))
        elif item[0] == "c":
            q = np.array([tuple(p) for p in item[1:]])
            t = np.linspace(0, 1, max(3, int(np.hypot(*np.diff(q, axis=0).T).sum())))[:, None]
            tangent = 3 * (1 - t) ** 2 * (q[1] - q[0]) + 6 * t * (1 - t) * (q[2] - q[1]) + 3 * t * t * (q[3] - q[2])
            tangent = tangent / np.maximum(np.hypot(*tangent.T), 1e-9)[:, None]
            xy = (1 - t) ** 3 * q[0] + 3 * t * (1 - t) ** 2 * q[1] + 3 * t * t * (1 - t) * q[2] + t ** 3 * q[3]
            out.append(np.hstack([xy, tangent]))
    return np.vstack(out) if out else np.zeros((0, 4))


def page_tiles(artifact: str, number: int, page) -> list[Tile]:
    """The block tiles of one PDF page in reading order, matching the cut asset ids."""
    drawings = page.get_drawings()
    frames: list = []
    for drawing in drawings:
        fill, rect = drawing.get("fill"), drawing["rect"]
        if fill and max(abs(a - b) for a, b in zip(fill, BASE_FILL)) < 0.03 and rect.height > 250 \
                and 1.08 < rect.height / rect.width < 1.22 \
                and not any(abs(rect.x0 - f.x0) + abs(rect.y0 - f.y0) < 20 for f in frames):
            frames.append(rect)
    frames.sort(key=lambda r: (round(r.y0 / 40), r.x0))
    sampled = [points for points in (_sample(d) for d in drawings if d["rect"].width < 290) if len(points)]
    tiles = []
    for index, frame in enumerate(frames):
        center = np.array([(frame.x0 + frame.x1) / 2, (frame.y0 + frame.y1) / 2])
        inradius = frame.width / 2
        near = [np.hstack([(p[:, :2] - center) / inradius, p[:, 2:]]) for p in sampled
                if math.hypot(*(p[:, :2].mean(0) - center)) < inradius * 1.05]
        tiles.append(Tile(f"{artifact}-p{number:02}-c{index + 1:02}", np.vstack(near) if near else np.zeros((0, 4)),
                          number, tuple(frame)))
    return tiles


def outline_coverage(points: np.ndarray, a, b, low: float, high: float) -> tuple[float, float]:
    """Best share of a circle (a == b) or capsule outline traced by printed curves, with its radius."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    if not len(points):
        return 0.0, 0.0
    xy, tangent = points[:, :2], points[:, 2:]
    axis, length = b - a, math.dist(a, b)
    t = np.clip(((xy - a) @ axis) / (length * length), 0, 1) if length else np.zeros(len(xy))
    foot = a + t[:, None] * axis
    offset = xy - foot
    distance = np.hypot(*offset.T)
    along = np.abs((offset * tangent).sum(1)) / np.maximum(distance, 1e-9) < TANGENT_TOLERANCE
    u = axis / length if length else np.array([1.0, 0.0])
    n = np.array([-u[1], u[0]])
    best = (0.0, 0.0)
    for radius in np.arange(low, high, 0.01):
        mask = along & (np.abs(distance - radius) < RING_TOLERANCE)
        if mask.sum() < 8:
            continue
        w = offset[mask]
        s = (foot[mask] - a) @ u if length else np.zeros(int(mask.sum()))
        angle = np.arctan2(w @ n, w @ u)
        straight = (s > 1e-6) & (s < length - 1e-6)
        arc = np.where((s >= length - 1e-6) & (np.abs(angle) <= math.pi / 2), (angle + math.pi / 2) * radius,
                       np.where(straight & (w @ n > 0), math.pi * radius + length - s,
                                np.where(straight & (w @ n < 0), 2 * math.pi * radius + length + s,
                                         math.pi * radius + length + ((angle - math.pi / 2) % (2 * math.pi)) * radius)))
        perimeter = 2 * math.pi * radius + 2 * length
        share = len(np.unique((arc / perimeter * OUTLINE_BINS).astype(int) % OUTLINE_BINS)) / OUTLINE_BINS
        if share > best[0]:
            best = (share, float(radius))
    return best


def score_shapes(points: np.ndarray) -> list[Shape]:
    """Coverage of every shape in the printed vocabulary."""
    at = STANDARD_ZONE_ANCHORS
    shapes = [Shape((z,), "circle", *outline_coverage(points, at[z], at[z], 0.25, 0.37)) for z in ZONES]
    for p, q in TOUCHING:
        shapes.append(Shape((p, q), "capsule", *outline_coverage(points, at[p], at[q], 0.25, 0.37)))
        middle = [(at[p][k] + at[q][k]) / 2 for k in (0, 1)]
        shapes.append(Shape((p, q), "circle", *max(
            outline_coverage(points, [middle[0] * k, middle[1] * k], [middle[0] * k, middle[1] * k], 0.42, 0.60)
            for k in (0.85, 0.9, 0.95, 1, 1.05))))
    shapes.append(Shape(("h1", "h2", "h3", "h4", "h7"), "circle",
                        *max(outline_coverage(points, (0, y), (0, y), 0.55, 0.75) for y in (-0.25, -0.3, -0.35, -0.4))))
    shapes.append(Shape(ZONES, "circle", *outline_coverage(points, (0, 0), (0, 0), 0.75, 0.97)))
    return shapes


def layouts(shapes: Iterable[Shape], threshold: float = MIN_COVERAGE, top: int = 3) -> list[tuple[float, list[Shape]]]:
    """The best sets of shapes that share no zone, scored by zones covered above the threshold."""
    usable = [s for s in shapes if s.coverage > threshold]
    full = [s for s in usable if len(s.zones) == len(ZONES)]
    if full:  # A tile-wide ring is a Central Core; the shapes inside it are artwork.
        return [(len(ZONES) * (full[0].coverage - threshold), full[:1])]
    found: list[tuple[float, list[Shape]]] = []

    def search(start: int, used: frozenset, score: float, chosen: list[Shape]) -> None:
        # Only maximal sets are proposals; a subset would just omit a traced space.
        if chosen and not any(not used & set(s.zones) for s in usable):
            found.append((score, chosen))
        for index in range(start, len(usable)):
            shape = usable[index]
            if not used & set(shape.zones):
                search(index + 1, used | set(shape.zones), score + len(shape.zones) * (shape.coverage - threshold), chosen + [shape])

    search(0, frozenset(), 0.0, [])
    found.sort(key=lambda entry: -entry[0])
    distinct: list[tuple[float, list[Shape]]] = []
    for score, chosen in found:
        zones = {s.zones for s in chosen}
        if all({s.zones for s in other} != zones for _, other in distinct):
            distinct.append((score, chosen))
        if len(distinct) == top:
            break
    return distinct


def tile_image(page, rect: tuple[float, float, float, float]) -> np.ndarray:
    """The tile rendered at two pixels per PDF unit."""
    import fitz
    pix = page.get_pixmap(matrix=fitz.Matrix(2, 2), clip=fitz.Rect(*rect), alpha=False)
    return np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width, pix.n)


def _corners(image: np.ndarray) -> tuple[np.ndarray, list[np.ndarray]]:
    center = np.array([image.shape[1] / 2, image.shape[0] / 2])
    radius = image.shape[1] / math.sqrt(3)
    return center, [center + radius * np.array([math.sin(math.pi / 3 * k), -math.cos(math.pi / 3 * k)]) for k in range(6)]


def bonus_corners(image: np.ndarray) -> list[bool]:
    """Corners V1..V6 cut as a plain white notch: one third of a printed bonus icon. ICE dice, artwork and
    plain teal corners put ink where the notch would be."""
    center, corners = _corners(image)
    y, x = np.ogrid[:image.shape[0], :image.shape[1]]
    out = []
    for corner in corners:
        px, py = center + (corner - center) * 0.9
        spot = (x - px) ** 2 + (y - py) ** 2 < (image.shape[1] / math.sqrt(3) * 0.045) ** 2
        out.append(bool((image[spot].min(1) > 235).mean() > 0.79))
    return out


def printed_walls(image: np.ndarray) -> list[bool]:
    """Whether black ink closes the middle of each side. Artwork can look like a wall on an open side, so only a
    closed side *without* a wall is evidence of a layout error."""
    black = image.max(2) < 40
    height, width = black.shape
    inradius = width / 2
    center, corners = _corners(image)
    walls = []
    for k in range(6):
        hits = 0
        for t in np.linspace(0.4, 0.6, 21):
            edge = corners[k] + (corners[(k + 1) % 6] - corners[k]) * t
            inward = (center - edge) / math.hypot(*(center - edge))
            ink = False
            for depth in np.arange(3, inradius * 0.1, 2):
                x, y = (edge + inward * depth).astype(int)
                ink = ink or (0 <= y < height and 0 <= x < width and bool(black[y, x]))
            hits += ink
        walls.append(hits / 21 >= 0.5)
    return walls


def propose(tile: Tile, walls: list[bool], bonus: list[bool]) -> dict:
    """Review proposal for one tile: the best layouts with scores, derived sides and the wall check."""
    ranked = layouts(score_shapes(tile.points))
    best = {z for shape in (ranked[0][1] if ranked else []) for z in shape.zones}
    is_open = [zone in best for zone in EDGE_ZONE_IDS]
    return {
        "asset": tile.asset,
        "layouts": [{"score": round(score, 3), "spaces": [
            {"zones": list(s.zones), "shape": s.kind, "coverage": round(s.coverage, 2)} for s in chosen]} for score, chosen in ranked],
        "edges": is_open,
        "bonusCorners": bonus,
        "nonPlayableZoneIds": [z for z in ZONES if z not in best],
        "closedWithoutWall": [f"E{i + 1}" for i in range(6) if not is_open[i] and not walls[i]],
    }


def _page_job(job: tuple[str, str, int]) -> list[dict]:
    import fitz
    artifact, path, number = job
    with fitz.open(path) as document:
        page = document[number - 1]
        images = [(tile, tile_image(page, tile.rect)) for tile in page_tiles(artifact, number, page)]
        return [propose(tile, printed_walls(image), bonus_corners(image)) for tile, image in images]


def read_artifact(artifact: str, workers: int = 6) -> list[dict] | None:
    """Proposals for every tile of a block sheet, or None when the original is absent."""
    from concurrent.futures import ProcessPoolExecutor
    import fitz
    path = source_path(artifact)
    if path is None:
        return None
    with fitz.open(path) as document:
        jobs = [(artifact, path, n + 1) for n in range(document.page_count)]
    with ProcessPoolExecutor(min(workers, len(jobs))) as pool:
        return [tile for tiles in pool.map(_page_job, jobs) for tile in tiles]


def scorecard(proposals: list[dict], blocks: list[dict]) -> dict:
    """How often each field of the best proposal equals the verified record that cites the tile."""
    by_asset = {p["asset"]: p for p in proposals}
    fields = {"spaces": 0, "spacesTop3": 0, "edges": 0, "nonPlayableZoneIds": 0, "bonusCorners": 0, "walls": 0}
    misses: dict[str, list[str]] = {}
    compared = 0
    for block in blocks:
        if block.get("provisional"):
            continue
        for asset in block.get("assetRefs", []):
            proposal = by_asset.get(asset)
            if proposal is None:
                continue
            compared += 1
            truth = {tuple(sorted(s["zoneIds"])) for s in block["spaces"]}
            ranked = [{tuple(sorted(s["zones"])) for s in layout["spaces"]} for layout in proposal["layouts"]]
            checks = {
                "spaces": bool(ranked) and ranked[0] == truth,
                "spacesTop3": truth in ranked,
                "edges": proposal["edges"] == block["edges"],
                "nonPlayableZoneIds": sorted(proposal["nonPlayableZoneIds"]) == sorted(block.get("nonPlayableZoneIds", [])),
                "bonusCorners": proposal["bonusCorners"] == block["bonusCorners"],
                "walls": not proposal["closedWithoutWall"],
            }
            for field, passed in checks.items():
                fields[field] += passed
            if not all(checks.values()):
                misses[block["id"]] = [field for field, passed in checks.items() if not passed]
    return {"compared": compared, "fields": fields, "misses": misses}
