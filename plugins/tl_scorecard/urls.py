from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .viewsets import (
    AbsenceViewSet,
    EngagementSurveyResponseViewSet,
    EPRCycleViewSet,
    EPRGoalViewSet,
    EPRStageRecordViewSet,
    HbprGovernanceEvidenceViewSet,
    IdleFlagViewSet,
    IdleStatusUpdateViewSet,
    MeetingViewSet,
    PIPRecordViewSet,
    PromotionFlagViewSet,
    ReviewDeliveryViewSet,
    TLScorecardViewSet,
)
from .viewsets_hbpr import HbprViewSet
from .viewsets_live import ActionItemViewSet, LiveMeetingViewSet
from .viewsets_meeting_plans import MeetingPlanViewSet
from .viewsets_my_records import MyRecordsViewSet
from .viewsets_pm import PmScorecardViewSet
from .viewsets_squad import SquadMeetingViewSet
from .viewsets_templates import MeetingTemplateViewSet
from .viewsets_word import MeetingWordViewSet

router = DefaultRouter()
router.register(r'hbpr', HbprViewSet, basename='tl-scorecard-hbpr')
router.register(r'pm', PmScorecardViewSet, basename='tl-scorecard-pm')
router.register(r'my-records', MyRecordsViewSet, basename='tl-scorecard-my-records')
router.register(r'', TLScorecardViewSet, basename='tl-scorecard')
router.register(r'meetings', MeetingViewSet, basename='tl-scorecard-meeting')
router.register(r'live-meetings', LiveMeetingViewSet, basename='tl-scorecard-live-meeting')
router.register(r'squad-meetings', SquadMeetingViewSet, basename='tl-scorecard-squad-meeting')
router.register(r'meeting-word', MeetingWordViewSet, basename='tl-scorecard-meeting-word')
router.register(r'action-items', ActionItemViewSet, basename='tl-scorecard-action-item')
router.register(r'meeting-templates', MeetingTemplateViewSet, basename='tl-scorecard-meeting-template')
router.register(r'meeting-plans', MeetingPlanViewSet, basename='tl-scorecard-meeting-plan')
router.register(r'idle-flags', IdleFlagViewSet, basename='tl-scorecard-idle-flag')
router.register(r'idle-status-updates', IdleStatusUpdateViewSet, basename='tl-scorecard-idle-status-update')
router.register(r'review-deliveries', ReviewDeliveryViewSet, basename='tl-scorecard-review-delivery')
router.register(
    r'engagement-survey-responses', EngagementSurveyResponseViewSet, basename='tl-scorecard-engagement-survey',
)
router.register(r'absences', AbsenceViewSet, basename='tl-scorecard-absence')
router.register(r'pip-records', PIPRecordViewSet, basename='tl-scorecard-pip-record')
router.register(r'promotion-flags', PromotionFlagViewSet, basename='tl-scorecard-promotion-flag')
router.register(r'epr-cycles', EPRCycleViewSet, basename='tl-scorecard-epr-cycle')
router.register(r'epr-goals', EPRGoalViewSet, basename='tl-scorecard-epr-goal')
router.register(
    r'epr-stage-records', EPRStageRecordViewSet, basename='tl-scorecard-epr-stage-record',
)
router.register(
    r'hbpr-evidence', HbprGovernanceEvidenceViewSet,
    basename='tl-scorecard-hbpr-evidence',
)

urlpatterns = [
    path('', include(router.urls)),
]
