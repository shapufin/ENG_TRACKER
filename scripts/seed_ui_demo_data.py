"""
Fill the e2e database with rich, made-up data on top of ``seed_e2e_data``, for UI screenshots.

Every name and text here is invented. It refuses to run unless the e2e settings and database
are active, and running it again adds nothing on the same day.

It is a script, not a management command: it fills optional plugins, and code under
apps/ must not import them.

Usage (from the repository root):
    python scripts/seed_ui_demo_data.py
"""
import os
import sys
from datetime import date, time, timedelta
from pathlib import Path

import django

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    os.environ["DJANGO_SETTINGS_MODULE"] = "config.settings_e2e"
    django.setup()

from django.conf import settings
from django.contrib.auth.models import User
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction
from django.utils import timezone

from apps.dashboard.models.calendar import CalendarWorkspace
from apps.leave_management.models import LeaveRequest, count_leave_days, count_request_days
from apps.overtime.models import Client, OvertimeLog
from apps.permissions.services.role_service import assign_role
from apps.standby.models import StandbyLog
from apps.users.models import Team, TeamMembership, UserProfile
from apps.users.models.hbpr import HbprAlbanianTlAssignment
from apps.users.models.pm import PmLineManagerAssignment
from core.utils.timezone_local import business_today

# Invented on purpose; some are long to show how tables and headers cope.
NAMES = [
    ("Aurelinda-Fiorentina", "Quastelmeier-Vandersloot"), ("Brimo", "Tallowick"),
    ("Cassiopeia", "Fenwright"), ("Dorvan", "Ilkeston"),
    ("Evangelista-Marguerite", "Thornquist-Pellerman"), ("Fitzgerrold", "Umberlane"),
    ("Ginevra", "Osk"), ("Hollis", "Vantreight"), ("Isaura", "Kettlemere"), ("Jorund", "Plimsoll"),
]
LEADER_NAMES = [
    ("Katerina-Evelise", "Brumfield-Ashgrove"), ("Lazlo", "Merriwether"), ("Mireille", "Quenby"),
    ("Nikolai", "Saltonstall"), ("Ottoline", "Farrowgate"), ("Percival", "Draycott"),
    ("Rosamund", "Ebbsworth"), ("Sylvester", "Nightjar"),
]
CLIENT_NAMES = [
    "Northwind Cold-Chain Logistics and Warehousing Consortium", "Bluefen Credit Union",
    "Harrowgate Rail", "Quillon Health Network", "Marrowstone Energy Cooperative",
    "Vellum & Daughters Publishing", "Saltmarsh Port Authority", "Ostrander Robotics",
]
LONG_TEXT = (
    "Restored the nightly backup chain after the storage controller failed over twice, verified "
    "every dependent job, and wrote the follow-up notes for the client's operations desk."
)
SHORT_TEXT = "Scheduled patch window"
EMPLOYEE_STATUSES = ["pending", "approved", "approved", "rejected"]


def _text(number, label):
    return f"Demo {label} {number}: {LONG_TEXT if number % 3 == 0 else SHORT_TEXT}"


def _weekdays_back(count, start):
    """``count`` weekdays on or before ``start``, newest first."""
    days, day = [], start
    while len(days) < count:
        if day.weekday() < 5:
            days.append(day)
        day -= timedelta(days=1)
    return days


def _is_disposable(name):
    """Django's in-memory test database, or the repository's own e2e file. The final part of
    the expected path is not resolved, so an e2e file that is a link elsewhere is refused."""
    if connection.is_in_memory_db():
        return True
    return Path(name).resolve() == Path(settings.BASE_DIR).resolve() / "db.e2e.sqlite3"


def _ensure(model, lookup, defaults):
    """Create unless a row matches. Not ``get_or_create``: the e2e database keeps rows that
    earlier spec runs made, so a lookup on non-unique fields can match several."""
    return model.objects.filter(**lookup).first() or model.objects.create(**lookup, **defaults)


