# Progress

- **Plan:** approved 2026-12-23. S0 and S7 done (commit afb8c406). S1 fixed, uncommitted, waiting on click-through and review. S2-S6, S8 pending.
- **Found during review:** colleagues sharing a calendar could edit or delete others' leave (on main). Fixed; commit separately (`core/mixins/permissions.py` + `apps/permissions/test_workspace_peer_writes.py`).
- **Owner rulings:** keep the border contrast floor; dark mode cobalt; PM sees "Leave" only; hide promotion decision note from PM; keep `scorecard/`; local commits, no push; review by Opus 5.6 medium.
- **Open owner questions:** mask colleagues' leave type and reason for ordinary employees; PM can infer type from day counts; leader can edit a member's leave through `workspace_ids`.
- **Baseline:** CI run 51369520939 on 40cd9a5c, all green: backend 6058 tests; Vitest 779 files. Before screenshots: `Desktop\Engineering_tracker_shots\before` (partly taken while code changed).
- **Blockers:** Windows WMI hung (`manage.py` stalls); junk-file move denied by a permission rule.
- **Next action:** commit leave fix, then S1; start S2.
- **Resume:** read CLAUDE.md, `plan.md`, this file.
