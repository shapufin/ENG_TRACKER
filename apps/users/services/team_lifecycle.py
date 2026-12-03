"""Team retirement: archive, restore, delete and purge rules (team lifecycle plan, Phase 2).

Mirrors the Client lifecycle (``apps/overtime/services/client_lifecycle.py``): a team is
retired by archiving it, which unassigns its members but writes
``TeamMembershipHistory`` first. A team is purged only after it has been archived for
``PURGE_AFTER_DAYS`` with nothing left that depends on it. Core never imports a plugin:
plugin-owned relations are found through the reverse accessors.
"""
from datetime import timedelta

from django.db.models import CASCADE, Count, Max
from django.utils import timezone

from core.services.lifecycle import record_lifecycle_event
from core.services.related_records import relation_counts
from core.utils.timezone_local import business_today

PURGE_AFTER_DAYS = 365
PENDING = 'pending'
# SET_NULL relations whose rows keep no copy of the team's name: deleting the team would leave
# governance evidence that no longer says which team it was about, so they block like CASCADE.
KEPT_EVIDENCE = frozenset({'meetings', 'engagement_survey_responses'})


def _year_close_engine_enabled():
    """Whether the optional year-close plugin is installed and enabled.

    Core must not import the plugin, so the registry row is the only signal. When the
    engine is absent, waiting for a ``ClosedYear`` row would strand every archived team
    forever; the purge then falls back to requiring the archive year to be over.
    """
    try:
        from apps.plugins.models import Plugin

        return Plugin.objects.filter(name='year_close', is_enabled=True).exists()
    except Exception:
        return False


def _real_metric_count(team):
    """Engagement rows that carry numbers: a zero-size, never-used row must not block a delete."""
    rows = getattr(team, 'engagement_metrics', None)
    return rows.filter(team_size__gt=0).count() if rows is not None else 0


def protected_record_counts(team):
    """``{accessor: count}`` of what blocks deleting ``team``.

    Every CASCADE relation (memberships, Control Room scopes, anything added later)
    blocks, so a delete can never silently take rows with it. All sub-teams,
    engagement rows with real numbers, and a calendar workspace that holds
    holidays block too.
    """
    counts = relation_counts(
        team, lambda rel: rel.one_to_many and (rel.on_delete is CASCADE or rel.get_accessor_name() in KEPT_EVIDENCE)
    )
    sub_teams = team.sub_teams.count()
    if sub_teams:
        counts['sub_teams'] = sub_teams
    metrics = _real_metric_count(team)
    if metrics:
        counts['engagement_metrics'] = metrics
    holiday_workspaces = team.calendar_workspaces.filter(holidays__isnull=False).distinct().count()
    if holiday_workspaces:
        counts['calendar_workspaces'] = holiday_workspaces
    return counts


def cascade_record_counts(team):
    """``{accessor: count}`` of rows a delete would detach (kept with a stored label)."""
    counts = {}
    for name in ('engagement_metrics', 'analytics_metrics', 'calendar_workspaces'):
        rows = getattr(team, name, None)
        if rows is not None and rows.count():
            counts[name] = rows.count()
    return counts


def has_history(team):
    """Whether the team was ever used: members now or before, or numbers recorded."""
    return bool(team.user_memberships.exists() or team.membership_history.exists() or _real_metric_count(team))


def last_activity(team):
    """Latest moment something happened to the team itself (aware datetime) or ``None``.

    Records of its former members are not team activity: they live with those users.
    """
    stamps = [
        team.archived_at,
        team.membership_history.aggregate(latest=Max('removed_at'))['latest'],
        team.user_memberships.aggregate(latest=Max('created_at'))['latest'],
    ]
    stamps = [s for s in stamps if s]
    return max(stamps) if stamps else None


def purge_eligible_at(team):
    return team.archived_at + timedelta(days=PURGE_AFTER_DAYS) if team.archived_at else None


def _pending_orphans(team):
    """Pending requests of members who would be left with no other team and no TL link."""
    from apps.leave_management.models import LeaveRequest
    from apps.overtime.models import OvertimeLog
    from apps.standby.models import StandbyLog
    from apps.users.models import UserProfile

    profiles = UserProfile.objects.filter(teams=team)
    orphan_ids = list(
        profiles.exclude(teams__in=type(team).objects.filter(is_active=True).exclude(pk=team.pk))
        .filter(italian_tl__isnull=True, albanian_tl__isnull=True)
        .values_list('user_id', flat=True)
    )
    if not orphan_ids:
        return {}
    counts = {}
    for key, model in (('leave', LeaveRequest), ('overtime', OvertimeLog), ('standby', StandbyLog)):
        count = model.objects.filter(user_id__in=orphan_ids, status=PENDING, is_deleted=False).count()
        if count:
            counts[key] = count
    return counts


