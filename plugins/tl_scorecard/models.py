"""
Phase 2 models — see the approved plan. Each closes a specific gap found in
the KPI gap audit; cited in each model's docstring.

`attachment`/evidence is deliberately a plain `reference_url` (a link to
wherever the evidence already lives — an onboarding document, a shared
doc, etc.), not a new file-upload endpoint. Building validated file storage
across four new models is real new security surface this phase doesn't
need yet; a link is enough to satisfy "documented" for now.
"""
from django.contrib.auth.models import User
from django.core.serializers.json import DjangoJSONEncoder
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone

from apps.users.models.core import Team
from core.models.abstract import BaseModel, TrackedFieldsMixin


class DocumentedEventMixin(models.Model):
    """Shared 'documented evidence' shape (gap-audit finding #10) — every
    Phase 2/3 model that needs to prove something happened inherits this
    instead of reinventing its own ad-hoc notes field. Deliberately a plain
    abstract base, not a polymorphic table (generic FKs fight the ORM)."""
    notes = models.TextField(blank=True)
    reference_url = models.URLField(blank=True, help_text='Link to evidence stored elsewhere.')
    recorded_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+'
    )
    recorded_at = models.DateTimeField(default=timezone.now)

    class Meta:
        abstract = True


FREQUENCY_CHOICES = [('weekly', 'Weekly'), ('biweekly', 'Every two weeks'), ('monthly', 'Monthly')]


class MeetingTemplateText(models.Model):
    """One published wording of a template: headings, hints and question guide, in the shape of
    ``meeting_template.template_texts``. Publishing always adds a row; none is edited or deleted,
    because meetings keep pointing at the wording they were started with."""
    MEETING_TYPE_CHOICES = [('one_on_one', '1-on-1'), ('team_meeting', 'Squad meeting')]

    meeting_type = models.CharField(max_length=20, choices=MEETING_TYPE_CHOICES)
    version = models.PositiveIntegerField()
    texts = models.JSONField()
    published_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    published_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'tl_scorecard_meeting_template_texts'
        # Two admins who publish over the same version: the second one is refused.
        constraints = [
            models.UniqueConstraint(fields=['meeting_type', 'version'], name='unique_meeting_template_version'),
        ]


# Held: somebody was given the report, by a share or by the deadline.
MEETING_HELD = models.Q(shared_at__isnull=False) | models.Q(finalised_at__isnull=False)
# Counts as held in the figures. A record typed in the old form is one by itself; a template
# meeting only once its report reached somebody.
MEETING_COUNTS = models.Q(template_version=0) | MEETING_HELD
# What the Project Manager and HBPR may read. A squad report released by time is theirs only
# from its deadline, whatever the squad was given before.
PARTNER_SHARED = (
    models.Q(release_due_at__isnull=True, shared_at__isnull=False) | models.Q(finalised_at__isnull=False))


