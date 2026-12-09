"""Tests for hexvision. The synthetic tests are self-contained (no build outputs);
the tile test runs only if the artifacts pipeline's cut tiles are present."""

import glob
import math
import os

import cv2
import numpy as np

from hexvision import detect

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))


def _synthetic_tile(inr=300, size=900):
    """RGBA image with a filled pointy-top hexagon (alpha outline)."""
    circum = inr / math.cos(math.radians(30))
    c = size // 2
    pts = np.array([
        (c + circum * math.cos(math.radians(a)), c - circum * math.sin(math.radians(a)))
        for a in (90, 30, -30, -90, -150, 150)
    ], np.int32)
    img = np.zeros((size, size, 4), np.uint8)
    cv2.fillPoly(img, [pts], (40, 120, 120, 255))
    cv2.polylines(img, [pts], True, (0, 0, 0, 255), 20)
    return img, pts, c


def test_hexagon_recovers_geometry(tmp_path):
    img, pts, c = _synthetic_tile()
    p = tmp_path / "syn.png"
    cv2.imwrite(str(p), img)
    bgr, alpha = detect.load_tile(str(p))
    center, verts, inr = detect.hexagon(alpha)
    assert len(verts) == 6
    assert abs(center[0] - c) < 15 and abs(center[1] - c) < 15
    assert abs(inr - 300) < 25
    # vertex 0 is the top-most
    assert verts[0][1] == min(v[1] for v in verts)


def test_extract_tile_shapes(tmp_path):
    img, _, _ = _synthetic_tile()
    p = tmp_path / "syn.png"
    cv2.imwrite(str(p), img)
    tile = detect.extract_tile(str(p), "syn")
    assert len(tile.edges) == 6
    assert len(tile.whiteCorners) == 6
    assert len(tile.vertices) == 6
    d = tile.to_dict()
    assert d["asset"] == "syn"
    assert isinstance(d["center"], list) and len(d["center"]) == 2


def test_overlay_runs(tmp_path):
    img, _, _ = _synthetic_tile()
    p = tmp_path / "syn.png"
    cv2.imwrite(str(p), img)
    bgr, _ = detect.load_tile(str(p))
    tile = detect.extract_tile(str(p), "syn")
    ov = detect.draw_overlay(bgr, tile)
    assert ov.shape == bgr.shape


def test_review_crops_cover_every_vertex_and_zone(tmp_path):
    img, _, _ = _synthetic_tile()
    path = tmp_path / "syn.png"
    cv2.imwrite(str(path), img)
    bgr, _ = detect.load_tile(str(path))
    tile = detect.extract_tile(str(path), "syn")
    written = detect.save_review_crops(bgr, tile, str(tmp_path / "crops"))
    names = {os.path.basename(item) for item in written}
    expected = {f"syn-v{i}.png" for i in range(1, 7)}
    expected |= {f"syn-corner{i}.png" for i in range(1, 7)}
    expected |= {f"syn-zone-h{i}.png" for i in range(1, 8)}
    assert names == expected
    assert all(os.path.getsize(item) > 0 for item in written)


def test_zone_sample_separates_a_white_anchor_from_artwork(tmp_path):
    img, _, center = _synthetic_tile()
    cv2.circle(img, (center, center), 40, (255, 255, 255, 255), -1)
    path = tmp_path / "syn.png"
    cv2.imwrite(str(path), img)
    bgr, alpha = detect.load_tile(str(path))
    fitted, _, inradius = detect.hexagon(alpha)
    samples = {item["zone"]: item for item in detect.sample_zones(bgr, alpha, fitted, inradius)}
    assert samples["h1"]["whiteFraction"] > 0.5
    assert samples["h4"]["whiteFraction"] < 0.2
    tile = detect.extract_tile(str(path), "syn")
    stored = {item["zone"]: item["whiteFraction"] for item in tile.zoneSamples}
    assert stored["h1"] > 0.5
    text = detect.brief_text(tile, list(samples.values()))
    assert "review hint only" in text
    assert "E1/h3:" in text


def test_real_cut_tiles_if_present():
    tiles = glob.glob(os.path.join(REPO, "tmp", "artifacts", "build", "sp-en-blocks-a4", "png", "*-c*.png"))
    tiles = [t for t in tiles if "-sheet" not in os.path.basename(t)]
    if not tiles:
        return  # pipeline outputs not present; skip silently
    for t in tiles[:3]:
        tile = detect.extract_tile(t, os.path.basename(t))
        assert len(tile.vertices) == 6
        assert tile.inradius > 0


def test_standard_anchor_suggestions_follow_2_3_2_layout():
    upper_left = detect.Space(x=-0.337, y=-0.583, r=0.22, kind="space")
    center = detect.Space(x=0.0, y=0.0, r=0.22, kind="space")
    assert detect.suggest_zone_ids(upper_left)[0] == ["h2"]
    assert detect.suggest_zone_ids(center)[0] == ["h1"]
    anchors = detect.standard_zone_centers((500, 500), 300)
    assert anchors["h2"][1] < anchors["h1"][1] == anchors["h4"][1]
    assert anchors["h6"][1] > anchors["h1"][1]

def test_zone_constants_match_block_layout_registry():
    """hexvision's baked anchors and ring must stay aligned with spec/data/block-layouts.json,
    the single source both engines read for zones, adjacency and entrances."""
    import json
    with open(os.path.join(REPO, "spec", "data", "block-layouts.json"), encoding="utf-8") as fh:
        layouts = json.load(fh)["layouts"]
    layout = next(l for l in layouts if l["id"] == "standard-seven-zone-2-3-2-pointy")
    zones = {z["id"]: z for z in layout["zones"]}
    assert tuple(zones) == detect._ZONE_ORDER
    assert set(detect.STANDARD_ZONE_ANCHORS) == set(zones)
    for a, b in detect._RING_ADJ:
        assert b in zones[a]["touches"] and a in zones[b]["touches"], (a, b)
    # Anchors use a centred frame; layout coordinates are 0..100 with the centre at 50.
    for zone_id, (ax, ay) in detect.STANDARD_ZONE_ANCHORS.items():
        lx, ly = zones[zone_id]["x"] - 50, zones[zone_id]["y"] - 50
        assert (ax > 0.05) == (lx > 1) and (ax < -0.05) == (lx < -1), zone_id
        assert (ay > 0.05) == (ly > 1) and (ay < -0.05) == (ly < -1), zone_id