class Command(BaseCommand):
    help = "Add rich made-up UI data to the e2e database (screenshots only)."

    def handle(self, *args, **options):
        if (
            settings.SETTINGS_MODULE != "config.settings_e2e"
            or connection.vendor != "sqlite"
            or not _is_disposable(str(connection.settings_dict["NAME"]))
        ):
            raise CommandError("seed_ui_demo_data only runs with the e2e settings and database.")
        with transaction.atomic():
            call_command("seed_e2e_data", verbosity=0)
            self._seed()
        self.stdout.write(self.style.SUCCESS("UI demo data ready."))

    # -- people -----------------------------------------------------------------------------

    def _person(self, username, names, roles=()):
        user, created = User.objects.get_or_create(
            username=username,
            defaults={"first_name": names[0], "last_name": names[1],
                      "email": f"{username}@example.com"},
        )
        if created:
            user.set_unusable_password()
            user.save(update_fields=["password"])
        profile, _ = UserProfile.objects.get_or_create(user=user)
        if not profile.hire_date:
            profile.hire_date = date(business_today().year - 2, 1, 1)
            profile.save(update_fields=["hire_date"])
        for role in ("employee", *roles):
            assign_role(user, role)
        return user

    def _join(self, user, team, **leaders):
        TeamMembership.objects.get_or_create(
            user_profile=user.profile, team=team, defaults={"is_primary_team": True})
        for field, leader in leaders.items():
            setattr(user.profile, field, leader)
        user.profile.save(update_fields=list(leaders))

    def _seed(self):
        today = business_today()
        e2e = {u.username: u for u in User.objects.filter(username__startswith="e2e_")}
        manager, lead = e2e["e2e_tl"], e2e["e2e_tl_b"]
        team_b = Team.objects.get(code="E2E_TEAM_B")

        clients = []
        for number, client_name in enumerate(CLIENT_NAMES, 1):
            client, _ = Client.objects.get_or_create(
                code=f"DEMO{number}", defaults={"name": client_name})
            clients.append(client)

        members = []
        for number, names in enumerate(NAMES, 1):
            user = self._person(f"demo_emp_{number:02d}", names)
            self._join(user, team_b, albanian_tl=lead, italian_tl=manager)
            members.append(user)

        leaders, teams = [], [team_b]
        for number, names in enumerate(LEADER_NAMES, 1):
            leader = self._person(f"demo_lm_{number:02d}", names, roles=("albanian_tl",))
            team, _ = Team.objects.get_or_create(
                code=f"DEMO_T{number}",
                defaults={"name": f"Demo {CLIENT_NAMES[number - 1]} Squad", "team_leader": leader})
            self._join(leader, team, italian_tl=manager)
            member = self._person(f"demo_lm_member_{number:02d}", (f"Tamsin{number}", "Underhill"))
            self._join(member, team, albanian_tl=leader)
            leaders.append(leader)
            teams.append(team)
            self._pair(leader, e2e, today)

        for user in [*e2e.values(), *members]:
            user.profile.clients.add(*clients)

        own = [e2e["e2e_employee_a"], e2e["e2e_employee_c"], lead]
        for user in own:
            approver = manager if user != e2e["e2e_employee_c"] else lead
            self._time_records(user, approver, clients, today, count=12)
        for user in members:
            self._time_records(user, lead, clients, today, count=4)
        for leader in leaders:
            member = User.objects.get(username=leader.username.replace("demo_lm_", "demo_lm_member_"))
            self._time_records(leader, manager, clients, today, count=4)
            self._time_records(member, leader, clients, today, count=2)

        for team in teams:
            CalendarWorkspace.objects.get_or_create(
                code=f"CAL_{team.code}",
                defaults={"name": f"{team.name} calendar", "team": team, "is_public": False})

        people = [*e2e.values(), *members, *leaders]
        self._notifications(e2e.values())
        self._skills(people, lead)
        self._tickets([e2e["e2e_employee_a"], e2e["e2e_employee_c"], lead, *members], clients, today)
        self._scorecard(lead, [e2e["e2e_employee_c"], *members], e2e, today)
        self._meetings(lead, manager, members, leaders, team_b, today)
        self._payroll(people, today)
        self._extras(e2e, teams, clients, members)

    def _pair(self, leader, e2e, today):
        start = date(today.year - 1, 1, 1)
        PmLineManagerAssignment.objects.get_or_create(
            line_manager=leader, effective_to=None,
            defaults={"project_manager": e2e["e2e_pm"], "effective_from": start,
                      "assigned_by": e2e["e2e_admin"]})
        HbprAlbanianTlAssignment.objects.get_or_create(
            albanian_tl=leader, effective_to=None,
            defaults={"hbpr": e2e["e2e_hbpr"], "cadence": "weekly", "effective_from": start})

    # -- time records -------------------------------------------------------------------------

    def _time_records(self, user, approver, clients, today, count):
        def decision(status):
            if status == "pending":
                return {}
            fields = {"approved_by": approver, "approved_at": timezone.now()}
            if status == "rejected":
                fields["rejection_reason"] = LONG_TEXT
            return fields

        days = _weekdays_back(count, today)
        for number, day in enumerate(days, 1):
            status = EMPLOYEE_STATUSES[number % 4]
            _ensure(
                OvertimeLog, {"user": user, "description": _text(number, "overtime")},
                {"client": clients[number % len(clients)], "date": day, "hours": 2,
                          "start_time": time(18, 0), "end_time": time(20, 0),
                          "evidence_type": "ticket", "ticket_references": [f"INC{40000 + number}"],
                          "status": status, **decision(status)})
            standby = _ensure(
                StandbyLog, {"user": user, "description": _text(number, "standby")},
                {"date": day, "hours": 15, "start_time": time(17, 0),
                 "status": status, **decision(status)})
            standby.clients.add(clients[number % len(clients)])

        statuses = ["pending", "approved", "rejected", "cancelled"]
        # Upcoming and past weeks, one short request each, so the lists and calendars both fill.
        monday = today - timedelta(days=today.weekday())
        for number in range(1, count + 1):
            week = monday + timedelta(weeks=number - count // 2, days=number % 3)
            status = statuses[number % 4]
            reason = _text(number, "leave")
            if not LeaveRequest.objects.filter(user=user, reason=reason).exists():
                request_type = "sick" if number % 5 == 0 else "vacation"
                end = week + timedelta(days=1)
                while not count_leave_days(week, end):  # holidays can swallow the whole range
                    end += timedelta(days=1)
                LeaveRequest.objects.create(
                    user=user, reason=reason, start_date=week, end_date=end,
                    request_type=request_type,
                    days_counted=count_request_days(request_type, week, end),
                    status=status, submitted_at=timezone.now(), **decision(status))

    # -- the rest -----------------------------------------------------------------------------

    def _notifications(self, users):
        from plugins.notifications.models import Notification

        for user in users:
            for number in range(1, 11):
                _ensure(
                    Notification, {"user": user, "title": f"Demo notice {number}"},
                    {"message": _text(number, "notice"), "is_read": number % 2 == 0})

    def _skills(self, people, lead):
        from plugins.skills.models import Skill, SkillCategory, UserSkill

        category, _ = SkillCategory.objects.get_or_create(
            code="demo_platform",
            defaults={"name": "Demo platform operations and recovery engineering"})
        skills = []
        for number, title in enumerate(
                ["Backup orchestration", "Restore rehearsal", "Linux administration", "Scripting",
                 "Storage area networks", "Incident communication", "Virtualisation",
                 "Disaster recovery planning and cross-site failover rehearsal"], 1):
            skill, _ = Skill.objects.get_or_create(
                code=f"demo_skill_{number}", defaults={"category": category, "name": title})
            skills.append(skill)
        for offset, user in enumerate(people):
            for number, skill in enumerate(skills):
                UserSkill.objects.get_or_create(
                    user=user, skill=skill,
                    defaults={"level": (offset + number) % 5 + 1, "last_updated_by": lead})

    def _tickets(self, users, clients, today):
        from plugins.ticket_kpi.analytics import compute_monthly_kpi
        from plugins.ticket_kpi.models import NormalizedTicket, TicketImportBatch

        months, month = [], today.replace(day=1)
        for _ in range(3):
            months.append(month)
            month = (month - timedelta(days=1)).replace(day=1)
        for user in users:
            for month in months:
                if TicketImportBatch.objects.filter(
                        user=user, month=month, is_overridden=False).exists():
                    continue
                batch = TicketImportBatch.objects.create(
                    user=user, month=month, uploaded_by=user,
                    raw_file="ticket_imports/demo.csv", record_count=10)
                batch.clients.set(clients[:2])
                opened = timezone.now().replace(year=month.year, month=month.month, day=1)
                NormalizedTicket.objects.bulk_create([
                    NormalizedTicket(
                        batch=batch, row_index=row, ticket_id=f"DEMO{month:%y%m}{row:03d}",
                        title=_text(row, "ticket"), status="Closed" if row % 4 else "Open",
                        priority=f"P{row % 4 + 1}", category=["Backup", "Restore", "Access"][row % 3],
                        created_at=opened, time_to_resolution_hours=row + 1.5)
                    for row in range(10)
                ])
                compute_monthly_kpi(user, month)

    def _scorecard(self, lead, members, e2e, today):
        from plugins.tl_scorecard import models as card

        pairs = [(lead, member) for member in members]
        pairs += [(e2e["e2e_tl"], e2e["e2e_employee_a"])] * 8
        for number, (leader, member) in enumerate(pairs, 1):
            day = today - timedelta(days=number)
            by = {"recorded_by": leader, "notes": _text(number, "record")}
            _ensure(card.IdleFlag, dict(employee=member, flagged_on=day),
                    {"flagged_by": leader, "productivity_task": LONG_TEXT, **by})
            _ensure(card.Absence, dict(employee=member, absence_date=day),
                    {"flagged_by": leader, "reason": "Unplanned absence", **by})
            _ensure(card.PromotionFlag, dict(employee=member, nominated_on=day),
                    {"nominated_by": leader, "notes": _text(number, "nomination")})
            _ensure(card.PIPRecord, dict(employee=member, start_date=day),
                    {"tl": leader, "status": "draft", "shared_notes": LONG_TEXT, **by})
            _ensure(card.ReviewDelivery, dict(leader=leader, delivered_on=day),
                    {"period": f"{day:%Y-%m}", "recipient": "Operations stakeholders", **by})
            card.EPRCycle.objects.get_or_create(user=member, year=today.year)

    def _meetings(self, lead, manager, members, leaders, team_b, today):
        from plugins.tl_scorecard import meeting_live
        from plugins.tl_scorecard.models import Meeting

        history = [(lead, member, "one_on_one", team_b) for member in members]
        mine = User.objects.get(username="e2e_employee_c")
        history += [(lead, mine, "one_on_one", team_b)] * 9
        history += [(manager, leader, "one_on_one", None) for leader in leaders]
        history += [(lead, manager, "tl_sync", None)] * 8
        history += [(lead, None, "team_meeting", team_b)] * 8
        for number, (organizer, other, kind, team) in enumerate(history, 1):
            day = today - timedelta(days=7 + number)
            _ensure(
                Meeting,
                {"organizer": organizer, "counterparty": other, "meeting_type": kind, "occurred_on": day},
                {"team": team, "recorded_by": organizer, "shared_summary": _text(number, "summary"),
                          "shared_at": timezone.now(), "notes": LONG_TEXT})
        # Template meetings, so the live editor route has something to open.
        for member in members[:3]:
            if not Meeting.objects.filter(
                    organizer=lead, counterparty=member, template_version__gte=1).exists():
                meeting_live.start(lead, meeting_type="one_on_one", employee=member)
        if not Meeting.objects.filter(
                organizer=lead, meeting_type="team_meeting", template_version__gte=1).exists():
            meeting_live.start(lead, meeting_type="team_meeting")

    def _payroll(self, people, today):
        from plugins.payroll.models import PayrollRuleSet, WageAssignment
        from plugins.payroll.services.payroll_service import create_automatic_draft_run

        # The command rebuilds the rule set's rows, so only a database without it gets one.
        if not PayrollRuleSet.objects.filter(code="AL_2026_BOSHTI_REFERENCE").exists():
            call_command("seed_payroll_rules", verbosity=0)
        call_command("seed_payroll_calendar", verbosity=0)
        for number, user in enumerate(people):
            WageAssignment.objects.get_or_create(
                user=user, effective_from=date(today.year - 1, 1, 1),
                defaults={"gross_monthly_wage": 90000 + number * 1500, "note": "Demo wage"})
        year, month = today.year, today.month
        for _ in range(9):
            create_automatic_draft_run(year, month)
            year, month = (year, month - 1) if month > 1 else (year - 1, 12)

    def _extras(self, e2e, teams, clients, members):
        from plugins.control_room.models import ControlRoomAccess, ControlRoomTeamScope
        from plugins.onboarding.models import Folder

        access, _ = ControlRoomAccess.objects.get_or_create(user=e2e["e2e_cr"])
        for user in members[:8]:
            ControlRoomAccess.objects.get_or_create(user=user)
        for team in teams:
            ControlRoomTeamScope.objects.get_or_create(access=access, team=team)
        for client in clients:
            for number in range(1, 9):
                _ensure(Folder, {"client": client, "parent": None,
                                 "name": f"Demo runbooks and handover notes {number}"}, {})


if __name__ == "__main__":
    Command().handle()