class Meeting(TrackedFieldsMixin, BaseModel, DocumentedEventMixin):
    """Covers three KPIs at once (gap-audit findings #12/#13):
    1-on-1 compliance (meeting_type=one_on_one, counterparty=team member),
    the Manager sync count (meeting_type=tl_sync, counterparty is whoever
    that Italy Technical Lead is — deliberately NOT constrained to
    get_team_member_ids(), since a sync counterparty is not a direct
    report), and team-meeting governance (meeting_type=team_meeting, `team`
    set). A template squad meeting counts the HBPR as present only with role
    `hrbp` and `attended`, and its minutes in time when `first_shared_at` is not
    after `minutes_due_at`. Older rows (`template_version` 0) keep their rule:
    any `hrbp` attendee, and notes_published_at - created_at within 24 hours."""
    tracked_fields = (
        'occurred_on', 'shared_summary', 'shared_at', 'summary_open_to_participants', 'first_shared_at',
        'finalised_at')
    MEETING_TYPE_CHOICES = [
        ('one_on_one', '1-on-1'),
        ('tl_sync', 'Manager meeting'),
        ('team_meeting', 'Squad meeting'),
    ]

    meeting_type = models.CharField(max_length=20, choices=MEETING_TYPE_CHOICES)
    organizer = models.ForeignKey(User, on_delete=models.CASCADE, related_name='meetings_organized')
    counterparty = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name='meetings_as_counterparty',
        help_text='Single counterpart for one_on_one/tl_sync. Not used for team_meeting (see attendees).',
    )
    team = models.ForeignKey(
        Team, null=True, blank=True, on_delete=models.SET_NULL, related_name='meetings',
        help_text='Set for team_meeting; optional for one_on_one/tl_sync.',
    )
    occurred_on = models.DateField()
    onboarding_discussed = models.BooleanField(default=False)
    notes_published_at = models.DateTimeField(null=True, blank=True)
    # What the counterparty may read. `notes` stays the organizer's private
    # record; `notes_published_at` is the 24h team-meeting KPI clock, not this.
    shared_summary = models.TextField(blank=True)
    shared_at = models.DateTimeField(null=True, blank=True)
    # Whether the squad (team meeting) or the Manager (sync) may read `shared_summary`.
    # Set by the share action only: older summaries were shared while nobody on the
    # other side could read them, so they stay closed until shared again.
    summary_open_to_participants = models.BooleanField(default=False)
    # The Line Manager's note for their Project Manager, shared on save. Only the
    # organizer, staff and the paired PM ever read it (owner ruling 2026-12-22).
    pm_note = models.TextField(blank=True)
    # Template meetings (0 = made with the old free-text form). `db_default` lets the
    # previous release keep inserting rows while a deploy is running.
    template_version = models.PositiveSmallIntegerField(default=0, db_default=0)
    # The wording at the start; empty = the built-in one.
    template_text = models.ForeignKey(
        MeetingTemplateText, null=True, blank=True, on_delete=models.PROTECT, related_name='+')
    revision = models.PositiveIntegerField(default=0, db_default=0)
    started_at = models.DateTimeField(null=True, blank=True)
    # Worked out once at the start, so a later holiday edit does not move it.
    minutes_due_at = models.DateTimeField(null=True, blank=True)
    first_shared_at = models.DateTimeField(null=True, blank=True)
    frequency = models.CharField(
        max_length=10, choices=FREQUENCY_CHOICES, blank=True, default='', db_default='',
    )
    header = models.JSONField(null=True, blank=True)
    sections = models.JSONField(null=True, blank=True)
    published_minutes = models.JSONField(null=True, blank=True)
    # The text for the PM of a template meeting: `shared_summary` plus the allocation and
    # what is escalated. Written by a share only; empty for older rows. Never return it elsewhere.
    partner_summary = models.TextField(blank=True, default='', db_default='')

    # 1 = a squad meeting released and locked by time. Older rows stay shared by hand.
    followup_version = models.PositiveSmallIntegerField(default=0, db_default=0)
    release_due_at = models.DateTimeField(null=True, blank=True)
    # What would be released now: the last complete saved report. Never searched or listed.
    release_minutes = models.JSONField(null=True, blank=True)
    finalised_at = models.DateTimeField(null=True, blank=True)
    release_processed_at = models.DateTimeField(null=True, blank=True)
    final_summary = models.TextField(blank=True, default='', db_default='')
    final_partner_summary = models.TextField(blank=True, default='', db_default='')

    class Meta:
        db_table = 'tl_scorecard_meetings'
        ordering = ['-occurred_on']
        indexes = [
            models.Index(fields=['organizer', 'meeting_type', 'occurred_on']),
            models.Index(fields=['counterparty', 'occurred_on']),
            models.Index(
                fields=['release_due_at'], name='tl_meeting_release_pending',
                condition=models.Q(release_due_at__isnull=False, release_processed_at__isnull=True)),
        ]
        # A double "Start meeting" must not make two rows. Legacy rows are exempt.
        constraints = [
            models.UniqueConstraint(
                fields=['organizer', 'counterparty', 'occurred_on'],
                condition=models.Q(meeting_type='one_on_one', template_version__gte=1),
                name='unique_template_one_on_one_per_day',
            ),
            models.UniqueConstraint(
                fields=['organizer', 'team', 'occurred_on'],
                condition=models.Q(meeting_type='team_meeting', template_version__gte=1),
                name='unique_template_squad_per_day',
            ),
            # A squad meeting is teamless, and NULLs are distinct in the constraint above.
            models.UniqueConstraint(
                fields=['organizer', 'occurred_on'],
                condition=models.Q(meeting_type='team_meeting', template_version__gte=1, team__isnull=True),
                name='unique_template_teamless_squad_per_day',
            ),
        ]

    def __str__(self):
        return f'{self.get_meeting_type_display()} — {self.occurred_on}'


class MeetingAttendee(BaseModel):
    """Attendee roles for a Meeting — the mechanism that makes HRBP presence
    on team meetings checkable (gap-audit finding #13), rather than a bare
    M2M that can't distinguish "HRBP was there" from "just a member"."""
    ROLE_CHOICES = [
        ('member', 'Member'),
        ('hrbp', 'HRBP'),
        ('observer', 'Observer'),
        ('project_manager', 'Project Manager'),
    ]
    ABSENCE_REASON_CHOICES = [
        ('leave', 'Leave'),
        ('shift', 'Shift or standby'),
        ('client_work', 'Client work'),
        ('other', 'Other'),
    ]

    meeting = models.ForeignKey(Meeting, on_delete=models.CASCADE, related_name='attendees')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='meeting_attendances')
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default='member')
    # Historical data only: nothing writes or serializes it (route removed 2026-12-24).
    notes = models.TextField(blank=True)
    # Empty means not recorded: rows from before attendance keep counting as they did.
    attended = models.BooleanField(null=True, blank=True)
    absence_reason = models.CharField(
        max_length=20, choices=ABSENCE_REASON_CHOICES, blank=True, default='', db_default='',
    )

    class Meta:
        db_table = 'tl_scorecard_meeting_attendees'
        constraints = [
            models.UniqueConstraint(fields=['meeting', 'user'], name='unique_meeting_attendee'),
        ]


