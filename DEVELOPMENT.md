# Kalezvesta Companion development checklist

Release in order. Verify each milestone with synthetic data at the app entry point before advancing. Keep updates recoverable; never delete production data for a release or test. Use least-privilege Supabase RLS, and stay on the existing plans.

- [x] V0.19 Stable character IDs, recoverable character deletion, and legacy inventory migration.
- [x] V0.20 Account-isolated characters and inventories.
- [x] V0.21 Automatic cloud synchronization with conflict protection.
- [x] V0.22 Character portraits.
- [x] V0.23 Shared party inventory and treasury.
- [x] V0.24 Integrated campaign journals, atlas, and codex.
- [x] V0.25 Multiplayer tactical command system.
- [x] V0.26 DM encounter and initiative management.
- [x] V0.27 Dice rolling and combat logs.
- [x] V0.28 Mobile interface refinement (original release stopping point).
- [x] V0.29 Interface cleanup and functional reliability (separately authorized). Stop here.

## V0.19 migration
The character and inventory storage keys do not change. New inventories are keyed by immutable character IDs. The first local migration copies the legacy character and inventory payloads before writing IDs or rekeying inventories. An inventory-only import has no reliable character order: those legacy entries remain recoverable as archived inventories. With a paired backup, legacy inventory positions use the character order in that backup. Archiving a character removes it from the active picker without deleting the character or inventory. The Archived characters panel reverses that action.

Unit tests: `node --test test/v019.test.cjs`.

Browser regression: `node test/v019.browser.cjs` (Playwright and Chromium required; set `CHROMIUM_PATH` when needed). To test a deployed release with a throwaway browser context, set `KV_BASE_URL`. The test blocks network requests away from the app origin; it never writes to Supabase.

Rollback note: an older frontend does not understand stable inventory keys. Before downgrading, export current records and use the on-device `kalezvesta-v019-before-migration-*` copy for the original legacy data. Do not delete the stable inventory data.

## V0.20 account isolation
The original device-only keys remain guest data. Signed-in characters and inventories use storage scoped to the account UUID. A remembered sign-in must resolve before personal data is rendered. The app does not automatically claim or upload guest data; an explicit copy is available for an unused account. Manual backups are scoped to the signed-in account and to records without a campaign. Existing cloud policies remain unchanged in this release; campaign membership and campaign records are unaffected. This isolates accounts in the app, not from a person with access to browser developer tools on a shared device.

Browser regression: `node test/v020.browser.cjs` uses synthetic users and a stubbed Supabase endpoint. It covers independent guest and account state, backup scoping, logout, and an interrupted remembered sign-in. No live accounts are created.

## V0.21 automatic personal sync
Only signed-in character and inventory records sync. The application uses one RLS-protected revisioned row per account, and compares both local and remote copies against the last synchronized snapshot. A write is conditional on the exact known revision. Conflicts stop automatic writes until the user chooses a copy. Both original copies are saved locally before resolution and can be downloaded from Home. Guest storage, campaign collections, and V0.18 manual backups are independent. The additive migration gives authenticated owners SELECT, INSERT, and revision/payload UPDATE only, with anonymous access and DELETE unavailable.

Tests: `node test/v021.rls.cjs` (PGlite; synthetic roles and rows) and `node test/v021.browser.cjs` (Chromium; two simulated devices and no live writes).

## V0.22 character portraits
Each portrait is center-cropped and re-encoded in the browser to a compact JPEG (at most 24,000 characters in the stored data URI). Only JPG, PNG, and WebP are accepted; SVG and remote image URLs are not rendered. Portraits are saved, exported and synced through the owning character's existing record. No public image bucket, additional service, or schema change is needed. Test: `node test/v022.browser.cjs`.

## V0.23 party inventory and treasury
Home → Party inventory & treasury uses the chosen campaign's shared state, never a device or private account inventory. Campaign owners and members can read and save the shared quantities and coin balances. Outsiders and guests cannot access those rows. Concurrent writers save against the exact revision; when a save loses the race, the draft is still available to download. The additive migration does not modify or move any existing private inventory.

