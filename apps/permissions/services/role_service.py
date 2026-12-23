"""Role assignment and lookup helpers.

UserRole is the authoritative source for role membership. The profile
``role_codes`` field is maintained as a denormalized read cache by signals.
"""

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q

from apps.permissions.models import Role, UserRole
from apps.users.services.leader_ownership import TL_ROLE_CODES

User = get_user_model()


def get_user_roles(user) -> set[str]:
    """Return active role codes for a user."""
    if not user or not getattr(user, "is_authenticated", True):
        return set()
    cached = getattr(getattr(user, "profile", None), "role_codes", None)
    if cached is not None:
        return set(cached)
    return set(
        UserRole.objects.filter(user=user, is_active=True)
        .values_list("role__code", flat=True)
    )


def has_role(user, role_code: str) -> bool:
    """Return whether the user has an active role code."""
    return role_code in get_user_roles(user)


def users_with_role_q(role_code: str, prefix: str = '') -> Q:
    """``Q`` matching users holding an active ``role_code`` grant.

    ``prefix=''`` is a ``User`` queryset; ``prefix='user__'`` reaches the same
    users from a ``UserProfile`` queryset. Matches on the exact role code
    through ``UserRole`` rows, never a substring of the ``role_codes`` cache
    (``'hr'`` must not match ``'xhr'``).
    """
    return Q(**{
        f'{prefix}pk__in': UserRole.objects.filter(
            is_active=True, role__code=role_code
        ).values('user_id'),
    })


def _refresh_role_cache(user) -> None:
    """Synchronize the profile role-code cache from active assignments."""
    codes = sorted(
        UserRole.objects.filter(user=user, is_active=True)
        .values_list("role__code", flat=True)
        .distinct()
    )
    profile = getattr(user, "profile", None)
    if profile is not None and profile.role_codes != codes:
        profile.role_codes = codes
        profile.save(update_fields=["role_codes"])


@transaction.atomic
def assign_role(user, role_code: str, team=None) -> UserRole:
    """Assign or reactivate a role for a user, optionally scoped to a team."""
    role = Role.objects.get(code=role_code)
    assignment, _ = UserRole.objects.get_or_create(
        user=user,
        role=role,
        team=team,
        defaults={"is_active": True},
    )
    if not assignment.is_active:
        assignment.is_active = True
        assignment.save(update_fields=["is_active"])
    return assignment


_TL_ROLE_CODES = TL_ROLE_CODES


def get_tl_dependents(user, role_code: str):
    """Return UserProfiles whose italian_tl/albanian_tl FK still points at
    ``user`` for the given TL role_code ('italian_tl' or 'albanian_tl').

    UserProfile.is_team_leader/is_italian_tl/is_albanian_tl treat this FK as
    a live source of TL status (see apps/users/models/core.py) — it is not
    a stale cache, it's how the system decides "is this person currently
    functioning as a TL for someone." Revoking user's TL role while a
    dependent's FK still points at them leaves that dependent's TL
    unchanged in practice, so callers must check this before revoking and
    block/require reassignment first.
    """
    from apps.users.models.core import UserProfile

    if role_code not in _TL_ROLE_CODES:
        return UserProfile.objects.none()
    return UserProfile.objects.filter(**{role_code: user}).select_related('user')


class TeamLeaderRevokeBlockedError(Exception):
    """Raised by callers that can't return a structured HTTP response (e.g.
    the data importer) when find_blocked_tl_revocations finds dependents."""

    def __init__(self, blocked_revocations: list[dict]):
        self.blocked_revocations = blocked_revocations
        summary = '; '.join(
            f"{b['role']}: still assigned to "
            f"{', '.join(d['username'] for d in b['dependents'])}"
            for b in blocked_revocations
        )
        super().__init__(
            'Cannot revoke TL role while other users are still assigned to '
            'them: ' + summary
        )


def find_blocked_tl_revocations(user, new_state: dict) -> list[dict]:
    """The single source of truth for "would revoking user's TL role(s)
    leave a dependent's FK dangling."

    ``new_state`` maps a subset of {'italian_tl', 'albanian_tl'} to the role
    state the user WILL have after the pending change — a role_code absent
    from ``new_state`` is treated as "not touched by this request" and is
    never checked. Compares against the user's CURRENT effective status via
    the ``is_italian_tl``/``is_albanian_tl`` properties (apps/users/models/
    core.py), which read the role grants (the role_codes cache), so a role
    granted via assign_role() directly is caught too.

    Every caller that can revoke a TL role — apps/users/viewsets.py's
    bulk_update and update_user, and apps/users/services/user_creation.py's
    update_user_profile (used by the data importer) — must call this before
    mutating anything, so a revoke initiated through any path is checked
    the same way.
    """
    profile = user.profile
    current = {'italian_tl': profile.is_italian_tl, 'albanian_tl': profile.is_albanian_tl}
    blocked = []
    for role_code in _TL_ROLE_CODES:
        if role_code not in new_state:
            continue
        if not (current[role_code] and not new_state[role_code]):
            continue
        dependents = list(get_tl_dependents(user, role_code))
        if dependents:
            blocked.append({
                'user_id': user.id,
                'username': user.username,
                'role': role_code,
                'dependents': [
                    {'profile_id': d.id, 'user_id': d.user_id, 'username': d.user.username}
                    for d in dependents
                ],
            })
    return blocked


