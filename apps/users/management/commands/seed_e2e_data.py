"""
Seed deterministic E2E test data (users, team, and client).

Creates Employee A/B, TL, HR, Admin, and TL+HR users with fixed test-only
credentials, plus the team/client relationships needed by role-aware
Playwright tests. Idempotent — safe to run repeatedly; existing records are
reused and unrelated users are never modified.

Usage:
    python manage.py seed_e2e_data
"""

from django.contrib.auth.models import User
from django.core.management.base import BaseCommand, CommandError
from django.db import connection
from datetime import date


from apps.dashboard.models.calendar import CalendarWorkspace
from apps.leave_management.models import GlobalSettings, LeaveBalance
from apps.overtime.models import Client, OvertimeLog
from apps.permissions.models import Role
from apps.permissions.services.role_service import assign_role
from apps.users.models import Team, TeamMembership, UserProfile
from apps.users.models.mfa import UserMFA
from core.utils.timezone_local import business_today

E2E_PASSWORD = "e2e_pass_2026"
E2E_USERS = [
    {
        "username": "e2e_employee_a",
        "email": "e2e_a@example.com",
        "first_name": "E2E",
        "last_name": "EmployeeA",
    },
    {
        "username": "e2e_employee_b",
        "email": "e2e_b@example.com",
        "first_name": "E2E",
        "last_name": "EmployeeB",
    },
    {
        "username": "e2e_tl",
        "email": "e2e_tl@example.com",
        "first_name": "E2E",
        "last_name": "TeamLeader",
        "is_italian_tl_role": True,
    },
    {
        "username": "e2e_hr",
        "email": "e2e_hr@example.com",
        "first_name": "E2E",
        "last_name": "HR",
        "is_hr_user": True,
    },
    {
        "username": "e2e_admin",
        "email": "e2e_admin@example.com",
        "first_name": "E2E",
        "last_name": "Admin",
        "is_staff": True,
    },
    {
        "username": "e2e_tl_hr",
        "email": "e2e_tl_hr@example.com",
        "first_name": "E2E",
        "last_name": "TLHR",
        "is_italian_tl_role": True,
        "is_hr_user": True,
    },
    # Added for the role-workflow suite (kept after the originals so the
    # existing specs' fixtures are unchanged):
    {
        "username": "e2e_super",
        "email": "e2e_super@example.com",
        "first_name": "E2E",
        "last_name": "Superuser",
        "is_staff": True,
        "is_superuser": True,
    },
    {
        "username": "e2e_cr",
        "email": "e2e_cr@example.com",
        "first_name": "E2E",
        "last_name": "ControlRoom",
        "extra_roles": ["cr_admin"],
    },
    {
        "username": "e2e_tl_b",
        "email": "e2e_tl_b@example.com",
        "first_name": "E2E",
        "last_name": "TeamLeaderB",
        "is_albanian_tl_role": True,
    },
    {
        "username": "e2e_employee_c",
        "email": "e2e_c@example.com",
        "first_name": "E2E",
        "last_name": "EmployeeC",
    },
    {
        "username": "e2e_hbpr",
        "email": "e2e_hbpr@example.com",
        "first_name": "E2E",
        "last_name": "HBPR",
        "extra_roles": ["hbpr"],
    },
    {
        "username": "e2e_pm",
        "email": "e2e_pm@example.com",
        "first_name": "E2E",
        "last_name": "ProjectManager",
        "extra_roles": ["project_manager"],
    },
]

E2E_TEAM = {"name": "E2E Test Team", "code": "E2E_TEAM"}
E2E_TEAM_B = {"name": "E2E Test Team B", "code": "E2E_TEAM_B"}
E2E_CLIENT = {"name": "E2E Test Client", "code": "E2E", "is_active": True}
E2E_CALENDAR = {"name": "E2E Team Calendar", "code": "E2E_CAL"}


