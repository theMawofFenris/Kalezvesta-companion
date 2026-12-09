# V0.29 interface and reliability QA

## Scope and safety
- Baseline: V0.28, GitHub main commit 5dd0f5f8ef2d75cf1b11c2d982892c8cd0502140. Stop after the verified V0.29 release.
- Reviewed the existing public Supabase schema and row-level policies read-only before changes. Use only synthetic write fixtures when verifying access, archival, sync and deletion. No paid upgrades.
- Never mistake successful source changes or build jobs for a deployed-browser check.

## Functional checklist
- [x] Tactical: real scroll range where a board is wider than its viewport, directional buttons, recenter, explicit deselection, guarded movement, DM-only reversible disband and board reset, and restored units.
- [x] Personal stores: characters and personal inventories retain stable keys; check archive/restore, deselect, edits, quantity, and protected item removals; retain existing local sections.
- [x] Campaign journal, atlas, and codex: editing, campaign archival/restore and visible distinctions; local completed missions do not crowd the active view.
- [x] Communications: unpublished data stays private; read/unread, dismissal, archive/reappearance behavior; confirm campaign-wide destructive actions.
- [x] Party inventory/treasury: quantity and balance edits, collision-safe saves, archive/restore, keep draft when clearing view, explicit draft discard; never delete a saved item merely to hide it.
- [x] Encounters and logs: DM end/archive/restore and reset, deselection, campaign/encounter filtering and append-only logs.
- [x] Account/administration: retain existing scoped profile, invitation, membership, backup and recovery controls; clear displayed results without deleting their records.
- [x] Mobile: representative iPhone viewport widths, no document overflow, touch-sized navigation/action buttons, inputs/selects, keyboard and list usability, gesture/movement isolation.
- [x] Permissions: synthetic cross-account/campaign and DM/member RLS tests; no privileged or destructive production tests.
- [x] Source preflight: incremental commits and synthetic full-suite checks. Deployment is a separate check recorded in GitHub Pages Actions and the release activity; never infer it from this source checklist.

## Verification evidence
- Baseline V0.28 emulated scroll range was 106 px at a 320 px viewport, 36 px at 390 px, and 0 px at 430 px despite the same hint. V0.29 emulated touch tests established horizontal travel and checked that gesture/navigation work does not prepare movement.
- At 320/390/430/820 px in Chromium, the page did not scroll horizontally; navigation, forms (including focused text input), local board scrolling, and touch target sizing passed. A real iPhone keyboard, notch, and Safari gesture handling were not exercised.
- Purpose-built Chromium suites: `test/v029.tactical.browser.cjs`, `test/v029.personal.browser.cjs`, `test/v029.local-scopes.browser.cjs`, `test/v029.communications.browser.cjs`, `test/v029.party.browser.cjs`, `test/v029.encounters.browser.cjs`, and `test/v029.mobile.browser.cjs`.
- Synthetic PostgreSQL fixtures cover DM/member/outsider roles, archive guards, per-account preference state, and campaign-linked append-only history. Production catalog checks read back policies and grants without creating or modifying player rows.
- Existing lookups re-use the prior membership policy. Personal guest records remain on the original browser keys, are not auto-claimed, and can be copied into empty account stores with confirmation. Only characters and present personal inventories auto-sync; other working tools are account-scoped on the browser with manual backups where previously supported.

## Manual iPhone verification
Automated emulation and native hardware checks are separate. On the deployed app, open Command on the reporting iPhone, switch to portrait and landscape, horizontally drag the map without enabling Move, use left/right/recenter, then select/deselect a unit and open the keyboard on the orders form. Confirm that only a deliberate move control prepares a position change. Do not use a live campaign to exercise destructive controls just for QA.