def find_blocked_tl_revocations_bulk(candidates, new_state: dict) -> list[dict]:
    """Batched variant of find_blocked_tl_revocations for many users checked
    against the same new_state — apps/users/viewsets.py's bulk_update
    revokes the same role field uniformly across every selected user, so
    this runs 2 queries total (one per role_code being revoked) instead of
    one get_tl_dependents query per candidate user.
    """
    from apps.users.models.core import UserProfile

    if not candidates:
        return []
    candidate_ids = [u.id for u in candidates]
    profiles_by_user_id = {
        p.user_id: p
        for p in UserProfile.objects.filter(user_id__in=candidate_ids).select_related('user')
    }
    blocked = []
    for role_code in _TL_ROLE_CODES:
        if role_code not in new_state or new_state[role_code]:
            continue
        current_attr = 'is_italian_tl' if role_code == 'italian_tl' else 'is_albanian_tl'
        revoking_user_ids = [
            uid for uid, profile in profiles_by_user_id.items()
            if getattr(profile, current_attr)
        ]
        if not revoking_user_ids:
            continue
        dependents_by_leader: dict[int, list] = {}
        for dependent in UserProfile.objects.filter(
            **{f'{role_code}_id__in': revoking_user_ids}
        ).select_related('user'):
            leader_id = getattr(dependent, f'{role_code}_id')
            dependents_by_leader.setdefault(leader_id, []).append(dependent)
        for uid in revoking_user_ids:
            dependents = dependents_by_leader.get(uid)
            if dependents:
                profile = profiles_by_user_id[uid]
                blocked.append({
                    'user_id': uid,
                    'username': profile.user.username,
                    'role': role_code,
                    'dependents': [
                        {
                            'profile_id': d.id,
                            'user_id': d.user_id,
                            'username': d.user.username,
                        }
                        for d in dependents
                    ],
                })
    return blocked


def find_blocked_hbpr_revocations_bulk(candidates, new_state: dict) -> list[dict]:
    """Batched variant of find_blocked_hbpr_revocations for many users checked
    against the same new_state — mirrors find_blocked_tl_revocations_bulk.

    One query per role being revoked (at most 2: hbpr, albanian_tl). Returns
    entries in the shared ``blocked_revocations`` shape (dependents empty;
    ``assignment_count`` carries the HBPR-specific detail).
    """
    from apps.users.models.hbpr import HbprAlbanianTlAssignment
    from apps.users.services.hbpr_assignments import unfinished_q

    if not candidates:
        return []
    usernames = {u.id: u.username for u in candidates}
    blocked = []
    for role_code in ('hbpr', 'albanian_tl'):
        if new_state.get(role_code, None) is not False:
            continue
        lookup = 'hbpr' if role_code == 'hbpr' else 'albanian_tl'
        counts: dict[int, int] = {}
        for owner_id in (
            HbprAlbanianTlAssignment.objects.filter(
                unfinished_q(), **{f'{lookup}__in': usernames.keys()}
            ).values_list(lookup, flat=True)
        ):
            counts[owner_id] = counts.get(owner_id, 0) + 1
        for uid, count in counts.items():
            blocked.append({
                'user_id': uid,
                'username': usernames[uid],
                'role': role_code,
                'dependents': [],
                'assignment_count': count,
            })
    return blocked


@transaction.atomic
def revoke_role(user, role_code: str, team=None) -> int:
    """Deactivate matching role assignments while preserving assignment history."""
    from core.utils.row_lock import lock_person

    lock_person(user.pk)
    _assert_no_active_hbpr_assignment(user, role_code)
    _assert_no_active_pm_assignment(user, role_code)
    role = Role.objects.get(code=role_code)
    updated = UserRole.objects.filter(
        user=user, role=role, team=team, is_active=True
    ).update(is_active=False)
    _refresh_role_cache(user)
    # .update() sends no post_save, so the signal that normally clears the
    # permission cache never fires.
    from core.utils.cache import invalidate_permission_cache_for_user
    invalidate_permission_cache_for_user(user)
    return updated