PULSE_VALIDATORS = [MinValueValidator(1), MaxValueValidator(5)]


def _pulse_field():
    return models.PositiveSmallIntegerField(null=True, blank=True, validators=PULSE_VALIDATORS)


def _pulse_check(field, name):
    # An empty pulse passes: the database only refuses a value outside 1 to 5.
    return models.CheckConstraint(
        condition=models.Q(**{f'{field}__gte': 1, f'{field}__lte': 5}), name=name,
    )


class OneOnOneDetail(models.Model):
    """The typed part of a template 1-on-1."""
    ALLOCATION_CHOICES = [('active', 'Active'), ('idle_risk', 'IDLE risk')]
    LOAD_CHOICES = [('normal', 'Normal'), ('high', 'High'), ('critical', 'Critical')]

    meeting = models.OneToOneField(Meeting, on_delete=models.CASCADE, related_name='one_on_one_detail')
    allocation_status = models.CharField(max_length=20, choices=ALLOCATION_CHOICES, blank=True)
    pulse_workload = _pulse_field()
    pulse_autonomy = _pulse_field()
    pulse_motivation = _pulse_field()
    standby_load = models.CharField(
        'standby and overtime load', max_length=20, choices=LOAD_CHOICES, blank=True,
    )
    call_count = models.PositiveIntegerField('approximate number of calls', null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'tl_scorecard_one_on_one_details'
        constraints = [
            _pulse_check('pulse_workload', 'one_on_one_pulse_workload_range'),
            _pulse_check('pulse_autonomy', 'one_on_one_pulse_autonomy_range'),
            _pulse_check('pulse_motivation', 'one_on_one_pulse_motivation_range'),
        ]


class TeamMeetingDetail(models.Model):
    """The typed part of a template squad meeting."""
    TOPIC_CHOICES = [
        ('knowledge', 'Knowledge sharing'),
        ('improvement', 'Improvement and engagement'),
    ]

    meeting = models.OneToOneField(Meeting, on_delete=models.CASCADE, related_name='team_detail')
    topic_type = models.CharField(max_length=20, choices=TOPIC_CHOICES, blank=True)
    topic_title = models.CharField(max_length=255, blank=True, default='', db_default='')
    next_topic_type = models.CharField(max_length=20, choices=TOPIC_CHOICES, blank=True)
    team_pulse = _pulse_field()
    # Text, not a user link: the presenter may be a guest.
    next_presenter = models.CharField(max_length=255, blank=True)
    next_topic = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'tl_scorecard_team_meeting_details'
        constraints = [_pulse_check('team_pulse', 'team_meeting_pulse_range')]


class MeetingConfidential(models.Model):
    """What only the Line Manager who wrote it may read (owner ruling Q2, 2026-12-24).

    A table of its own, so no meeting serializer or export can include it by accident.
    No user link: the author is the meeting's organizer.
    """
    RISK_CHOICES = [('low', 'Low'), ('medium', 'Medium'), ('high', 'High')]

    meeting = models.OneToOneField(Meeting, on_delete=models.CASCADE, related_name='confidential')
    attrition_risk = models.CharField(max_length=20, choices=RISK_CHOICES, blank=True)
    key_signals = models.TextField(blank=True)
    escalation_needed = models.BooleanField(default=False)
    escalation_topic = models.CharField(max_length=255, blank=True)
    escalation_date = models.DateField(null=True, blank=True)
    revision = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'tl_scorecard_meeting_confidential'


class MeetingActionItem(models.Model):
    """One thing somebody agreed to do, one row however many meetings list it.

    It outlives its meetings: the yearly purge deletes them, and an open item must stay.
    ``employee`` is set for a 1-on-1 and ``for_squad`` for a squad meeting; the API checks
    that, not the database, because the employee link can become empty later. So squad
    items are selected by ``for_squad``, never by an empty link. ``team`` is only set on
    items of the old per-team squad meetings.
    """
    STATUS_CHOICES = [('open', 'Open'), ('ongoing', 'Ongoing'), ('closed', 'Closed')]

    leader = models.ForeignKey(User, on_delete=models.CASCADE, related_name='meeting_action_items')
    employee = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    owner = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    team = models.ForeignKey(Team, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    opened_in = models.ForeignKey(
        Meeting, null=True, blank=True, on_delete=models.SET_NULL, related_name='items_opened',
    )
    closed_in = models.ForeignKey(
        Meeting, null=True, blank=True, on_delete=models.SET_NULL, related_name='items_closed',
    )
    text = models.TextField()
    due_date = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='open')
    # Kept beside `closed_in`, which is empty once the closing meeting is gone.
    closed_on = models.DateField(null=True, blank=True)
    for_squad = models.BooleanField(default=False, db_default=False)
    escalate = models.BooleanField(default=False)
    revision = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'tl_scorecard_meeting_action_items'
        ordering = ['id']
        indexes = [models.Index(fields=['leader', 'status'])]


class MeetingActionReview(models.Model):
    """What one meeting found about a task carried into it.

    The task fields are copied: a later change or a purge of the task does not rewrite
    what was reviewed. ``item_key`` is the task id, kept after the task is gone.
    """
    OUTCOME_CHOICES = [
        ('pending', 'Not reviewed'), ('done', 'Done'), ('still_open', 'Still open'), ('dropped', 'Dropped'),
    ]
    NEEDS_REASON = ('still_open', 'dropped')

    meeting = models.ForeignKey(Meeting, on_delete=models.CASCADE, related_name='action_reviews')
    item = models.ForeignKey(
        MeetingActionItem, null=True, blank=True, on_delete=models.SET_NULL, related_name='reviews')
    item_key = models.PositiveIntegerField(db_index=True)
    text = models.TextField()
    status = models.CharField(max_length=20, choices=MeetingActionItem.STATUS_CHOICES, default='open')
    owner = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    due_date = models.DateField(null=True, blank=True)
    escalate = models.BooleanField(default=False)
    outcome = models.CharField(max_length=20, choices=OUTCOME_CHOICES, default='pending')
    reason = models.CharField(max_length=500, blank=True, default='')
    item_revision = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'tl_scorecard_meeting_action_reviews'
        ordering = ['item_key']
        constraints = [
            models.UniqueConstraint(fields=['meeting', 'item_key'], name='unique_meeting_action_review'),
            models.CheckConstraint(
                condition=~models.Q(outcome__in=['still_open', 'dropped']) | ~models.Q(reason=''),
                name='meeting_action_review_reason',
            ),
        ]


class MeetingShare(BaseModel):
    """The Line Manager let one Project Manager or HBPR read the minutes of one 1-on-1, or the
    Project Manager those of one squad meeting (owner rulings, 2026-12-24 and 2026-12-28).

    Stopping sets ``stopped_at`` and keeps the row. The row alone opens nothing: who may
    read is decided in ``meeting_access.py``.
    """
    ROLE_CHOICES = [
        ('project_manager', 'Project Manager'),
        ('hbpr', 'HBPR'),
    ]

    meeting = models.ForeignKey(Meeting, on_delete=models.CASCADE, related_name='shares')
    reader = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    shared_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    role = models.CharField(max_length=20, choices=ROLE_CHOICES)
    shared_at = models.DateTimeField(default=timezone.now)
    stopped_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'tl_scorecard_meeting_shares'
        constraints = [
            models.UniqueConstraint(
                fields=['meeting', 'role'], condition=models.Q(stopped_at__isnull=True),
                name='unique_active_meeting_share',
            ),
        ]


class IdleFlag(TrackedFieldsMixin, BaseModel, DocumentedEventMixin):
    """Idle-risk flag (gap-audit finding #9 — part 1: the point-in-time
    flag itself). The recurring weekly report the KPI also requires lives
    in the child `IdleStatusUpdate` model below."""
    tracked_fields = ('status',)
    STATUS_CHOICES = [
        ('open', 'Open'),
        ('resolved', 'Resolved'),
    ]

    employee = models.ForeignKey(User, on_delete=models.CASCADE, related_name='idle_flags')
    flagged_by = models.ForeignKey(User, on_delete=models.CASCADE, related_name='idle_flags_raised')
    flagged_on = models.DateField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='open')
    productivity_task = models.TextField(blank=True)
    resolved_on = models.DateField(null=True, blank=True)

    class Meta:
        db_table = 'tl_scorecard_idle_flags'
        ordering = ['-flagged_on']
        indexes = [models.Index(fields=['employee', 'status'])]

    def __str__(self):
        return f'Idle flag: {self.employee} ({self.status})'