class Command(BaseCommand):
    help = "Seed deterministic E2E users, team relationships, and client for Playwright."

    def handle(self, *args, **options):
        # The fixture creates a staff user with a published password, so it must
        # never touch a real database. e2e/dev run on SQLite; production does not.
        if connection.vendor != "sqlite":
            raise CommandError(
                "seed_e2e_data only runs against a SQLite database (e2e/dev)."
            )
        # Idempotent, so the fixture works whether or not the role migration ran.
        Role.objects.get_or_create(
            code="hbpr", defaults={"name": "HR Business Partner (Italy)"}
        )
        Role.objects.get_or_create(
            code="project_manager", defaults={"name": "Project Manager"}
        )
        users = {}
        for cfg in E2E_USERS:
            defaults = {
                "email": cfg["email"],
                "first_name": cfg["first_name"],
                "last_name": cfg["last_name"],
                "is_active": True,
                "is_staff": cfg.get("is_staff", False),
            }
            user, _ = User.objects.get_or_create(
                username=cfg["username"], defaults=defaults
            )
            user.email = cfg["email"]
            user.first_name = cfg["first_name"]
            user.last_name = cfg["last_name"]
            user.is_active = True
            user.is_staff = cfg.get("is_staff", False)
            user.is_superuser = cfg.get("is_superuser", False)
            user.set_password(E2E_PASSWORD)
            user.save()

            UserProfile.objects.get_or_create(user=user)
            assign_role(user, "employee")
            for extra_role in cfg.get("extra_roles", []):
                assign_role(user, extra_role)
            if cfg.get("is_staff") and not cfg.get("is_superuser"):
                assign_role(user, "admin")
            if cfg.get("is_hr_user"):
                assign_role(user, "hr")
            if cfg.get("is_italian_tl_role"):
                assign_role(user, "italian_tl")
            if cfg.get("is_albanian_tl_role"):
                assign_role(user, "albanian_tl")
            users[cfg["username"]] = user

        # MFA enrolment survives a re-seed, and an enrolled fixture user makes
        # /api/auth/token/ answer without an access token — every later spec then
        # fails with "Token is invalid" (found 2026-10-26: e2e_employee_c had been
        # left enrolled, which broke role-workflows' overtime step). The fixture
        # must be deterministic, so clear it for the seeded users only.
        UserMFA.objects.filter(user__username__in=[cfg["username"] for cfg in E2E_USERS]).delete()
        for user in users.values():
            if user.profile.mfa_required:
                user.profile.mfa_required = False
                user.profile.save(update_fields=["mfa_required"])
        global_settings, _ = GlobalSettings.objects.get_or_create(pk=1)
        if global_settings.mfa_required:
            global_settings.mfa_required = False
            global_settings.save(update_fields=["mfa_required"])

        team, _ = Team.objects.get_or_create(
            code=E2E_TEAM["code"], defaults={"name": E2E_TEAM["name"]}
        )
        team.name = E2E_TEAM["name"]
        team.team_leader = users["e2e_tl"]
        team.save(update_fields=["name", "team_leader"])

        # TL+HR is also a team member so the multi-role fixture has both
        # explicit TL role and normal team visibility.
        for username in ("e2e_employee_a", "e2e_employee_b", "e2e_tl", "e2e_tl_hr"):
            profile = users[username].profile
            TeamMembership.objects.get_or_create(
                user_profile=profile,
                team=team,
                defaults={"is_primary_team": username != "e2e_tl"},
            )

        # Direct TL assignment makes the employee-management relationship
        # deterministic even if team membership behavior changes.
        for username in ("e2e_employee_a", "e2e_employee_b"):
            profile = users[username].profile
            profile.italian_tl = users["e2e_tl"]
            profile.save(update_fields=["italian_tl"])

        # Second, independent team (Line Manager) so scoping tests can prove one
        # TL never sees the other team's people.
        team_b, _ = Team.objects.get_or_create(
            code=E2E_TEAM_B["code"], defaults={"name": E2E_TEAM_B["name"]}
        )
        team_b.name = E2E_TEAM_B["name"]
        team_b.team_leader = users["e2e_tl_b"]
        team_b.save(update_fields=["name", "team_leader"])
        for username in ("e2e_employee_c", "e2e_tl_b"):
            TeamMembership.objects.get_or_create(
                user_profile=users[username].profile,
                team=team_b,
                defaults={"is_primary_team": username != "e2e_tl_b"},
            )
        employee_c = users["e2e_employee_c"].profile
        employee_c.albanian_tl = users["e2e_tl_b"]
        employee_c.save(update_fields=["albanian_tl"])
        # The live org chart is Manager -> Line Manager -> employees; hang Team B's leader
        # under Team A's so the chart has real depth (expand/collapse, scoped chains).
        tl_b = users["e2e_tl_b"].profile
        tl_b.italian_tl = users["e2e_tl"]
        tl_b.save(update_fields=["italian_tl"])

        # Explicit HBPR ↔ Line Manager assignment — the single source of truth
        # for HBPR scope since 2026-10-01. e2e_hbpr partners with e2e_tl_b;
        # the Manager is deliberately NOT in scope any more.
        from apps.users.models.hbpr import HbprAlbanianTlAssignment

        if not HbprAlbanianTlAssignment.objects.filter(
            albanian_tl=users["e2e_tl_b"], effective_to__isnull=True
        ).exists():
            HbprAlbanianTlAssignment.objects.create(
                hbpr=users["e2e_hbpr"],
                albanian_tl=users["e2e_tl_b"],
                cadence="weekly",
                effective_from=date(business_today().year - 1, 1, 1),
            )

        from apps.users.models.pm import PmLineManagerAssignment

        if not PmLineManagerAssignment.objects.filter(
            line_manager=users["e2e_tl_b"], effective_to__isnull=True
        ).exists():
            PmLineManagerAssignment.objects.create(
                project_manager=users["e2e_pm"],
                line_manager=users["e2e_tl_b"],
                effective_from=date(business_today().year - 1, 1, 1),
                assigned_by=users["e2e_admin"],
            )

        client, client_created = Client.objects.get_or_create(
            code=E2E_CLIENT["code"],
            defaults={
                "name": E2E_CLIENT["name"],
                "is_active": E2E_CLIENT["is_active"],
            },
        )
        client.name = E2E_CLIENT["name"]
        client.is_active = E2E_CLIENT["is_active"]
        client.save(update_fields=["name", "is_active"])

        # Past-month pending overtime for the monthly-lock specs. The API refuses to
        # create entries once a month is closed (after the cutoff day, the 5th), so these cannot be made
        # through it at test time; seed a few so a retry still finds an unused one.
        today = business_today()
        past_year, past_month = (today.year, today.month - 1) if today.month > 1 else (today.year - 1, 12)
        for n in range(1, 7):
            OvertimeLog.objects.get_or_create(
                user=users["e2e_employee_a"],
                client=client,
                date=date(past_year, past_month, 10),
                description=f"e2e seed past-month {n}",
                defaults={"hours": 2},
            )

        # Calendar workspace linked to the E2E team so calendar E2E tests
        # can exercise the full authenticated calendar workflow.
        calendar, calendar_created = CalendarWorkspace.objects.get_or_create(
            code=E2E_CALENDAR["code"],
            defaults={"name": E2E_CALENDAR["name"], "team": team},
        )
        calendar.name = E2E_CALENDAR["name"]
        calendar.team = team
        calendar.save(update_fields=["name", "team"])

        # Long-tenured staff: vacation accrues 1.83 days/month from the hire date
        # (capped at 12 months), and an unset hire date would default to "today" on
        # the first leave request, leaving only ~2 requestable days.
        hire_date = date(business_today().year - 2, 1, 1)
        for user in users.values():
            profile = user.profile
            profile.clients.add(client)
            profile.hire_date = hire_date
            profile.save(update_fields=["hire_date"])
            LeaveBalance.objects.update_or_create(
                user=user,
                leave_type="vacation",
                year=business_today().year,
                is_carry_over=False,
                defaults={
                    "total_days": 22,
                    "used_days": 0,
                    "pending_days": 0,
                    "accrual_start_date": hire_date,
                },
            )

        self.stdout.write(
            self.style.SUCCESS(
                f"E2E seed complete: {len(users)} users, "
                f"team={team.code}, client={'created' if client_created else 'exists'}, "
                f"calendar={'created' if calendar_created else 'exists'}."
            )
        )
