"""Privacy projection for leave exposed under Project Manager authority."""


def redact_pm_leave_notes(data, leave, today):
    """Preserve the response shape while withholding notes outside the PM contract."""
    if leave.request_type == 'sick' or leave.status != 'pending' or leave.end_date < today:
        data['reason'] = ''
    data['rejection_reason'] = ''
    return data


def pm_leave_visibility(user):
    """What a Project Manager may see in the general leave lists.

    ``None`` means no masking: not a PM, or staff/HR. Otherwise two sets of user
    ids: those whose leave type is visible (own, paired Line Managers and, if the
    PM also leads a team, its members) and, among them, those visible only through
    the pairing, whose notes follow the PM redaction rule.
    """
    from apps.users.services.pm_scope import is_pm, pm_line_manager_ids
    from core.mixins.permissions import has_hr_role, has_team_leader_role

    if not is_pm(user) or user.is_staff or user.is_superuser or has_hr_role(user):
        return None
    independent = {user.id}
    if has_team_leader_role(user):
        independent |= set(user.profile.get_team_member_ids())
    paired = pm_line_manager_ids(user)
    return independent | paired, paired - independent


def mask_pm_leave_type(data):
    """Owner ruling: a PM learns that an employee is on leave, never why or which kind."""
    data.update(
        request_type='leave', request_type_display='Leave', reason='', rejection_reason='',
        is_half_day=False, half_day_period=None, balance_id=None, user_leave_balance=0.0,
    )
    return data
