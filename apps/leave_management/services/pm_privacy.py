"""Privacy projection for another person's leave."""


def redact_pm_leave_notes(data, leave, today):
    """Preserve the response shape while withholding notes outside the PM contract."""
    if leave.request_type == 'sick' or leave.status != 'pending' or leave.end_date < today:
        data['reason'] = ''
    data['rejection_reason'] = ''
    return data


def leave_visibility(user):
    """Whose leave type and notes this user may read in the general leave lists.

    ``None`` means no masking: staff, superuser or HR. Otherwise two sets of user
    ids: those shown in full (own and, for a leader, team members) and those
    visible only through a Project Manager pairing, whose notes follow the PM
    redaction rule. Everyone else, a calendar colleague included, sees "Leave".
    """
    from apps.users.services.pm_scope import is_pm, pm_line_manager_ids
    from core.mixins.permissions import has_hr_role, has_team_leader_role

    if user.is_staff or user.is_superuser or has_hr_role(user):
        return None
    independent = {user.id}
    if has_team_leader_role(user):
        independent |= set(user.profile.get_team_member_ids())
    paired = pm_line_manager_ids(user) if is_pm(user) else set()
    return independent | paired, paired - independent


def mask_leave_type(data):
    """Owner rulings: a PM or calendar colleague learns of the absence, never why or which kind."""
    data.update(
        request_type='leave', request_type_display='Leave', reason='', rejection_reason='',
        is_half_day=False, half_day_period=None, balance_id=None, user_leave_balance=0.0,
    )
    return data
