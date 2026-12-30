"""
Leave management app serializers.
"""

from rest_framework import serializers
from .models import LeaveBalance, LeaveRequest, GlobalSettings, count_request_days
from core.utils.timezone_local import business_today
from .services.carry_over import spendable_balances_q
from .services.pm_privacy import mask_leave_type, redact_pm_leave_notes

HALF_DAY_PERIODS = ("morning", "afternoon")


def validate_half_day(request_type, start_date, end_date, is_half_day, period):
    """Shared half-day rules for create and edit."""
    if not is_half_day:
        return
    if request_type != "vacation":
        raise serializers.ValidationError("Only vacation can be taken as a half day.")
    if start_date != end_date:
        raise serializers.ValidationError("Half-day leave must be on a single date.")
    if period not in HALF_DAY_PERIODS:
        raise serializers.ValidationError("Select morning or afternoon for half-day leave.")


class GlobalSettingsSerializer(serializers.ModelSerializer):
    """Serializer for GlobalSettings singleton."""

    class Meta:
        model = GlobalSettings
        fields = [
            'id', 'default_yearly_leave_days',
            'carry_over_expiry_month', 'carry_over_expiry_day',
            'carry_over_enabled', 'carry_over_applied_year',
            'business_timezone', 'mfa_required', 'created_at', 'updated_at'
        ]
        read_only_fields = ['id', 'carry_over_applied_year', 'created_at', 'updated_at']

    def validate(self, attrs):
        month = attrs.get('carry_over_expiry_month', self.instance.carry_over_expiry_month if self.instance else None)
        day = attrs.get('carry_over_expiry_day', self.instance.carry_over_expiry_day if self.instance else None)
        yearly_days = attrs.get('default_yearly_leave_days', self.instance.default_yearly_leave_days if self.instance else None)

        if yearly_days is not None and (yearly_days < 0 or yearly_days > 365):
            raise serializers.ValidationError(
                {'default_yearly_leave_days': 'Default yearly vacation days must be between 0 and 365.'}
            )

        if month is not None:
            if month < 1 or month > 12:
                raise serializers.ValidationError(
                    {'carry_over_expiry_month': 'Expiry month must be between 1 and 12.'}
                )

        if day is not None:
            if day < 1 or day > 31:
                raise serializers.ValidationError(
                    {'carry_over_expiry_day': 'Expiry day must be between 1 and 31.'}
                )

        if month is not None and day is not None:
            import calendar
            max_day = calendar.monthrange(2000, month)[1]  # 2000 is a leap year
            if day > max_day:
                raise serializers.ValidationError(
                    {'carry_over_expiry_day': f'Day {day} does not exist in month {month}.'}
                )
        return attrs


