"""
Overtime app serializers.
"""

from rest_framework import serializers
from .models import Client, OvertimeLog
from apps.users.services.tech_assignments import format_assignments
from .models.core import clean_ticket_references
from .services.client_lifecycle import ensure_client_active


class ClientSerializer(serializers.ModelSerializer):
    """Serializer for Client model."""
    
    class Meta:
        model = Client
        fields = ['id', 'name', 'code', 'description', 'is_active', 'created_at']
        # Archived and restored only through the archive/unarchive actions, which
        # also unassign users and write the audit entry.
        read_only_fields = ['id', 'is_active', 'created_at']


class OvertimeLogSerializer(serializers.ModelSerializer):
    """
    Serializer for OvertimeLog model.
    
    Includes nested user and client information.
    """
    user_name = serializers.CharField(source='user.username', read_only=True)
    user_code = serializers.CharField(source='user.profile.code', read_only=True, allow_null=True)
    user_full_name = serializers.SerializerMethodField()
    client_name = serializers.CharField(source='client.name', read_only=True)
    client_code = serializers.CharField(source='client.code', read_only=True)
    approved_by_name = serializers.CharField(source='approved_by.username', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    is_carried_over = serializers.SerializerMethodField()
    requested_period_label = serializers.SerializerMethodField()
    resolved_period_label = serializers.SerializerMethodField()
    hours = serializers.SerializerMethodField()  # Round hours for display
    team_id = serializers.SerializerMethodField()
    team_name = serializers.SerializerMethodField()
    user_tech_levels = serializers.SerializerMethodField()

    class Meta:
        model = OvertimeLog
        fields = [
            'id', 'user', 'user_name', 'user_code', 'user_full_name',
            'team_id', 'team_name', 'user_tech_levels',
            'client', 'client_name', 'client_code',
            'date', 'submitted_at', 'requested_processing_period',
            'resolved_settlement_period', 'approval_period_close',
            'is_carried_over', 'requested_period_label', 'resolved_period_label',
            'start_time', 'end_time', 'hours', 'paid_window_start', 'paid_window_end',
            'description', 'evidence_type', 'evidence', 'ticket_references', 'reference_code',
            'status', 'status_display',
            'approved_by', 'approved_by_name', 'approved_at', 'rejection_reason',
            'created_at', 'updated_at'
        ]
        read_only_fields = [
            'id', 'created_at', 'updated_at', 'submitted_at',
            'user', 'approved_by', 'approved_at',
            'requested_processing_period', 'resolved_settlement_period',
            'approval_period_close', 'is_carried_over',
            'requested_period_label', 'resolved_period_label',
            # Decided only by approve/reject (and the edit-resets-to-pending rule).
            'status', 'rejection_reason',
        ]
    
    def validate_ticket_references(self, value):
        return clean_ticket_references(value)

    def validate_client(self, client):
        # Only a switch to another client is checked: an old record may keep its
        # archived client when it is edited for other reasons.
        if not (self.instance and self.instance.client_id == client.pk):
            ensure_client_active(client)
        return client

    def validate(self, data):
        from apps.users.services.approval_periods import assert_work_date_open
        data = super().validate(data)
        new_date = data.get('date')
        if new_date and self.instance and new_date != self.instance.date:
            assert_work_date_open(new_date)
        start_time = data.get('start_time', self.instance.start_time if self.instance else None)
        end_time = data.get('end_time', self.instance.end_time if self.instance else None)
        if bool(start_time) != bool(end_time):
            raise serializers.ValidationError({
                'start_time': 'Both start_time and end_time must be provided together.',
                'end_time': 'Both start_time and end_time must be provided together.',
            })
        return data

    def get_user_full_name(self, obj) -> str:
        """Return user's full name."""
        return f"{obj.user.first_name} {obj.user.last_name}".strip() or obj.user.username
    
    def get_is_carried_over(self, obj) -> bool:
        return bool(
            obj.requested_processing_period
            and obj.requested_processing_period != obj.date.replace(day=1)
        )

    def get_requested_period_label(self, obj) -> str | None:
        return obj.requested_processing_period.strftime('%m/%Y') if obj.requested_processing_period else None

    def get_resolved_period_label(self, obj) -> str | None:
        return obj.resolved_settlement_period.strftime('%m/%Y') if obj.resolved_settlement_period else None

    def get_hours(self, obj) -> float:
        """This entry's paid share; fractions are real (0.5 = 30 minutes)."""
        return float(obj.hours) if obj.hours else 0.0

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

    def get_user_tech_levels(self, obj) -> list:
        """Tech + held level labels, so approvers see the submitter's grade.

        Needs ``user__profile__tech_assignments__tech`` / ``__level`` prefetched
        on the queryset (OvertimeLogViewSet does this).
        """
        if not hasattr(obj.user, 'profile'):
            return []
        return format_assignments(obj.user.profile)


class OvertimeLogCreateSerializer(serializers.ModelSerializer):
    """
    Serializer for creating OvertimeLog entries.

    Accepts start_time/end_time and calculates hours automatically.
    User field is excluded and set by viewset after validation.
    """

    class Meta:
        model = OvertimeLog
        # Listed, never excluded: a new model field must not become writable here (item 26).
        fields = [
            'id', 'client', 'date', 'start_time', 'end_time', 'hours',
            'paid_window_start', 'paid_window_end', 'description',
            'evidence_type', 'evidence', 'ticket_references', 'reference_code',
            'created_at', 'updated_at',
        ]
        extra_kwargs = {
            'hours': {'required': False},
            'evidence_type': {'required': False},
            'description': {'required': False},
            'evidence': {'required': False},
            'reference_code': {'required': False},
            'ticket_references': {'required': False, 'default': list},
        }

    def validate_ticket_references(self, value):
        return clean_ticket_references(value)

    def validate_client(self, client):
        ensure_client_active(client)
        return client

    def validate(self, data):
        from apps.users.services.approval_periods import assert_work_date_open
        data = super().validate(data)
        if data.get('date'):
            assert_work_date_open(data['date'])
        start_time = data.get('start_time')
        end_time = data.get('end_time')
        hours = data.get('hours')

        # Validate that both times are provided together
        if (start_time and not end_time) or (end_time and not start_time):
            raise serializers.ValidationError({
                'start_time': 'Both start_time and end_time must be provided together.',
                'end_time': 'Both start_time and end_time must be provided together.'
            })

        if start_time and end_time:
            from datetime import datetime, timedelta
            today = datetime.today()
            start_dt = datetime.combine(today, start_time)
            end_dt = datetime.combine(today, end_time)
            if end_dt <= start_dt:
                end_dt += timedelta(days=1)
            diff = end_dt - start_dt
            total_minutes = diff.total_seconds() / 60
            calculated_hours = int(total_minutes // 60) + (1 if total_minutes % 60 > 0 else 0)
            if calculated_hours > 24:
                raise serializers.ValidationError({'hours': 'Hours cannot exceed 24.'})
            data['hours'] = calculated_hours
        elif hours is None:
            raise serializers.ValidationError(
                'Provide either hours OR both start_time and end_time.'
            )
        else:
            if hours <= 0:
                raise serializers.ValidationError({'hours': 'Hours must be greater than 0.'})
            if hours > 24:
                raise serializers.ValidationError({'hours': 'Hours cannot exceed 24 in a single day.'})
        return data


class OvertimeApprovalSerializer(serializers.ModelSerializer):
    """
    Serializer for approving/rejecting overtime entries.
    """
    rejection_reason = serializers.CharField(required=False, allow_blank=True)
    
    class Meta:
        model = OvertimeLog
        fields = ['status', 'rejection_reason']
    
    def validate(self, data):
        """Validate approval data."""
        if data.get('status') == 'rejected' and not data.get('rejection_reason'):
            raise serializers.ValidationError(
                "Rejection reason is required when rejecting an entry."
            )
        return data


class OvertimeSummarySerializer(serializers.Serializer):
    """
    Serializer for overtime summary statistics.
    """
    total_hours = serializers.DecimalField(max_digits=10, decimal_places=2)
    total_entries = serializers.IntegerField()
    approved_hours = serializers.DecimalField(max_digits=10, decimal_places=2)
    pending_hours = serializers.DecimalField(max_digits=10, decimal_places=2)
    rejected_hours = serializers.DecimalField(max_digits=10, decimal_places=2)
    carried_hours = serializers.DecimalField(max_digits=10, decimal_places=2)
