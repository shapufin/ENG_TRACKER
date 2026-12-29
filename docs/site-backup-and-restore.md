# Site backup and restore

Two separate backup tiers exist. Pick by goal, not by convenience.

| | Infrastructure DR (`db-backup` profile) | Application plugin (`plugins/site_backup`) |
|---|---|---|
| Captures | `pg_dump -Fc` of every table and sequence, `media_files` tar, `snapshot_files` tar | Django `dumpdata` JSON + media, zipped with a `manifest.json` |
| Two-factor secrets and passkeys | Included (needs the same `MFA_ENCRYPTION_KEYS`; passkeys need the same hostname, runbook 5.8) | **Excluded** (`users.usermfa`, `users.mfabackupcode`, `users.webauthncredential`, `users.webauthnchallenge`, `users.pairedphone`, `users.phoneloginrequest`) |
| Sessions, JWT refresh tokens, year-close snapshots | Included | **Excluded** (`sessions`, `token_blacklist`, `year_close`) |
| Restore | `pg_restore` (runbook 4.1-4.3) | Superuser UI (preview-first, per-model) or `restore_site_backup` |
| Use for | Server moves, disaster recovery | Selective rollback, staging seed, clean-install data import |

A whole-server move uses the left column: `docs/deploy/server-migration-checklist.md`.

## How the plugin works

- `create_backup` streams `dumpdata` (plain PKs, no natural keys) and the media tree into one ZIP. `manifest.json` carries `migration_state_hash`, the SHA-256 of every applied migration.
- Restore is blocked unless the target's hash equals the manifest's. There is deliberately no override: run the commit the backup was taken from, apply its migrations, restore, then upgrade.
- `dependent_closure` forces in every model that references an approved model; `topological_save_order` writes parents first. Rows missing from the backup are deleted only for models listed in `delete_missing_models`.
- A restore that would delete a missing archived Client or Team stops if the row was archived fewer than 365 days ago or has no archive timestamp. The database transaction rolls back.
- The whole database write runs in one transaction; media is extracted last with a zip-slip guard and a 4 GiB cap.
- **`commit()` saves via `deserialized.save()` (`raw=True`)**, which fires `pre_save`/`post_save` with `raw=True`. Every receiver that creates sibling rows (`create_user_profile`, `save_user_profile`, `create_team_calendar_workspace`, `auto_create_leave_balance`, `_refresh_role_cache`) or dispatches notifications/KPI/engagement/history side effects (including `plugins/engagement/signals.py`) checks `if kwargs.get('raw'): return` so restoring deleted/missing users, teams, balances, or logs does not collide on unique constraints or emit alerts.
- **PostgreSQL sequences are reset at the end of `commit()`** (`_reset_sequences`, the same call `loaddata` makes). Saving explicit PKs does not advance them, so without it the first insert after a restore fails with a duplicate key.
- Superuser-only (`SuperuserOnlyMixin`); restores are audit-logged.
- **Archives are encrypted at rest (2026-11-13).** The stored file is AES-256-GCM ciphertext (`backup_*.zip.enc`, `services/encryption.py`), keyed by `BACKUP_ENCRYPTION_KEYS` (comma-separated, first encrypts, all decrypt). Generate one with `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`. Production requires it; dev derives one from `SECRET_KEY`. Keep the key with `SECRET_KEY` in the password manager, never next to the backups: without it an encrypted backup cannot be read or restored, and a wrong key fails closed. Old plain `.zip` archives and uploads still work. The restore command and the UI accept both.
- **A restore refuses closed years.** If an approved model is `overtime.overtimelog` or `standby.standbylog` and the file or the live data has rows in a closed year, the commit is refused and the preview shows `closed_year_conflicts`. Reopen the year first (`manage.py reopen_year --year Y --reason "..."`), restore, then close it again.
- **Privilege changes need a second confirmation.** The preview lists every change to `is_superuser`, `is_staff`, `is_active`, password (as "changed"), role flags, `mfa_required` and role grants. The commit needs `confirm_privilege_changes` (UI checkbox, CLI `--confirm-privilege-changes`); otherwise nothing is written. Still treat an archive as a credential store.

## Headless restore (new server, clean install)

1. Clone at the backup's commit, configure `.env`, start the stack. `RUN_MIGRATIONS=1` creates the schema.
2. Copy the archive onto the host (or into the backend container), then:

```bash
python manage.py restore_site_backup backup.zip --all --restore-media --yes
```

Options: `--models a.b,c.d` instead of `--all`; `--delete-missing` removes rows absent from the backup for the restored models; without `--yes` it prints the per-model summary and asks. No web session or HTTP upload is involved, so proxy `client_max_body_size` and the gunicorn timeout do not apply to large archives.

