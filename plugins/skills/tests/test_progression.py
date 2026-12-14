"""Tests for the skill progression step series (services/progression.py)."""
from datetime import date, datetime, timedelta, timezone as dt_timezone

from django.contrib.auth.models import User
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext

from core.utils.timezone_local import business_tz, clear_business_tz_cache
from plugins.skills import signals  # noqa: F401  (connect history signals)
from plugins.skills.models import Skill, SkillCategory, SkillRatingHistory, UserSkill
from plugins.skills.services import progression
from plugins.skills.services.progression import MAX_MONTHS, build_progression


def utc(y, m, d, hh=12):
    return datetime(y, m, d, hh, 0, tzinfo=dt_timezone.utc)


class PersonalSkillTimelineTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = User.objects.create_user(username="pat")
        category = SkillCategory.objects.create(name="Backend", code="backend")
        cls.skill = Skill.objects.create(category=category, name="Python", code="python")

    def record(self, when, old_level, new_level):
        row = SkillRatingHistory.objects.create(
            user=self.user, skill=self.skill, old_level=old_level, new_level=new_level,
            changed_by=self.user, source="self",
        )
        SkillRatingHistory.objects.filter(pk=row.pk).update(changed_at=when)
        return row.pk

    def timeline(self, months=3, now=None):
        clear_business_tz_cache()
        self.addCleanup(clear_business_tz_cache)
        business_tz()  # Warm the shared business-timezone setting before counting history queries.
        with self.assertNumQueries(1):
            return progression.build_personal_skill_timeline(
                self.user.pk, self.skill.pk, months, now or utc(2026, 3, 15)
            )

    def test_unknown_before_first_observation_and_current_month_to_date(self):
        self.record(utc(2026, 2, 6), None, 3)
        result = self.timeline()
        january, february, march = result["points"]
        self.assertIsNone(result["anchor"])
        self.assertEqual(january, {
            "month": "2026-01-01", "state": "unknown", "observed_level": None,
            "observed_at": None, "carried": False, "is_complete": True,
            "is_to_date": False, "exclusive_endpoint": "2026-02-01T00:00:00+01:00",
        })
        self.assertEqual(february["state"], "observed")
        self.assertEqual(march["state"], "carried")
        self.assertTrue(march["carried"])
        self.assertEqual(march["observed_at"], "2026-02-06T13:00:00+01:00")
        self.assertFalse(march["is_complete"])
        self.assertTrue(march["is_to_date"])
        as_of = datetime.fromisoformat(result["as_of_timestamp"])
        # The current point includes events recorded exactly at the as-of timestamp.
        self.assertEqual(march["exclusive_endpoint"], (as_of + timedelta(microseconds=1)).isoformat())
        self.assertEqual(result["as_of_date"], "2026-03-15")

    def test_to_date_endpoint_follows_an_event_at_the_repeated_local_hour(self):
        as_of = datetime(2026, 10, 25, 1, 30, tzinfo=dt_timezone.utc)
        self.record(as_of, None, 3)
        result = self.timeline(now=as_of)

        point = result["points"][-1]
        self.assertEqual(point["observed_at"], result["as_of_timestamp"])
        self.assertEqual(
            datetime.fromisoformat(point["exclusive_endpoint"]),
            as_of + timedelta(microseconds=1),
        )

    def test_latest_pre_window_anchor_is_carried_and_not_listed_as_an_event(self):
        self.record(utc(2025, 11, 10), None, 1)
        self.record(utc(2025, 12, 10), 1, 2)
        result = self.timeline()
        self.assertEqual(result["anchor"], {
            "level": 2, "changed_at": "2025-12-10T13:00:00+01:00", "state": "observed",
        })
        for point in result["points"]:
            self.assertEqual(point["state"], "carried")
            self.assertEqual(point["observed_level"], 2)
            self.assertEqual(point["observed_at"], result["anchor"]["changed_at"])
        self.assertEqual(result["events"], [])
        self.assertEqual(result["current_level"], 2)

    def test_deletion_and_recreation_leave_a_gap(self):
        self.record(utc(2026, 1, 5), None, 2)
        removed = self.record(utc(2026, 2, 5), 2, None)
        recreated = self.record(utc(2026, 3, 5), None, 4)
        result = self.timeline()
        self.assertEqual([p["state"] for p in result["points"]], ["observed", "removed", "observed"])
        self.assertIsNone(result["points"][1]["observed_level"])
        self.assertFalse(result["points"][1]["carried"])
        self.assertEqual(result["points"][1]["observed_at"], "2026-02-05T13:00:00+01:00")
        self.assertEqual(result["events"][0]["id"], recreated)
        self.assertEqual(result["events"][1]["id"], removed)
        self.assertEqual(result["events"][1]["kind"], "removed")
        self.assertEqual(result["current_level"], 4)

    def test_removed_anchor_does_not_carry_last_rating(self):
        self.record(utc(2025, 11, 10), None, 2)
        self.record(utc(2025, 12, 10), 2, None)
        result = self.timeline()
        self.assertEqual(result["anchor"]["state"], "removed")
        self.assertIsNone(result["anchor"]["level"])
        self.assertIsNone(result["current_level"])
        self.assertEqual([p["state"] for p in result["points"]], ["removed"] * 3)

    def test_tirane_boundary_tie_break_and_request_time_ceiling(self):
        boundary = utc(2026, 1, 31, 23)
        first = self.record(boundary, None, 2)
        latest = self.record(boundary, 2, 4)
        self.record(utc(2026, 2, 1, 18), 4, 5)
        result = self.timeline(2, utc(2026, 2, 1))
        self.assertEqual(result["current_level"], 4)
        self.assertEqual(result["points"][0]["state"], "unknown")
        self.assertEqual(result["points"][1]["observed_level"], 4)
        self.assertEqual(result["events"], [
            {
                "id": latest, "old_level": 2, "new_level": 4, "kind": "gain",
                "source": "self", "changed_by_name": "pat",
                "changed_at": "2026-02-01T00:00:00+01:00", "business_date": "2026-02-01",
            },
            {
                "id": first, "old_level": None, "new_level": 2, "kind": "added",
                "source": "self", "changed_by_name": "pat",
                "changed_at": "2026-02-01T00:00:00+01:00", "business_date": "2026-02-01",
            },
        ])
        at_boundary = self.timeline(2, boundary)
        self.assertEqual(at_boundary["as_of_date"], "2026-02-01")
        self.assertEqual(at_boundary["current_level"], 4)

    def test_supported_month_counts_and_invalid_bounds(self):
        for months in (2, 12):
            with self.subTest(months=months):
                result = self.timeline(months)
                self.assertEqual(result["months_count"], months)
                self.assertEqual(len(result["points"]), months)
        for months in (1, 13, 2.5, None):
            with self.subTest(months=months), self.assertRaises(ValueError), self.assertNumQueries(0):
                progression.build_personal_skill_timeline(self.user.pk, self.skill.pk, months)