class LeaveBalanceSerializer(serializers.ModelSerializer):
    """Serializer for LeaveBalance model."""
    user_name = serializers.CharField(source='user.username', read_only=True)
    available_days = serializers.DecimalField(max_digits=5, decimal_places=1, read_only=True)
    effective_available_days = serializers.DecimalField(
        source='get_effective_available_days',
        max_digits=5, decimal_places=1, read_only=True
    )
    # Earned so far (1.83 days per month, rounded half up); the whole allowance when there is no accrual.
    accrued_days = serializers.DecimalField(
        source='get_accrued_days', max_digits=5, decimal_places=1, read_only=True
    )
    yearly_entitlement = serializers.DecimalField(
        source='get_yearly_entitlement', max_digits=5, decimal_places=1, read_only=True
    )
    live_accrued_balance = serializers.DecimalField(
        source='get_live_accrued_balance', max_digits=5, decimal_places=1, read_only=True
    )

    class Meta:
        model = LeaveBalance
        fields = [
            'id', 'user', 'user_name', 'leave_type', 'year',
            'total_days', 'used_days', 'pending_days', 'available_days',
            'effective_available_days', 'is_carry_over', 'expires_at',
            'accrual_start_date', 'accrued_days', 'yearly_entitlement', 'live_accrued_balance',
            'created_at', 'updated_at'
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']
        extra_kwargs = {
            field: {'min_value': 0} for field in ('total_days', 'used_days', 'pending_days')
        }


class LeaveBalanceDetailSerializer(serializers.Serializer):
    """Serializer for carry-over/current-year balance fragments."""

    id = serializers.IntegerField()
    total_days = serializers.FloatField()
    used_days = serializers.FloatField()
    pending_days = serializers.FloatField()
    available_days = serializers.FloatField()
    effective_available_days = serializers.FloatField()
    expires_at = serializers.DateField(allow_null=True, required=False)
    is_expired = serializers.BooleanField(required=False)
    accrual_start_date = serializers.DateField(allow_null=True, required=False)
    monthly_accrued_days = serializers.FloatField(required=False)
    yearly_entitlement = serializers.FloatField(required=False)
    live_accrued_balance = serializers.FloatField(required=False)


class LeaveBalanceTypeSummarySerializer(serializers.Serializer):
    """Serializer for aggregations per leave type (vacation)."""

    carry_over = LeaveBalanceDetailSerializer(allow_null=True, required=False)
    current_year = LeaveBalanceDetailSerializer(allow_null=True, required=False)
    total_available = serializers.FloatField()
    total_used = serializers.FloatField()
    total_pending = serializers.FloatField()


class LeaveBalanceSummarySerializer(serializers.Serializer):
    """Serializer for user balance summary response."""

    user_id = serializers.IntegerField()
    username = serializers.CharField()
    full_name = serializers.CharField()
    year = serializers.IntegerField()
    vacation = LeaveBalanceTypeSummarySerializer()


class LeaveRequestSerializer(serializers.ModelSerializer):
    """Serializer for LeaveRequest model."""
    user_name = serializers.CharField(source='user.username', read_only=True)
    user_code = serializers.CharField(source='user.profile.code', read_only=True, allow_null=True)
    user_full_name = serializers.SerializerMethodField()
    request_type_display = serializers.CharField(source='get_request_type_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    approved_by_name = serializers.CharField(source='approved_by.username', read_only=True)
    days_requested = serializers.SerializerMethodField()
    team_id = serializers.SerializerMethodField()
    team_name = serializers.SerializerMethodField()
    
    balance_id = serializers.IntegerField(source='balance.id', read_only=True, allow_null=True)
    user_leave_balance = serializers.SerializerMethodField()

    class Meta:
        model = LeaveRequest
        fields = [
            'id', 'user', 'user_name', 'user_code', 'user_full_name',
            'team_id', 'team_name',
            'request_type', 'request_type_display',
            'start_date', 'end_date', 'days_requested', 'is_half_day', 'half_day_period',
            'reason',
            'status', 'status_display',
            'approved_by', 'approved_by_name', 'approved_at', 'rejection_reason',
            'balance_id', 'user_leave_balance',
            'submitted_at', 'created_at', 'updated_at'
        ]
        read_only_fields = [
            'id', 'created_at', 'updated_at',
            'approved_by', 'approved_at', 'submitted_at',
            # Owner and decision are never set through an edit: approve/reject
            # decide the status, and a request cannot be handed to another user.
            'user', 'status', 'rejection_reason',
        ]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        visibility = self.context.get('leave_visibility')
        if visibility is not None:
            visible, paired_only = visibility
            if instance.user_id not in visible:
                return mask_leave_type(data)
            if instance.user_id in paired_only:
                redact_pm_leave_notes(data, instance, business_today())
        if self.context.get('pm_redact_leave_notes'):
            redact_pm_leave_notes(data, instance, self.context['pm_notes_today'])
        return data
    
    def validate(self, data):
        instance = self.instance

        def pick(name):
            return data[name] if name in data else getattr(instance, name, None)

        is_half = pick('is_half_day')
        validate_half_day(
            pick('request_type'), pick('start_date'), pick('end_date'), is_half, pick('half_day_period')
        )
        if not is_half:
            data['half_day_period'] = None
        return data

    def get_user_full_name(self, obj) -> str:
        return f"{obj.user.first_name} {obj.user.last_name}".strip() or obj.user.username

    def get_days_requested(self, obj) -> float:
        holidays = self.context.get('leave_holidays')
        if obj.days_counted is not None or holidays is None:
            return float(obj.days_requested)
        return float(count_request_days(
            obj.request_type, obj.start_date, obj.end_date, holidays, is_half_day=obj.is_half_day,
        ))

    def get_user_leave_balance(self, obj) -> float:
        target_type = getattr(obj, 'request_type', 'vacation') or 'vacation'
        prefetched = getattr(obj.user, 'prefetched_leave_balances', None)
        if prefetched is None:
            from .models import LeaveBalance
            balances = LeaveBalance.objects.filter(
                spendable_balances_q(business_today().year), user=obj.user, leave_type=target_type,
            )
        else:
            # Already narrowed to the spendable rows by ``_current_balances_prefetch``.
            balances = [balance for balance in prefetched if balance.leave_type == target_type]
        total = sum(b.get_effective_available_days() for b in balances)
        return float(total)

    def get_team_id(self, obj) -> int | None:
        """Get user's primary team ID."""
        if hasattr(obj.user, 'profile') and obj.user.profile.get_primary_team():
            return obj.user.profile.get_primary_team().id
        return None

    def get_team_name(self, obj) -> str | None:
        """Get user's primary team name."""
        if hasattr(obj.user, 'profile') and obj.user.profile.get_primary_team():
            return obj.user.profile.get_primary_team().name
        return None


class LeaveRequestCreateSerializer(serializers.ModelSerializer):
    """Serializer for creating LeaveRequest.
    User field is excluded and set by viewset after validation."""

    class Meta:
        model = LeaveRequest
        # Listed, never excluded: the day count and the balance links belong to the server (item 26).
        fields = [
            'id', 'request_type', 'start_date', 'end_date', 'is_half_day', 'half_day_period', 'reason',
        ]

    def validate(self, data):
        if data['end_date'] < data['start_date']:
            raise serializers.ValidationError("End date must be after start date.")
        request_type = data.get('request_type', 'vacation')
        is_half = data.get('is_half_day', False)
        validate_half_day(request_type, data['start_date'], data['end_date'], is_half, data.get('half_day_period'))
        if not is_half:
            data['half_day_period'] = None
        if count_request_days(request_type, data['start_date'], data['end_date'], is_half_day=is_half) == 0:
            raise serializers.ValidationError("Leave must include at least one business day.")

        # Balance check will be done in viewset after user is injected
        return data
