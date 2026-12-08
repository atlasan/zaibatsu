# Neon Heist data (homebrew demo, provisional)

This directory is the `neon-heist` content pack (`pack.json`, ADR-0028): a homebrew pack that depends on `speedrunners`.
It is homebrew: every record, extend, behaviour and mode id starts with `neon-heist-` and is `provisional: true`.

It is the Phase 6 demo pack (T-DATA-042). It is not a printed product and has no
provenance, sources or rules. It exists to prove that a pack can be built from
data alone with `bun tools/scaffold.ts pack` and `pack-file`, with no engine,
loader or tool change:

- `pack.json` extends the Speedrunners block `data-haven` into
  `neon-heist-data-vault` (a renamed copy), and sets `defaultMode`.
- `modes.json` holds `neon-heist-run`, which plays `speedrunners` plus this pack
  with the Quick Match numbers.
- `behaviours.json` holds `neon-heist-payout`, a card behaviour that expands to
  the implemented `gain-bonus` op on its default `on-play` trigger.
- `action-cards.json` holds the card `neon-heist-payday`, which uses that
  behaviour.

Official modes never list this pack, so it never changes official play. Declare
each new data file with `bun tools/scaffold.ts pack-file neon-heist <collection>`;
the selected mode's `expansions` decide which packs' records are in play. See the
worked example in [content packs](../../../DOCS/content-packs.md).
