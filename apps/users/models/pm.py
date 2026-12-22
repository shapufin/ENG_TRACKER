"""Project Manager ↔ Line Manager pairing (spec 2026-11-23 §3.2, owner rulings R1-R6).

A dated, admin-managed pairing: one PM leads many Line Managers, a Line Manager
has at most one open pairing (partial unique constraint). History stays through
effective dates, so a past month is answered with that month's pairs. Writes go
through ``apps/users/services/pm_assignments.py`` only; reads through
``apps/users/services/pm_scope.py``. The pairing is NOT a leader link: it never
feeds ``get_team_member_ids()`` or the overtime/standby owner rule.
"""

from __future__ import annotations

from django.conf import settings
from django.db import models

from core.models.abstract import BaseModel, TrackedFieldsMixin


class PmLineManagerAssignment(TrackedFieldsMixin, BaseModel):
    """One Project Manager paired with one Line Manager for a date range."""

    tracked_fields = ("effective_to",)

    project_manager = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="pm_line_manager_assignments",
    )
    line_manager = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="pm_assignments",
    )
    effective_from = models.DateField()
    # The LAST day in effect (inclusive); NULL = open-ended.
    effective_to = models.DateField(null=True, blank=True)
    # Only an explicitly recorded replacement can restore its predecessor.
    replaces = models.ForeignKey(
        'self', null=True, blank=True, on_delete=models.RESTRICT,
        related_name='replacement_assignments',
    )
    # False identifies pre-migration rows whose replacement history is unknown.
    replacement_history_known = models.BooleanField(default=False)
    assigned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="pm_assignments_granted",
    )
    ended_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="pm_assignments_ended",
    )

    class Meta:
        db_table = "pm_line_manager_assignments"
        ordering = ["-effective_from", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(effective_to__isnull=True)
                    | models.Q(effective_to__gte=models.F("effective_from"))
                ),
                name="pm_assign_dates_ordered",
            ),
            models.UniqueConstraint(
                fields=["line_manager"],
                condition=models.Q(effective_to__isnull=True),
                name="pm_assign_one_open_per_lm",
            ),
        ]
        indexes = [
            models.Index(
                fields=["project_manager", "effective_from", "effective_to"],
                name="pm_assign_pm_range_idx",
            ),
            models.Index(fields=["line_manager", "effective_to"], name="pm_assign_lm_end_idx"),
        ]

    def __str__(self):
        return f"{self.project_manager} → {self.line_manager} (from {self.effective_from})"
