"""
TL Scorecard plugin definition — Phase 1 (see the approved plan for the
full phased roadmap). Pure computation over existing apps/* data, no models
of its own yet.
"""

from core.plugins.base import BasePlugin
from .urls import urlpatterns


class TlScorecardPlugin(BasePlugin):
    def get_scheduled_jobs(self):
        # Hourly and cheap: returns before touching a leader once the latest frozen month is done.
        return [
            # Before the reminders and the freeze, which count what has been released.
            ('release_squad_minutes', 3600, 'plugins.tl_scorecard.meeting_release.release_due'),
            ('freeze_scorecard_months', 3600, 'plugins.tl_scorecard.snapshots.process_freeze_scorecards'),
            ('cadence_reminders', 3600, 'plugins.tl_scorecard.reminders.process_cadence_reminders_tick'),
            ('one_on_one_reminders', 3600, 'plugins.tl_scorecard.one_on_one.process_one_on_one_reminders_tick'),
            ('meeting_plan_reminders', 3600, 'plugins.tl_scorecard.meeting_plans.process_meeting_plan_reminders_tick'),
        ]

    @property
    def name(self) -> str:
        return "tl_scorecard"

    @property
    def verbose_name(self) -> str:
        return "TL Scorecard"

    @property
    def description(self) -> str:
        return (
            "Team leader KPI scorecard — leave/overtime approval SLA, "
            "governance records, HBPR partnership evidence, and links to "
            "engagement and skills-matrix data."
        )

    @property
    def version(self) -> str:
        return "1.0.0"

    def get_urls(self):
        return urlpatterns

    def get_permission_actions(self):
        return ["view", "manage", "configure"]

    def get_permission_manifest(self):
        return {
            **super().get_permission_manifest(),
            # HBPR is read-only here: it participates only through the
            # approve/decide actions, which are mapped to `view` and gated in
            # code. Granting it `manage` would also open PATCH/DELETE.
            "view": {"roles": ["italian_tl", "albanian_tl", "hbpr"], "public": False},
            "manage": {"roles": ["italian_tl", "albanian_tl"], "public": False},
            # Reserved for engagement-survey submission only (see
            # EngagementSurveyResponseViewSet's docstring) — every
            # authenticated employee submits their own sentiment score,
            # not just TLs. 'view'/'manage' stay TL-only.
            "configure": {"roles": [], "public": True},
        }

    def get_frontend_metadata(self):
        metadata = super().get_frontend_metadata()
        metadata.update({
            "routes": [
                {
                    "path": "/tl-scorecard",
                    "component": "TLScorecardPage",
                    "layout": "app",
                },
                {
                    # A template meeting while it is held. The API opens it for its author only.
                    "path": "/tl-scorecard/meetings/:id",
                    "component": "LiveMeetingPage",
                    "layout": "app",
                },
                {
                    # The wording of the meeting templates. The API is for admins only.
                    "path": "/admin/meeting-templates",
                    "component": "MeetingTemplatesPage",
                    "layout": "admin",
                },
                {
                    "path": "/tl-scorecard/visualize",
                    "component": "TLScorecardVisualizationPage",
                    "layout": "app",
                },
                {
                    "path": "/my-records",
                    "component": "MyRecordsPage",
                    "layout": "app",
                    # Employees hold no plugin grant; this page only ever shows
                    # their own records (see MyRecordsViewSet).
                    "self_service": True,
                    "hr_only_hidden": True,
                },
                {
                    # The HBPR's own workspace: assignment-backed governance
                    # records, cadence and EPR evidence. Not /tl-scorecard —
                    # that is the Line Manager's authoring page.
                    "path": "/hbpr",
                    "component": "HbprWorkspacePage",
                    "layout": "app",
                },
            ],
            "injection_slots": [
                {
                    "slot": "sidebar-nav",
                    "component": "TLScorecardSidebarLink",
                    "section": "leadership",
                },
                {
                    "slot": "sidebar-nav",
                    "component": "HbprSidebarLink",
                    "section": "leadership",
                },
                {
                    "slot": "sidebar-nav",
                    "component": "MyRecordsSidebarLink",
                    "section": "core",
                    "self_service": True,
                },
                {
                    "slot": "admin-sidebar-nav-system",
                    "component": "MeetingTemplatesSidebarItem",
                },
            ],
        })
        return metadata

    def ready(self):
        from . import leader_moves
        leader_moves.connect()
        from . import signals
        try:
            signals.connect()
        except ImportError:
            pass  # notifications plugin not installed: the scorecard works without it

    def disable(self):
        from . import leader_moves
        leader_moves.disconnect()
        from . import signals
        signals.disconnect()