3. Re-enrol two-factor for users who need it (`reset_user_mfa`); the archive never contained it.

## Keeping it working as the app grows

`plugins/site_backup/tests/test_backup_coverage_guard.py` runs a full backup-and-restore round trip over every model, checks every model has a save order, and fails if a field named like a secret (`token`, `secret`, `seed`, `password`...) would travel in an archive. When it fails, decide whether the data belongs in an archive: exclude the model in `services/backup.py` (`EXCLUDED_MODELS`) or list the field in `REVIEWED_SECRET_LOOKALIKES` with a reason. `plugins/site_backup/tests/test_restore.py::RestoreMissingSignalDrivenRowsTests` pins raw-restore round-trips after deleting signal-driven models (`User`, `UserProfile`, `Team`, `CalendarWorkspace`, `LeaveBalance`, `OvertimeLog`). Checklist for any change that adds a model, app, volume or secret: `docs/workflow-invariants.md` item 55.

It also fails if a model that stores uploaded files (for example Ticket KPI `KPIEvidence.file` and `TicketImportBatch.raw_file`) is excluded: the database dump carries the row and the media zip carries the file, so both must stay in. Access to restored Ticket KPI data follows the restored `italian_tl`/`albanian_tl` links, nothing extra to repair (`docs/workflow-invariants.md` item 69). A batch a leader imported for a member keeps its owner and its `uploaded_by` importer; `TicketKpiLeaderBatchRestoreTests` pins the round trip, and the restore recomputes nothing (the receivers skip `raw` loads). A team import format (`ExportProfile.keep_columns`, `date_format`, `value_transforms`; the Backup profile from `manage.py seed_backup_profile`) is plain model data and rides along; `TicketKpiTeamFormatRestoreTests` pins it.

`HbprAlbanianTlAssignment` is dumped like any other model. Since 2026-11-11 its `cadence` may be NULL ("set later by the Line Manager"); the row restores with NULL intact and nothing re-defaults it (`test_restore.py::HbprAssignmentNullCadenceRestoreTests`). Migration `users` 0028 changes `migration_state_hash`, so a backup taken before it cannot be restored onto a database that has it: restore is blocked by design (see "How the plugin works"). Restore such a backup on the commit it came from, migrate, then upgrade (`docs/workflow-invariants.md` item 72).

`OneOnOnePlan` and `OneOnOneSkip` (Line Manager 1-on-1 schedule and skips, `tl_scorecard` migration 0009) are dumped like any other model and round-trip (`test_restore.py::OneOnOnePlanRestoreTests`); the migration changes `migration_state_hash`, so restore a backup taken before it on the commit it came from, migrate, then upgrade. Restores add no audit rows: `reports.signals.log_change` skips `raw=True` saves (`docs/workflow-invariants.md` item 85).

## Caveats

- An archive contains the confidential block of 1-on-1 meetings (`MeetingConfidential`, `docs/lm-meetings.md`), meeting reviews and released copies: protect it like the database. The meeting release migrations (`tl_scorecard` 0028-0029, `notifications` 0013) change `migration_state_hash`: take a backup before and after the upgrade.

- `--delete-missing` on `auth.user` can remove the superuser you are signed in as when restoring through the UI. The CLI has no session, so use it for provisioning.
- `auth.permission` rows carry `content_type_id` and `contenttypes` is not in the archive. Restoring onto a database migrated from the same commit yields the same IDs in practice; if a restore reports a foreign-key error on permissions, compare the two `django_content_type` tables first.
- An archive does not contain `year_close` snapshots. Carry the `snapshot_files` volume separately (checklist section 1). **Since the retention purge (2026-11-12, workflow-invariants item 77) that volume is the only copy of any purged category**, and it also holds each year's `RETENTION.json` ledger (notices sent, categories purged). Back it up before every purge and never restore a database without the matching volume.
- A database archive taken before a year was CLOSED removes its `ClosedYear` row while the `snapshot_files` volume still holds a ready set. The next year-close run treats that set as reopened: it is superseded and rebuilt from the restored rows, and a superuser must confirm the rebuilt set on the Archives page before anything of that year can be purged (workflow-invariants item 88 (a), (c), (j)). A purge also refuses while the archive counts differ from the database.
- A database archive taken before a purge brings the purged rows back. The ledger on the volume still says "purged", and the next `manage.py purge_expired_years --apply --confirm PURGE-ARCHIVED-YEARS` (or the Archives button) removes them again: `check_purge` only reports "already removed" when no rows are left. There is no table for this, so nothing is added to the backup coverage guard; `plugins/year_close/test_retention.py::test_rows_restored_from_an_older_backup_can_be_removed_again` pins the behaviour.
