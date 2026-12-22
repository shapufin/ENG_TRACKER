"""
Leave management app core models.

This module contains models for leave tracking including requests and balance.
"""

from datetime import date, timedelta
from decimal import Decimal

from django.core.exceptions import ValidationError
from django.db import models, transaction
from django.db.models.signals import post_delete, post_save, pre_save
from django.dispatch import receiver
from django.contrib.auth.models import User
from django.utils import timezone
from django.utils.dateparse import parse_date
from core.models.abstract import BaseModel
from core.utils.timezone_local import (
    DEFAULT_BUSINESS_TIMEZONE, clear_business_tz_cache, validate_business_timezone,
)
from core.utils.timezone_local import business_today


def count_business_days(start_date, end_date) -> int:
    """Count weekdays (Mon–Fri) inclusive between two dates.

    Used for leave balance validation and ``LeaveRequest.days_requested``.
    Must stay identical across both call sites — calendar-day counting
    over-deducts balances when ranges include weekends.
    """
    if start_date is None or end_date is None:
        return 0
    if end_date < start_date:
        return 0
    total = 0
    current = start_date
    while current <= end_date:
        if current.weekday() < 5:  # 0=Monday … 4=Friday
            total += 1
        current += timedelta(days=1)
    return total


def global_holiday_dates(start_date, end_date) -> set:
    """Dates of global holidays (``calendar IS NULL``) inside the range, one query.

    Pass the result as ``holidays=`` when counting many rows over one window,
    so the count stays one query per window instead of one per row.
    """
    from apps.dashboard.models.calendar import PublicHoliday

    if start_date is None or end_date is None or end_date < start_date:
        return set()
    return set(
        PublicHoliday.objects.filter(
            is_deleted=False, calendar__isnull=True,
            date__gte=start_date, date__lte=end_date,
        ).values_list('date', flat=True)
    )


HALF_DAY = Decimal('0.5')


def plain_days(days):
    """JSON-safe day count: whole numbers stay ``int``, a half day becomes ``0.5``.

    DRF's encoder writes ``Decimal`` as a string, so API and report totals use this.
    """
    days = Decimal(str(days))
    return int(days) if days == days.to_integral_value() else float(days)


def count_leave_days(start_date, end_date, holidays=None, is_half_day=False):
    """Vacation days: Mon–Fri inclusive, minus global public holidays in range.

    A half day is one weekday that is not a global holiday and counts ``0.5``.

    Global = ``PublicHoliday.calendar IS NULL`` (HR-set, shown on every calendar).
    Workspace-only holidays never reduce a vacation balance. Every vacation
    count (validation, deduction, release, serializers, reports) uses this.
    """
    if is_half_day and start_date != end_date:
        return 0
    weekdays = count_business_days(start_date, end_date)
    if weekdays == 0:
        return 0
    if holidays is None:
        holidays = global_holiday_dates(start_date, end_date)
    if is_half_day:
        return 0 if start_date in holidays else HALF_DAY
    holiday_weekdays = sum(1 for day in holidays if start_date <= day <= end_date and day.weekday() < 5)
    return weekdays - holiday_weekdays


def count_request_days(request_type, start_date, end_date, holidays=None, is_half_day=False):
    """Count vacation with holidays excluded; all other leave uses plain weekdays."""
    if request_type == 'vacation':
        return count_leave_days(start_date, end_date, holidays, is_half_day)
    return count_business_days(start_date, end_date)


def leave_days_in_window(row, start=None, end=None, holidays=None):
    """Days of a ``values()`` row that fall inside ``[start, end]`` (either may be None).

    A request wholly inside the window keeps its frozen count (so totals match what balances moved);
    one that runs past it counts only its days inside, so a request crossing a month or year boundary is
    reported in both periods and the periods add up to the request's days. ``holidays`` may be a
    preloaded set covering the window to avoid a query for each recalculated vacation row.
    """
    first = max(row['start_date'], start) if start else row['start_date']
    last = min(row['end_date'], end) if end else row['end_date']
    if (first, last) == (row['start_date'], row['end_date']):
        return counted_days(row, holidays=holidays)
    if last < first:
        return 0
    return plain_days(count_request_days(row['request_type'], first, last, holidays=holidays))


