# ADR-0044: The official Speedrunners mode plays the printed inventory

- Status: accepted
- Date: 2026-12-25
- Related: [ADR-0005](0005-local-quick-match.md), [SR-SETUP-001 to SR-SETUP-005](../rules/speedrunners/setup-and-victory.md), [parity](../parity.md), [remaining work](../remaining-work.md), [backlog](../../tasks/BACKLOG.md)

## Context

Every printed Speedrunners block, control card and action card is now implemented, and the official setup (marker counts, opening hands, starting roll, unused starters) is settled. Yet the official mode `speedrunners` could not start. Construction refused any data that held a provisional record. The pack still holds pilot records that cite no printed asset: three generic Move cards, Accelerator, Brainchip, Malware, four pilot blocks and the Merc Cyberninja pawn. The local quick match (ADR-0005) and existing fixtures use them, so deleting them would break the frozen regression and the sandbox's quick match.

Nothing had ever played an official match to a winner. The random-legal parity drivers also never left the Central Core. A move option listed both a zero-step stop (as a response) and its step targets, and the drivers expanded only the responses.

## Decision

1. **The official bundle is the accepted, printed content.** `OfficialBundle` / `officialBundle` compose an official match from the loaded pack:
   - Accepted records take part as they are.
   - A provisional block, pawn or action card that cites no printed asset (`assetRefs`) is pilot content and is left out.
   - A provisional record that cites a printed asset, and any provisional control card, threat or mission, is printed content that is not yet accepted, so the official mode refuses to start.

   `NewGame` / `newGame` apply this to a non-provisional mode unless `AllowProvisional` is set. The caller's data is not changed. Today the bundle is exactly the printed inventory: 24 blocks (23 and the Central Core), 54 action cards, 16 pawns and 18 control cards.
2. **The sandbox offers the official mode.** It builds official sessions from the bundle and runs the printed starting roll. The quick match keeps its frozen provisional profile.
3. **Match-to-victory evidence is cross-mirror.** Both parity drivers take `--official`: strict construction from the bundle plus the starting roll. `bun tools/mirror-diff.ts --official ... --expect-winner` requires Go and TS to produce identical streams, and every run to end with a winner. The verify recipe runs a fixed set of official matches to victory.
4. **The drivers expand every completion of a template.** They list a template's responses, then its step targets, so random play moves for real. A short hand's discard offers the cards it holds (ADR-0030).

## Consequences

- An official two- to four-player match now runs from setup to a winner in both mirrors. The first official sweeps found and fixed two defects:
  - a Deja Vu softlock on Arms Industry ([ADR-0045](0045-deja-vu-spent-block-counter.md));
  - a TS snapshot that dropped a chosen phase effect's mark (ADR-0029).
- The pilot records stay in the pack for the quick match and fixtures. They cannot reach an official match. Accepting a printed record means removing its `provisional` flag; a printed record left provisional blocks the official mode instead of being dropped silently.
- Open rule tasks T-RULES-009 and T-RULES-012 cover lifecycle and attachment exceptions that no printed Speedrunners card currently reaches through an unsupported path. Construction still refuses any content they would need.

## Alternatives considered

- **Delete the pilot records.** Rejected: the frozen regression corpus, the quick match and many fixtures depend on them. The bundle keeps them out of official play without rewriting those fixtures.
- **A separate official data pack.** Rejected: it would duplicate every printed record and drift. One pack composed per mode keeps a single source.
- **Drop every provisional record, including printed ones.** Rejected: a printed record left provisional would silently vanish from the deck, and the match would no longer be the printed game.
