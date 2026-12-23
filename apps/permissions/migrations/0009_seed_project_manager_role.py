"""Seed the ``project_manager`` role (owner rulings R1-R6, 2026-11-23).

Flagless role like ``hbpr``: a ``Role`` row plus ``UserRole`` assignments. A
Project Manager leads Line Managers through a dated pairing
(``PmLineManagerAssignment``); the role is not a team-leader role. The code
avoids the substring ``hr`` (some ORM filters use ``role_codes__icontains='hr'``).
Reverse: removes the row, so revoke the role from every user first.
"""
from django.db import migrations


def seed_project_manager_role(apps, schema_editor):
    Role = apps.get_model('permissions', 'Role')
    Role.objects.get_or_create(
        code='project_manager',
        defaults={
            'name': 'Project Manager',
            'description': (
                'Leads Line Managers through an admin-managed pairing. Decides the '
                'leave of paired Line Managers. Never approves overtime or standby '
                'and never reaches employee data.'
            ),
        },
    )


def remove_project_manager_role(apps, schema_editor):
    """Reverse only when nobody ever held the role.

    ``UserRole.role`` is CASCADE, so deleting the row would silently erase every
    grant, active or historical. The safe rollback is reverting the code and
    leaving this migration applied (see the rollout journal).
    """
    Role = apps.get_model('permissions', 'Role')
    UserRole = apps.get_model('permissions', 'UserRole')
    if UserRole.objects.filter(role__code='project_manager').exists():
        raise RuntimeError(
            'Refusing to remove the project_manager role: UserRole rows reference it '
            '(active or historical). Revert the code and keep this migration applied, '
            'or export and delete those rows on purpose first.'
        )
    Role.objects.filter(code='project_manager').delete()


class Migration(migrations.Migration):

    dependencies = [
        ('permissions', '0008_user_roles_unique_global'),
    ]

    operations = [
        migrations.RunPython(seed_project_manager_role, remove_project_manager_role),
    ]
