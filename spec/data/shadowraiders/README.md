# Shadowraiders data

The complete Shadowraiders expansion as the `shadowraiders` content pack
(`pack.json`, ADR-0028), which depends on `speedrunners`:

- `blocks.json`: 24 blocks, including Central Core 02
- `action-cards.json`: 54 action cards; 32 of them are missions (ADR-0047)
- `pawns.json` and `control-cards.json`: 16 pawns and 18 control cards
- `threats.json`: the printed drones, the threat tokens and the four Chaos sections
- `modes.json`: Shadowraiders, Chaos, Outbreak, Total War, Strategic Alliance,
  Cyber-Revolution and Total War - Chaos (ADR-0048)

Each mode's `expansions` decides which packs are in play, and `components` limits
what a pack lends. Rules: `DOCS/rules/shadowraiders.md`. Pack format:
[content packs](../../../DOCS/content-packs.md).
