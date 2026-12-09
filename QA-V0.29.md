# V0.29 interface and reliability QA

## Scope and safety
- Baseline: V0.28, GitHub main commit 5dd0f5f8ef2d75cf1b11c2d982892c8cd0502140. Stop after the verified V0.29 release.
- Reviewed the existing public Supabase schema and row-level policies read-only before changes. Use only synthetic write fixtures when verifying access, archival, sync and deletion. No paid upgrades.
- Never mistake successful source changes or build jobs for a deployed-browser check.

## Functional checklist
- [ ] Tactical: real scroll range where a board is wider than its viewport, directional buttons, recenter, explicit deselection, guarded movement, DM-only reversible disband and board reset, and restored units.
- [ ] Personal stores: characters and personal inventories retain stable keys; check archive/restore, deselect, edits, quantity, and protected item removals; retain existing local sections.
- [ ] Campaign journal, atlas, and codex: editing, campaign archival/restore and visible distinctions; local completed missions do not crowd the active view.
- [ ] Communications: unpublished data stays private; read/unread, dismissal, archive/reappearance behavior; confirm campaign-wide destructive actions.
- [ ] Party inventory/treasury: quantity and balance edits, collision-safe saves, archive/restore, keep draft when clearing view, explicit draft discard; never delete a saved item merely to hide it.
- [ ] Encounters and logs: DM end/archive/restore and reset, deselection, campaign/encounter filtering and append-only logs.
- [ ] Account/administration: retain existing scoped profile, invitation, membership, backup and recovery controls; clear displayed results without deleting their records.
- [ ] Mobile: representative iPhone viewport widths, no document overflow, touch-sized navigation/action buttons, inputs/selects, keyboard and list usability, gesture/movement isolation.
- [ ] Permissions: synthetic cross-account/campaign and DM/member RLS tests; no privileged or destructive production tests.
- [ ] Source and deployment: incremental commits, Pages job result, served asset checks, synthetic browser smoke on deployed build.

## Manual iPhone verification
Automated emulation and native hardware checks are separate. On the deployed app, open Command on the reporting iPhone, switch to portrait and landscape, horizontally drag the map without enabling Move, use left/right/recenter, then select/deselect a unit and open the keyboard on the orders form. Confirm that only a deliberate move control prepares a position change. Do not use a live campaign to exercise destructive controls just for QA.
