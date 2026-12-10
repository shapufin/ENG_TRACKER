"""
TL Engagement Metrics plugin definition.
"""

from core.plugins.base import BasePlugin
from .urls import urlpatterns


class EngagementPlugin(BasePlugin):
    @property
    def name(self) -> str:
        return "engagement"

    @property
    def verbose_name(self) -> str:
        return "TL Engagement Metrics"

    @property
    def description(self) -> str:
        return (
            "Gives team leaders visibility into their own approval speed, volume, "
            "aging, and resubmission rate across leave, overtime, and standby "
            "requests, plus a composite engagement score."
        )

    @property
    def version(self) -> str:
        return "1.0.0"

    def get_urls(self):
        return urlpatterns

    def get_team_engagement_report(self, *, viewer, leader, first_month, last_month):
        from .report_provider import team_engagement_report

        return team_engagement_report(
            viewer=viewer, leader=leader, first_month=first_month, last_month=last_month,
        )

    def get_permission_actions(self):
        return ["view"]

    def get_permission_manifest(self):
        return {
            **super().get_permission_manifest(),
            # Engagement metrics are TL/staff-only: HBPR reads governance
            # records through tl_scorecard, not standalone engagement scores.
            "view": {
                "roles": ["italian_tl", "albanian_tl"],
                "denied_roles": ["hbpr"],
                "denial_override_roles": ["italian_tl", "albanian_tl"],
                "public": False,
            },
        }

    def get_frontend_metadata(self):
        metadata = super().get_frontend_metadata()
        metadata.update({
            "routes": [
                {
                    "path": "/engagement/metrics",
                    "component": "EngagementMetricsPage",
                    "layout": "app",
                },
                {
                    "path": "/engagement/visualize",
                    "component": "EngagementVisualizationPage",
                    "layout": "app",
                },
            ],
            "injection_slots": [
                {
                    "slot": "sidebar-nav",
                    "component": "EngagementSidebarLink",
                    # A TL surface, grouped with the other leadership links —
                    # without a section it would fall into the generic
                    # "Plugins" bucket at the bottom of the sidebar.
                    "section": "leadership",
                },
            ],
        })
        return metadata

    def ready(self):
        from . import signals

        signals.connect()

    def disable(self):
        from . import signals

        signals.disconnect()