def _assert_no_active_hbpr_assignment(user, role_code: str) -> None:
    """Block revoking hbpr/albanian_tl while an open assignment depends on it.

    Mirrors the TL-FK revocation guard: an open HBPR↔Line Manager assignment makes
    the role load-bearing for scope resolution, so the caller must end or
    reassign the assignment first.
    """
    if role_code not in ("hbpr", "albanian_tl"):
        return
    from apps.users.models.hbpr import HbprAlbanianTlAssignment
    from apps.users.services.hbpr_assignments import unfinished_q

    lookup = "hbpr" if role_code == "hbpr" else "albanian_tl"
    if HbprAlbanianTlAssignment.objects.filter(
        unfinished_q(), **{lookup: user}
    ).exists():
        raise HbprAssignmentRevokeBlockedError(
            f"Cannot revoke the {role_code} role while an open HBPR↔"
            "Line Manager assignment depends on it. End or reassign the "
            "assignment first."
        )


class HbprAssignmentRevokeBlockedError(Exception):
    """Raised when revoking hbpr/albanian_tl would strand an open assignment."""


class PmAssignmentRevokeBlockedError(Exception):
    """Raised when revoking project_manager/albanian_tl would strand an open PM pairing."""


# role code -> PmLineManagerAssignment field that holds a user in that role.
_PM_PAIRING_FIELDS = {'project_manager': 'project_manager', 'albanian_tl': 'line_manager'}


def _open_pm_pairings(field: str, user_ids):
    from apps.users.models import PmLineManagerAssignment
    from apps.users.services.pm_assignments import unfinished_q

    return PmLineManagerAssignment.objects.filter(unfinished_q(), **{f'{field}__in': list(user_ids)})


def _assert_no_active_pm_assignment(user, role_code: str) -> None:
    """Block revoking project_manager/albanian_tl while an open PM pairing uses it.

    The last line of defence below every revoke path; callers check first with
    ``find_blocked_pm_revocations`` so the user gets a 400, never this error.
    """
    field = _PM_PAIRING_FIELDS.get(role_code)
    if field and _open_pm_pairings(field, [user.pk]).exists():
        raise PmAssignmentRevokeBlockedError(
            f'Cannot revoke the {role_code} role while an open Project Manager pairing '
            'depends on it. End the pairing on PM Assignments first.'
        )


def find_blocked_pm_revocations_bulk(candidates, new_state: dict) -> list[dict]:
    """Users whose project_manager/albanian_tl revoke (``new_state[code] is False``)
    would strand an open PM pairing, in the shared ``blocked_revocations`` shape."""
    if not candidates:
        return []
    usernames = {u.id: u.username for u in candidates}
    blocked = []
    for role_code, field in _PM_PAIRING_FIELDS.items():
        if new_state.get(role_code, None) is not False:
            continue
        counts: dict[int, int] = {}
        for owner_id in _open_pm_pairings(field, usernames).values_list(field, flat=True):
            counts[owner_id] = counts.get(owner_id, 0) + 1
        for uid, count in counts.items():
            blocked.append({
                'user_id': uid,
                'username': usernames[uid],
                'role': role_code,
                'dependents': [],
                'assignment_count': count,
            })
    return blocked


def find_blocked_pm_revocations(user, new_state: dict) -> list[dict]:
    """Single-user form of ``find_blocked_pm_revocations_bulk``."""
    return find_blocked_pm_revocations_bulk([user], new_state)


def find_blocked_hbpr_revocations(user, new_state: dict) -> list[dict]:
    """The single source of truth for "would revoking user's hbpr/albanian_tl
    role strand an open HBPR↔Line Manager assignment."

    ``new_state`` maps a subset of {'hbpr', 'albanian_tl'} to the role state
    the user WILL have after the pending change — a role_code absent from
    ``new_state`` is treated as "not touched by this request" and is never
    checked. Every caller that can revoke these roles must call this before
    mutating anything, so a revoke initiated through any path is checked the
    same way (mirrors ``find_blocked_tl_revocations``).
    """
    from apps.users.models.hbpr import HbprAlbanianTlAssignment
    from apps.users.services.hbpr_assignments import unfinished_q

    blocked = []
    for role_code in ('hbpr', 'albanian_tl'):
        if new_state.get(role_code, None) is not False:
            continue  # not being revoked by this request
        lookup = 'hbpr' if role_code == 'hbpr' else 'albanian_tl'
        open_rows = HbprAlbanianTlAssignment.objects.filter(
            unfinished_q(), **{lookup: user}
        ).select_related('hbpr', 'albanian_tl')
        if open_rows.exists():
            # Shaped for the frontend's BlockedRevocation contract so the
            # single-user refusal feeds the same dialog as the bulk path.
            blocked.append(
                {
                    'user_id': user.id,
                    'username': user.username,
                    'role': role_code,
                    # HBPR guards resolve outside the dialog (end the
                    # assignment), so the reassignable list is always empty —
                    # mirrors find_blocked_hbpr_revocations_bulk.
                    'dependents': [],
                    'assignment_count': open_rows.count(),
                }
            )
    return blocked