class IdleStatusUpdate(BaseModel):
    """Weekly recurring log for an IdleFlag (gap-audit finding #9 — part 2:
    a flag alone is point-in-time, the KPI needs the weekly cadence too)."""
    flag = models.ForeignKey(IdleFlag, on_delete=models.CASCADE, related_name='status_updates')
    week_of = models.DateField(help_text='Monday of the reported week.')
    status_note = models.TextField(blank=True)
    productivity_task_snapshot = models.TextField(blank=True)
    recorded_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    recorded_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'tl_scorecard_idle_status_updates'
        ordering = ['-week_of']
        constraints = [
            models.UniqueConstraint(fields=['flag', 'week_of'], name='unique_idle_status_per_week'),
        ]


class ReviewDelivery(BaseModel, DocumentedEventMixin):
    """Answers "≥12 monthly management reviews to Ops/GM" (gap-audit
    finding #6) — a lightweight event log, not a full review-content model.
    `recipient` is free text (not a FK to User): Ops/GM stakeholders may not
    all be system users."""
    leader = models.ForeignKey(User, on_delete=models.CASCADE, related_name='review_deliveries')
    period = models.CharField(max_length=7, help_text='YYYY-MM the review covers.')
    recipient = models.CharField(max_length=255)
    delivered_on = models.DateField()

    class Meta:
        db_table = 'tl_scorecard_review_deliveries'
        ordering = ['-delivered_on']
        indexes = [models.Index(fields=['leader', 'period'])]

    def __str__(self):
        return f'Review to {self.recipient} — {self.period}'


