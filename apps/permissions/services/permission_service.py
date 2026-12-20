"""
Permission Service for the Time Tracker application.

This module provides a centralized permission checking service with support for:
- Role-based permissions
- Team-based permissions with hierarchy
- Group-based permissions
- Caching for performance with automatic versioning
"""

from ..models import UserRole, RolePermission
from apps.core.cache_constants import CacheKey, CacheTTL, CachePattern
from core.utils.cache import delete_pattern_safe, get_cache
from .capability_registry import is_protected
from .role_service import has_role
import logging

logger = logging.getLogger(__name__)


class PermissionService:
    """
    Centralized permission checking service.
    
    Supports role-based, team-based, and group-based permissions
    with built-in caching for performance and automatic versioning.
    """
    
    def __init__(self, cache_timeout=None):
        self.cache_timeout = cache_timeout or CacheTTL.LONG
    
    def has_permission(self, user, module, action, team_code=None):
        """
        Check if user has permission for a module/action.
        
        Args:
            user: User instance
            module: Permission module (e.g., 'overtime', 'standby')
            action: Permission action (e.g., 'view', 'create', 'approve')
            team_code: Optional team code for team-scoped permissions
        
        Returns:
            bool: True if user has permission
        """
        # Protected capabilities cannot be granted by database role edits.
        if is_protected(module, action) and not user.is_superuser:
            return False

        cache_key = CacheKey.permission(user.id, module, action, team_code or 'all')
        try:
            c = get_cache()
            result = c.get(cache_key)
            
            if result is not None:
                return result
        except Exception as e:
            logger.warning("Cache get failed, proceeding without cache: %s", e)

        # Superusers have all permissions
        if user.is_superuser:
            try:
                c = get_cache()
                c.set(cache_key, True, self.cache_timeout)
            except Exception:
                pass
            return True
        
        # Application admin role, not the Django admin flag, grants
        # application capabilities. Superusers are handled above.
        if has_role(user, 'admin'):
            try:
                c = get_cache()
                c.set(cache_key, True, self.cache_timeout)
            except Exception:
                pass
            return True

        # Check role-based permissions.
        role_perm = self._check_role_permission(user, module, action)
        if role_perm:
            try:
                c = get_cache()
                c.set(cache_key, True, self.cache_timeout)
            except Exception:
                pass
            return True
        
        try:
            c = get_cache()
            c.set(cache_key, False, self.cache_timeout)
        except Exception:
            pass
        return False

    @staticmethod
    def _leader_owns_row(user, obj):
        """Owner rule for overtime and standby: one leader owns each row, so another leader
        who merely has a link to the employee (a Manager when a Line Manager is set) cannot
        decide a row they cannot list. Other request types keep the membership check."""
        if obj._meta.model_name not in ('overtimelog', 'standbylog'):
            return True
        from apps.users.services.leader_ownership import leader_user_ids, owner_leader_id

        profile = obj.user.profile
        # Inside a bulk action the leader set is resolved once (actor_team_scope_cached).
        leaders = getattr(user, '_bulk_leader_user_ids', None)
        if leaders is None:
            leaders = leader_user_ids()
        owner = owner_leader_id(
            obj.status, obj.approved_by_id, profile.albanian_tl_id, profile.italian_tl_id, leaders,
        )
        return owner is None or owner == user.id

    @staticmethod
    def _pm_line_manager_ids(user) -> set[int]:
        """Line Managers paired with ``user`` today; resolved once per bulk action."""
        ids = getattr(user, '_bulk_pm_line_manager_ids', None)
        if ids is not None:
            return ids
        from apps.users.services.pm_scope import pm_line_manager_ids

        ids = pm_line_manager_ids(user)
        if hasattr(user, '_bulk_leader_user_ids'):  # inside actor_team_scope_cached
            user._bulk_pm_line_manager_ids = ids
        return ids

    def decides_as_pm(self, user, obj) -> bool:
        """Whether the Project Manager branch covers ``obj``: a leave request of a
        Line Manager paired with ``user`` today (owner rulings R4, R5; spec §3.6).
        Overtime, standby and every employee row stay out."""
        obj_user = getattr(obj, 'user', None)
        return bool(
            obj_user is not None
            and obj._meta.model_name == 'leaverequest'
            and obj_user.id != user.id
            and has_role(user, 'project_manager')
            and obj_user.id in self._pm_line_manager_ids(user)
        )

    def can_approve(self, user, obj, include_pm=True):
        """
        Centralized approval permission logic moved from PermissionChecker.

        ``include_pm=False`` answers without the Project Manager branch, so a
        caller can tell when that branch is the actor's only authority.

        TL scope is link-only (item 64): a member's italian_tl / albanian_tl FK
        decides who a leader may approve. Shared team membership and
        Team.team_leader grant nothing here.
        """
        # SEC-09: nobody decides their own request, whatever their role
        # (staff, HR and superusers included). Two role exceptions:
        # ruling 2026-10-21 (a team leader may decide their own overtime and
        # standby) and ruling 2026-12-10 (a Line Manager may decide their own
        # leave). Nothing else.
        obj_user = getattr(obj, 'user', None)
        if obj_user is not None and obj_user.id == user.id:
            profile = getattr(user, 'profile', None)
            if obj._meta.model_name in ('overtimelog', 'standbylog'):
                return bool(
                    profile is not None
                    and (
                        has_role(user, 'italian_tl')
                        or has_role(user, 'albanian_tl')
                        or profile.is_team_leader
                    )
                )
            if obj._meta.model_name == 'leaverequest':
                return has_role(user, 'albanian_tl')
            return False

        if user.is_superuser or user.is_staff:
            return True

        if hasattr(user, 'profile'):
            profile = user.profile
            # HR can approve anything. Database roles are authoritative with
            # the legacy profile flag retained during migration.
            if has_role(user, 'hr'):
                return True

            # Project Manager: leave of their paired Line Managers only (R5).
            if include_pm and self.decides_as_pm(user, obj):
                return True

            # Team leaders can approve managed users' entries (all TL sources).
            # Role grants capability; team relationships provide scope.
            if (
                has_role(user, 'italian_tl')
                or has_role(user, 'albanian_tl')
                or profile.is_team_leader
            ): 
                if obj_user is not None:
                    try:
                        target_user_ids = profile.get_team_member_ids()
                        if obj_user.id in target_user_ids and self._leader_owns_row(user, obj):
                            return True
                    except Exception:
                        logger.exception(
                            "Failed team-member lookup during approve check for user_id=%s",
                            getattr(user, 'id', None),
                        )

        # No capability fall-through: the seeded permission rows never match these
        # module names, and the admin shortcut in has_permission skipped team scope.
        return False

    def _check_role_permission(self, user, module, action):
        """Check if user has role-based permission."""
        user_roles = UserRole.objects.filter(
            user=user,
            is_active=True
        ).select_related('role').prefetch_related('role__permissions')
        
        for user_role in user_roles:
            if self._role_has_permission(user_role.role, module, action):
                return True
        
        return False
    
    def _role_has_permission(self, role, module, action):
        """Check if role has specific permission."""
        return RolePermission.objects.filter(
            role=role,
            permission__module=module,
            permission__action=action
        ).exists()
    
    def invalidate_user_cache(self, user):
        """Invalidate all permission cache for a user."""
        patterns = [
            CachePattern.user_permissions(user.id),
            CachePattern.user_all(user.id),
        ]
        for pattern in patterns:
            delete_pattern_safe(pattern)
    
    def get_user_permissions(self, user):
        """Get all permissions for a user."""
        permissions = set()
        
        # Get role permissions
        user_roles = UserRole.objects.filter(
            user=user,
            is_active=True
        ).select_related('role').prefetch_related('role__permissions')
        
        for user_role in user_roles:
            role_perms = RolePermission.objects.filter(
                role=user_role.role
            ).select_related('permission')
            for rp in role_perms:
                permissions.add(f"{rp.permission.module}:{rp.permission.action}")
        
        return list(permissions)


# Global permission service instance
permission_service = PermissionService()