Synthetic tests: `node test/v023.rls.cjs` and `node test/v023.browser.cjs`.

## V0.24 shared campaign library
Missions, Atlas, and Codex now each show the corresponding campaign records beside the original local tools. The journal combines mission dispatches and session entries. DMs can save a private draft, then explicitly publish or withdraw it. Members see published entries only. The library reuses the existing campaign RLS and dispatch editor; no local records are uploaded automatically.

Synthetic browser test: `node test/v024.browser.cjs`.

## V0.25 multiplayer tactical command
The Command tab now has an 8 × 8 shared campaign board beside the original local tool. The DM creates units and may assign them to campaign members. Members can view the board but only change positions, status, and orders for their assigned units. DMs can update every unit in their own campaign. Per-unit revision checks reject stale changes without discarding the draft. Open boards refresh when visible and clean. No production units were created by deployment or testing.

Synthetic tests: `node test/v025.rls.cjs` and `node test/v025.browser.cjs`.

## V0.26 encounter management
Command → Encounter & initiative lets DMs save private encounters, add combatants, rank by initiative (ties sort by name), advance turns and rounds, and publish the result to campaign members. Existing encounter dispatches remain independent. Conditional writes stop stale editors from overwriting a newer encounter. The release reuses the existing campaign-record privacy policies and requires no new migration.

Synthetic browser test: `node test/v026.browser.cjs`.

## V0.27 dice and combat logs
Command → Dice & combat log supports common tabletop notation such as d20, 2d6+3, and 1d8-1. It rolls locally with the browser cryptographic random source and rejection sampling. Rolling alone does not share data; use Record last roll to append it to the chosen campaign. Campaign members may also append notes. The new log records a server-derived author and timestamp and denies updates/deletes. It is campaign-scoped; the latest 100 entries are shown. This is a table tool, not a server-verified dice protocol.

Synthetic tests: `node test/v027.dice.cjs`, `node test/v027.rls.cjs`, and `node test/v027.browser.cjs`.

## V0.28 mobile refinement
Small phones get a two-row fixed nav when needed, with safe-area spacing and 44px touch targets. Switching tabs starts at the top of the new panel on phones. Portrait controls span the form, coin fields wrap into three columns, and the tactical board scrolls independently without pushing the entire page sideways. No schema or player data format changed.

Tests: `node test/v028.browser.cjs` covers 320, 390, 430, and 820px Chromium viewports, nav access, portrait controls, form sizes, and the tactical board. This is simulated mobile coverage, not physical-device Safari testing. The checklist records completed implementation and local tests; the GitHub Pages deployment is tracked separately.

## V0.29 reliability
See [the release QA checklist](QA-V0.29.md) for scope, synthetic verification, deployment gate and the manual iPhone steps. Existing player data is not moved automatically; local guest records can be explicitly copied without overwriting a populated account. Campaign communications distinguish synchronized personal dismissal from DM-wide archival or confirmed deletion. Tactical disband/clear and encounter end are reversible; historical combat log rows remain append-only.

## V0.30 core gameplay

Use **Characters → Campaign roster** to enroll a synced character. The DM sees only enrolled, active character names and IDs, not the rest of the account. Use **Missions** to assign the party, then **Command → Party formation** to arrange starting positions. Save the formation, import it into **Encounter & initiative**, enter initiatives and start the encounter. A linked encounter can open rewards after ending, and missions also offer a direct reward shortcut. Legacy tactical and local tools remain under labeled disclosures; no old board, mission or combat rows are moved.

Awards are atomic and limited to one immutable payout per mission. Distributing identical awards again returns the original receipt; different awards on the same mission are rejected. Gold and loot can go to a character or the party treasury; XP and an optional one-level milestone apply to selected characters. Equal mode uses the mission's saved party order to assign integer remainders. Personal data is applied through the existing sync store, and the reward receipt prevents a stale client from dropping a payout in conflict resolution. Unsent local edits in that case are kept in a recovery copy. Approved deletion of archived, unreferenced gameplay records does not delete combat logs or delivered rewards. See [QA-V0.30](QA-V0.30.md).
