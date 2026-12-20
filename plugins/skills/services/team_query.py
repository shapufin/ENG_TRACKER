"""TL/HR/Admin scoping helpers for the Skills plugin.

Reuses ``UserProfile.get_team_member_ids()`` (link-only: the italian_tl /
albanian_tl FKs; teams are calendar-only since 2026-11-10, workflow-invariants
item 64) — never hand-rolled FK queries.
"""
from django.contrib.auth.models import User

from apps.users.services.pm_scope import get_pm_scope, is_pm
from apps.users.services.team_leaders import italian_tl_user_ids
from core.mixins.permissions import is_hr_only


def visible_user_ids(user, *, include_pm=True):
    """Return the set of user IDs whose skill data ``user`` may see.

    - Admin/superuser: all active users
    - HR (profile.is_hr): all active users
    - TL (profile.is_team_leader): active get_team_member_ids() + self
    - Project Manager (read-only): paired Line Managers & their active teams + self
    - Employee: {self}
    """
    if user.is_superuser or user.is_staff:
        return set(
            User.objects.filter(is_active=True).values_list('id', flat=True)
        )
    profile = getattr(user, 'profile', None)
    if profile is not None and profile.is_hr:
        return set(
            User.objects.filter(is_active=True).values_list('id', flat=True)
        )
    ids = {user.id}
    if profile is not None and profile.is_team_leader:
        # Deactivation keeps the leader links, so ``get_team_member_ids()``
        # still returns inactive reports. Admin and HR scopes are active-only;
        # a leader must see the same cohort for the same team.
        ids |= set(
            User.objects.filter(
                is_active=True, id__in=profile.get_team_member_ids()
            ).values_list('id', flat=True)
        )
    if include_pm and is_pm(user):
        ids |= get_pm_scope(user).all_visible_user_ids
    return ids


def matrix_user_ids(user):
    """``visible_user_ids`` minus Managers, for the team matrix pages.

    A Manager is the reporting line above the people the matrix measures,
    so they are left out of rows, coverage, gaps and exports. Same definition
    as ``UserProfile.is_italian_tl``: the role, the legacy flag, or having
    people who report to them.
    """
    return set(visible_user_ids(user)) - italian_tl_user_ids()


def can_edit_user_skill(actor, user_skill):
    """Check if ``actor`` can edit the level of ``user_skill``.

    - Self: always (own skill)
    - TL: if target user is in their team via get_team_member_ids()
    - HR who is also a TL: yes (broad access for HR management)
    - Pure HR: no, they view team skills but never change a rating
    - Admin/superuser: yes
    """
    if actor.is_superuser or actor.is_staff:
        return True
    profile = getattr(actor, 'profile', None)
    if profile is not None and profile.is_hr and not is_hr_only(actor):
        return True
    if user_skill.user_id == actor.id:
        return True
    if profile is not None and profile.is_team_leader:
        member_ids = profile.get_team_member_ids()
        return user_skill.user_id in member_ids
    return False


def can_delete_user_skill(actor, user_skill):
    """Check if ``actor`` can delete (remove) a UserSkill.

    Only self, HR who is also a TL, and admin can remove skills from a profile.
    Pure HR is read-only; TLs can re-rate but NOT add/remove (per design decision).
    """
    if actor.is_superuser or actor.is_staff:
        return True
    profile = getattr(actor, 'profile', None)
    if profile is not None and profile.is_hr and not is_hr_only(actor):
        return True
    return user_skill.user_id == actor.id
