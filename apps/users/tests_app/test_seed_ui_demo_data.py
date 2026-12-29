"""The dummy data behind the UI baseline screenshots: e2e database only, repeatable."""
from datetime import timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock, skipUnless

from django.apps import apps as django_apps
from django.contrib.auth.models import User
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import connection
from django.test import TestCase, override_settings

from core.utils.timezone_local import business_today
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
        with mock.patch("scripts.seed_ui_demo_data.connection") as fake:
            fake.vendor = "sqlite"
            fake.settings_dict = {"NAME": "/srv/app/db.sqlite3"}
            fake.is_in_memory_db.return_value = False
            self.assert_refused()

    def assert_refused_for(self, name, base):
        with mock.patch("scripts.seed_ui_demo_data.connection") as fake, override_settings(SETTINGS_MODULE=E2E, BASE_DIR=base):
            fake.vendor = "sqlite"
            fake.settings_dict = {"NAME": name}
            fake.is_in_memory_db.return_value = False
            self.assert_refused()

    @override_settings(SETTINGS_MODULE=E2E)
    def test_refuses_a_renamed_dev_database(self):
        with TemporaryDirectory() as base:
            self.assert_refused_for(str(Path(base, "copy.sqlite3")), Path(base))

    @override_settings(SETTINGS_MODULE=E2E)
    def test_refuses_the_e2e_name_outside_the_repository(self):
        with TemporaryDirectory() as base, TemporaryDirectory() as other:
            self.assert_refused_for(str(Path(other, "db.e2e.sqlite3")), Path(base))

    @override_settings(SETTINGS_MODULE=E2E)
    def test_refuses_an_e2e_database_that_is_a_symlink_elsewhere(self):
        with TemporaryDirectory() as base:
            Path(base, "db.sqlite3").touch()
            link = Path(base, "db.e2e.sqlite3")
            link.symlink_to(Path(base, "db.sqlite3"))
            self.assert_refused_for(str(link), Path(base))

    @override_settings(SETTINGS_MODULE=E2E)
    def test_accepts_the_e2e_database_file(self):
        with TemporaryDirectory() as base:
            with mock.patch("scripts.seed_ui_demo_data.connection") as fake, \
                    override_settings(SETTINGS_MODULE=E2E, BASE_DIR=Path(base)), \
                    mock.patch("scripts.seed_ui_demo_data.call_command") as seed, \
                    mock.patch.object(Command, "_seed"):
                fake.vendor = "sqlite"
                fake.settings_dict = {"NAME": str(Path(base, "db.e2e.sqlite3"))}
                fake.is_in_memory_db.return_value = False
                Command().handle()
        seed.assert_called_once_with("seed_e2e_data", verbosity=0)


@skipUnless(connection.vendor == "sqlite", "the script refuses any database but the e2e SQLite one")
@override_settings(SETTINGS_MODULE=E2E)
class SeedUiDemoDataRerunTests(TestCase):
    def seed(self):
        call_command(Command(), verbosity=0)

    def test_a_late_failure_leaves_nothing_behind(self):
        with mock.patch.object(Command, "_extras", side_effect=RuntimeError("boom")):
            with self.assertRaises(RuntimeError):
                self.seed()
        self.assertFalse(User.objects.exists())

    def test_rerun_keeps_the_payroll_rules_and_copes_with_an_overridden_upload(self):
        self.seed()
        models = [django_apps.get_model("payroll", name) for name in (
            "PayrollTaxBracket", "PayrollContributionRate", "PayrollOvertimeCategory")]
        before = [list(model.objects.values_list("pk", flat=True)) for model in models]
        Batch = django_apps.get_model("ticket_kpi", "TicketImportBatch")
        batch = Batch.objects.first()
        Batch.objects.create(
            user=batch.user, month=batch.month, raw_file="ticket_imports/old.csv", is_overridden=True)

        self.seed()

        self.assertEqual(before, [list(m.objects.values_list("pk", flat=True)) for m in models])

    def test_leave_day_counts_follow_holidays_and_no_range_is_empty(self):
        from apps.dashboard.models.calendar import PublicHoliday
        from apps.leave_management.models import LeaveRequest, count_request_days

        today = business_today()
        monday = today - timedelta(days=today.weekday())
        for offset in range(5):
            PublicHoliday.objects.create(date=monday + timedelta(days=offset), name=f"Demo {offset}")

        self.seed()

        rows = LeaveRequest.objects.filter(reason__startswith="Demo leave")
        self.assertTrue(rows)
        for row in rows:
            self.assertGreater(row.days_counted, 0, row.start_date)
            self.assertEqual(
                row.days_counted,
                count_request_days(row.request_type, row.start_date, row.end_date), row.start_date)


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
