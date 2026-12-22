"""
URL routing for the Ticket KPI plugin.
"""

from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .viewsets import (
    ExportProfileViewSet,
    TicketUploadViewSet,
    TicketKPIDashboardViewSet,
    TicketKPIReportViewSet,
    KPIEvidenceViewSet,
    TicketOvertimeLinkViewSet,
    TicketStandbyLinkViewSet,
)
from .viewsets_pm import PmTicketsViewSet

router = DefaultRouter()
router.register(r'profiles', ExportProfileViewSet, basename='ticket-kpi-profile')
router.register(r'upload', TicketUploadViewSet, basename='ticket-kpi-upload')
router.register(r'dashboard', TicketKPIDashboardViewSet, basename='ticket-kpi-dashboard')
router.register(r'reports', TicketKPIReportViewSet, basename='ticket-kpi-report')
router.register(r'evidence', KPIEvidenceViewSet, basename='ticket-kpi-evidence')
router.register(r'links', TicketOvertimeLinkViewSet, basename='ticket-kpi-link')
router.register(r'standby-links', TicketStandbyLinkViewSet, basename='ticket-kpi-standby-link')
router.register(r'pm', PmTicketsViewSet, basename='ticket-kpi-pm')

urlpatterns = [
    path('', include(router.urls)),
]
