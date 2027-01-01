# Source reading plan

How printed blocks and cards become data, how good that is today, and what replaces it. Part of the [master completion plan](completion-plan.md).

## Summary

The block PDFs contain exact vector paths and no raster images. `tools/hexvision` renders them to PNG and then guesses shapes from pixels. Reading the paths directly is far more accurate and also exposed errors in accepted data, since corrected (T-RULES-072).

## Measured results (2026-12-31)

"Exact" means every space on the tile has the right zones.

| Method | Speedrunners exact | Shadowraiders exact |
|---|---:|---:|
| Current pixel detector | 1 of 24 | 1 of 21 |
| Learned whole-layout scorer on pixels | 10 of 24, leave-one-out | 14 of 21 |
| Vector paths, against the records before T-RULES-072 | 18 of 23 | 20 of 20 |
| Vector paths, against the corrected records | 21 of 23 | 20 of 20 |

How to read these numbers:

- Speedrunners truth is `spec/data/speedrunners/blocks.json`. Shadowraiders truth is one visual read of clear tiles made for this assessment. It is not canonical.
- Vector rows leave out the two Central Cores, which are a single known shape.
- Three Shadowraiders tiles are not scored because the visual read was not certain: Pirate Radio, Beauty Claire, Maas Biolabs.
- The coverage threshold (0.5) was chosen after seeing both sets, so confirm it once canonical Shadowraiders blocks exist. Results were similar from 0.5 to 0.6.

Other fields from the current detector on the 24 verified blocks: `edges` exact on 14, `bonusCorners` on 8, `iceValue` on 7, defense dice on 8. It has no detector for arrows, hand-size marks or pawn homes.

### Two misses remain

- **Cleaner D:** two singles read as one capsule, scores 0.83 against 0.83 and 0.82.
- **Combat Prototypes:** the central pawn home scores 0.45, just under the threshold.

## Method

1. Read each page with `get_drawings()`. The base hexagon is a six-segment path filled with the dark teal; it gives the exact tile frame.
2. Sample every curve with its tangent, in tile units.
3. For each shape in the fixed vocabulary (single circle, capsule and large circle over two touching zones, five-zone circle, full tile), measure how much of its outline is covered by curves that run **along** it. The tangent test is essential: without it, artwork crossing the outline produced a wrong shape on nearly every tile.
4. Choose the best set of shapes that do not share a zone.
5. Derive the rest and compare with independent evidence.

Vector paths keep outlines that banners cover in print, which is why this works where pixels cannot.

## Derived facts

These hold on 24 of 24 recorded Speedrunners blocks:

| Field | Derivation |
|---|---|
| `edges[i]` | open when the ring zone facing edge *i* belongs to a space |
| `boundarySpaces[i]` | the space that owns that zone |
| `nonPlayableZoneIds` | zones that no space owns |
| `neighbors` | spaces with touching zones; printed arrows stay separate in `spaceArrows` |

**Wall check.** A closed edge must show a printed black wall. This is independent of the circles, so it catches layout errors. It works in one direction only: black artwork inside a space can look like a wall on an open edge.

## Delivered

All five tasks are done. `python -m hexvision scorecard` runs in the verify recipe over both games and fails if a score drops.

| Task | Result on verified records |
|---|---|
| T-VISION-001 scorecard | Stored floors per sheet and field; skips clearly when an original is absent |
| T-VISION-002 spaces | Speedrunners 22 of 24 exact, 23 in the top three; Shadowraiders 22 of 24 |
| T-VISION-003 block symbols | ICE faces, Black ICE, defense dice, drones and bonus corners exact on 48 of 48 |
| T-VISION-004 card fields | Ability, movement, stealth, cost, slot, target, defense row, name and class exact on 108 of 108 action cards; defense row, slots, hire cost and class exact on 27 of 27 pawns with a printed reference |
| T-DATA-051 derived topology | Checked by `validate-spec` and filled by the scaffold |

**It found four errors in accepted Speedrunners data**, all confirmed in the English and Spanish printings and corrected by T-RULES-083: Deja Vu, Black Cube and Kamikaze cost one bonus counter, not zero, and Military Development's ICE is 5 and 6, not 4 and 6.

How it reads symbols: the sheets reuse one drawing per icon, so a path signature (segment kinds, size, fill) identifies it. Dice are read by counting the pips inside each die. Card words come from the PDF text layer, so no OCR is needed.

**Not read:** space arrows, hand-size values, event icons and skull counts. Their drawings vary with angle and artwork, and no signature matched every verified block. These fields still need two visual reads.

**Known misses** in spaces: Combat Prototypes, Cleaner D, Beauty Claire (a tall oval) and Maas Biolabs (a circle over three zones). The records were checked against the print and are right; those shapes are outside the reader's vocabulary.

**Keep the pixel detector** only as a cross-check where a PDF is missing. Correct the "12/12" claim in `detect.py`, which covers two hand-drafted tiles.

**Do not train a model.** Every printed block and card is transcribed. The aim is reliable reading with a cheap second opinion.

## Review protocol

1. A person or agent reads the tile **before** seeing the proposal and picks shapes from the vocabulary.
2. The vector reader proposes independently.
3. If they agree and the wall check passes, the topology can be promoted after the Spanish cross-check.
4. If they disagree, crop the area and record the ruling in the rule module.

Detection never writes `spec/data`; [ingestion](artifacts/ingestion.md) keeps its promotion gate.

## Reproducing the first measurements

The experiment scripts are local only, in the git-ignored `tmp/hexvision-spike/`: `score.py` (current detector), `spike2.py` (pixel scorer), `vec2t.py` and `vec3t.py` (vector reader), `walls.py` (wall check) and `final.py` (G0 comparison). The tested tools above replace them.
