"""Vector block reader on synthetic outlines; the scorecard covers the real sheets when the originals exist."""

import math

import numpy as np

from hexvision import vector as V
from hexvision.detect import STANDARD_ZONE_ANCHORS as AT


def ring(center, radius, start=0.0, stop=1.0, spokes=False):
    """A circle outline with its tangents; `spokes` turns every tangent radial, like artwork crossing the ring."""
    a = np.linspace(start, stop, 400) * 2 * math.pi
    out = np.stack([np.cos(a), np.sin(a)], 1)
    tangent = out if spokes else np.stack([-np.sin(a), np.cos(a)], 1)
    return np.hstack([np.asarray(center) + radius * out, tangent])


def zones(points):
    ranked = V.layouts(V.score_shapes(points))
    return {s.zones for s in ranked[0][1]} if ranked else set()


def test_full_and_partly_covered_rings_are_spaces():
    # A banner may hide part of an outline; a path keeps most of it.
    assert zones(np.vstack([ring(AT["h2"], 0.31), ring(AT["h5"], 0.31, 0, 0.7)])) == {("h2",), ("h5",)}


def test_a_short_arc_and_crossing_artwork_are_not_spaces():
    assert zones(ring(AT["h3"], 0.31, 0, 0.3)) == set()
    assert zones(ring(AT["h3"], 0.31, spokes=True)) == set()
    assert zones(np.zeros((0, 4))) == set()


def test_a_tile_wide_ring_is_one_core_space():
    assert zones(np.vstack([ring((0, 0), 0.88), ring(AT["h1"], 0.31)])) == {V.ZONES}


def test_only_a_plain_white_notch_is_a_bonus_corner():
    image = np.zeros((693, 600, 3), np.uint8)
    center, corners = V._corners(image)
    for index in (0, 2):
        x, y = (center + (corners[index] - center) * 0.9).astype(int)
        image[max(0, y - 40):y + 40, max(0, x - 40):x + 40] = 255
    x, y = (center + (corners[2] - center) * 0.9).astype(int)
    image[y - 9:y + 9, x - 9:x + 9] = 0  # a die printed on the white corner
    assert V.bonus_corners(image) == [True, False, False, False, False, False]


def test_scorecard_counts_each_field_and_names_the_miss():
    proposal = {"asset": "x-p01-c01", "edges": [True] + [False] * 5, "nonPlayableZoneIds": ["h1"], "bonusCorners": [True] * 6, "closedWithoutWall": ["E2"],
                "layouts": [{"score": 1, "spaces": [{"zones": ["h3"]}]}, {"score": 0.5, "spaces": [{"zones": ["h2"]}]}]}
    block = {"id": "b", "assetRefs": ["x-p01-c01"], "spaces": [{"zoneIds": ["h2"]}], "edges": [True] + [False] * 5, "nonPlayableZoneIds": ["h1"], "bonusCorners": [False] * 6}
    card = V.scorecard([proposal], [block, {"id": "pilot", "provisional": True, "assetRefs": ["x-p01-c01"], "spaces": []}])
    assert card == {"compared": 1, "fields": {"spaces": 0, "spacesTop3": 1, "edges": 1, "nonPlayableZoneIds": 1, "bonusCorners": 0, "walls": 0},
                    "misses": {"b": ["spaces", "bonusCorners", "walls"]}}