def _open_hbpr_assignment(team):
    from apps.users.models.hbpr import HbprAlbanianTlAssignment
    from apps.users.services.hbpr_assignments import unfinished_q

    if not team.team_leader_id:
        return False
    return HbprAlbanianTlAssignment.objects.filter(albanian_tl_id=team.team_leader_id).filter(unfinished_q()).exists()


def _sub_team_blocker(count):
    return f'Team still has {count} active sub-team(s): archive or move them first.'


def _pending_blocker(key, count):
    return f'{count} pending {key} request(s) belong to members who would be left without a team leader.'


HBPR_BLOCKER = "The team leader has an open HBPR assignment: end it before archiving the leader's team."


def archive_blockers(team):
    """Reasons ``team`` cannot be archived yet (empty = it can)."""
    blockers = []
    if not team.is_active:
        return ['Team is already archived.']
    live_sub_teams = team.sub_teams.filter(is_active=True).count()
    if live_sub_teams:
        blockers.append(_sub_team_blocker(live_sub_teams))
    for key, count in _pending_orphans(team).items():
        blockers.append(_pending_blocker(key, count))
    if _open_hbpr_assignment(team):
        blockers.append(HBPR_BLOCKER)
    return blockers


def archive_blockers_bulk(teams):
    """``{team_id: [reasons]}`` for the active teams in ``teams``, in a fixed number of queries.

    Same rules and wording as ``archive_blockers`` (a test pins the two together); the Teams table
    uses this so it can say why a row cannot be archived without one request per team.
    """
    from apps.leave_management.models import LeaveRequest
    from apps.overtime.models import OvertimeLog
    from apps.standby.models import StandbyLog
    from apps.users.models import Team, UserProfile
    from apps.users.models.hbpr import HbprAlbanianTlAssignment
    from apps.users.services.hbpr_assignments import unfinished_q

    active = [t for t in teams if t.is_active]
    ids = [t.id for t in active]
    result = {t.id: [] for t in active}
    if not ids:
        return result

    sub_counts = dict(
        Team.objects.filter(is_active=True, parent_team_id__in=ids)
        .values_list('parent_team_id').annotate(n=Count('id')).order_by()
    )

    through = UserProfile.teams.through
    memberships = list(through.objects.filter(team_id__in=ids).values_list('team_id', 'user_profile_id'))
    profile_ids = {pid for _, pid in memberships}
    active_team_counts = dict(
        through.objects.filter(user_profile_id__in=profile_ids, team__is_active=True)
        .values_list('user_profile_id').annotate(n=Count('team_id', distinct=True)).order_by()
    )
    # A member is left stranded when this is their only active team and no TL link covers them.
    uncovered = {
        pid: uid
        for pid, uid in UserProfile.objects.filter(
            id__in=profile_ids, italian_tl__isnull=True, albanian_tl__isnull=True
        ).values_list('id', 'user_id')
        if active_team_counts.get(pid, 0) <= 1
    }
    pending = {}
    if uncovered:
        for key, model in (('leave', LeaveRequest), ('overtime', OvertimeLog), ('standby', StandbyLog)):
            pending[key] = dict(
                model.objects.filter(user_id__in=uncovered.values(), status=PENDING, is_deleted=False)
                .values_list('user_id').annotate(n=Count('id')).order_by()
            )

    leaders = {t.team_leader_id for t in active if t.team_leader_id}
    open_hbpr = set(
        HbprAlbanianTlAssignment.objects.filter(albanian_tl_id__in=leaders)
        .filter(unfinished_q()).values_list('albanian_tl_id', flat=True)
    ) if leaders else set()

    stranded_by_team = {}
    for team_id, pid in memberships:
        if pid in uncovered:
            stranded_by_team.setdefault(team_id, []).append(uncovered[pid])

    for team in active:
        if sub_counts.get(team.id):
            result[team.id].append(_sub_team_blocker(sub_counts[team.id]))
        for key in ('leave', 'overtime', 'standby'):
            count = sum(pending.get(key, {}).get(uid, 0) for uid in stranded_by_team.get(team.id, []))
            if count:
                result[team.id].append(_pending_blocker(key, count))
        if team.team_leader_id in open_hbpr:
            result[team.id].append(HBPR_BLOCKER)
    return result


