# Year close (plugin `year_close`)

Frozen evidence for a finished year. Rules: `docs/workflow-invariants.md` items 31-33, 77 and 88.

## What exists

| Piece | Where | Notes |
|---|---|---|
| Marker | `apps/users/models/core.py::ClosedYear` | `year` unique, `snapshot_ref` like `2025/v1`; written **last** |
| Lock service | `apps/users/services/approval_periods.py` | `is_year_closed`, `assert_year_open`, `close_year`, `reopen_year` |
| Readiness | `plugins/year_close/services/readiness.py` | blockers vs warnings; cross-plugin checks guarded |
| Build | `plugins/year_close/services/builder.py` | disjoint bundles, per-pair ZIP, company ZIP, MANIFEST + sha256 |
| Orchestration | `plugins/year_close/services/closer.py` | lock, idempotent, retry-only-failed; releases due squad reports before readiness and the build |
| CLI | `manage.py close_year [--year] [--retry]`, `manage.py reopen_year --year --reason` | closing is automatic; reopening is audited |
| API | `plugins/year_close/viewsets.py` | read-only, superuser-only, signed single-use downloads |
| UI | `/admin/archives` | superuser self-check; no delete anywhere |

## Traps

- A closed year refuses every overtime/standby write **for everyone, superusers included**. `retrieve` stays open.
- Leave is deliberately exempt (cancellations flow back into closed balances).
- Bundles must stay **disjoint by user**; `completeness_gap` must be empty or the build fails.
- Pair discovery is batched (`managed_member_ids_bulk`, parity-tested); never call `is_team_leader` in a loop.
- Store snapshot paths `.as_posix()`; manifest paths are relative to `SNAPSHOT_ROOT`.
- `is_year_closed` caches 60 s per process (`CLOSED_YEAR_CACHE_TTL_SECONDS`, 0 in e2e). A TestCase that closes a
  year must `addCleanup(clear_closed_year_cache)`.
- Excel sheet titles go through `core/utils/sheet_titles.safe_sheet_title`.

## Local run (no Docker)

```
py -3.14 manage.py prepare_e2e_db --settings=config.settings_e2e   # migrate + enable plugins
py -3.14 manage.py close_year --year <past> --settings=config.settings_e2e
cd frontend; npx playwright test e2e/archives.spec.ts --project=chromium
```

## Reopen, notices, purge (item 88)

- Reopen then close builds version N+1 (`closer.supersede_if_reopened`); the scheduler also retries started older years (`years_to_process`).
- Readiness: only unpaid approved rows of payroll subjects block (`payroll_service.payroll_exclusion_reasons`); December snapshots only for `snapshot_rosters()` leaders; former leaders and non-payroll people are warnings.
- Bundles: leaders from `leader_user_ids()`; payslips `payslips/<user>/<year>-<month>.pdf`; colliding names get ids (`assign_filenames`); `_count_drift` before the freeze.
- Notices: `YearCloseAttentionNotice` (`year_close_attention`) once per change of reasons.
- Purge: count check (`live_count`), `confirm_snapshot` / `POST archives/confirm-set/` for a rebuilt set, `payroll_hold` for overtime/standby.
- Meetings: the archive holds the released text, else the participant text; long text goes on in "continued" rows; a draft is listed with an empty text, and the purge removes it with the year's other meetings. A closed year releases nothing: due reports wait until it is reopened.
- Dress rehearsal: `test_year_close.py::YearCloseDressRehearsalTests`.