class EngagementSurveyResponse(BaseModel):
    """The genuinely new sentiment/pulse score (decision #2 in the plan) —
    distinct from the engagement plugin's existing approval-behavior score.
    One response per respondent per period."""
    respondent = models.ForeignKey(User, on_delete=models.CASCADE, related_name='engagement_survey_responses')
    team = models.ForeignKey(
        Team, null=True, blank=True, on_delete=models.SET_NULL, related_name='engagement_survey_responses',
    )
    period = models.CharField(max_length=7, help_text='YYYY-MM the response covers.')
    score = models.PositiveSmallIntegerField(validators=[MinValueValidator(0), MaxValueValidator(10)])
    submitted_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'tl_scorecard_engagement_survey_responses'
        ordering = ['-period']
        constraints = [
            models.UniqueConstraint(fields=['respondent', 'period'], name='unique_survey_response_per_period'),
        ]

    def __str__(self):
        return f'{self.respondent} — {self.period}: {self.score}/10'


# ---------------------------------------------------------------------------
# Phase 3 — see the approved plan. Design principle carried through all four
# models below: the human judgment call (something happened, someone
# decided) still needs one small manual entry — that can't be invented from
# data that doesn't exist — but everything downstream (SLA timers, due
# dates, lateness, ratios) is computed automatically in services.py, never
# typed in. Escalations get NO new model at all: they're computed live from
# these plus Phase 1/2 data (see services.py's escalation_candidates()).
# ---------------------------------------------------------------------------

class Absence(TrackedFieldsMixin, BaseModel, DocumentedEventMixin):
    """Unplanned/unjustified absence (gap-audit finding #5) — distinct from
    LeaveRequest, which is pre-approved by definition. The 5-working-day
    "addressed within" SLA is computed in services.py from flagged_on vs
    addressed_on, not stored as a duration."""
    tracked_fields = ('addressed_on',)
    employee = models.ForeignKey(User, on_delete=models.CASCADE, related_name='absences')
    flagged_by = models.ForeignKey(User, on_delete=models.CASCADE, related_name='absences_flagged')
    absence_date = models.DateField()
    reason = models.CharField(max_length=255, blank=True)
    addressed_on = models.DateField(null=True, blank=True)

    class Meta:
        db_table = 'tl_scorecard_absences'
        ordering = ['-absence_date']
        indexes = [models.Index(fields=['employee', 'absence_date'])]

    def __str__(self):
        return f'Absence: {self.employee} — {self.absence_date}'


class PIPRecord(TrackedFieldsMixin, BaseModel, DocumentedEventMixin):
    """Performance Improvement Plan (gap-audit finding — "PIPs executed
    only with prior HR approval, evidence-based"). `approved_by`/
    `approved_at` are the entire approval model per decision — no
    multi-step workflow. "Pending too long" is computed in services.py from
    created_at vs approved_at, not stored."""
    tracked_fields = ('status', 'approved_at')
    STATUS_CHOICES = [
        ('draft', 'Draft'),
        ('active', 'Active'),
        ('completed', 'Completed'),
        ('cancelled', 'Cancelled'),
    ]

    employee = models.ForeignKey(User, on_delete=models.CASCADE, related_name='pip_records')
    tl = models.ForeignKey(User, on_delete=models.CASCADE, related_name='pip_records_managed')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='draft')
    start_date = models.DateField()
    approved_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name='pip_records_approved',
        help_text='Set by an HR user when the PIP is approved. Null = pending approval.',
    )
    approved_at = models.DateTimeField(null=True, blank=True)
    # What the employee may read; `notes` stays the TL's private evidence.
    shared_notes = models.TextField(blank=True)
    closed_on = models.DateField(null=True, blank=True)
    status_note = models.TextField(
        blank=True, help_text='Reason recorded when a PIP is returned, completed or cancelled.',
    )

    class Meta:
        db_table = 'tl_scorecard_pip_records'
        ordering = ['-start_date']
        indexes = [models.Index(fields=['employee', 'status'])]

    @property
    def awaiting_approval(self):
        """Not yet approved. Plans saved before `status` became server-controlled
        were stored 'active' without an approval, so those count as pending too."""
        return self.approved_at is None and self.status in ('draft', 'active')

    def __str__(self):
        return f'PIP: {self.employee} ({self.status})'


