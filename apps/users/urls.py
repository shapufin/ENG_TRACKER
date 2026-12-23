"""
Users app URL configuration.
"""

from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .viewsets import (
    ApprovalPeriodViewSet,
    TechLevelViewSet,
    TechViewSet,
    UserViewSet,
    UserProfileViewSet,
    TeamViewSet,
    HbprAssignmentViewSet,
)
from .viewsets_pm import PmAssignmentViewSet
from .viewsets_pm_workspace import PmWorkspaceViewSet

router = DefaultRouter()
router.register(r'users', UserViewSet, basename='user')
router.register(r'profiles', UserProfileViewSet, basename='profile')
router.register(r'techs', TechViewSet, basename='tech')
router.register(r'tech-levels', TechLevelViewSet, basename='tech-level')
router.register(r'teams', TeamViewSet, basename='team')
router.register(r'approval-periods', ApprovalPeriodViewSet, basename='approval-period')
router.register(r'hbpr-assignments', HbprAssignmentViewSet, basename='hbpr-assignment')
router.register(r'pm-assignments', PmAssignmentViewSet, basename='pm-assignment')
router.register(r'pm-workspace', PmWorkspaceViewSet, basename='pm-workspace')

urlpatterns = [
    path('', include(router.urls)),
]