class ProgressionTestCase(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="pat", password="x")
        self.cat = SkillCategory.objects.create(name="Backend", code="backend")
        self.python = Skill.objects.create(category=self.cat, name="Python", code="python")
        self.sql = Skill.objects.create(category=self.cat, name="SQL", code="sql")

    def backdate(self, row, when):
        SkillRatingHistory.objects.filter(pk=row.pk).update(changed_at=when)

    def rate(self, skill, level, when):
        us, _ = UserSkill.objects.update_or_create(
            user=self.user, skill=skill,
            defaults={"level": level, "last_updated_by": self.user},
        )
        row = SkillRatingHistory.objects.filter(user_skill=us).order_by("-id").first()
        self.backdate(row, when)
        return us

    def run_progression(self, start=date(2026, 1, 1), end=date(2026, 3, 31)):
        return build_progression([self.user.id], start, end)

    def member(self, result):
        return result["members"][0]

    def monthly(self, skill_id, result):
        skill = next(s for s in self.member(result)["skills"] if s["skill_id"] == skill_id)
        return {row["month"]: row["level"] for row in skill["monthly"]}

    def test_level_changed_on_last_day_counts_in_that_month(self):
        self.rate(self.python, 2, utc(2026, 1, 15))
        self.rate(self.python, 4, utc(2026, 2, 28, 22))  # 23:00 Europe/Tirane on 28 Feb
        levels = self.monthly(self.python.id, self.run_progression())
        self.assertEqual(levels["2026-01-01"], 2)
        self.assertEqual(levels["2026-02-01"], 4)
        self.assertEqual(levels["2026-03-01"], 4)

    def test_delete_row_ends_series_without_carry_forward(self):
        us = self.rate(self.python, 3, utc(2026, 1, 10))
        deleted_at = utc(2026, 2, 10)
        us.delete()
        row = SkillRatingHistory.objects.filter(
            user_id=self.user.id, skill_id=self.python.id, new_level__isnull=True
        ).first()
        self.backdate(row, deleted_at)
        levels = self.monthly(self.python.id, self.run_progression())
        self.assertEqual(levels["2026-01-01"], 3)
        self.assertIsNone(levels["2026-02-01"])
        self.assertIsNone(levels["2026-03-01"])

    def test_no_backfill_before_first_rating(self):
        self.rate(self.python, 3, utc(2026, 2, 10))
        result = self.run_progression()
        levels = self.monthly(self.python.id, result)
        self.assertIsNone(levels["2026-01-01"])
        self.assertEqual(self.member(result)["first_rating_date"], "2026-02-10")

    def test_gains_and_drops_count_only_changes_inside_the_period(self):
        self.rate(self.python, 2, utc(2025, 12, 1))   # before period: ignored
        self.rate(self.python, 4, utc(2026, 1, 5))    # gain
        self.rate(self.python, 3, utc(2026, 2, 5))    # drop
        self.rate(self.sql, 1, utc(2026, 2, 6))       # first rating: neither gain nor drop
        result = self.run_progression()
        self.assertEqual(self.member(result)["gains"], 1)
        self.assertEqual(self.member(result)["drops"], 1)

    def test_certified_counts_current_certificates_dated_inside_period(self):
        us = self.rate(self.python, 5, utc(2026, 1, 5))
        UserSkill.objects.filter(pk=us.pk).update(certified_on=date(2026, 2, 14))
        self.rate(self.sql, 5, utc(2026, 1, 5))
        UserSkill.objects.filter(user=self.user, skill=self.sql).update(certified_on=date(2025, 6, 1))
        result = self.run_progression()
        self.assertEqual(self.member(result)["certified"], 1)
        self.assertEqual(result["summary"]["certified"], 1)

    def test_summary_equals_sum_of_member_rows(self):
        self.rate(self.python, 2, utc(2026, 1, 5))
        self.rate(self.python, 4, utc(2026, 2, 5))
        result = self.run_progression()
        self.assertEqual(result["summary"]["gains"], sum(m["gains"] for m in result["members"]))
        self.assertEqual(result["summary"]["drops"], sum(m["drops"] for m in result["members"]))
        self.assertEqual(result["summary"]["member_count"], len(result["members"]))

    def test_sample_is_not_taken_after_period_end(self):
        self.rate(self.python, 4, utc(2026, 1, 20))
        result = build_progression([self.user.id], date(2026, 1, 1), date(2026, 1, 15),
                                   today=date(2026, 12, 10))
        # The rating is after the period end, so the skill has no series in this period at all.
        self.assertEqual(self.member(result)["skills"], [])
        self.assertEqual(self.member(result)["gains"], 0)

    def test_months_after_today_are_unrated(self):
        self.rate(self.python, 3, utc(2026, 1, 10))
        result = build_progression([self.user.id], date(2026, 1, 1), date(2026, 12, 31),
                                   today=date(2026, 3, 10))
        levels = self.monthly(self.python.id, result)
        self.assertEqual(levels["2026-03-01"], 3)
        self.assertIsNone(levels["2026-04-01"])

    def test_period_longer_than_cap_is_rejected(self):
        self.assertEqual(MAX_MONTHS, 12)
        with self.assertRaises(ValueError):
            build_progression([self.user.id], date(2025, 1, 1), date(2026, 3, 31))

    def test_utc_crossover_is_counted_in_the_local_month(self):
        self.rate(self.python, 2, utc(2026, 1, 5))
        self.rate(self.python, 4, utc(2026, 1, 31, 23))  # 1 Feb 00:00 in Europe/Tirane
        jan = self.run_progression(date(2026, 1, 1), date(2026, 1, 31))
        self.assertEqual(self.monthly(self.python.id, jan)["2026-01-01"], 2)
        self.assertEqual(self.member(jan)["gains"], 0)
        feb = self.run_progression(date(2026, 1, 1), date(2026, 2, 28))
        self.assertEqual(self.monthly(self.python.id, feb)["2026-02-01"], 4)
        self.assertEqual(self.member(feb)["gains"], 1)

    def test_summary_sums_several_members(self):
        other = User.objects.create_user(username="ruth", password="x")
        self.rate(self.python, 2, utc(2026, 1, 5))
        self.rate(self.python, 4, utc(2026, 2, 5))
        us = UserSkill.objects.create(user=other, skill=self.sql, level=1, last_updated_by=other)
        SkillRatingHistory.objects.filter(user_skill=us).update(changed_at=utc(2026, 1, 6))
        us.level = 3
        us.last_updated_by = other
        us.save()
        row = SkillRatingHistory.objects.filter(user_skill=us).order_by("-id").first()
        SkillRatingHistory.objects.filter(pk=row.pk).update(changed_at=utc(2026, 2, 6))
        result = build_progression([self.user.id, other.id], date(2026, 1, 1), date(2026, 3, 31),
                                   today=date(2026, 12, 10))
        self.assertEqual(result["summary"]["gains"], 2)
        self.assertEqual(result["summary"]["member_count"], 2)
        self.assertEqual(result["summary"]["gains"], sum(m["gains"] for m in result["members"]))

    def test_query_count_does_not_grow_with_members(self):
        self.rate(self.python, 2, utc(2026, 1, 5))
        period = (date(2026, 1, 1), date(2026, 3, 31))
        build_progression([self.user.id], *period, today=date(2026, 12, 10))  # warm caches
        extra = []
        for i in range(3):
            other = User.objects.create_user(username=f"many{i}", password="x")
            us = UserSkill.objects.create(user=other, skill=self.sql, level=3, last_updated_by=other)
            SkillRatingHistory.objects.filter(user_skill=us).update(changed_at=utc(2026, 2, 1))
            extra.append(other.id)
        with CaptureQueriesContext(connection) as one:
            build_progression([self.user.id], *period, today=date(2026, 12, 10))
        with CaptureQueriesContext(connection) as many:
            build_progression([self.user.id, *extra], *period, today=date(2026, 12, 10))
        self.assertEqual(len(one), len(many))

    def test_first_rating_only_after_the_period_is_not_a_skill_of_the_period(self):
        other = User.objects.create_user(username="late", password="x")
        us = UserSkill.objects.create(user=other, skill=self.sql, level=2, last_updated_by=other)
        row = SkillRatingHistory.objects.filter(user_skill=us).order_by("-id").first()
        SkillRatingHistory.objects.filter(pk=row.pk).update(changed_at=utc(2026, 1, 31, 23))
        result = build_progression([other.id], date(2026, 1, 1), date(2026, 1, 31),
                                   today=date(2026, 12, 10))
        self.assertEqual(result["members"][0]["skills"], [])
        self.assertIsNone(result["members"][0]["first_rating_date"])

    def test_events_list_changes_after_baseline_newest_first(self):
        self.rate(self.python, 2, utc(2026, 1, 5))    # baseline
        self.rate(self.python, 4, utc(2026, 1, 20))   # gain
        self.rate(self.python, 3, utc(2026, 2, 5))    # drop
        events = self.member(self.run_progression())["events"]
        self.assertEqual([(e["date"], e["kind"]) for e in events],
                         [("2026-02-05", "drop"), ("2026-01-20", "gain")])
        self.assertEqual((events[0]["old_level"], events[0]["new_level"]), (4, 3))

    def test_rows_on_baseline_day_are_baseline_skills_not_events(self):
        self.rate(self.python, 2, utc(2026, 1, 5))
        self.rate(self.sql, 1, utc(2026, 1, 5))
        member = self.member(self.run_progression())
        self.assertEqual(member["events"], [])
        self.assertEqual([s["name"] for s in member["baseline_skills"]], ["Python", "SQL"])

    def test_added_skill_after_baseline_is_an_added_event_and_not_a_gain(self):
        self.rate(self.python, 2, utc(2026, 1, 5))
        self.rate(self.sql, 1, utc(2026, 2, 6))
        member = self.member(self.run_progression())
        self.assertEqual(member["gains"], 0)
        self.assertEqual(member["drops"], 0)
        self.assertEqual(len(member["events"]), 1)
        event = member["events"][0]
        self.assertEqual((event["kind"], event["name"], event["date"]), ("added", "SQL", "2026-02-06"))
        self.assertIsNone(event["old_level"])
        self.assertEqual(event["new_level"], 1)
        self.assertEqual([s["name"] for s in member["baseline_skills"]], ["Python"])

    def test_event_carries_category_name(self):
        self.rate(self.python, 2, utc(2026, 1, 5))
        self.rate(self.python, 4, utc(2026, 1, 20))
        event = self.member(self.run_progression())["events"][0]
        self.assertEqual(event["category"], "Backend")
        self.assertEqual(event["skill_id"], self.python.id)

    def test_events_exclude_rows_outside_period(self):
        self.rate(self.python, 2, utc(2025, 12, 1))   # baseline, before the period
        self.rate(self.python, 4, utc(2026, 1, 5))    # inside: gain
        self.rate(self.python, 1, utc(2026, 4, 2))    # after the period end
        events = self.member(self.run_progression())["events"]
        self.assertEqual([(e["date"], e["kind"]) for e in events], [("2026-01-05", "gain")])

    def test_query_count_unchanged_with_events(self):
        us = self.rate(self.python, 2, utc(2026, 1, 5))
        self.rate(self.python, 4, utc(2026, 1, 20))
        UserSkill.objects.filter(pk=us.pk).update(certified_on=date(2026, 2, 14))
        with self.assertNumQueries(3):
            build_progression([self.user.id], date(2026, 1, 1), date(2026, 3, 31),
                              today=date(2026, 12, 10))