class PromotionFlag(TrackedFieldsMixin, BaseModel):
    """High-potential/promotion nomination (gap-audit finding — "identify
    high-potential members for internal promotion, target 3%/year"). The
    nomination itself is a judgment call; the 3% ratio is computed in
    services.py from team_size vs promoted-count, never typed in."""
    tracked_fields = ('status',)
    STATUS_CHOICES = [
        ('nominated', 'Nominated'),
        ('promoted', 'Promoted'),
        ('declined', 'Declined'),
    ]

    employee = models.ForeignKey(User, on_delete=models.CASCADE, related_name='promotion_flags')
    nominated_by = models.ForeignKey(User, on_delete=models.CASCADE, related_name='promotion_flags_raised')
    nominated_on = models.DateField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='nominated')
    decided_on = models.DateField(null=True, blank=True)
    decided_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name='promotion_flags_decided',
    )
    decision_note = models.TextField(blank=True)
    notes = models.TextField(blank=True)

    class Meta:
        db_table = 'tl_scorecard_promotion_flags'
        ordering = ['-nominated_on']

    def __str__(self):
        return f'Promotion flag: {self.employee} ({self.status})'


class EPRCycle(TrackedFieldsMixin, BaseModel):
    """One EPR cycle per (user, year) — 3 fixed stages. Due dates are NOT
    stored: services.py computes them from the year (Q1/Q3/Q4-end) so a TL
    never types a due date, and the schedule can be tuned in one place.
    `goals` (child EPRGoal) must reach 5 before goal_setting_completed_at
    can be set, and are only written by the checkpoint action — enforced in
    the viewset, not here (keeps the model a pure data holder, matching this
    plugin's other models)."""
    tracked_fields = ('goal_setting_completed_at', 'mid_year_completed_at', 'final_review_completed_at')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='epr_cycles')
    year = models.PositiveIntegerField()
    goal_setting_completed_at = models.DateTimeField(null=True, blank=True)
    mid_year_completed_at = models.DateTimeField(null=True, blank=True)
    final_review_completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'tl_scorecard_epr_cycles'
        ordering = ['-year']
        constraints = [
            models.UniqueConstraint(fields=['user', 'year'], name='unique_epr_cycle_per_user_year'),
        ]

    def __str__(self):
        return f'EPR {self.year}: {self.user}'


class EPRGoal(BaseModel):
    """The operational title of a Workday goal within an EPRCycle.

    Deliberately just a short description — the authoritative goal document
    and review conversation stay in Workday. Rows are written only while a
    Goal Setting/Mid-year stage is completed, so Final Review cannot reopen
    the goal list.
    """
    cycle = models.ForeignKey(EPRCycle, on_delete=models.CASCADE, related_name='goals')
    description = models.CharField(max_length=255)

    class Meta:
        db_table = 'tl_scorecard_epr_goals'
        ordering = ['id']


class EPRStageRecord(TrackedFieldsMixin, BaseModel):
    """Evidence for one completed EPR stage — created only by
    ``EPRCycleViewSet.complete_stage``, one per (cycle, stage). Carries what
    the bare ``*_completed_at`` timestamp could not: what was agreed
    (``summary``), where the review artifact lives (``reference_url``, e.g.
    the Workday doc), who recorded it, and whether the summary is shared
    with the employee on My Records."""
    tracked_fields = ('shared_with_employee',)
    STAGE_CHOICES = [
        ('goal_setting', 'Goal setting'),
        ('mid_year', 'Mid-year'),
        ('final_review', 'Final review'),
    ]
    cycle = models.ForeignKey(
        EPRCycle, on_delete=models.CASCADE, related_name='stage_records'
    )
    stage = models.CharField(max_length=20, choices=STAGE_CHOICES)
    summary = models.TextField()
    reference_url = models.URLField(
        blank=True, help_text='Link to the review artifact (e.g. Workday).'
    )
    shared_with_employee = models.BooleanField(default=False)
    hbpr_present = models.BooleanField(
        default=False, help_text='The HR business partner attended this review.')
    recorded_by = models.ForeignKey(
        User, on_delete=models.PROTECT, related_name='epr_stage_records'
    )

    class Meta:
        db_table = 'tl_scorecard_epr_stage_records'
        ordering = ['id']
        constraints = [
            models.UniqueConstraint(
                fields=['cycle', 'stage'],
                name='unique_epr_stage_record_per_cycle_stage',
            ),
        ]

    def __str__(self):
        return f'{self.get_stage_display()}: {self.cycle}'


