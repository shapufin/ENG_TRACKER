"""
Shared base for code-keyed catalog importers.

Clients, Techs, Teams, Skill Categories and Skills are all "look the record up
by its unique ``code``, then create or update scalar fields" targets. This base
holds that one implementation so each concrete importer only declares its
model, its fields, and how to resolve its foreign keys.
"""

import re
import unicodedata
from typing import Any, Dict, List, Optional

from .base import row_error_from_exception, BaseImporter, ImportRowResult
from .helpers import is_blank, parse_bool


def derive_code(text: Any) -> str:
    """Upper-case ASCII code from a name: accents stripped, words joined by ``-``.

    ``"BACKUP"`` -> ``BACKUP``; ``"Engineering Databases"`` -> ``ENGINEERING-DATABASES``.
    """
    ascii_text = unicodedata.normalize("NFKD", str(text or "")).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Z0-9]+", "-", ascii_text.upper()).strip("-")


class CodeKeyedImporter(BaseImporter):
    """Create/update a model matched on a unique code column."""

    #: Django model class this importer writes to.
    model: Any = None

    #: Field key (and model field) carrying the unique code.
    code_key: str = "code"

    #: Field key a blank code is derived from (see ``derive_code``); ``None`` disables it.
    code_source_key: Optional[str] = "name"

    #: Store and match codes upper-cased (mirrors ``Tech.save``).
    uppercase_code: bool = False

    #: Field keys assigned straight onto the model.
    scalar_fields: tuple = ()

    #: Field keys parsed as booleans before assignment.
    bool_fields: tuple = ()

    def resolve_relations(
        self,
        mapped_row: Dict[str, Any],
        context: Optional[Dict[str, Any]],
    ) -> Dict[str, Any]:
        """Return extra model kwargs resolved from foreign-key columns.

        Raise ``ValueError`` with a readable message when a reference cannot be
        resolved; the caller turns it into a row-level error.
        """
        return {}

    def normalize_code(self, value: Any) -> str:
        code = str(value or "").strip()
        return code.upper() if self.uppercase_code else code

    def _build_field_values(self, mapped_row: Dict[str, Any]) -> Dict[str, Any]:
        """Map row values onto model kwargs, skipping cells that are empty.

        An empty cell means "leave this alone", for booleans exactly as for
        scalars — a blank Active column must never silently reactivate a
        record that was deliberately disabled.
        """
        values: Dict[str, Any] = {}
        for key in self.scalar_fields:
            if mapped_row.get(key) is not None:
                values[key] = mapped_row[key]
        for key in self.bool_fields:
            parsed = parse_bool(mapped_row.get(key))
            if parsed is not None:
                values[key] = parsed
        return values

    def get_dedupe_keys(self) -> List[str]:
        return [self.code_key]

    def commit_row(
        self,
        mapped_row: Dict[str, Any],
        options: Dict[str, Any],
        *,
        existing: Optional[Any] = None,
        dry_run: bool = False,
        context: Optional[Dict[str, Any]] = None,
    ) -> ImportRowResult:
        row_index = mapped_row.get("__row_index", 0)

        try:
            code = self.normalize_code(mapped_row.get(self.code_key))
            if not code and self.code_source_key:
                # Runs before the dedupe lookup, so dry run and commit agree.
                code = self.normalize_code(derive_code(mapped_row.get(self.code_source_key)))
            if not code:
                return ImportRowResult(
                    row_index=row_index,
                    status="error",
                    errors=[f"{self.code_key} is required."],
                )

            values = self._build_field_values(mapped_row)
            values[self.code_key] = code
            values.update(self.resolve_relations(mapped_row, context))

            instance = existing
            if instance is None:
                instance = self.model.objects.filter(**{self.code_key: code}).first()

            if instance is not None:
                if not options.get("update_existing"):
                    return ImportRowResult(
                        row_index=row_index,
                        status="skipped",
                        warnings=[f"{self.display_name} with this code already exists."],
                    )
                error = self.validate_update(instance, values)
                if error:
                    return ImportRowResult(row_index=row_index, status="error", errors=[error])
                if not dry_run:
                    for field_name, value in values.items():
                        setattr(instance, field_name, value)
                    instance.save()
                return ImportRowResult(
                    row_index=row_index,
                    status="updated" if not dry_run else "valid",
                )

            required_keys = {
                f.key
                for f in self.get_fields()
                if f.required
                and f.key != self.code_key
                and f.key in (*self.scalar_fields, *self.bool_fields)
            }
            missing = sorted(
                key
                for key in required_keys
                if key not in values or is_blank(values[key])
            )
            if missing:
                return ImportRowResult(
                    row_index=row_index,
                    status="error",
                    errors=[f"{key} is required." for key in missing],
                )

            error = self.validate_new(values)
            if error:
                return ImportRowResult(row_index=row_index, status="error", errors=[error])

            if dry_run and context is not None:
                # A dry run writes nothing, so a code repeated later in the file would
                # look new; track it so the preview matches what commit will do.
                seen = context.setdefault("_preview_codes", set())
                if code in seen:
                    updating = bool(options.get("update_existing"))
                    return ImportRowResult(
                        row_index=row_index,
                        status="valid" if updating else "skipped",
                        warnings=[
                            f"Code {code} appears earlier in this file; "
                            + ("this row will overwrite it." if updating else "this row will be skipped.")
                        ],
                    )
                seen.add(code)

            if not dry_run:
                self.model.objects.create(**values)

            return ImportRowResult(
                row_index=row_index,
                status="created" if not dry_run else "valid",
            )

        except Exception as e:  # noqa: BLE001
            return row_error_from_exception(row_index, e)

    def validate_update(self, existing, values: Dict[str, Any]) -> Optional[str]:
        """Return a row error before applying or previewing a catalog update."""
        return None

    def validate_new(self, values: Dict[str, Any]) -> Optional[str]:
        """Return an error message when a new record cannot be created.

        Checks unique constraints other than the code so a clash surfaces as a
        readable row error instead of an IntegrityError.
        """
        return None
