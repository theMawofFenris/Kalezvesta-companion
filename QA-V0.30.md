# V0.30 Core Gameplay QA

## Acceptance test

Create a mission → assign an enrolled PC → save a formation with a PC and enemy → begin a linked encounter → advance into round two → end the encounter → distribute rewards → complete the mission → archive it and confirm it stays archived after refresh.

- `test/v030.gameplay.browser.cjs`: actual application entry point in Chromium with a 390px touch viewport, synthetic accounts, and mocked Supabase. Checks mission/formation links, positions, initiative, round progression, payout request, one-payout UI, and archive persistence.
- `test/v030.formation.browser.cjs`: 320, 390 and 430px; no horizontal overflow, 44px targets, pick/move/deselect, remove/reset, publish, restore, delete, and stale changes.
- `test/v030.missions.browser.cjs`: 375px, existing mission fields, party assignment, unpublished/DM rules, cancellation, archive/restore, guarded deletion, and completion-to-reward shortcut.
- `test/v029.encounters.browser.cjs` and `test/v030.encounter.test.cjs`: round and lifecycle controls, combatant management, HP and conditions, formation import and deduplication, and preserved combat log context.
- `test/v030.gameplay.rls.cjs`: synthetic PostgreSQL (PGlite); applies exact migration SQL onto the existing relevant policies and schemas. Tests roles, visibility, cross-campaign links, permission/shape rejection, partial payout rollback, same-payload retry, rejection of an altered retry, XP/level/gold/loot, account and treasury isolation, archived deletion rules, history, and cloud reward receipts.
- `test/v021.browser.cjs`: reward arrival vs dirty local edits; the cloud award cannot be discarded by the conflict dialog, and the unsent edit remains in the exportable recovery copy.

## Release gate

- Verify all browser and synthetic SQL/unit regressions before publishing.
- Apply only additive schema/guard changes with no production player-data writes or backfills.
- Confirm the production catalog has the migration objects and scoped grants; confirm GitHub Pages actually serves the released artifacts separately from the source push.
- A physical iPhone and native Safari keyboard/scroll behavior are manual follow-ups, not covered by Chromium emulation. Suggested smoke test: tap a saved formation at 375–430px, move an already selected unit, enter manual initiative without horizontal overflow, and complete a synthetic mission on a non-production fixture.
