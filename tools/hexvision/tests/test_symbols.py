"""Symbol and card readers on synthetic marks; the scorecard covers the real sheets when the originals exist."""

from hexvision import symbols as S


def mark(kinds, width, height, fill, x=0.0, y=0.0):
    return S.Mark(kinds, width, height, fill, x, y)


def cube(x, y, pips):
    """An ICE die left of the tile centre, whose pip side therefore points right."""
    die = mark("lc" * 6, 22.6, 25.5, S.TEAL, x, y)
    return [die] + [mark("c" * 22, 2.9, 3.5, S.BLACK, x + 5 + 2 * (i % 3), y - 2 + 4 * (i // 3)) for i in range(pips)]


def test_ice_counts_the_pips_of_each_overlapping_die():
    assert S.ice(cube(-120, 0, 3) + cube(-120, 19, 6)) == {"iceFaces": [3, 6], "blackIce": False}


def test_a_black_die_is_black_ice_and_no_die_is_no_ice():
    assert S.ice([mark("lc" * 12, 31.9, 35.3, S.BLACK, 0, 90)]) == {"iceFaces": [6], "blackIce": True}
    assert S.ice([]) == {"iceFaces": [], "blackIce": False}


def test_defense_dice_ignore_their_second_outline_and_empty_squares():
    square = mark("lc" * 4, 58.6, 58.6, S.BLACK, 50, 0)
    dots = [mark("cccc", 9.0, 9.0, S.BLACK, 50 + d, d) for d in (-12, 12)]
    assert S.defense_dice([square, square, *dots, mark("lc" * 4, 58.6, 58.6, S.BLACK, -80, 0)]) == [2]


def span(text, x, y, direction=(1.0, 0.0), size=8.0):
    return {"text": text, "x": x, "y": y, "direction": direction, "size": size}


def test_card_fields_read_icons_and_the_upside_down_strip():
    def icon(signature, kinds, x):
        return mark(kinds, *signature[1:], x, 232)

    found = [icon(S.MOVEMENT_ICON, "cccc", x) for x in (100, 120)] + [icon(S.COST_ICON, "c" * 36, 137), icon(S.ABILITY_ICONS["reboot"], "l" * 6, 20)]
    found += [mark("r", 9.3, 1.5, S.SHIELD, x, 5) for x in range(4)] + [mark("r", 9.3, 1.5, S.BARE, x, 5) for x in range(2)]
    down = (-1.0, 0.0)
    spans = [span("ADD", 133, 212, down), span("-", 123, 218, down), span("ON", 115, 212, down), span("enemy ", 156, 212, down),
             span("Worm", 50, 19, size=12.0), span("Worm", 50, 19, size=12.0), span("weapon", 10, 20)]
    read = S.card_fields(found, spans)
    assert read.pop("text").count("worm") == 1
    assert read == {
        "activates": "reboot", "movement": 2, "stealth": False, "cost": 1, "slot": "add-on", "attachTo": "enemy",
        "defense": {"shielded": 4, "unshielded": 2}}


def test_pawn_fields_count_white_dice_as_unshielded():
    found = [mark("lc" * 4, 22.1, 22.1, S.BLACK, 20 * i, 230) for i in range(6)] + [mark("lc" * 4, 19.9, 19.9, S.WHITE, 20 * i, 230) for i in range(2)]
    read = S.pawn_fields(found, [span("ADD", 1, 1), span("-", 9, 1), span("ON", 12, 1), span("weapon", 1, 50)])
    assert (read["defense"], read["slots"], read["hireCost"]) == ({"shielded": 4, "unshielded": 2}, ["add-on", "weapon"], 0)


def test_symbol_scorecard_names_the_field_that_differs():
    read = {"x-p01-c01": {"iceFaces": [5, 6], "blackIce": False, "defenseDice": [], "drones": 0}}
    block = {"id": "b", "assetRefs": ["x-p01-c01"], "iceFaces": [4, 6], "spaces": [{"type": "normal"}]}
    card = S.symbol_scorecard(read, [block, {**block, "id": "pilot", "provisional": True}], "blocks")
    assert card == {"compared": 1, "fields": {"iceFaces": 0, "blackIce": 1, "defenseDice": 1, "drones": 1}, "misses": {"b": ["iceFaces"]}}
