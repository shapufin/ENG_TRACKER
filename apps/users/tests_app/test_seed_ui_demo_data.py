"""The dummy data behind the UI baseline screenshots: e2e database only, repeatable."""
from unittest import skipUnless

from django.apps import apps as django_apps
from django.contrib.auth.models import User
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import connection
from django.test import TestCase, override_settings

from scripts.seed_ui_demo_data import Command

E2E = "config.settings_e2e"


class SeedUiDemoDataGuardTests(TestCase):
    def assert_refused(self):
        with self.assertRaisesRegex(CommandError, "e2e"):
            call_command(Command(), verbosity=0)
        self.assertFalse(User.objects.exists())

    @override_settings(SETTINGS_MODULE="config.settings")
    def test_refuses_other_settings(self):
        self.assert_refused()

    @override_settings(SETTINGS_MODULE=E2E)
    def test_refuses_the_dev_database_even_under_e2e_settings(self):
        from unittest import mock

        with mock.patch("scripts.seed_ui_demo_data.connection") as fake:
            fake.vendor = "sqlite"
            fake.settings_dict = {"NAME": "/srv/app/db.sqlite3"}
            self.assert_refused()


@skipUnless(connection.vendor == "sqlite", "the script refuses any database but the e2e SQLite one")
@override_settings(SETTINGS_MODULE=E2E)
class SeedUiDemoDataTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        with override_settings(SETTINGS_MODULE=E2E):
            call_command(Command(), verbosity=0)

    def counts(self):
        from apps.leave_management.models import LeaveRequest
        from apps.overtime.models import OvertimeLog
        from apps.standby.models import StandbyLog
        from apps.users.models.hbpr import HbprAlbanianTlAssignment
        from apps.users.models.pm import PmLineManagerAssignment
        Notification = django_apps.get_model("notifications", "Notification")
        PayrollRun = django_apps.get_model("payroll", "PayrollRun")
        PayrollRunEntry = django_apps.get_model("payroll", "PayrollRunEntry")
        WageAssignment = django_apps.get_model("payroll", "WageAssignment")
        UserSkill = django_apps.get_model("skills", "UserSkill")
        MonthlyKPI = django_apps.get_model("ticket_kpi", "MonthlyKPI")
        NormalizedTicket = django_apps.get_model("ticket_kpi", "NormalizedTicket")
        Meeting = django_apps.get_model("tl_scorecard", "Meeting")

        return {
            model.__name__: model.objects.count()
            for model in (
                User, LeaveRequest, OvertimeLog, StandbyLog, HbprAlbanianTlAssignment,
                PmLineManagerAssignment, Notification, PayrollRun, PayrollRunEntry,
                WageAssignment, UserSkill, MonthlyKPI, NormalizedTicket, Meeting,
            )
        }

    def test_every_role_has_at_least_eight_rows(self):
        from apps.leave_management.models import LeaveRequest
        from apps.overtime.models import OvertimeLog
        from apps.standby.models import StandbyLog

        me = User.objects.get(username="e2e_employee_a")
        for model in (OvertimeLog, StandbyLog, LeaveRequest):
            self.assertGreaterEqual(model.objects.filter(user=me).count(), 8, model.__name__)
            team = model.objects.filter(user__profile__albanian_tl__username="e2e_tl_b")
            self.assertGreaterEqual(team.count(), 8, model.__name__)
        self.assertEqual(
            set(LeaveRequest.objects.filter(user=me).values_list("status", flat=True)),
            {"pending", "approved", "rejected", "cancelled"},
        )
        counts = self.counts()
        for name in ("HbprAlbanianTlAssignment", "PmLineManagerAssignment", "PayrollRun", "Meeting"):
            self.assertGreaterEqual(counts[name], 8, name)

    def test_second_run_adds_nothing(self):
        before = self.counts()
        call_command(Command(), verbosity=0)
        self.assertEqual(before, self.counts())
