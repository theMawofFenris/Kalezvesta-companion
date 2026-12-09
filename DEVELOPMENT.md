# Kalezvesta Companion development checklist

Release in order. Verify each milestone with synthetic data at the app entry point before advancing. Keep updates recoverable; never delete production data for a release or test. Use least-privilege Supabase RLS, and stay on the existing plans.

- [ ] V0.19 Stable character IDs, recoverable character deletion, and legacy inventory migration.
- [ ] V0.20 Account-isolated characters and inventories.
- [ ] V0.21 Automatic cloud synchronization with conflict protection.
- [ ] V0.22 Character portraits.
- [ ] V0.23 Shared party inventory and treasury.
- [ ] V0.24 Integrated campaign journals, atlas, and codex.
- [ ] V0.25 Multiplayer tactical command system.
- [ ] V0.26 DM encounter and initiative management.
- [ ] V0.27 Dice rolling and combat logs.
- [ ] V0.28 Mobile interface refinement. Stop here.

## V0.19 migration
The character and inventory storage keys do not change. New inventories are keyed by immutable character IDs. The first local migration copies the legacy character and inventory payloads before writing IDs or rekeying inventories. An inventory-only import has no reliable character order: those legacy entries remain recoverable as archived inventories. With a paired backup, legacy inventory positions use the character order in that backup. Archiving a character removes it from the active picker without deleting the character or inventory. The Archived characters panel reverses that action.

Unit tests: `node --test test/v019.test.cjs`.

Browser regression: `node test/v019.browser.cjs` (Playwright and Chromium required; set `CHROMIUM_PATH` when needed). To test a deployed release with a throwaway browser context, set `KV_BASE_URL`. The test blocks network requests away from the app origin; it never writes to Supabase.

Rollback note: an older frontend does not understand stable inventory keys. Before downgrading, export current records and use the on-device `kalezvesta-v019-before-migration-*` copy for the original legacy data. Do not delete the stable inventory data.