def leave_days_by_period(row, unit='month', start=None, end=None):
    """``{period: days}`` of a ``values()`` row split by calendar month (key: its first day) or year (key: int).

    Each period gets only the request's days inside it (and inside ``[start, end]`` when given), so a request
    crossing a month or year edge is shared between the periods and the series adds up to its days. Periods
    with no day are left out.
    """
    from calendar import monthrange

    first = max(row['start_date'], start) if start else row['start_date']
    last = min(row['end_date'], end) if end else row['end_date']
    result = {}
    year, month = first.year, first.month
    while (year, month) <= (last.year, last.month):
        if unit == 'year':
            p_start, p_end = date(year, 1, 1), date(year, 12, 31)
            key = year
        else:
            p_start, p_end = date(year, month, 1), date(year, month, monthrange(year, month)[1])
            key = p_start
        days = leave_days_in_window(row, max(first, p_start), min(last, p_end))
        if days:
            result[key] = days
        if unit == 'year':
            year, month = year + 1, 1
        else:
            year, month = (year + 1, 1) if month == 12 else (year, month + 1)
    return result


def counted_days(row, holidays=None):
    """Counted days for a ``values()`` row (needs request_type, start/end, days_counted).

    Prefers the frozen snapshot, so report totals match what balances moved.
    """
    if row.get('days_counted') is not None:
        return plain_days(row['days_counted'])
    return plain_days(count_request_days(
        row['request_type'], row['start_date'], row['end_date'], holidays,
        is_half_day=row.get('is_half_day', False),
    ))


class GlobalSettings(BaseModel):
    """
    Global leave settings configurable by admin.
    Single-row singleton table.
    """
    DEFAULT_CARRY_OVER_MONTH = 3  # March (end of Q1)
    DEFAULT_CARRY_OVER_DAY = 31   # Last day of March

    default_yearly_leave_days = models.DecimalField(
        max_digits=5, decimal_places=1, default=22.0,
        help_text='Default leave days per year for new users'
    )
    carry_over_expiry_month = models.PositiveSmallIntegerField(
        default=DEFAULT_CARRY_OVER_MONTH,
        help_text='Month when carried-over days expire (1-12, default 3 = March)'
    )
    carry_over_expiry_day = models.PositiveSmallIntegerField(
        default=DEFAULT_CARRY_OVER_DAY,
        help_text='Day of the month when carried-over days expire (default 31)'
    )
    carry_over_enabled = models.BooleanField(
        default=True,
        help_text='When off, no new carry-over is created at year end (existing carry runs to expiry)'
    )
    carry_over_applied_year = models.PositiveSmallIntegerField(
        null=True, blank=True,
        help_text='Year the year-end carry-over was last applied for (rollover marker)'
    )

    business_timezone = models.CharField(
        max_length=64, default=DEFAULT_BUSINESS_TIMEZONE,
        validators=[validate_business_timezone],
        help_text='IANA time zone that defines the company calendar day (deadlines, month cutoffs, reports)'
    )

    mfa_required = models.BooleanField(
        default=False,
        help_text='When on, every user must sign in with a second factor '
                  '(users without one are walked through enrolment at login)',
    )

    class Meta:
        db_table = 'leave_global_settings'
        constraints = [
            models.CheckConstraint(
                condition=models.Q(pk=1),
                name='leave_global_settings_singleton',
            ),
        ]

    def save(self, *args, **kwargs):
        super().save(*args, **kwargs)
        clear_business_tz_cache()

    def __str__(self):
        return f'Leave settings: {self.default_yearly_leave_days}d/year, carry-over expires {self.carry_over_expiry_month}/{self.carry_over_expiry_day}'


