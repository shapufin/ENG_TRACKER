from django.urls import path, include
from rest_framework.routers import DefaultRouter

from .viewsets import TLEngagementMetricsViewSet
from .viewsets_pm import PmSlaViewSet

router = DefaultRouter()
router.register(r'metrics', TLEngagementMetricsViewSet, basename='engagement-metrics')
router.register(r'pm', PmSlaViewSet, basename='engagement-pm')

urlpatterns = [
    path('', include(router.urls)),
]
