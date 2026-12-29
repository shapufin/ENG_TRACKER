"""Project Manager notifications (PR3, spec 2026-11-23 §3.6).

A PM decides the leave of the Line Managers paired with them (owner ruling R5),
so they hear when one of those Line Managers submits or resubmits leave. The
Line Manager's own leaders keep the team alert; ``_team_recipients`` is unchanged.
"""
from django.contrib.auth import get_user_model

from .base import NotificationType


class LineManagerLeaveSubmittedNotification(NotificationType):
    event_type = 'line_manager_leave_submitted'
    label = 'Line Manager leave to review'
    description = (
        'Sent to a Project Manager when a Line Manager paired with them submits '
        'a leave request, or resubmits one after editing it.'
    )
    category = 'pm'
    notification_type = 'warning'
    link = '/pm/leave'

    def recipients(self, context):
        from apps.users.services.pm_scope import current_pm_id

        pm_id = current_pm_id(context['instance'].user)
        # current_pm_id already drops an inactive PM; the filter keeps the contract explicit.
        return get_user_model().objects.filter(pk=pm_id, is_active=True) if pm_id else []

    def title(self, context):
        if context.get('resubmitted'):
            return 'Line Manager leave resubmitted'
        return 'Line Manager leave to review'

    def message(self, context):
        leave = context['instance']
        verb = 'resubmitted after editing' if context.get('resubmitted') else 'submitted'
        return f'{leave.user.get_full_name()} {verb} a leave request for {leave.start_date}.'


class LineManagerLeaveWithdrawnNotification(LineManagerLeaveSubmittedNotification):
    """A pending request left the PM's queue. No leave type or reason: the alert only clears it up."""

    event_type = 'line_manager_leave_withdrawn'
    preference_key = 'line_manager_leave_withdrawn'
    label = 'Line Manager leave withdrawn'
    description = (
        'Sent to a Project Manager when a pending leave request of a Line Manager '
        'paired with them is deleted, so they know why it left their queue.'
    )
    notification_type = 'info'

    def title(self, context):
        return 'Line Manager leave withdrawn'

    def message(self, context):
        leave = context['instance']
        return (
            f'The pending leave request of {leave.user.get_full_name()} for {leave.start_date} '
            'was withdrawn. There is nothing to review.'
        )
