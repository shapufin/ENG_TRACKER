# Site Backup internals (plugin `site_backup`)

How to use it: `docs/site-backup-and-restore.md`. This file holds the rules for changing the code; that guide wins.

## Archive format

One `.zip`: `manifest.json` + `db.json.gz` (plain Django `dumpdata` JSON,
gzipped) + `media/...` (mirrors `MEDIA_ROOT`, excluding `backups/`).

`manifest.json` carries: schema version, timestamp, Django version,
`migration_state_hash`, `includes_media`, per-model row counts, media file
count.

## Invariants

- **Superuser-only, always.** `SuperuserOnlyMixin` (`viewsets.py`) hard-requires
  `request.user.is_superuser` on every action. This is intentionally stricter than `PluginPermissionMixin`'s usual
  staff-or-manage-grant pattern (which also lets `is_staff` or
  `PluginPermission.is_public` through): a restore can overwrite or delete
  any row in the database, so plain staff must never reach it, no matter what
  the plugin's `PluginPermission` rows say.

- **No `natural_foreign`/`natural_primary` in the dump — do not add them back.**
  They look like the obviously-correct choice for cross-engine portability,
  but any model defining `natural_key()` (`auth.Group`, `auth.Permission`,
  ...) has its PK stripped from the fixture by those flags, and Django's
  deserializer then re-resolves each object's identity by natural key
  *against whatever the DB looks like at restore time* — not what it looked
  like at backup time. That silently reassigns PKs on restore and breaks the
  PK-based `new`/`overwritten`/`db_only` classification the whole preview
  step depends on. See `plugins/site_backup/tests/test_backup.py`. Plain PK-based dumps
  are deterministic and portable enough for this tool's dev=SQLite /
  prod=PostgreSQL split.

- **`contenttypes`, `sessions`, and `site_backup` itself are always excluded**
  from the fixture (`services/backup.py::EXCLUDED_APPS`). Contenttype rows
  are framework-managed and regenerate via migrations/`post_migrate`; dumping
  them risks PK collisions across environments. `site_backup`'s own table is
  excluded so a restore never wipes backup history.