def unarchive_blockers(team):
    """Reasons ``team`` cannot be restored yet (empty = it can)."""
    parent = team.parent_team
    if parent is not None and not parent.is_active:
        return [f'Its parent team "{parent.name}" is archived: restore the parent team first.']
    return []


def archive_retention_blockers(team, now=None):
    """Reasons an archived team is still inside the restore window (empty = past it)."""
    if team.is_active:
        return []
    now = now or timezone.now()
    if team.archived_at is None:
        return ['Team archive date is missing; it cannot be deleted until the archive is reviewed.']
    eligible = purge_eligible_at(team)
    if eligible and now < eligible:
        return [f'Team was archived less than {PURGE_AFTER_DAYS} days ago (eligible {eligible:%Y-%m-%d}).']
    return []


def delete_blockers(team):
    """Reasons ``team`` cannot be hard-deleted yet (empty = it can)."""
    blockers = []
    if team.is_active and has_history(team):
        blockers.append('Team must be archived before it can be deleted.')
    blockers.extend(archive_retention_blockers(team))
    for name, count in protected_record_counts(team).items():
        blockers.append(f'Team still has records that must be kept: {name} ({count}).')
    return blockers


def purge_blockers(team, now=None):
    """Reasons ``team`` cannot be purged yet (empty = it can)."""
    now = now or timezone.now()
    if team.is_active:
        return ['Team is not archived.']
    blockers = list(archive_retention_blockers(team, now=now))
    activity = last_activity(team)
    if activity and now - activity < timedelta(days=PURGE_AFTER_DAYS):
        blockers.append(f'Team had activity in the last {PURGE_AFTER_DAYS} days.')
    # Year close attributes a former member's evidence through the history rows of the year
    # the team was archived in; do not purge until that year is frozen. Without the engine
    # there will never be a row, so only require the year to have ended.
    from apps.users.models import ClosedYear

    if team.archived_at:
        archived_year = team.archived_at.year
        if ClosedYear.objects.filter(year=archived_year).exists():
            pass
        elif _year_close_engine_enabled():
            blockers.append(f'Year {archived_year} (the year it was archived) is not closed yet.')
        elif archived_year >= business_today().year:
            blockers.append(f'Year {archived_year} (the year it was archived) has not ended yet.')
    for name, count in protected_record_counts(team).items():
        blockers.append(f'Team still has records that must be kept: {name} ({count}).')
    return blockers


def archived_team_error(teams):
    """Message naming the archived teams in ``teams``, or ``None`` when all are active."""
    names = [team.name for team in teams if not team.is_active]
    if not names:
        return None
    return f'Cannot add members to archived team(s): {", ".join(names)}.'


def archived_error_for_refs(refs):
    """Like ``archived_team_error`` for team ids or ``Team`` objects (``None`` entries are ignored)."""
    from apps.users.models import Team

    ids = {getattr(ref, 'pk', ref) for ref in refs if ref}
    return archived_team_error(Team.objects.filter(pk__in=ids)) if ids else None


def archive_team(team, request):
    """Archive ``team``: write membership history, unassign every member, hide it.

    Returns how many members were unassigned. Records of those members are untouched.
    Call ``archive_blockers`` first; this does not re-check them.
    """
    from django.db import transaction

    from apps.users.models import TeamMembership, TeamMembershipHistory

    now = timezone.now()
    actor = request.user if request is not None and getattr(request.user, 'is_authenticated', False) else None
    with transaction.atomic():
        memberships = list(TeamMembership.objects.filter(team=team).select_related('user_profile__user'))
        TeamMembershipHistory.objects.bulk_create([
            TeamMembershipHistory(
                team=team, team_name=team.name, team_code=team.code,
                user=m.user_profile.user, username=m.user_profile.user.username,
                joined_date=m.joined_date, is_primary_team=m.is_primary_team,
                removed_at=now, removed_by=actor, reason='team archived',
            )
            for m in memberships
        ])
        TeamMembership.objects.filter(team=team).delete()
        team.is_active = False
        team.archived_at = now
        team.archived_by = actor
        team.save(update_fields=['is_active', 'archived_at', 'archived_by', 'updated_at'])
        record_lifecycle_event(
            request, team, 'team', 'UPDATE', 'archive',
            old={'is_active': True}, new={'is_active': False},
            extra={'members_unassigned': len(memberships)},
        )
    return len(memberships)


