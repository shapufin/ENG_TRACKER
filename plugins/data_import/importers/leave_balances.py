"""
Importer for bulk-importing leave balances.
"""

from decimal import Decimal, InvalidOperation
from typing import Any, Dict, List, Optional


from django.db import transaction

from apps.leave_management.models import LeaveBalance
from apps.leave_management.services.balance_edits import balance_conflict
from core.utils.row_lock import lock_person
from .base import row_error_from_exception, BaseImporter, ImportField, ImportRowResult
from .helpers import resolve_user, parse_bool
from .authority import StaffOnlyAuthority
from .registry import register


@register
class LeaveBalanceImporter(StaffOnlyAuthority, BaseImporter):
    target_key = "leave_balances"
    display_name = "Leave Balances"
    description = (
        "Import or update leave balances per user per year. Existing users must "
        "already exist; this importer does not create users."
    )
    icon = "CalendarDays"
    page_route = "/admin/leave-balances"

    def get_sample_rows(self) -> List[Dict[str, Any]]:
        leave_type = LeaveBalance.LEAVE_TYPE_CHOICES[0][0]
        return [
            {
                "username": "mrossi",
                "email": "m.rossi@example.com",
                "leave_type": leave_type,
                "year": 2026,
                "total_days": "26",
                "used_days": "4",
                "pending_days": "0",
                "is_carry_over": False,
                "accrual_start_date": "2026-01-01",
            },
            {
                "username": "ahoxha",
                "email": "a.hoxha@example.com",
                "leave_type": leave_type,
                "year": 2026,
                "total_days": "22",
                "used_days": "0",
                "pending_days": "2",
                "is_carry_over": False,
                "accrual_start_date": "2026-01-01",
            },
        ]

    def _build_dynamic_sample_rows(self) -> List[Dict[str, Any]]:
        from django.contrib.auth.models import User
        users = list(User.objects.filter(is_active=True).order_by("username")[:2])
        if not users:
            return []
        leave_type = LeaveBalance.LEAVE_TYPE_CHOICES[0][0]
        u1 = users[0].username
        e1 = users[0].email
        u2 = users[1].username if len(users) > 1 else u1
        e2 = users[1].email if len(users) > 1 else e1
        return [
            {
                "username": u1,
                "email": e1,
                "leave_type": leave_type,
                "year": 2026,
                "total_days": "26",
                "used_days": "4",
                "pending_days": "0",
                "is_carry_over": False,
                "accrual_start_date": "2026-01-01",
            },
            {
                "username": u2,
                "email": e2,
                "leave_type": leave_type,
                "year": 2026,
                "total_days": "22",
                "used_days": "0",
                "pending_days": "2",
                "is_carry_over": False,
                "accrual_start_date": "2026-01-01",
            },
        ]

    def get_field_dropdowns(self) -> Dict[str, List[str]]:
        from django.contrib.auth.models import User
        dropdowns = super().get_field_dropdowns()
        users = list(
            User.objects.filter(is_active=True)
            .values_list("username", flat=True)
            .order_by("username")[:50]
        )
        if users:
            dropdowns["username"] = users
        return dropdowns

    def get_reference_data(self) -> Dict[str, List[Dict[str, Any]]]:
        from django.contrib.auth.models import User
        users = [
            {"Username": u.username, "Full Name": u.get_full_name() or u.username}
            for u in User.objects.filter(is_active=True).order_by("username")[:50]
        ]
        leave_types = [
            {"Code": c[0], "Label": c[1]}
            for c in LeaveBalance.LEAVE_TYPE_CHOICES
        ]
        ref = {}
        if users:
            ref["Active Employees"] = users
        if leave_types:
            ref["Leave Types"] = leave_types
        return ref

    def get_fields(self) -> List[ImportField]:
        return [
            ImportField(
                key="username",
                label="Username",
                required=True,
                field_type="string",
                help_text="Username of an existing user. Used to match the user.",
            ),
            ImportField(
                key="email",
                label="Email",
                required=False,
                field_type="email",
                help_text="Fallback to match an existing user when username is missing.",
            ),
            ImportField(
                key="leave_type",
                label="Leave Type",
                required=True,
                field_type="choice",
                choices=LeaveBalance.LEAVE_TYPE_CHOICES,
                help_text="Type of leave balance.",
            ),
            ImportField(
                key="year",
                label="Year",
                required=True,
                field_type="integer",
            ),
            ImportField(
                key="total_days",
                label="Total Days",
                required=True,
                field_type="decimal",
            ),
            ImportField(
                key="used_days",
                label="Used Days",
                required=False,
                field_type="decimal",
                help_text="Blank keeps the existing amount or defaults to 0 for a new balance.",
            ),
            ImportField(
                key="pending_days",
                label="Pending Days",
                required=False,
                field_type="decimal",
                help_text="Blank keeps the existing amount or defaults to 0 for a new balance.",
            ),
            ImportField(
                key="is_carry_over",
                label="Carry Over",
                required=False,
                field_type="bool",
                help_text="Defaults to false.",
            ),
            ImportField(
                key="expires_at",
                label="Carry-Over Expiry",
                required=False,
                field_type="date",
                help_text="Only meaningful if Carry Over is true.",
            ),
            ImportField(
                key="accrual_start_date",
                label="Accrual Start Date",
                required=False,
                field_type="date",
                help_text="Defaults to the matched user's hire_date if left empty.",
            ),
        ]

    def get_alias_suggestions(self) -> Dict[str, List[str]]:
        return {
            "username": ["username", "user", "user name", "employee", "employee id"],
            "email": ["email", "email address", "e-mail"],
            "leave_type": ["leave type", "leave_type", "type", "vacation type"],
            "year": ["year"],
            "total_days": ["total days", "total_days", "days", "balance", "allowance"],
            "used_days": ["used days", "used_days", "used"],
            "pending_days": ["pending days", "pending_days", "pending"],
            "is_carry_over": ["carry over", "carry_over", "carryover", "carried over"],
            "expires_at": ["expires", "expiry date", "expires_at", "expiration"],
            "accrual_start_date": ["accrual start", "accrual_start_date", "start date", "hire date"],
        }

    def get_dedupe_keys(self) -> List[str]:
        # The real model constraint is (user, leave_type, year, is_carry_over).
        return ["user", "leave_type", "year", "is_carry_over"]

    def _parse_decimal(self, value: Any, field_name: str) -> Decimal:
        if value is None or value == "":
            raise ValueError(f"{field_name} is required.")
        try:
            # pandas can return float NaN for empty cells; treat as error for required fields
            if isinstance(value, float):
                import math
                if math.isnan(value):
                    raise ValueError(f"{field_name} is empty.")
            return Decimal(str(value))
        except (InvalidOperation, ValueError, TypeError) as e:
            raise ValueError(f"{field_name} must be a valid number.") from e

    def _parse_int(self, value: Any, field_name: str) -> int:
        if value is None or value == "":
            raise ValueError(f"{field_name} is required.")
        try:
            return int(float(value))
        except (ValueError, TypeError) as e:
            raise ValueError(f"{field_name} must be a valid integer.") from e

    def _coerce_leave_type(self, value: Any) -> str:
        if value is None or value == "":
            raise ValueError("leave_type is required.")
        normalized = str(value).lower().strip()
        valid = {code for code, _ in LeaveBalance.LEAVE_TYPE_CHOICES}
        if normalized in valid:
            return normalized
        # Accept display labels too
        for code, label in LeaveBalance.LEAVE_TYPE_CHOICES:
            if normalized == label.lower().strip():
                return code
        raise ValueError(f"leave_type '{value}' is not valid. Allowed: {', '.join(sorted(valid))}.")

    def _validate_decimal_positive(self, value: Decimal, field_name: str) -> Optional[str]:
        if value < 0:
            return f"{field_name} cannot be negative."
        return None

    @transaction.atomic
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
        warnings: List[str] = []

        try:
            user = resolve_user(mapped_row)
            if not user:
                return ImportRowResult(
                    row_index=row_index,
                    status="error",
                    errors=["No existing user matches the provided username or email. Import users first."],
                )

            leave_type = self._coerce_leave_type(mapped_row.get("leave_type"))
            year = self._parse_int(mapped_row.get("year"), "year")
            total_days = self._parse_decimal(mapped_row.get("total_days"), "total_days")
            used_days = self._parse_decimal(mapped_row.get("used_days", "0") or "0", "used_days")
            pending_days = self._parse_decimal(mapped_row.get("pending_days", "0") or "0", "pending_days")
            is_carry_over = parse_bool(mapped_row.get("is_carry_over"), False)
            expires_at = mapped_row.get("expires_at") or None
            accrual_start_date = mapped_row.get("accrual_start_date") or None

            err = self._validate_decimal_positive(total_days, "total_days")
            if err:
                return ImportRowResult(row_index=row_index, status="error", errors=[err])
            err = self._validate_decimal_positive(used_days, "used_days")
            if err:
                return ImportRowResult(row_index=row_index, status="error", errors=[err])
            err = self._validate_decimal_positive(pending_days, "pending_days")
            if err:
                return ImportRowResult(row_index=row_index, status="error", errors=[err])

            if not accrual_start_date and user.profile and user.profile.hire_date:
                accrual_start_date = user.profile.hire_date
                warnings.append("Accrual start date defaulted to user's hire_date.")

            balances = LeaveBalance.objects
            if not dry_run:
                lock_person(user.pk)
                balances = balances.select_for_update()
            existing_balance = balances.filter(
                user=user,
                leave_type=leave_type,
                year=year,
                is_carry_over=is_carry_over,
            ).first()

            if existing_balance:
                if mapped_row.get('used_days') in (None, ''):
                    used_days = existing_balance.used_days
                if mapped_row.get('pending_days') in (None, ''):
                    pending_days = existing_balance.pending_days

            if used_days + pending_days > total_days:
                warnings.append(
                    f"used_days + pending_days ({used_days + pending_days}) exceeds total_days ({total_days})."
                )

            update_existing = bool(options.get("update_existing", False))

            if existing_balance:
                if not update_existing:
                    return ImportRowResult(
                        row_index=row_index,
                        status="skipped",
                        warnings=["Leave balance already exists for this user/type/year/carry-over."],
                    )

                changes = dict(used_days=used_days, pending_days=pending_days)
                if conflict := balance_conflict(existing_balance, changes):
                    return ImportRowResult(row_index=row_index, status="error", errors=[conflict])
                if not dry_run:
                    existing_balance.total_days = total_days
                    existing_balance.used_days = used_days
                    existing_balance.pending_days = pending_days
                    if expires_at is not None:
                        existing_balance.expires_at = expires_at
                    if accrual_start_date is not None:
                        existing_balance.accrual_start_date = accrual_start_date
                    existing_balance.save()

                return ImportRowResult(
                    row_index=row_index,
                    status="updated" if not dry_run else "valid",
                    warnings=warnings,
                )

            if not dry_run:
                LeaveBalance.objects.create(
                    user=user,
                    leave_type=leave_type,
                    year=year,
                    total_days=total_days,
                    used_days=used_days,
                    pending_days=pending_days,
                    is_carry_over=is_carry_over,
                    expires_at=expires_at,
                    accrual_start_date=accrual_start_date,
                )

            return ImportRowResult(
                row_index=row_index,
                status="created" if not dry_run else "valid",
                warnings=warnings,
            )

        except Exception as e:  # noqa: BLE001
            return row_error_from_exception(row_index, e)