class LeaveBalance(BaseModel):
    """
    Leave balance model for tracking user leave allowances.

    Tracks available and used days for vacation leave.
    """
    LEAVE_TYPE_CHOICES = [
        ('vacation', 'Vacation'),
    ]

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='leave_balances',
        db_index=True
    )
    leave_type = models.CharField(
        max_length=20,
        choices=LEAVE_TYPE_CHOICES
    )
    year = models.IntegerField()
    
    # Balance tracking
    total_days = models.DecimalField(max_digits=5, decimal_places=1, default=0)
    used_days = models.DecimalField(max_digits=5, decimal_places=1, default=0)
    pending_days = models.DecimalField(max_digits=5, decimal_places=1, default=0)

    # Carry-over from previous year (leave only)
    is_carry_over = models.BooleanField(
        default=False,
        db_index=True,
        help_text='True if this balance was carried over from previous year'
    )
    expires_at = models.DateField(
        null=True, blank=True,
        help_text='Carry-over expiry date (e.g. March 31)'
    )
    accrual_start_date = models.DateField(
        null=True, blank=True,
        help_text='Date from which monthly accrual starts (usually hire_date)'
    )

    # Calculated property
    @property
    def available_days(self):
        return self.total_days - self.used_days - self.pending_days

    @property
    def is_expired(self):
        """Check if carry-over balance has expired."""
        if not self.is_carry_over or not self.expires_at:
            return False
        return business_today() > self.expires_at

    def get_yearly_entitlement(self) -> Decimal:
        """
        Total vacation days the user is eligible for until the end of the year (Dec 31).
        Existing staff (hired before current year) get the full statutory entitlement (22d, or self.total_days).
        New hires in the current year get pro-rated entitlement from hire_date to Dec 31:
        Partial start month is pro-rated by worked days in that month + remaining full months * 1.8.
        """
        import calendar
        from decimal import Decimal, ROUND_UP

        if not self.accrual_start_date or self.is_carry_over:
            return Decimal(str(self.total_days))

        hire = self.accrual_start_date
        year = self.year

        # Hired in a previous year: full year entitlement
        if hire.year < year:
            return Decimal(str(self.total_days))

        # Hired in a future year: 0 for this year
        if hire.year > year:
            return Decimal('0')

        # Hired during this year: calculate pro-rata from hire date to Dec 31
        start_m = hire.month
        days_in_start = calendar.monthrange(year, start_m)[1]
        days_worked_in_start = max(0, days_in_start - hire.day + 1)
        start_fraction = Decimal(str(days_worked_in_start)) / Decimal(str(days_in_start))

        remaining_full_months = 12 - start_m
        total_months = start_fraction + Decimal(str(remaining_full_months))
        entitlement = (Decimal('1.8') * total_months).quantize(Decimal('1'), rounding=ROUND_UP)
        return min(entitlement, Decimal(str(self.total_days)))

    def get_monthly_accrued_days(self, reference_date=None) -> Decimal:
        """
        Calculate accrued days earned up to reference_date (default: today).
        Albanian law: 1.8 days per month, always round up.
        Mid-month hires are pro-rated based on days worked in the starting month.
        Ongoing month is pro-rated based on days elapsed up to reference_date.
        """
        import calendar
        from decimal import Decimal, ROUND_UP

        if reference_date is None:
            reference_date = business_today()

        if self.is_carry_over:
            return Decimal(str(self.total_days))

        if not self.accrual_start_date:
            return Decimal(str(self.total_days))

        year = self.year
        hire = self.accrual_start_date

        if hire.year > year:
            return Decimal('0')

        effective_start = max(hire, date(year, 1, 1))
        if reference_date < effective_start:
            return Decimal('0')

        ref = min(reference_date, date(year, 12, 31))
        entitled = self.get_yearly_entitlement()

        if effective_start.month == ref.month and effective_start.year == ref.year:
            days_in_m = calendar.monthrange(year, effective_start.month)[1]
            active_days = max(0, ref.day - effective_start.day + 1)
            frac = Decimal(str(active_days)) / Decimal(str(days_in_m))
            accrued = (frac * Decimal('1.8')).quantize(Decimal('1'), rounding=ROUND_UP)
            return min(accrued, entitled)

        days_in_start = calendar.monthrange(year, effective_start.month)[1]
        days_worked_in_start = max(0, days_in_start - effective_start.day + 1)
        start_frac = Decimal(str(days_worked_in_start)) / Decimal(str(days_in_start))

        intermediate_months = max(0, ref.month - effective_start.month - 1)

        days_in_ref = calendar.monthrange(year, ref.month)[1]
        ref_frac = Decimal(str(min(ref.day, days_in_ref))) / Decimal(str(days_in_ref))

        total_months = start_frac + Decimal(str(intermediate_months)) + ref_frac
        accrued = (Decimal('1.8') * total_months).quantize(Decimal('1'), rounding=ROUND_UP)
        return min(accrued, entitled)

    def get_live_accrued_balance(self, reference_date=None) -> Decimal:
        """
        Live available balance to date: accrued so far minus used and pending.
        Can be negative if the user has taken vacation ahead of monthly accrual.
        """
        from decimal import Decimal
        accrued = self.get_monthly_accrued_days(reference_date)
        used = Decimal(str(self.used_days)) + Decimal(str(self.pending_days))
        return accrued - used

    def get_accrued_days(self):
        """Days earned so far this year: the monthly accrual for vacation, else the whole allowance."""
        if self.leave_type == 'vacation' and self.accrual_start_date and not self.is_carry_over:
            return self.get_monthly_accrued_days()
        return self.total_days

    def get_effective_available_days(self):
        """
        Return available days considering carry-over expiry and yearly entitlement.
        For carry-over: return 0 if expired.
        For regular vacation: return remaining annual entitlement (yearly_entitlement - used - pending).
        """
        if self.is_carry_over and self.is_expired:
            return Decimal('0')
        if self.leave_type == 'vacation' and not self.is_carry_over:
            entitled = self.get_yearly_entitlement()
            used = Decimal(str(self.used_days)) + Decimal(str(self.pending_days))
            return max(Decimal('0'), entitled - used)
        return self.available_days
    
    def can_request_days(self, days):
        """Check if user can request specified number of days."""
        return self.available_days >= days

    class Meta:
        db_table = 'leave_balances'
        ordering = ['user', '-year', 'leave_type']
        unique_together = ['user', 'leave_type', 'year', 'is_carry_over']
        constraints = [
            models.CheckConstraint(
                condition=models.Q(is_carry_over=False) | models.Q(expires_at__isnull=False),
                name='leave_carry_over_requires_expiry',
            ),
        ]
        indexes = [
            models.Index(fields=['user', 'year']),
            models.Index(fields=['leave_type']),
            models.Index(fields=['is_carry_over']),
            models.Index(fields=['expires_at']),
        ]