- **Dependent closure is model-metadata-driven, not DB-introspection-driven.**
  `services/dependency_graph.py::build_dependents_map()` walks
  `model._meta.related_objects` (Django's own reverse-FK/M2M metadata) to
  find every model that would need restoring alongside an approved model to
  keep FK integrity — e.g. approving `auth.user` forces every model with a
  FK to `User`. `dependent_closure()` is BFS and cycle-safe;
  `topological_delete_order()`/`topological_save_order()` are exact reverses
  of each other (children-first delete, parents-first save).

- **"Rows missing from the backup" are deleted only on explicit per-model
  opt-in.** `commit()`'s `delete_missing_models` parameter is intersected
  with `approved_models` — approving a model for create/update never implies
  its `db_only` rows get deleted. The frontend renders this as a *separate*
  checkbox per model row in `RestorePreviewTable`, disabled until that
  model's restore checkbox is checked, so a misclick can't cascade into data
  loss.

- **`migration_state_hash` gates restore onto a matching schema.** A sha256
  of the sorted applied-migrations set (`services/backup.py::migration_state_hash()`).
  `preview()` and `commit()` both compare it against the current DB; a
  mismatch blocks the restore outright (`preview()` returns
  `schema_compatible: false` with empty `model_groups`; `commit()` raises
  `RestoreError`) rather than attempting a schema-incompatible `loaddata`.

- **No writes during preview.** `restore.py::preview()` only deserializes
  fixture objects into memory (`django.core.serializers.deserialize`) and
  compares PK sets against the live DB via `values_list('pk', flat=True)` —
  it never calls `.save()` or `.delete()`.

- **`commit()` is one `transaction.atomic()` block.** Any failure mid-restore
  rolls back everything — deletes, saves, and media extraction all happen
  inside the same transaction (media extraction is filesystem-only and not
  itself transactional, so it intentionally runs last, after all DB writes
  have succeeded).

- **One `AuditLog` entry per operation**, not per row — mirrors the
  data-import plugin's batch-logging convention
  (`plugins/audit_log/signals.py::log_action`), wrapped in try/except so a
  logging failure never blocks the primary backup/restore operation.

- **Upload size is checked before the archive is parsed** — `viewsets.py`'s
  `_resolve_archive_file()` rejects an oversized upload using the plugin's
  configurable `max_upload_size_mb` (default 500) before `zipfile.ZipFile`
  ever touches the bytes. Same discipline as `data_import`'s `_read_file`.

- **File handles are always closed via a context manager.** A stored
  backup's `FieldFile.open()` handle must be closed before the request
  returns — left open, Windows (unlike POSIX) refuses to reopen or delete
  the underlying file, which showed up as a real test failure
  (`PermissionError: [WinError 32]`) during development. `_resolve_archive_file`
  in `viewsets.py` is a `@contextmanager` for exactly this reason; never
  return a bare open `FieldFile` from a view.

- **Streaming, not buffering, for both directions.** `create_backup()`
  writes `dumpdata`'s output straight to a gzipped file on disk
  (`output=db_gz_path`, not a `BytesIO` buffer) and adds media files to the
  zip via `ZipFile.write(path, arcname=...)` (streamed from disk), so backup
  size is bounded by disk space, not RAM. Restore's media extraction streams
  the same way (`shutil.copyfileobj`).

## Field fidelity is proven, not assumed

`plugins/site_backup/tests/test_restore.py::FieldFidelityRoundTripTests` backs up a rich row
(`OvertimeLog` with a decimal, two `TimeField`s, a choice field, a `JSONField`;
a `UserTech` grade via the M2M-through; a soft-deleted `Client`), hard-deletes
every one of them, restores, and asserts every field matches — not just PK
existence, which is all the older `RestorePreviewAndCommitTests` covers.
Confirmed by this test: `_default_manager` (used by `dumpdata`) is unfiltered
— no model in this codebase overrides `get_queryset()` to hide soft-deleted
rows, so a soft-deleted row backs up and restores with `is_deleted=True`
intact, not silently dropped or silently un-deleted. Add a case here before
trusting a new field type or relation shape to round-trip.

## Adding a new excluded app or model

Edit `EXCLUDED_APPS` in `services/backup.py` — it's the single source of
truth, read by `dumpable_model_labels()` (what gets dumped) and
`dependency_graph.py` (what's excluded from the FK graph) alike.

## Every decode of archive content must be guarded

Every `.decode('utf-8')` in `services/archive.py` catches `UnicodeDecodeError` and raises `ArchiveError`: the view turns only that into
a 400, anything else is a 500. Pinned by `UndecodableDbDumpTests` and `CorruptedArchiveTests`.

## Closed years and signals

- `year_close` is in Site Backup `EXCLUDED_APPS`: a closed year's ZIP set is durable on the `snapshot_files` volume and archived by the `db-backup` loop (`snapshots_*.tar.gz`), so zipping it into a site backup would duplicate gigabytes. Restore the DB dump and the snapshots tar from the **same** run or the manifest checksums stop matching.

- `deserialized.save()` passes `raw=True`, so every `pre_save`/`post_save` receiver that creates sibling rows (`create_user_profile`, `save_user_profile`, `create_team_calendar_workspace`, `auto_create_leave_balance`, `_refresh_role_cache`) or dispatches notifications/KPI/history side effects must guard `if kwargs.get('raw'): return`. Pinned by `plugins/site_backup/tests/test_restore.py::RestoreMissingSignalDrivenRowsTests`.

- A database restored from before a year close loses `ClosedYear` while the snapshot volume keeps its set: the job rebuilds it, and a
  purge then needs a superuser to confirm the rebuilt set (item 88).
