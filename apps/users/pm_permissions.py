"""DRF gate shared by every Project Manager read endpoint (core and plugins)."""
from rest_framework import permissions

from .services.pm_scope import is_pm


class IsProjectManager(permissions.BasePermission):
    """Strictly the role: staff and superusers without it are refused too."""

    message = 'Only Project Managers can access this endpoint.'

    def has_permission(self, request, view):
        return is_pm(request.user)
