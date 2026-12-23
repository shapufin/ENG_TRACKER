"""Roles that an open PM pairing depends on cannot be revoked (spec §3.3)."""
from datetime import date, timedelta
import threading
from unittest import mock, skipUnless

from django.contrib.auth.models import User
from django.db import connection, connections
from django.test import TransactionTestCase
from rest_framework.test import APITestCase

from apps.permissions.models import Role, UserRole
from apps.permissions.services.role_service import (
    PmAssignmentRevokeBlockedError,
    assign_role,
    has_role,
    revoke_role,
)
from apps.users.services.pm_assignments import assign_pm, end_pm_assignment
from core.utils.timezone_local import business_today
from apps.users.tests_app.pm_clock import FrozenPmClockMixin

D1 = date(2026, 11, 1)


def _user(name, *roles):
    user = User.objects.create_user(name, password='x')
    for role in roles:
        assign_role(user, role)
    return user


def _fresh(user):
    return User.objects.get(pk=user.pk)


class PmRevocationGuardTests(FrozenPmClockMixin, APITestCase):
    def setUp(self):
        self.root = User.objects.create_superuser('prg_root', password='x')
        self.client.force_authenticate(self.root)
        self.pm = _user('prg_pm', 'project_manager')
        self.lm = _user('prg_lm', 'albanian_tl')
        self.row = assign_pm(
            line_manager=self.lm, project_manager=self.pm, effective_from=D1, actor=self.root
        )

    def _update(self, user, roles):
        return self.client.patch(
            f'/api/users/users/{user.id}/update_user/', {'roles': roles}, format='json'
        )

    def _bulk(self, user, **flags):
        return self.client.post(
            '/api/users/users/bulk_update/', {'user_ids': [user.id], **flags}, format='json'
        )

    def test_revoke_role_itself_refuses(self):
        with self.assertRaises(PmAssignmentRevokeBlockedError):
            revoke_role(self.pm, 'project_manager')
        with self.assertRaises(PmAssignmentRevokeBlockedError):
            revoke_role(self.lm, 'albanian_tl')

    def test_role_revocation_locks_person_before_checking_pairings(self):
        order = []
        with mock.patch('core.utils.row_lock.lock_person', side_effect=lambda user_id: order.append('lock')), \
             mock.patch('apps.permissions.services.role_service._assert_no_active_pm_assignment',
                        side_effect=lambda user, role: order.append('check')):
            revoke_role(self.pm, 'project_manager')
        self.assertEqual(order, ['lock', 'check'])

    def test_edit_form_cannot_revoke_a_paired_pm(self):
        res = self._update(self.pm, [])
        self.assertEqual(res.status_code, 400, res.data)
        self.assertEqual(res.data['blocked_revocations'][0]['role'], 'project_manager')
        self.assertTrue(has_role(_fresh(self.pm), 'project_manager'))

    def test_edit_form_cannot_revoke_line_manager_from_a_paired_line_manager(self):
        res = self._update(self.lm, [])
        self.assertEqual(res.status_code, 400, res.data)
        self.assertEqual(res.data['blocked_revocations'][0]['role'], 'albanian_tl')
        self.assertTrue(has_role(_fresh(self.lm), 'albanian_tl'))

    def test_user_role_delete_endpoint_refuses(self):
        grant = UserRole.objects.get(user=self.pm, role__code='project_manager', is_active=True)
        res = self.client.delete(f'/api/permissions/user-roles/{grant.id}/')
        self.assertEqual(res.status_code, 400, getattr(res, 'data', None))
        self.assertTrue(has_role(_fresh(self.pm), 'project_manager'))

    def test_bulk_cannot_revoke_a_paired_pm(self):
        res = self._bulk(self.pm, is_project_manager=False)
        self.assertEqual(res.status_code, 400, res.data)
        self.assertEqual(res.data['blocked_revocations'][0]['role'], 'project_manager')
        self.assertTrue(has_role(_fresh(self.pm), 'project_manager'))

    def test_bulk_cannot_revoke_line_manager_from_a_paired_line_manager(self):
        res = self._bulk(self.lm, is_albanian_tl_role=False)
        self.assertEqual(res.status_code, 400, res.data)
        self.assertTrue(has_role(_fresh(self.lm), 'albanian_tl'))

    def test_after_the_pairing_ends_the_role_can_go(self):
        end_pm_assignment(self.row, effective_to=business_today() - timedelta(days=1), actor=self.root)
        res = self._update(self.pm, [])
        self.assertIn(res.status_code, (200, 202), res.data)
        self.assertFalse(has_role(_fresh(self.pm), 'project_manager'))

    def test_bulk_grants_and_revokes_the_role(self):
        plain = _user('prg_plain')
        res = self._bulk(plain, is_project_manager=True)
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(has_role(_fresh(plain), 'project_manager'))
        res = self._bulk(plain, is_project_manager=False)
        self.assertEqual(res.status_code, 200, res.data)
        self.assertFalse(has_role(_fresh(plain), 'project_manager'))

    def test_bulk_flag_must_be_boolean(self):
        res = self._bulk(self.pm, is_project_manager='yes')
        self.assertEqual(res.status_code, 400, res.data)


@skipUnless(connection.vendor == 'postgresql', 'row locks are only real on PostgreSQL')
class PmRevocationConcurrencyTests(TransactionTestCase):
    """PostgreSQL-only race check: revoke_role vs. assign_pm under lock_person."""

    def setUp(self):
        # An earlier TransactionTestCase flush removes the roles seeded by migrations.
        for code in ('project_manager', 'albanian_tl'):
            Role.objects.get_or_create(code=code, defaults={'name': code})

    def test_concurrent_revoke_and_assign_never_leaves_open_pairing_without_role(self):
        admin = _user('prgc_admin')
        admin.is_staff = True
        admin.is_superuser = True
        admin.save(update_fields=['is_staff', 'is_superuser'])
        pm = _user('prgc_pm', 'project_manager')
        lm = _user('prgc_lm', 'albanian_tl')

        barrier = threading.Barrier(2)
        outcomes = {}

        def revoke_worker():
            try:
                barrier.wait()
                revoke_role(pm, 'project_manager')
                outcomes['revoke'] = 'ok'
            except PmAssignmentRevokeBlockedError:
                outcomes['revoke'] = 'blocked'
            finally:
                connections.close_all()

        def assign_worker():
            try:
                barrier.wait()
                assign_pm(line_manager=lm, project_manager=pm, effective_from=business_today(), actor=admin)
                outcomes['assign'] = 'ok'
            except Exception:
                outcomes['assign'] = 'blocked'
            finally:
                connections.close_all()

        t1 = threading.Thread(target=revoke_worker)
        t2 = threading.Thread(target=assign_worker)
        t1.start()
        t2.start()
        t1.join()
        t2.join()

        self.assertIn(outcomes.get('revoke'), ('ok', 'blocked'), outcomes)
        self.assertIn(outcomes.get('assign'), ('ok', 'blocked'), outcomes)
        from apps.users.models import PmLineManagerAssignment
        has_open = PmLineManagerAssignment.objects.filter(project_manager=pm, effective_to__isnull=True).exists()
        if has_open:
            self.assertTrue(has_role(_fresh(pm), 'project_manager'))