class HbprGovernanceEvidence(TrackedFieldsMixin, BaseModel):
    """Evidence of the HBPR ↔ Line Manager governance relationship.

    Two shapes, one table:

    - ``cadence_meeting`` — a recurring weekly/biweekly/monthly meeting.
      ``reporting_year`` is NULL and rows are repeatable.
    - ``epr_mid_year`` / ``epr_year_end`` — the HBPR's participation in the AL
      TL's mid-year / year-end EPR. ``reporting_year`` is required and the row
      is unique per ``(assignment, kind, reporting_year)``.

    Authored by the assigned Line Manager only (the HBPR participates but is
    read-only); read and exported by the assigned HBPR and staff. The Line Manager
    later hands the evidence to their manager, so rows are never deleted —
    ``recorded_by``/``updated_by`` keep the audit trail.
    """
    tracked_fields = (
        'occurred_on', 'shared_summary', 'action_items', 'reference_url', 'status', 'cancel_reason')

    KIND_CHOICES = [
        ('cadence_meeting', 'Squad Meeting (earlier entry)'),
        ('epr_mid_year', 'EPR mid-year participation'),
        ('epr_year_end', 'EPR year-end participation'),
    ]
    EPR_KINDS = ('epr_mid_year', 'epr_year_end')

    assignment = models.ForeignKey(
        'users.HbprAlbanianTlAssignment',
        on_delete=models.PROTECT,
        related_name='governance_evidence',
    )
    kind = models.CharField(max_length=20, choices=KIND_CHOICES)
    occurred_on = models.DateField()
    reporting_year = models.PositiveIntegerField(null=True, blank=True)
    STATUS_CHOICES = [('held', 'Held'), ('cancelled', 'Cancelled')]
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default='held')
    cancel_reason = models.TextField(
        blank=True, help_text='Why a cadence slot was not held; required when cancelled.')
    shared_summary = models.TextField(blank=True)
    action_items = models.TextField(blank=True)
    reference_url = models.URLField(blank=True)
    recorded_by = models.ForeignKey(
        User, on_delete=models.PROTECT, related_name='hbpr_evidence_recorded',
    )
    updated_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL,
        related_name='hbpr_evidence_updated',
    )

    class Meta:
        db_table = 'tl_scorecard_hbpr_governance_evidence'
        ordering = ['-occurred_on', '-id']
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(kind__in=['epr_mid_year', 'epr_year_end'],
                             reporting_year__isnull=False)
                    | models.Q(kind='cadence_meeting', reporting_year__isnull=True)
                ),
                name='hbpr_evidence_year_matches_kind',
            ),
            models.CheckConstraint(
                condition=(
                    models.Q(status='held')
                    | models.Q(status='cancelled', kind='cadence_meeting')
                ),
                name='hbpr_evidence_only_cadence_cancelled',
            ),
            models.UniqueConstraint(
                fields=['assignment', 'kind', 'reporting_year'],
                condition=models.Q(kind__in=['epr_mid_year', 'epr_year_end']),
                name='unique_hbpr_epr_evidence_per_year',
            ),
        ]
        indexes = [
            models.Index(
                fields=['assignment', 'kind', 'occurred_on'],
                name='hbpr_evidence_assign_kind_idx',
            ),
            models.Index(
                fields=['reporting_year', 'kind'],
                name='hbpr_evidence_year_kind_idx',
            ),
        ]

    def clean(self):
        from django.core.exceptions import ValidationError

        if self.kind in self.EPR_KINDS and self.reporting_year is None:
            raise ValidationError(
                {'reporting_year': 'Required for EPR participation evidence.'}
            )
        if self.kind == 'cadence_meeting' and self.reporting_year is not None:
            raise ValidationError(
                {'reporting_year': 'Only EPR evidence carries a reporting year.'}
            )

    def __str__(self):
        return f'{self.get_kind_display()} — {self.occurred_on}'


class ScorecardMonthSnapshot(models.Model):
    """The month-bound blocks of one TL's scorecard (team size, leave, overtime, meetings),
    frozen after the metrics freeze (team lifecycle plan, Phase 5).

    Written only by ``snapshots.freeze_scorecard_months`` (scheduler job / command), never
    on read: a snapshot first computed months later would reflect today's membership.
    Stored unmasked; HBPR masking is applied by the viewset on the returned copy.
    Year-to-date and current-state blocks are not stored: they stay live.
    """
    leader = models.ForeignKey(User, on_delete=models.CASCADE, related_name='scorecard_snapshots')
    month = models.DateField(help_text='First day of the month')
    member_ids = models.JSONField(default=list, help_text='Scoreable members when it was frozen')
    payload = models.JSONField(default=dict, encoder=DjangoJSONEncoder)
    computed_at = models.DateTimeField()

    class Meta:
        db_table = 'tl_scorecard_month_snapshots'
        ordering = ['-month', 'leader_id']
        constraints = [
            models.UniqueConstraint(fields=['leader', 'month'], name='unique_scorecard_snapshot_leader_month'),
        ]

    def __str__(self):
        return f'Scorecard {self.leader_id} {self.month:%Y-%m}'