def restore_candidates(team):
    """``(snapshot_available, candidates)`` for the admin restore review.

    A candidate is a user whose latest membership-history row was written by the
    current archive. Each archive saves the same timestamp on its team and rows.
    Only active accounts are listed; ``joined_date`` / ``is_primary_team`` come from
    that row so the restore can put the membership back as it was.
    """
    from django.contrib.auth import get_user_model

    from apps.users.models import TeamMembershipHistory

    if team.is_active or team.archived_at is None:
        return False, []

    latest = {}
    rows = TeamMembershipHistory.objects.filter(
        team=team, user__isnull=False, removed_at__gte=team.archived_at,
    )
    for row in rows.order_by('removed_at', 'id'):
        latest[row.user_id] = row
    archived_rows = [
        row for row in latest.values()
        if row.reason == 'team archived' and row.removed_at == team.archived_at
    ]
    if not archived_rows:
        return True, []

    User = get_user_model()
    users = {u.pk: u for u in User.objects.filter(
        pk__in=[row.user_id for row in archived_rows], is_active=True,
    )}
    candidates = []
    for row in sorted(archived_rows, key=lambda r: (r.username, r.user_id)):
        user = users.get(row.user_id)
        if user is None:
            continue
        candidates.append({
            'id': user.pk,
            'username': user.username,
            'full_name': user.get_full_name() or user.username,
            'joined_date': row.joined_date,
            'is_primary_team': row.is_primary_team,
        })
    return True, candidates


def unarchive_team(team, request, restore_user_ids=None):
    """Reactivate ``team`` and restore only the selected former members.

    Returns the sorted user IDs that were re-added. Raises ``ValueError`` for an
    ID that is not a current archive candidate (never a member at archive time,
    removed again since, or an inactive account).
    """
    from django.db import transaction

    from apps.users.models import UserProfile
    from apps.users.services.team_membership import change_user_teams

    selected = sorted({int(user_id) for user_id in (restore_user_ids or [])})
    candidates = {}
    if selected:
        _available, rows = restore_candidates(team)
        candidates = {row['id']: row for row in rows}
        if set(selected) - set(candidates):
            raise ValueError(
                'Cannot restore users who were not members when this team was archived '
                'or whose accounts are no longer active.'
            )

    with transaction.atomic():
        team.is_active = True
        team.archived_at = None
        team.archived_by = None
        team.save(update_fields=['is_active', 'archived_at', 'archived_by', 'updated_at'])
        for user_id in selected:
            row = candidates[user_id]
            profile, _ = UserProfile.objects.select_for_update().get_or_create(user_id=user_id)
            change_user_teams(
                profile, [team.pk], request=request, add_only=True,
                membership_metadata={
                    'joined_date': row['joined_date'],
                    'is_primary_team': row['is_primary_team'],
                },
            )
        record_lifecycle_event(
            request, team, 'team', 'UPDATE', 'unarchive',
            old={'is_active': False}, new={'is_active': True},
            extra={'restore_user_ids': selected, 'restored_memberships': len(selected)},
        )
    return selected


def purge_team(team, request, now=None):
    """Hard-delete an archived team that passed ``purge_blockers``. Returns the blockers if refused."""
    from django.db import transaction

    with transaction.atomic():
        team = type(team).objects.select_for_update().filter(pk=team.pk).first()
        if team is None:
            return ['Team no longer exists.']
        blockers = purge_blockers(team, now=now)
        if blockers:
            return blockers
        record_lifecycle_event(
            request, team, 'team', 'DELETE', 'purge',
            old={'code': team.code, 'name': team.name},
        )
        team.delete()
    return []


def lifecycle_summary(team):
    """Everything the lifecycle dialog shows."""
    activity = last_activity(team)
    available, candidates = restore_candidates(team)
    workspace = team.calendar_workspaces.first()
    return {
        'id': team.pk,
        'is_active': team.is_active,
        'archived_at': team.archived_at,
        'purge_eligible_at': purge_eligible_at(team),
        'last_activity': activity,
        'members_count': team.user_memberships.count(),
        'archive_blockers': archive_blockers(team) if team.is_active else [],
        'delete_blockers': delete_blockers(team),
        'purge_blockers': purge_blockers(team) if not team.is_active else [],
        'unarchive_blockers': unarchive_blockers(team) if not team.is_active else [],
        'counts': protected_record_counts(team),
        'cascade_counts': cascade_record_counts(team),
        'restore_candidates_available': available,
        'restore_candidates': [
            {**c, 'joined_date': c['joined_date'].isoformat() if c['joined_date'] else None}
            for c in candidates
        ],
        'workspace_sharing': {
            'calendar_group': team.calendar_group,
            'workspace_id': workspace.pk if workspace else None,
            'is_public': workspace.is_public if workspace else False,
            'allowed_users_count': workspace.allowed_users.count() if workspace else 0,
        },
    }