class LeaveRequest(BaseModel):
    """
    Leave request model for employee leave requests.

    Tracks leave requests with approval workflow and status.
    """
    REQUEST_TYPE_CHOICES = [
        ('vacation', 'Vacation'),
        ('sick', 'Sick Leave'),
        ('recovery_holiday', 'Recovery Holiday'),
    ]

    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('approved', 'Approved'),
        ('rejected', 'Rejected'),
        ('cancelled', 'Cancelled'),
    ]

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='leave_requests',
        db_index=True
    )
    request_type = models.CharField(
        max_length=20,
        choices=REQUEST_TYPE_CHOICES
    )
    
    # Date range
    start_date = models.DateField()
    end_date = models.DateField()
    
    # Counted days, frozen when the request is created or its dates change.
    # Balance moves (approve/reject/release) read this snapshot, so a holiday
    # added later can never make a release subtract a different amount.
    days_counted = models.DecimalField(
        max_digits=5, decimal_places=1, null=True, blank=True,
        help_text='Counted days snapshot (holiday-aware for vacation)',
    )

    # A half day is one weekday, vacation only, and counts 0.5. Two halves
    # (morning + afternoon) of one day make a full day and may coexist.
    HALF_DAY_CHOICES = [
        ('morning', 'Morning (AM)'),
        ('afternoon', 'Afternoon (PM)'),
    ]
    is_half_day = models.BooleanField(default=False)
    half_day_period = models.CharField(max_length=20, choices=HALF_DAY_CHOICES, null=True, blank=True)

    @property
    def days_requested(self):
        if self.days_counted is not None:
            return plain_days(self.days_counted)
        return plain_days(count_request_days(
            self.request_type, self.start_date, self.end_date, is_half_day=self.is_half_day
        ))

    # Request details
    reason = models.TextField(blank=True)

    def clean(self):
        super().clean()
        start_date = self.start_date
        end_date = self.end_date
        if isinstance(start_date, str):
            start_date = parse_date(start_date)
        if isinstance(end_date, str):
            end_date = parse_date(end_date)
        if start_date and end_date:
            if end_date < start_date:
                raise ValidationError({'end_date': 'End date must not precede start date.'})
            if self.is_half_day:
                if self.request_type != 'vacation':
                    raise ValidationError({'is_half_day': 'Only vacation can be taken as a half day.'})
                if start_date != end_date:
                    raise ValidationError({'end_date': 'Half-day leave must be on a single date.'})
                if self.half_day_period not in ('morning', 'afternoon'):
                    raise ValidationError({'half_day_period': 'Select morning or afternoon for half-day leave.'})
            if count_request_days(self.request_type, start_date, end_date, is_half_day=self.is_half_day) == 0:
                raise ValidationError({'end_date': 'Leave must include at least one business day.'})
    
    # Status and approval
    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default='pending'
    )
    approved_by = models.ForeignKey(
        User,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='approved_leaves',
        db_index=True
    )
    approved_at = models.DateTimeField(null=True, blank=True)
    rejection_reason = models.TextField(blank=True)
    submitted_at = models.DateTimeField(null=True, blank=True, db_index=True)

    # Related balance record (current-year row for vacation)
    balance = models.ForeignKey(
        LeaveBalance,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='requests',
        db_index=True
    )
    # Carry-over part of the request: days up to the carry expiry, drawn first.
    # Invariant: carry_days + current days == days_counted.
    carry_balance = models.ForeignKey(
        LeaveBalance,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='carry_requests',
        db_index=True
    )
    carry_days = models.DecimalField(max_digits=5, decimal_places=1, default=Decimal('0'))

    class Meta:
        db_table = 'leave_requests'
        ordering = ['-start_date', '-created_at']
        indexes = [
            models.Index(fields=['user', 'status']),
            models.Index(fields=['status', 'start_date']),
            models.Index(fields=['user', 'start_date']),
            models.Index(fields=['start_date']),
            models.Index(fields=['end_date']),
            models.Index(fields=['request_type']),
            models.Index(fields=['status']),
            models.Index(fields=['-created_at', '-id'], name='leave_req_created_idx'),
        ]
    
    def __str__(self):
        return f"{self.user.username} - {self.start_date} to {self.end_date} ({self.status})"
    
    def _parsed_dates(self):
        start = parse_date(self.start_date) if isinstance(self.start_date, str) else self.start_date
        end = parse_date(self.end_date) if isinstance(self.end_date, str) else self.end_date
        return start, end

    def _counted_inputs_changed(self):
        """True when the stored dates or type differ from the in-memory ones."""
        stored = LeaveRequest.objects.filter(pk=self.pk).values_list(
            'start_date', 'end_date', 'request_type', 'is_half_day', 'half_day_period'
        ).first()
        return stored is None or stored != (
            *self._parsed_dates(), self.request_type, self.is_half_day, self.half_day_period
        )

    def save(self, *args, **kwargs):
        if not self.is_half_day:
            self.half_day_period = None
        is_new = self._state.adding
        inputs_changed = not is_new and self._counted_inputs_changed()
        # Validate dates only when they are new or edited: a row stored before the
        # business-day rule must still be approvable/rejectable (status-only saves).
        if is_new or inputs_changed:
            self.clean()
        if self.days_counted is None or inputs_changed:
            start, end = self._parsed_dates()
            self.days_counted = Decimal(count_request_days(
                self.request_type, start, end, is_half_day=self.is_half_day
            ))
        super().save(*args, **kwargs)
        if is_new and self.submitted_at is None:
            self.submitted_at = self.created_at
            super().save(update_fields=['submitted_at'])