class OneOnOnePlan(models.Model):
    """A Line Manager's recurring 1-on-1 schedule for one employee.

    Configuration only: a plan never creates a `Meeting`. The next due slot is computed
    (`one_on_one.next_slot`) and the leader confirms it as held (a normal `Meeting`) or
    skips it (`OneOnOneSkip`). Never visible to the HBPR, like the meetings themselves.
    """
    CADENCE_CHOICES = [('weekly', 'Weekly'), ('biweekly', 'Biweekly'), ('monthly', 'Monthly')]

    leader = models.ForeignKey(User, on_delete=models.CASCADE, related_name='one_on_one_plans')
    employee = models.ForeignKey(User, on_delete=models.CASCADE, related_name='one_on_one_plans_as_employee')
    cadence = models.CharField(max_length=20, choices=CADENCE_CHOICES)
    cadence_day_of_week = models.PositiveSmallIntegerField(null=True, blank=True)
    cadence_nth_week = models.SmallIntegerField(null=True, blank=True)
    effective_from = models.DateField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'tl_scorecard_one_on_one_plans'
        ordering = ['employee_id']
        constraints = [
            models.UniqueConstraint(fields=['leader', 'employee'], name='unique_one_on_one_plan_per_pair'),
        ]

    def clean(self):
        from django.core.exceptions import ValidationError

        from core.utils.cadence import schedule_errors

        errors = schedule_errors(self.cadence, self.cadence_day_of_week, self.cadence_nth_week)
        if errors:
            raise ValidationError(errors)

    def __str__(self):
        return f'1-on-1 plan {self.leader_id} -> {self.employee_id} ({self.cadence})'


class OneOnOneSkip(models.Model):
    """A due 1-on-1 slot the leader chose not to hold, with the reason.

    Leader-authored history (kept when the employee moves). A skip is NOT a held meeting:
    it never counts toward 1-on-1 compliance, it only moves the next due date on.
    """
    leader = models.ForeignKey(User, on_delete=models.CASCADE, related_name='one_on_one_skips')
    employee = models.ForeignKey(User, on_delete=models.CASCADE, related_name='one_on_one_skips_as_employee')
    slot_date = models.DateField(help_text='The due date that was skipped')
    reason = models.TextField()
    recorded_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name='one_on_one_skips_recorded',
    )
    recorded_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'tl_scorecard_one_on_one_skips'
        ordering = ['-slot_date']
        constraints = [
            models.UniqueConstraint(
                fields=['leader', 'employee', 'slot_date'], name='unique_one_on_one_skip_per_slot',
            ),
        ]

    def __str__(self):
        return f'Skipped 1-on-1 {self.slot_date}'


class MeetingPlan(models.Model):
    """A Line Manager's recurring squad meeting or Manager meeting.

    Like ``OneOnOnePlan``: configuration only. It never creates a ``Meeting``; the due slot
    is computed (``meeting_plans.next_slots``) and the leader logs it or skips it.
    """
    MEETING_TYPE_CHOICES = [('tl_sync', 'Manager meeting'), ('team_meeting', 'Squad meeting')]

    leader = models.ForeignKey(User, on_delete=models.CASCADE, related_name='meeting_plans')
    meeting_type = models.CharField(max_length=20, choices=MEETING_TYPE_CHOICES)
    team = models.ForeignKey(Team, null=True, blank=True, on_delete=models.CASCADE, related_name='meeting_plans')
    counterparty = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.CASCADE, related_name='meeting_plans_as_counterparty',
    )
    cadence = models.CharField(max_length=20, choices=OneOnOnePlan.CADENCE_CHOICES)
    cadence_day_of_week = models.PositiveSmallIntegerField(null=True, blank=True)
    cadence_nth_week = models.SmallIntegerField(null=True, blank=True)
    effective_from = models.DateField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'tl_scorecard_meeting_plans'
        ordering = ['meeting_type', 'id']
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(meeting_type='team_meeting', team__isnull=True, counterparty__isnull=True)
                    | models.Q(meeting_type='tl_sync', team__isnull=True, counterparty__isnull=False)
                ),
                name='meeting_plan_target',
            ),
            models.UniqueConstraint(
                fields=['leader'], condition=models.Q(meeting_type='team_meeting'),
                name='unique_squad_plan_per_leader',
            ),
            models.UniqueConstraint(
                fields=['leader', 'counterparty'], condition=models.Q(meeting_type='tl_sync'),
                name='unique_manager_meeting_plan',
            ),
        ]

    def __str__(self):
        return f'{self.get_meeting_type_display()} plan of {self.leader_id} ({self.cadence})'


class MeetingPlanSkip(models.Model):
    """A due squad or Manager meeting the leader chose not to hold, with the reason.

    History: it survives its plan, and the team or Manager it was with. It is not a held
    meeting and never counts toward a KPI.
    """
    leader = models.ForeignKey(User, on_delete=models.CASCADE, related_name='meeting_plan_skips')
    meeting_type = models.CharField(max_length=20, choices=MeetingPlan.MEETING_TYPE_CHOICES)
    team = models.ForeignKey(Team, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    counterparty = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    slot_date = models.DateField()
    reason = models.TextField()
    recorded_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'tl_scorecard_meeting_plan_skips'
        ordering = ['-slot_date', '-id']

    def __str__(self):
        return f'Skipped {self.meeting_type} {self.slot_date}'