def _recount_after_holiday_change(dates):
    """Recount future leave for each changed holiday date, after the commit (audit M4)."""
    import logging

    def run():
        from apps.leave_management.services.holiday_recount import recount_leave_days
        for day in sorted(dates):
            try:
                recount_leave_days(date_from=day, date_to=day, apply=True)
            except Exception:
                # Never block saving a holiday; `manage.py recount_leave_days` repairs it.
                logging.getLogger(__name__).exception('Leave recount failed for holiday %s', day)

    transaction.on_commit(run)


@receiver(post_save, sender='dashboard.PublicHoliday')
def recount_leave_on_holiday_save(sender, instance, **kwargs):
    if kwargs.get('raw'):
        return
    dates = set()
    if instance.calendar_id is None:
        dates.add(instance.date)
    prev_date = getattr(instance, '_previous_date', None)
    if prev_date and getattr(instance, '_previous_calendar', None) is None:
        dates.add(prev_date)  # moved, or turned into a workspace-only holiday
    if dates:
        _recount_after_holiday_change(dates)


@receiver(post_delete, sender='dashboard.PublicHoliday')
def recount_leave_on_holiday_delete(sender, instance, **kwargs):
    if instance.calendar_id is None:
        _recount_after_holiday_change({instance.date})


@receiver(pre_save, sender='users.UserProfile')
def capture_previous_hire_date(sender, instance, **kwargs):
    """Capture previous hire_date so post_save only syncs accrual_start_date on change."""
    if kwargs.get('raw') or not instance.pk:
        return
    update_fields = kwargs.get('update_fields')
    if update_fields is not None and 'hire_date' not in update_fields:
        return
    instance._previous_hire_date = (
        sender.objects.filter(pk=instance.pk).values_list('hire_date', flat=True).first()
    )


@receiver(post_save, sender='users.UserProfile')
def auto_create_leave_balance(sender, instance, created, **kwargs):
    """Auto-create current year leave balance when hire_date is set,
    and keep its accrual_start_date in sync when hire_date changes."""
    if kwargs.get('raw'):
        return
    if not instance.hire_date:
        return
    year = timezone.now().year
    user = instance.user
    existing = LeaveBalance.objects.filter(
        user=user, leave_type='vacation', year=year, is_carry_over=False
    )
    if not existing.exists():
        settings, _ = GlobalSettings.objects.get_or_create(pk=1)
        LeaveBalance.objects.create(
            user=user,
            leave_type='vacation',
            year=year,
            total_days=settings.default_yearly_leave_days,
            accrual_start_date=instance.hire_date,
        )
        return
    update_fields = kwargs.get('update_fields')
    if not created and (update_fields is None or 'hire_date' in update_fields):
        prev_hire_date = getattr(instance, '_previous_hire_date', None)
        if prev_hire_date != instance.hire_date:
            existing.exclude(accrual_start_date=instance.hire_date).update(
                accrual_start_date=instance.hire_date,
                updated_at=timezone.now(),
            )
