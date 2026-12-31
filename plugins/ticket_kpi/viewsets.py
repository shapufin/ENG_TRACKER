"""
ViewSets for the Ticket KPI plugin.

Endpoints:
- Admin: /api/ticket_kpi/profiles/ (CRUD + test mapping)
- User: /api/ticket_kpi/upload/ (analyze, preview, import, list)
- Dashboard: /api/ticket_kpi/dashboard/ (KPIs, trends)
- Reports: /api/ticket_kpi/reports/ (yearly export)
"""

from datetime import datetime
from pathlib import Path
from typing import Optional
import json
import logging
import mimetypes
from functools import partial

from django.contrib.auth.models import User
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import transaction, IntegrityError
from django.db.models import F, Q

from apps.dashboard.year_pack import parse_year_pack_params
from apps.overtime.models.core import Client
from apps.overtime.services.client_lifecycle import archived_client_error
from apps.users.models import Team, TeamMembership
from apps.users.services.team_leaders import italian_tl_user_ids
from django.utils import timezone
from rest_framework import viewsets, status, permissions, serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.decorators import action
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework.response import Response
from django.http import FileResponse, HttpResponse
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema

from core.mixins.permissions import HrOnlyBlockedMixin, PluginPermissionMixin, has_team_leader_role
from core.utils.csv_safe import csv_response
from core.utils.timezone_local import business_today, business_tz
from .import_months import prepare_upload_import

from .models import (
    ExportProfile,
    TicketImportBatch,
    NormalizedTicket,
    MonthlyKPI,
    KPIEvidence,
    TicketOvertimeLink,
    TicketStandbyLink,
)
from .serializers import (
    ExportProfileSerializer,
    ExportProfileListSerializer,
    TicketImportBatchSerializer,
    NormalizedTicketSerializer,
    MonthlyKPISerializer,
    KPIEvidenceSerializer,
    TicketOvertimeLinkSerializer,
    TicketStandbyLinkSerializer,
)
from .mapping_engine import ColumnMapper
from .export_reader import ExportFormatError, read_export
from .email_parser import parse_email_evidence
from .upload_validation import (
    UploadValidationError,
    enforce_table_dimensions,
    policy_for,
    validate_upload,
)
from .upload_scope import client_access_error, may_replace_existing, resolve_import_target
from .analytics import (
    _resolution_percentiles,
    active_tickets,
    compute_monthly_kpi,
    get_breakdown,
    get_dashboard_year,
    get_user_monthly_summary,
    get_team_monthly_summary,
    compute_yearly_summary,
)
from .year_pack import subject_year_pack_response

logger = logging.getLogger(__name__)


def _audit(user, action, description, obj):
    """Best-effort audit logging without a hard audit_log dependency."""
    try:
        from plugins.audit_log.signals import log_action
    except ImportError:
        return
    log_action(user, action, description=description, obj=obj)


def _audit_link_action(user, action, link):
    if isinstance(link, TicketStandbyLink):
        description = f"Ticket-standby link {action}: Standby#{link.standby_log_id} ↔ Ticket#{link.normalized_ticket_id}"
    else:
        description = f"Ticket-overtime link {action}: OT#{link.overtime_log_id} ↔ Ticket#{link.normalized_ticket_id}"
    _audit(
        user,
        action,
        description,
        link,
    )


# Maximum number of parse errors to include in preview/import responses.
MAX_PREVIEW_ERRORS = 10


def _upload_error_response(exc: UploadValidationError):
    """Convert an UploadValidationError into a stable 400 response."""
    return Response(
        {"error": exc.detail, "code": exc.code},
        status=status.HTTP_400_BAD_REQUEST,
    )


def _resolve_evidence_max_mb(user) -> int:
    """Resolve the evidence size limit (MB): plugin config, default 10.

    There is no per-user override: UserProfile has no ``max_file_size_mb``.
    """
    from apps.plugins.models import Plugin
    plugin = Plugin.objects.filter(name="ticket_kpi").first()
    if plugin:
        try:
            return int(plugin.config.get("max_file_size_mb", 10))
        except (TypeError, ValueError):
            pass
    return 10


def _error_response(message: str, status_code: int, detail: str | None = None) -> Response:
    """Return a standardized error response.

    All error responses use `{'error': message}` as the primary structure.
    An optional `detail` key provides supplementary context.
    """
    payload: dict = {'error': message}
    if detail:
        payload['detail'] = detail
    return Response(payload, status=status_code)


def _parse_mapping_overrides(raw_overrides) -> tuple:
    """Parse and validate ``field_mapping_overrides`` from JSON or dict."""
    if not raw_overrides:
        return {}, None
    try:
        overrides = json.loads(raw_overrides) if isinstance(raw_overrides, str) else raw_overrides
    except (TypeError, ValueError):
        return None, _error_response(
            'field_mapping_overrides must be a JSON object.', status.HTTP_400_BAD_REQUEST
        )
    if not isinstance(overrides, dict) or any(
        not isinstance(k, str) or not isinstance(v, str) for k, v in overrides.items()
    ):
        return None, _error_response(
            'field_mapping_overrides must be a JSON object of string field -> string column.',
            status.HTTP_400_BAD_REQUEST,
        )
    return overrides, None


def _merge_mapping_overrides(base_mapping: dict, overrides: dict) -> dict:
    """Apply validated ``overrides`` onto ``base_mapping`` (blank clears a field)."""
    merged = dict(base_mapping)
    for k, v in (overrides or {}).items():
        if not v.strip():
            merged.pop(k, None)
        else:
            merged[k] = v
    return merged


def _resolve_profile_mapping(
    mapper: ColumnMapper,
    profile: ExportProfile,
    df_columns: list,
    overrides: dict,
) -> dict:
    """Resolve effective mapping for a profile against an uploaded file's columns.

    Team formats with ``keep_columns`` keep their explicit profile mapping
    (plus any upload overrides). Generic profiles resolve saved columns present
    in the file, auto-detect missing/renamed columns, and apply upload overrides.
    """
    if profile.keep_columns:
        return _merge_mapping_overrides(profile.field_mapping, overrides)
    return mapper.resolve_effective_mapping(
        df_columns,
        base_mapping=profile.field_mapping,
        overrides=overrides,
        allow_autodetect=True,
    )


# ============================================================================
# ADMIN: Export Profile Management
# ============================================================================

class ExportProfileViewSet(HrOnlyBlockedMixin, PluginPermissionMixin, viewsets.ModelViewSet):
    """
    Admin-only CRUD for ticket export mapping profiles.
    """
    queryset = ExportProfile.objects.all()
    serializer_class = ExportProfileSerializer
    permission_classes = [permissions.IsAuthenticated]
    plugin_name = 'ticket_kpi'
    permission_action_map = {
        'create': 'configure',
        'update': 'configure',
        'partial_update': 'configure',
        'destroy': 'configure',
        'test_mapping': 'configure',
        'auto_detect': 'configure',
    }

    def get_serializer_class(self):
        if self.action == 'list':
            return ExportProfileListSerializer
        return ExportProfileSerializer

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    def perform_update(self, serializer):
        # Only the creator or an admin may modify a profile.
        if not (self.request.user.is_staff or self.request.user.is_superuser):
            if serializer.instance.created_by_id != self.request.user.id:
                raise PermissionDenied("You can only modify profiles you created.")
        serializer.save()

    def destroy(self, request, *args, **kwargs):
        """Soft delete: set is_active=False instead of hard delete.

        Only the creator or an admin may deactivate a profile.
        """
        instance = self.get_object()
        if not (request.user.is_staff or request.user.is_superuser):
            if instance.created_by_id != request.user.id:
                return Response(
                    {'error': 'You can only delete profiles you created.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
        instance.is_active = False
        instance.save()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'], parser_classes=[MultiPartParser, FormParser])
    def test_mapping(self, request, pk=None):
        """
        Test a mapping profile against an uploaded file.
        Returns preview of how the file would be normalized.
        """
        profile = self.get_object()
        file_obj = request.FILES.get('file')

        if not file_obj:
            return Response(
                {'error': 'No file provided'},
                status=status.HTTP_400_BAD_REQUEST
            )

        try:
            validate_upload(file_obj, "mapping_test")
            mapper = ColumnMapper(profile=profile)
            df = mapper.read_file(file_obj.read(), filename=file_obj.name)
            enforce_table_dimensions(
                df,
                max_rows=policy_for("mapping_test")["max_rows"],
                max_columns=policy_for("mapping_test")["max_columns"],
            )
            effective_mapping = _resolve_profile_mapping(
                mapper, profile, list(df.columns), {}
            )
            records, errors = mapper.apply_mapping(
                df,
                effective_mapping,
                profile.value_transforms,
                compute_resolution=profile.compute_resolution_time,
                compute_sla=profile.compute_sla,
                tag_standby=True,
            )

            preview = mapper.validate_preview(
                records,
                mapped_fields=set(effective_mapping) if profile.keep_columns else None,
                business_duration_column=effective_mapping.get('business_duration'),
            )
            preview['errors'] = errors[:MAX_PREVIEW_ERRORS]  # Limit errors
            preview['effective_field_mapping'] = effective_mapping

            return Response(preview, status=status.HTTP_200_OK)

        except UploadValidationError as exc:
            return _upload_error_response(exc)
        except Exception:
            logger.exception("Mapping tool could not read an upload for user %s", request.user.username)
            return Response(
                {'error': 'Could not read this file. Check that it is a valid CSV or Excel export.'},
                status=status.HTTP_400_BAD_REQUEST
            )

    @action(detail=False, methods=['post'], parser_classes=[MultiPartParser, FormParser])
    def auto_detect(self, request):
        """
        Upload a file and get auto-detected column mapping suggestions.
        """
        file_obj = request.FILES.get('file')
        if not file_obj:
            return Response(
                {'error': 'No file provided'},
                status=status.HTTP_400_BAD_REQUEST
            )

        try:
            validate_upload(file_obj, "mapping_test")
            mapper = ColumnMapper()
            df = mapper.read_file(file_obj.read(), filename=file_obj.name)
            enforce_table_dimensions(
                df,
                max_rows=policy_for("mapping_test")["max_rows"],
                max_columns=policy_for("mapping_test")["max_columns"],
            )
            detected = mapper.auto_detect_columns(list(df.columns))

            return Response({
                'detected_columns': list(df.columns),
                'suggested_mapping': detected,
            }, status=status.HTTP_200_OK)

        except UploadValidationError as exc:
            return _upload_error_response(exc)
        except Exception:
            logger.exception("Mapping tool could not read an upload for user %s", request.user.username)
            return Response(
                {'error': 'Could not read this file. Check that it is a valid CSV or Excel export.'},
                status=status.HTTP_400_BAD_REQUEST
            )


STATUS_OVERRIDE_GROUPS = ('open', 'closed', 'cancelled')


def _apply_status_overrides(base_transforms: dict, raw_overrides) -> tuple:
    """Merge ``status_overrides`` (their value -> open/closed/cancelled) onto a
    profile's value transforms. Returns ``(effective_transforms, error)``."""
    if not raw_overrides:
        return dict(base_transforms), None
    try:
        overrides = json.loads(raw_overrides) if isinstance(raw_overrides, str) else raw_overrides
    except (TypeError, ValueError):
        overrides = None
    if not isinstance(overrides, dict) or any(
        not isinstance(k, str) or v not in STATUS_OVERRIDE_GROUPS for k, v in overrides.items()
    ):
        return None, _error_response(
            'status_overrides must be a JSON object of status -> open, closed or cancelled.',
            status.HTTP_400_BAD_REQUEST,
        )
    merged = dict(base_transforms)
    status_map = dict(merged.get('status') or {})
    status_map.update({k.strip().lower(): v for k, v in overrides.items()})
    merged['status'] = status_map
    return merged, None


def _audit_batch_import(user, batch):
    """Best-effort audit row for an import done on a member's behalf."""
    _audit(
        user,
        'create_for_user',
        f"Imported {batch.record_count} tickets for {batch.user.username} "
        f"({batch.month:%Y-%m}) on their behalf",
        batch,
    )


# ============================================================================
# USER: Upload Flow
# ============================================================================

class TicketUploadViewSet(HrOnlyBlockedMixin, PluginPermissionMixin, viewsets.GenericViewSet):
    """
    User-facing upload endpoints.
    """
    queryset = TicketImportBatch.objects.all()
    serializer_class = TicketImportBatchSerializer
    permission_classes = [permissions.IsAuthenticated]
    plugin_name = 'ticket_kpi'
    # analyze/preview/import_batch carry a file (multipart); bulk_review_batches
    # carries only a list of IDs and is plain JSON — both parsers are always
    # registered, DRF picks the one matching the request's Content-Type.
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    # Throttle the file-parsing endpoints only. A class-wide scope also counted the
    # batch lists, reviews and deletes, and a leader importing for the squad ran
    # the 30/hour bucket dry (429 on analyze in production, 2026-11-24).
    @property
    def throttle_scope(self):
        return 'upload' if self.action in ('analyze', 'preview', 'import_batch') else None

    permission_action_map = {
        'analyze': 'manage',
        'preview': 'manage',
        'import_batch': 'manage',
        'delete_batch': 'manage',
    }

    @action(detail=False, methods=['post'])
    def analyze(self, request):
        """
        Step 1: Upload file, detect columns, suggest profile.
        """
        file_obj = request.FILES.get('file')
        if not file_obj:
            return Response(
                {'error': 'No file provided'},
                status=status.HTTP_400_BAD_REQUEST
            )

        try:
            validate_upload(file_obj, "ticket_import")
            mapper = ColumnMapper()
            file_bytes = file_obj.read()
            profiles = list(ExportProfile.objects.filter(is_active=True).order_by('-created_at'))

            # A team export format (profile with keep_columns) is recognised by its
            # header, on whatever sheet and row it sits, before the generic reader.
            df = None
            best_profile = None
            best_score = 0
            hints = []
            # Two formats can read the same download, so the one reading more of it
            # is tried first (Geocall Standard before Backup).
            team_formats = sorted(
                (p for p in profiles if p.keep_columns),
                key=lambda p: len(p.keep_columns), reverse=True,
            )
            for profile in team_formats:
                try:
                    df = read_export(file_bytes, file_obj.name, profile.keep_columns)
                except ExportFormatError as exc:
                    # Kept so the user is told why a format did not fit, not just "no match".
                    hints.append({'profile': profile.name, 'reason': str(exc.detail),
                                  'missing': exc.missing})
                    continue
                best_profile, best_score = profile, len(profile.keep_columns)
                mapper = ColumnMapper(profile=profile)
                break
            if df is None:
                df = mapper.read_file(file_bytes, filename=file_obj.name)
            enforce_table_dimensions(
                df,
                max_rows=policy_for("ticket_import")["max_rows"],
                max_columns=policy_for("ticket_import")["max_columns"],
            )
            detected = (
                dict(best_profile.field_mapping) if best_profile
                else mapper.auto_detect_columns(list(df.columns))
            )
            normalized_columns = [str(c).strip().lower() for c in df.columns]

            for profile in ([] if best_profile else profiles):
                if profile.keep_columns:
                    continue  # a team format matches by its header above, never by a partial score
                score = sum(
                    1 for their_col in profile.field_mapping.values()
                    if str(their_col).strip().lower() in normalized_columns
                )
                needed = min(2, len(profile.field_mapping))
                if score >= max(needed, 1) and score > best_score:
                    best_score = score
                    best_profile = profile

            # When no profile matched by saved English/custom column names, fall back
            # to the seeded ServiceNow Default profile if alias detection found the
            # core ticket fields (e.g., Italian or renamed ServiceNow exports).
            if not best_profile:
                servicenow_default = next(
                    (p for p in profiles if not p.keep_columns and p.name == 'ServiceNow Default'),
                    None,
                )
                if servicenow_default and {'ticket_id', 'title', 'status', 'created_at'} <= set(detected):
                    best_profile = servicenow_default
                    best_score = len(detected)

            if best_profile and not best_profile.keep_columns:
                mapper = ColumnMapper(profile=best_profile)
                detected = mapper.resolve_effective_mapping(
                    list(df.columns),
                    base_mapping=best_profile.field_mapping,
                    allow_autodetect=True,
                )

            # A profile is suggested only when it really fits the file (audit
            # B6): a silent fallback to the newest profile proposes a wrong
            # mapping. With no fit the user picks one by hand.

            response_data = {
                'detected_columns': list(df.columns),
                'suggested_mapping': detected,
                'total_rows': len(df),
            }

            # A rejected team format means the generic reader would misread its day-first
            # dates, so no month is guessed then.
            if not (hints and not best_profile):
                scan = mapper.scan_opening_months(
                    df, detected.get('created_at'), default_tz=business_tz()
                )
                if scan['suggested_month']:
                    response_data['suggested_month'] = scan['suggested_month']
                response_data['detected_months'] = scan['detected_months']
                response_data['unassigned_row_count'] = scan['unassigned_row_count']

            if best_profile:
                response_data['suggested_profile'] = {
                    'id': best_profile.id,
                    'name': best_profile.name,
                    'match_score': best_score,
                }
            elif hints:
                # The page shows the first hint: the format the file came closest to.
                hints.sort(key=lambda h: h['missing'])
                response_data['profile_hints'] = [
                    {'profile': h['profile'], 'reason': h['reason']} for h in hints
                ]

            return Response(response_data, status=status.HTTP_200_OK)

        except UploadValidationError as exc:
            return _upload_error_response(exc)
        except Exception:
            logger.exception("Ticket analyze failed for user %s", request.user.username)
            return Response(
                {'error': 'Could not read this file. Check that it is a valid CSV or Excel export.'},
                status=status.HTTP_400_BAD_REQUEST
            )

    @action(detail=False, methods=['post'])
    def preview(self, request):
        """
        Step 2: Preview normalized data before committing.

        Optional ``field_mapping_overrides`` (JSON object, ``our_field ->
        their_column``) lets the user fix a wrong or missing column mapping
        right here — the auto-detected or profile mapping got a column wrong,
        or a "missing_status"-type issue showed up — without re-uploading.
        The override applies only to this preview call; it is not saved
        unless the caller also imports with ``save_mapping_overrides=true``
        (see ``import_batch``).
        """
        file_obj = request.FILES.get('file')
        profile_id = request.data.get('profile_id')
        month_str = request.data.get('month')

        target, target_error = resolve_import_target(
            request.user, request.data.get('target_user_id')
        )
        if target_error:
            return target_error

        if not file_obj:
            return Response({'error': 'No file provided'}, status=status.HTTP_400_BAD_REQUEST)
        if not profile_id:
            return Response({'error': 'No profile_id provided'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            profile_id = int(profile_id)
        except (TypeError, ValueError):
            return Response({'error': 'profile_id must be a valid integer'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            profile = ExportProfile.objects.get(id=profile_id, is_active=True)
        except ExportProfile.DoesNotExist:
            return Response(
                {'error': 'Profile not found or inactive'},
                status=status.HTTP_404_NOT_FOUND
            )

        overrides, override_error = _parse_mapping_overrides(
            request.data.get('field_mapping_overrides')
        )
        if override_error:
            return override_error
        effective_transforms, status_error = _apply_status_overrides(
            profile.value_transforms, request.data.get('status_overrides')
        )
        if status_error:
            return status_error

        try:
            validate_upload(file_obj, "ticket_import")
            mapper = ColumnMapper(profile=profile)
            file_bytes = file_obj.read()
            df = mapper.read_file(file_bytes, filename=file_obj.name)
            enforce_table_dimensions(
                df,
                max_rows=policy_for("ticket_import")["max_rows"],
                max_columns=policy_for("ticket_import")["max_columns"],
            )
            effective_mapping = _resolve_profile_mapping(
                mapper, profile, list(df.columns), overrides
            )
            prep = prepare_upload_import(
                mapper=mapper,
                df=df,
                effective_mapping=effective_mapping,
                effective_transforms=effective_transforms,
                compute_resolution=profile.compute_resolution_time,
                compute_sla=profile.compute_sla,
                tz=business_tz(),
                owner=target.owner,
                client_ids=[],
            )
            records = prep['records']
            errors = prep['errors']

            # Check for existing upload (months stored as first-of-month only)
            month = None
            if month_str:
                month, err = _parse_month_param(month_str)
                if err:
                    return err
            existing = None
            if prep['import_mode'] == 'single' and month:
                existing = TicketImportBatch.objects.filter(
                    user=target.owner, month=month, is_overridden=False
                ).first()

            preview = mapper.validate_preview(
                records,
                mapped_fields=set(effective_mapping) if profile.keep_columns else None,
                business_duration_column=effective_mapping.get('business_duration'),
            )
            preview['errors'] = errors[:MAX_PREVIEW_ERRORS]
            preview['import_mode'] = prep['import_mode']
            preview['unassigned_row_count'] = prep['unassigned_row_count']
            preview['unassigned_rows'] = prep['unassigned_rows']
            preview['months'] = prep['months']
            if prep['import_mode'] == 'multi':
                preview['has_existing_upload'] = any(
                    m['status'] != 'ready' for m in prep['months']
                )
                preview['existing_record_count'] = 0
                preview['can_override'] = False
            else:
                preview['has_existing_upload'] = existing is not None
                preview['existing_record_count'] = existing.record_count if existing else 0
                preview['can_override'] = bool(
                    existing and may_replace_existing(target, existing)
                )
            preview['effective_field_mapping'] = effective_mapping

            return Response(preview, status=status.HTTP_200_OK)

        except UploadValidationError as exc:
            return _upload_error_response(exc)
        except Exception:
            logger.exception("Ticket preview failed for user %s", request.user.username)
            return Response(
                {'error': 'Could not read this file with the selected profile.'},
                status=status.HTTP_400_BAD_REQUEST
            )

    @action(detail=False, methods=['post'])
    def import_batch(self, request):
        """
        Step 3: Commit the import.
        """
        file_obj = request.FILES.get('file')
        profile_id = request.data.get('profile_id')
        month_str = request.data.get('month')
        override = str(request.data.get('override', 'false')).lower() == 'true'

        target, target_error = resolve_import_target(
            request.user, request.data.get('target_user_id')
        )
        if target_error:
            return target_error

        # Parse client_ids
        raw_client_ids = request.data.get('client_ids', [])
        if isinstance(raw_client_ids, str):
            try:
                client_ids = [int(x) for x in raw_client_ids.split(',') if x.strip()]
            except ValueError:
                client_ids = []
        else:
            try:
                client_ids = [int(x) for x in raw_client_ids if x is not None]
            except (TypeError, ValueError):
                return Response(
                    {'error': 'client_ids must contain only integers'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        if not all([file_obj, profile_id]):
            return Response(
                {'error': 'file and profile_id are required'},
                status=status.HTTP_400_BAD_REQUEST
            )

        try:
            profile_id = int(profile_id)
        except (TypeError, ValueError):
            return Response(
                {'error': 'profile_id must be a valid integer'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            profile = ExportProfile.objects.get(id=profile_id, is_active=True)
        except ExportProfile.DoesNotExist:
            return Response(
                {'error': 'Profile not found or inactive'},
                status=status.HTTP_404_NOT_FOUND
            )

        month = None
        if month_str:
            month, err = _parse_month_param(month_str)
            if err:
                return err

        overrides, override_error = _parse_mapping_overrides(
            request.data.get('field_mapping_overrides')
        )
        if override_error:
            return override_error
        effective_transforms, status_error = _apply_status_overrides(
            profile.value_transforms, request.data.get('status_overrides')
        )
        if status_error:
            return status_error

        # Persisting the fix back onto the shared profile is a configure-level
        # change (it affects every future upload against this profile, not
        # just this one), so it needs the same ownership check
        # ExportProfileViewSet.perform_update uses — the creator or an admin.
        # Ephemeral (unsaved) overrides need no such check: they affect only
        # this one import.
        save_mapping_overrides = str(request.data.get('save_mapping_overrides', '')).lower() == 'true'
        if save_mapping_overrides:
            is_admin_user = request.user.is_staff or request.user.is_superuser
            if not is_admin_user and profile.created_by_id != request.user.id:
                return _error_response(
                    'Only the profile creator or an admin can save a mapping change.',
                    status.HTTP_403_FORBIDDEN,
                )

        # Validate profile-to-client assignment
        profile_client_ids = set(profile.assigned_clients.values_list('id', flat=True))
        if profile_client_ids:
            if client_ids:
                selected_ids = set(client_ids)
                if not selected_ids <= profile_client_ids:
                    return _error_response(
                        'Profile/client mismatch',
                        status.HTTP_400_BAD_REQUEST,
                        detail=f'This profile is scoped to clients: {list(profile_client_ids)}. '
                               f'Selected clients must be a subset; you sent: {list(selected_ids)}.',
                    )
            else:
                # Auto-assign profile's clients when none selected
                client_ids = list(profile_client_ids)

        # Defense-in-depth: validate user is actually assigned to the selected
        # clients. Admins bypass this check (they manage all clients).
        # Clients are checked against the batch OWNER (the member on an
        # on-behalf import), and a non-admin owner needs at least one (D6, D8).
        client_error = client_access_error(target, client_ids)
        if client_error:
            return client_error

        archived_message = archived_client_error(Client.objects.filter(pk__in=client_ids))
        if archived_message:
            return _error_response(
                'Client archived', status.HTTP_400_BAD_REQUEST, detail=archived_message,
            )

        # Parse the file first so we don't hold a
        # database transaction open during file I/O.
        try:
            validate_upload(file_obj, "ticket_import")
            mapper = ColumnMapper(profile=profile)
            file_bytes = file_obj.read()
            df = mapper.read_file(file_bytes, filename=file_obj.name)
            enforce_table_dimensions(
                df,
                max_rows=policy_for("ticket_import")["max_rows"],
                max_columns=policy_for("ticket_import")["max_columns"],
            )
            effective_mapping = _resolve_profile_mapping(
                mapper, profile, list(df.columns), overrides
            )
            prep = prepare_upload_import(
                mapper=mapper,
                df=df,
                effective_mapping=effective_mapping,
                effective_transforms=effective_transforms,
                compute_resolution=profile.compute_resolution_time,
                compute_sla=profile.compute_sla,
                tz=business_tz(),
                owner=target.owner,
                client_ids=client_ids,
            )
            records = prep['records']
            errors = prep['errors']

            if not records:
                return Response(
                    {'error': 'No valid records found in file', 'parse_errors': errors},
                    status=status.HTTP_400_BAD_REQUEST
                )
        except UploadValidationError as exc:
            return _upload_error_response(exc)
        except Exception:
            logger.exception("Ticket import failed for user %s", request.user.username)
            return Response(
                {'error': 'Could not read this file with the selected profile.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        if prep['import_mode'] == 'multi':
            if override:
                return _error_response(
                    'Multi-month imports skip existing months and do not support override=true.',
                    status.HTTP_400_BAD_REQUEST,
                )
            if errors:
                return Response(
                    {
                        'error': 'Fix row normalization errors before importing a multi-month file.',
                        'parse_errors': errors[:MAX_PREVIEW_ERRORS],
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

            buckets = prep['buckets']
            sorted_months = sorted(buckets.keys())
            month_dates = [datetime.strptime(m, '%Y-%m-%d').date() for m in sorted_months]
            created_batches = []
            imported_months = []
            skipped_months = []
            saved_raw_path = None

            try:
                with transaction.atomic():
                    User.objects.select_for_update().get(pk=target.owner.pk)
                    existing_map = {
                        b.month.strftime('%Y-%m-%d'): b
                        for b in TicketImportBatch.objects.select_for_update().filter(
                            user=target.owner, month__in=month_dates, is_overridden=False
                        )
                    }
                    for m_str, m_date in zip(sorted_months, month_dates):
                        bucket = buckets[m_str]
                        existing = existing_map.get(m_str)
                        if existing is not None:
                            skipped_months.append({
                                'month': m_str,
                                'row_count': len(bucket),
                                'reason': 'reviewed' if existing.reviewed_by_id is not None else 'existing',
                            })
                            continue

                        raw_arg = (
                            ContentFile(file_bytes, name=file_obj.name)
                            if saved_raw_path is None
                            else saved_raw_path
                        )
                        batch = TicketImportBatch.objects.create(
                            user=target.owner,
                            uploaded_by=request.user,
                            month=m_date,
                            profile=profile,
                            detected_columns=[str(c) for c in df.columns],
                            detected_field_map=effective_mapping,
                            raw_file=raw_arg,
                            record_count=len(bucket),
                        )
                        if saved_raw_path is None:
                            saved_raw_path = batch.raw_file.name
                        if client_ids:
                            batch.clients.set(client_ids)
                        NormalizedTicket.objects.bulk_create([
                            NormalizedTicket(batch=batch, **record)
                            for record in bucket
                        ])
                        compute_monthly_kpi(batch.user, batch.month)
                        created_batches.append(batch)
                        imported_months.append({
                            'month': m_str,
                            'batch_id': batch.id,
                            'record_count': batch.record_count,
                        })

                    if created_batches and save_mapping_overrides:
                        profile.field_mapping = _merge_mapping_overrides(profile.field_mapping, overrides)
                        profile.value_transforms = effective_transforms
                        profile.save(update_fields=['field_mapping', 'value_transforms', 'updated_at'])
            except IntegrityError:
                if saved_raw_path:
                    try:
                        default_storage.delete(saved_raw_path)
                    except Exception:  # noqa: BLE001
                        logger.warning(
                            "Failed to delete orphaned upload %s after IntegrityError",
                            saved_raw_path,
                            exc_info=True,
                        )
                return Response(
                    {'error': 'Upload already exists for one of these months (concurrent conflict)'},
                    status=status.HTTP_409_CONFLICT,
                )
            except Exception:
                if saved_raw_path:
                    try:
                        default_storage.delete(saved_raw_path)
                    except Exception:  # noqa: BLE001
                        logger.warning(
                            "Failed to delete orphaned upload %s after rollback",
                            saved_raw_path,
                            exc_info=True,
                        )
                raise

            for b in created_batches:
                logger.info(
                    "User %s imported batch %d for %s (month=%s, records=%d, profile=%s)",
                    request.user.username, b.id, target.owner.username,
                    b.month.strftime('%Y-%m'), b.record_count, b.profile.name,
                )
                if target.on_behalf:
                    _audit_batch_import(request.user, b)

            return Response(
                {
                    'import_mode': 'multi',
                    'imported_months': imported_months,
                    'skipped_months': skipped_months,
                    'unassigned_row_count': prep['unassigned_row_count'],
                    'unassigned_rows': prep['unassigned_rows'],
                    'parse_errors': errors[:MAX_PREVIEW_ERRORS],
                },
                status=status.HTTP_201_CREATED if imported_months else status.HTTP_200_OK,
            )

        if month is None:
            suggested = prep['scan'].get('suggested_month')
            if suggested:
                month = datetime.strptime(suggested, '%Y-%m-%d').date()
            else:
                return Response(
                    {'error': 'file, profile_id, and month are required'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        # Atomic check-and-create: lock the existing-batch row (if any) so two
        # concurrent uploads for the same user/month cannot both pass the
        # existing-check and race on the unique constraint.
        try:
            with transaction.atomic():
                existing = TicketImportBatch.objects.select_for_update().filter(
                    user=target.owner, month=month, is_overridden=False
                ).first()

                if existing:
                    if not may_replace_existing(target, existing):
                        return Response(
                            {
                                'error': (
                                    'This month was already reviewed. Ask an administrator to replace it.'
                                    if target.on_behalf else
                                    'Upload already exists for this month. Contact an administrator to override.'
                                ),
                                'existing_id': existing.id,
                                'existing_count': existing.record_count,
                            },
                            status=status.HTTP_403_FORBIDDEN
                        )
                    if not override:
                        return Response(
                            {
                                'error': 'Upload already exists for this month',
                                'existing_id': existing.id,
                                'existing_count': existing.record_count,
                                'message': 'Set override=true to replace',
                            },
                            status=status.HTTP_409_CONFLICT
                        )
                    # Admin override: mark existing as overridden
                    existing.is_overridden = True
                    existing.overridden_by = request.user
                    existing.overridden_at = timezone.now()
                    existing.save()

                # Create batch (rewind bytes so the saved file is not empty)
                batch = TicketImportBatch.objects.create(
                    user=target.owner,
                    uploaded_by=request.user,
                    month=month,
                    profile=profile,
                    detected_columns=[str(c) for c in df.columns],
                    detected_field_map=effective_mapping,
                    raw_file=ContentFile(file_bytes, name=file_obj.name),
                    record_count=len(records),
                )
                if client_ids:
                    batch.clients.set(client_ids)

                # Bulk create normalized tickets
                NormalizedTicket.objects.bulk_create([
                    NormalizedTicket(batch=batch, **record)
                    for record in records
                ])

                # Recompute monthly KPI now that the parsed tickets exist (the post_save
                # signal fires before bulk_create, so it cannot see the tickets yet).
                #
                # This duplicates the signal's own transaction.on_commit recompute in
                # a real request (both run before the response is returned, since
                # on_commit fires when this atomic block exits) — deliberately kept
                # rather than removed: Django's TestCase never runs on_commit callbacks
                # (the test's own outer transaction rolls back instead of committing),
                # so several existing tests rely on this explicit call for the KPI to
                # be readable synchronously right after import. Worth revisiting with a
                # capped-frequency guard if profiling ever shows this matters at
                # production import volume; not worth the test churn today.
                compute_monthly_kpi(batch.user, batch.month)

                if save_mapping_overrides:
                    profile.field_mapping = _merge_mapping_overrides(profile.field_mapping, overrides)
                    profile.value_transforms = effective_transforms
                    profile.save(update_fields=['field_mapping', 'value_transforms', 'updated_at'])
        except IntegrityError:
            # Concurrent upload won the race despite select_for_update fallback
            return Response(
                {'error': 'Upload already exists for this month (concurrent conflict)'},
                status=status.HTTP_409_CONFLICT
            )

        logger.info(
            "User %s imported batch %d for %s (month=%s, records=%d, profile=%s)",
            request.user.username, batch.id, target.owner.username,
            month.strftime('%Y-%m'), batch.record_count, batch.profile.name,
        )
        if target.on_behalf:
            _audit_batch_import(request.user, batch)

        return Response({
            'batch_id': batch.id,
            'record_count': batch.record_count,
            'month': month.strftime('%Y-%m'),
            'parse_errors': errors[:MAX_PREVIEW_ERRORS],
        }, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['get'])
    def my_batches(self, request):
        """List current user's upload history (paginated)."""
        batches = TicketImportBatch.objects.filter(
            user=request.user
        ).select_related('profile').order_by('-month')

        page = self.paginate_queryset(batches)
        if page is not None:
            serializer = TicketImportBatchSerializer(page, many=True)
            return self.get_paginated_response(serializer.data)
        serializer = TicketImportBatchSerializer(batches, many=True)
        return Response(serializer.data)

    @action(detail=True, methods=['delete'])
    def delete_batch(self, request, pk=None):
        """
        Delete a batch.

        Rules:
        - Admin can delete any batch.
        - Team leader can delete an unreviewed batch belonging to a managed user.
        - Owner can delete their own batch until it has been reviewed.
        - A reviewed batch is admin-only (same as delete_team_batch).
        """
        try:
            batch = TicketImportBatch.objects.get(pk=pk)
        except TicketImportBatch.DoesNotExist:
            return Response(
                {'error': 'Batch not found'},
                status=status.HTTP_404_NOT_FOUND
            )

        is_admin = request.user.is_staff or request.user.is_superuser
        is_tl = _is_tl_for_user(request.user, batch.user)
        is_owner = batch.user == request.user
        can_delete = (
            is_admin or ((is_tl or is_owner) and not batch.reviewed_by)
        )

        if not can_delete:
            return Response(
                {
                    'error': (
                        'Only administrators, or the team leader or owner of an '
                        'unreviewed upload, can delete this batch.'
                    )
                },
                status=status.HTTP_403_FORBIDDEN
            )

        logger.info(
            "User %s deleted batch %d (user=%s, month=%s, records=%d)",
            request.user.username, batch.id, batch.user.username,
            batch.month, batch.record_count,
        )
        batch.delete()
        return Response({'message': 'Upload deleted'}, status=status.HTTP_200_OK)

    @action(detail=False, methods=['get'])
    def team_batches(self, request):
        """List upload batches for team members (TL), or every team's (admin); paginated."""
        is_admin = request.user.is_staff or request.user.is_superuser
        team_members = None if is_admin else _get_tl_team_members(request.user)
        if not is_admin and not team_members:
            return Response(
                {'error': 'You are not assigned as a team leader'},
                status=status.HTTP_403_FORBIDDEN
            )

        month_str = request.query_params.get('month')
        queryset = TicketImportBatch.objects.filter(is_overridden=False)
        if not is_admin:
            queryset = queryset.filter(user__in=team_members)
        queryset = queryset.select_related('profile', 'user', 'reviewed_by').order_by(
            '-month', 'user__username', 'pk',
        )

        if month_str:
            month, err = _parse_month_param(month_str)
            if err:
                return err
            queryset = queryset.filter(month=month)

        page = self.paginate_queryset(queryset)
        if page is not None:
            serializer = TicketImportBatchSerializer(page, many=True)
            return self.get_paginated_response(serializer.data)
        serializer = TicketImportBatchSerializer(queryset, many=True)
        return Response(serializer.data)

    @action(detail=True, methods=['delete'])
    def delete_team_batch(self, request, pk=None):
        """Allow a team leader to delete a team member's batch (an admin, any batch)."""
        is_admin = request.user.is_staff or request.user.is_superuser
        team_members = None if is_admin else _get_tl_team_members(request.user)
        if not is_admin and not team_members:
            return Response(
                {'error': 'You are not assigned as a team leader'},
                status=status.HTTP_403_FORBIDDEN
            )

        try:
            batches = TicketImportBatch.objects.all() if is_admin else TicketImportBatch.objects.filter(user__in=team_members)
            batch = batches.get(pk=pk)
        except TicketImportBatch.DoesNotExist:
            return Response(
                {'error': 'Batch not found or not in your team'},
                status=status.HTTP_404_NOT_FOUND
            )

        # Reviewed batches can only be deleted by admins (matches delete_batch policy).
        if batch.reviewed_by and not (request.user.is_staff or request.user.is_superuser):
            return Response(
                {'error': 'Reviewed batches cannot be deleted without admin rights'},
                status=status.HTTP_403_FORBIDDEN
            )

        logger.info(
            "TL %s deleted team batch %d (user=%s, month=%s, records=%d)",
            request.user.username, batch.id, batch.user.username,
            batch.month, batch.record_count,
        )
        batch.delete()
        return Response({'message': 'Upload deleted'}, status=status.HTTP_200_OK)

    @action(detail=True, methods=['post'])
    def review_batch(self, request, pk=None):
        """Mark a batch as reviewed (TL/Admin only)."""
        try:
            batch = TicketImportBatch.objects.get(pk=pk)
        except TicketImportBatch.DoesNotExist:
            return Response(
                {'error': 'Batch not found'},
                status=status.HTTP_404_NOT_FOUND
            )

        reason = _review_batch_or_reason(batch, request.user, timezone.now())
        if reason:
            response_status = (
                status.HTTP_409_CONFLICT if reason == ALREADY_REVIEWED else status.HTTP_403_FORBIDDEN
            )
            return Response({'error': reason}, status=response_status)

        logger.info(
            "User %s reviewed batch %d (user=%s, month=%s)",
            request.user.username, batch.id, batch.user.username, batch.month,
        )

        return Response(
            {
                'message': 'Upload reviewed',
                'reviewed_at': batch.reviewed_at,
                'reviewed_by': request.user.username,
            },
            status=status.HTTP_200_OK
        )

    @action(detail=True, methods=['post'])
    def unreview_batch(self, request, pk=None):
        """Take a review back (rollback of ``review_batch``).

        An admin may take back any review. A leader may take back only a review they
        made themselves, so a month an admin reviewed stays admin-locked.
        """
        try:
            batch = TicketImportBatch.objects.get(pk=pk)
        except TicketImportBatch.DoesNotExist:
            return Response({'error': 'Batch not found'}, status=status.HTTP_404_NOT_FOUND)

        if not batch.reviewed_by_id:
            return Response(
                {'error': 'This upload is not reviewed.'}, status=status.HTTP_400_BAD_REQUEST
            )

        user = request.user
        is_admin = user.is_staff or user.is_superuser
        own_review = batch.reviewed_by_id == user.id and _can_tl_review_for_user(user, batch.user)
        if not (is_admin or own_review):
            return Response(
                {'error': 'Only an administrator, or the team leader who reviewed this upload, '
                          'can take the review back.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        logger.info(
            "User %s took back the review of batch %d (user=%s, month=%s, was reviewed by %s)",
            user.username, batch.id, batch.user.username, batch.month, batch.reviewed_by.username,
        )
        batch.reviewed_by = None
        batch.reviewed_at = None
        batch.save(update_fields=['reviewed_by', 'reviewed_at'])
        return Response({'message': 'Review taken back'}, status=status.HTTP_200_OK)

    @action(detail=False, methods=['post'])
    def bulk_review_batches(self, request):
        """Review several batches in one call (TL/Admin).

        Each batch is checked against the same permission rule as
        ``review_batch`` — one batch outside the caller's team, already
        reviewed, or already gone is reported in ``skipped`` with a reason.
        A TL reviewing 8 team members' March uploads
        does not lose the other 7 because one was deleted meanwhile.
        """
        batch_ids = request.data.get('batch_ids')
        if not isinstance(batch_ids, list) or not batch_ids:
            return Response(
                {'error': 'batch_ids must be a non-empty list of batch IDs.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(batch_ids) > 500 or not all(str(b).isdigit() for b in batch_ids):
            return Response(
                {'error': 'batch_ids must be at most 500 numeric IDs.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        batch_ids = [int(b) for b in batch_ids]

        batches = {
            b.id: b for b in
            TicketImportBatch.objects.filter(pk__in=batch_ids).select_related('user')
        }

        reviewed = []
        skipped = []
        now = timezone.now()
        for batch_id in batch_ids:
            batch = batches.get(batch_id)
            if batch is None:
                skipped.append({'batch_id': batch_id, 'reason': 'Batch not found.'})
                continue
            reason = _review_batch_or_reason(batch, request.user, now)
            if reason:
                skipped.append({'batch_id': batch_id, 'reason': reason})
                continue
            reviewed.append(batch_id)

        logger.info(
            "User %s bulk-reviewed %d batch(es), skipped %d",
            request.user.username, len(reviewed), len(skipped),
        )
        return Response(
            {'reviewed': reviewed, 'skipped': skipped}, status=status.HTTP_200_OK
        )


# ============================================================================
# DASHBOARD: KPI Queries
# ============================================================================

class TicketKPIDashboardViewSet(HrOnlyBlockedMixin, PluginPermissionMixin, viewsets.GenericViewSet):
    """
    Dashboard data for users, team leaders, and HR.
    """
    serializer_class = MonthlyKPISerializer
    permission_classes = [permissions.IsAuthenticated]
    plugin_name = 'ticket_kpi'
    throttle_scope = None  # set per action (tickets_export)
    permission_action_map = {
        'team_summary': 'view',
        'tickets_export': 'view',
        'team_trend': 'view',
        'team_yearly_summary': 'view',
    }

    @action(detail=False, methods=['get'])
    def monthly_summary(self, request):
        """Get KPI summary for a specific month.

        Optional `compare_month=YYYY-MM-DD` returns the comparison month's
        KPI plus deltas (current - previous) for the headline metrics, so the
        frontend can render delta badges without a second round-trip.
        """
        month_str = request.query_params.get('month')
        compare_month_str = request.query_params.get('compare_month')

        if not month_str:
            if request.query_params.get('year'):
                year, err = _parse_dashboard_year(request.query_params['year'])
                if err:
                    return err
                target_user, err = _dashboard_target(request)
                if err:
                    return err
                return Response({
                    **get_dashboard_year(target_user, year), 'comparison': None, 'subject': _subject_info(target_user),
                })
            return Response(
                {'error': 'month parameter required (YYYY-MM-DD)'},
                status=status.HTTP_400_BAD_REQUEST
            )

        month, err = _parse_month_param(month_str, 'month')
        if err:
            return err

        compare_month = None
        if compare_month_str:
            compare_month, err = _parse_month_param(compare_month_str, 'compare_month')
            if err:
                return err

        target_user, err = _dashboard_target(request)
        if err:
            return err

        kpi = None
        try:
            kpi = MonthlyKPI.objects.get(user=target_user, month=month)
            serializer = MonthlyKPISerializer(kpi)
            data = serializer.data
            data['has_data'] = True
        except MonthlyKPI.DoesNotExist:
            data = {
                'has_data': False,
                'month': month.strftime('%Y-%m-%d'),
                'total_tickets': 0,
                'closed_tickets': 0,
                'open_tickets': 0,
                'avg_resolution_hours': None,
                'min_resolution_hours': None,
                'max_resolution_hours': None,
                'p50_resolution_hours': None,
                'p75_resolution_hours': None,
                'p90_resolution_hours': None,
                'sla_compliance_pct': None,
                'sla_breached_count': 0,
                'by_category': {},
                'by_priority': {},
                'by_status': {},
                'field_breakdowns': {},
            }

        # Period-over-period comparison
        if compare_month is not None:
            data['comparison'] = self._build_comparison(kpi, target_user, compare_month)
        else:
            data['comparison'] = None

        data['subject'] = _subject_info(target_user)
        return Response(data)

    @staticmethod
    def _build_comparison(current_kpi, target_user, compare_month):
        """Build the comparison payload: previous month values + deltas."""
        try:
            prev = MonthlyKPI.objects.get(user=target_user, month=compare_month)
        except MonthlyKPI.DoesNotExist:
            return {
                'month': compare_month.strftime('%Y-%m-%d'),
                'has_data': False,
            }

        def _delta(cur, prv):
            if cur is None or prv is None:
                return None
            return round(cur - prv, 2)

        return {
            'month': compare_month.strftime('%Y-%m-%d'),
            'has_data': True,
            'total_tickets': prev.total_tickets,
            'closed_tickets': prev.closed_tickets,
            'avg_resolution_hours': prev.avg_resolution_hours,
            'p50_resolution_hours': prev.p50_resolution_hours,
            'p90_resolution_hours': prev.p90_resolution_hours,
            'sla_compliance_pct': prev.sla_compliance_pct,
            'total_tickets_delta': (
                current_kpi.total_tickets - prev.total_tickets
                if current_kpi else None
            ),
            'closed_tickets_delta': (
                current_kpi.closed_tickets - prev.closed_tickets
                if current_kpi else None
            ),
            'avg_resolution_delta': (
                _delta(current_kpi.avg_resolution_hours, prev.avg_resolution_hours)
                if current_kpi else None
            ),
            'p50_resolution_delta': (
                _delta(current_kpi.p50_resolution_hours, prev.p50_resolution_hours)
                if current_kpi else None
            ),
            'p90_resolution_delta': (
                _delta(current_kpi.p90_resolution_hours, prev.p90_resolution_hours)
                if current_kpi else None
            ),
            'sla_compliance_delta': (
                _delta(current_kpi.sla_compliance_pct, prev.sla_compliance_pct)
                if current_kpi else None
            ),
        }

    @action(detail=False, methods=['get'])
    def trend(self, request):
        """Get trend data for last N months."""
        if request.query_params.get('year'):
            year, err = _parse_dashboard_year(request.query_params['year'])
            if err:
                return err
            target_user, err = _dashboard_target(request)
            if err:
                return err
            return Response(get_dashboard_year(target_user, year)['monthly_breakdown'])

        months, err = _safe_months(request.query_params.get('months', 6))
        if err:
            return err
        target_user, err = _dashboard_target(request)
        if err:
            return err

        data = get_user_monthly_summary(target_user, months=months)
        return Response(data)

    @action(detail=False, methods=['get'])
    def categories(self, request):
        """Category, priority and status breakdown for a month or year, with optional filters.

        Supports user_id for TL/HR/Admin drill-down."""
        month_str = request.query_params.get('month')
        year_str = request.query_params.get('year')

        if not month_str and not year_str:
            return Response(
                {'error': 'month parameter required'},
                status=status.HTTP_400_BAD_REQUEST
            )

        if month_str:
            month, err = _parse_month_param(month_str)
        else:
            year, err = _parse_dashboard_year(year_str)
        if err:
            return err

        target_user, err = _dashboard_target(request)
        if err:
            return err

        client_id = None
        raw_client = request.query_params.get('client_id')
        if raw_client:
            client_id, err = _safe_int(raw_client, 'client_id')
            if err:
                return err
        group = request.query_params.get('status_group') or None
        if group is not None and group not in ('open', 'closed', 'cancelled', 'other'):
            return Response(
                {'error': 'status_group must be open, closed, cancelled or other'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if month_str:
            return Response(get_breakdown(target_user, month, client_id, group))

        clients = Client.objects.filter(
            ticket_import_batches__user=target_user,
            ticket_import_batches__month__year=year,
            ticket_import_batches__is_overridden=False,
        ).distinct().order_by('name').values('id', 'name')
        return Response({**get_dashboard_year(target_user, year, client_id, group), 'clients': list(clients)})

    @action(detail=False, methods=['get'])
    def team_summary(self, request):
        """Get aggregated KPI summary for the team leader's team."""
        month_str = request.query_params.get('month')
        if not month_str:
            return Response(
                {'error': 'month parameter required (YYYY-MM-DD)'},
                status=status.HTTP_400_BAD_REQUEST
            )

        month, err = _parse_month_param(month_str)
        if err:
            return err

        team_members, err = _team_roster(request)
        if err:
            return err

        data = get_team_monthly_summary(team_members, month)

        # Batch-fetch all MonthlyKPIs for team members + month (avoids N+1).
        team_member_ids = list(team_members.values_list('id', flat=True))
        kpi_map = {
            kpi.user_id: kpi
            for kpi in MonthlyKPI.objects.filter(
                user_id__in=team_member_ids, month=month
            )
        }

        # Build per-member breakdown from the prefetched map.
        member_kpis = []
        for member in team_members:
            kpi = kpi_map.get(member.id)
            name = f"{member.first_name} {member.last_name}".strip() or member.username
            if kpi:
                member_kpis.append({
                    'user_id': member.id,
                    'username': member.username,
                    'name': name,
                    'total_tickets': kpi.total_tickets,
                    'closed_tickets': kpi.closed_tickets,
                    'open_tickets': kpi.open_tickets,
                    'avg_resolution_hours': kpi.avg_resolution_hours,
                    'sla_compliance_pct': kpi.sla_compliance_pct,
                    'sla_breached_count': kpi.sla_breached_count,
                    'fields_populated': _fields_populated(kpi),
                    'field_breakdowns': kpi.field_breakdowns or {},
                })
            else:
                member_kpis.append({
                    'user_id': member.id,
                    'username': member.username,
                    'name': name,
                    'total_tickets': 0,
                    'closed_tickets': 0,
                    'open_tickets': 0,
                    'avg_resolution_hours': None,
                    'sla_compliance_pct': None,
                    'sla_breached_count': 0,
                    'fields_populated': [],
                    'field_breakdowns': {},
                })

        data['members'] = member_kpis
        data.update(_team_percentiles(team_members, batch__month=month))
        return Response(data)

    @action(detail=False, methods=['get'])
    def team_trend(self, request):
        """Get 6-month trend for the team leader's team. Supports month anchor."""
        months, err = _safe_months(request.query_params.get('months', 6))
        if err:
            return err
        month_str = request.query_params.get('month')

        team_members, err = _team_roster(request)
        if err:
            return err

        # Anchor trend window to provided month or current month (first-of-month)
        if month_str:
            month, err = _parse_month_param(month_str)
            if err:
                return err
            anchor = datetime(month.year, month.month, 1)
        else:
            now = timezone.now()
            anchor = datetime(now.year, now.month, 1)

        from django.db.models import Sum, Avg
        from .models import MonthlyKPI

        team_data = []
        for i in range(months - 1, -1, -1):
            # Subtract i months from the anchor using correct arithmetic.
            # (anchor.month - 1 - i) handles the 0-based month index, then
            # modulo 12 gives the correct month, and the year adjusts for
            # any underflow. This works for any i, not just i <= 12.
            total_months = anchor.year * 12 + (anchor.month - 1) - i
            month_date = datetime(total_months // 12, total_months % 12 + 1, 1)

            kpis = MonthlyKPI.objects.filter(
                user__in=team_members,
                month=month_date
            )

            if kpis.exists():
                totals = kpis.aggregate(
                    total=Sum('total_tickets'),
                    avg_res=Avg('avg_resolution_hours'),
                    avg_sla=Avg('sla_compliance_pct'),
                )
                team_data.append({
                    'month': month_date.strftime('%Y-%m'),
                    'total_tickets': totals['total'] or 0,
                    'avg_resolution_hours': round(totals['avg_res'], 2) if totals['avg_res'] else None,
                    'sla_compliance_pct': round(totals['avg_sla'], 1) if totals['avg_sla'] else None,
                })
            else:
                team_data.append({
                    'month': month_date.strftime('%Y-%m'),
                    'total_tickets': 0,
                    'avg_resolution_hours': None,
                    'sla_compliance_pct': None,
                })

        return Response(team_data)

    @action(detail=False, methods=['get'])
    def team_yearly_summary(self, request):
        """Get full-year KPI summary for the team leader's team.

        Returns yearly totals per member plus a monthly breakdown so the TL
        can review the whole year on one page without navigating per-month.
        """
        year_str = request.query_params.get('year')
        if not year_str:
            return Response(
                {'error': 'year parameter required (YYYY)'},
                status=status.HTTP_400_BAD_REQUEST
            )
        try:
            year = int(year_str)
        except ValueError:
            return Response(
                {'error': 'Invalid year format. Use YYYY'},
                status=status.HTTP_400_BAD_REQUEST
            )

        team_members, err = _team_roster(request)
        if err:
            return err

        team_user_ids = list(team_members.values_list('id', flat=True))
        summary = compute_yearly_summary(year, user_ids=team_user_ids)

        # Batch-fetch all MonthlyKPIs for team members + year (avoids N+1).
        all_kpis = MonthlyKPI.objects.filter(
            user_id__in=team_user_ids, month__year=year
        )
        kpis_by_user: dict[int, list] = {}
        for kpi in all_kpis:
            kpis_by_user.setdefault(kpi.user_id, []).append(kpi)

        # Enrich per_user_summary with fields_populated + sla for the TL view
        per_user = []
        for row in summary.get('per_user_summary', []):
            user_id = row['user_id']
            member_kpis = kpis_by_user.get(user_id, [])
            sla_vals = [k.sla_compliance_pct for k in member_kpis if k.sla_compliance_pct is not None]
            avg_sla = round(sum(sla_vals) / len(sla_vals), 1) if sla_vals else None
            # Aggregate fields populated across the year
            all_fields = set()
            for k in member_kpis:
                all_fields.update(_fields_populated(k))
            per_user.append({
                **row,
                'sla_compliance_pct': avg_sla,
                'fields_populated': sorted(all_fields),
                'months_with_data': len(member_kpis),
                'closed_tickets': sum(k.closed_tickets for k in member_kpis),
                'sla_breached_count': sum(k.sla_breached_count for k in member_kpis),
            })

        summary['per_user_summary'] = per_user
        summary['team_size'] = len(team_user_ids)
        summary.update(_team_percentiles(team_members, batch__month__year=year))
        return Response(summary)

    @action(detail=False, methods=['get'])
    def tickets(self, request):
        """List individual normalized ticket rows for a user + month OR year.

        Returns the raw uploaded rows (with every dynamically discovered
        column from ``raw_data``), server-side filtered and paginated, plus
        the union of available fields and distinct filter values so the
        frontend can render dynamic columns and filter dropdowns.

        Query params (one of month/year is required):
            month (YYYY-MM-DD) — single month
            year (YYYY) — all 12 months of the given year
            user_id (optional, defaults to request.user; TL/HR/Admin drill-down)
            status, priority, category, assignee, requester (optional exact filters)
            search (optional, icontains across ticket_id/title/assignee/requester)
            sla_breached (optional, 'true'/'false')
            field_<name> (optional, dynamic raw_data field exact filter)
            ordering (optional, a ticket column, "-" for descending)
            page, page_size (optional, default 25, max 100)
        """
        time_filter, err = _ticket_time_filter(request)
        if err:
            return err

        target_user, err = _dashboard_target(request)
        if err:
            return err
        base_qs = active_tickets(target_user, **time_filter)

        # ---- Dynamic field discovery + filter options ----
        # Read from the pre-computed MonthlyKPI.field_breakdowns instead of
        # scanning every ticket in the month: that scan used to run on every
        # page view, unfiltered and unpaginated, decoding raw_data for every
        # row before any filter or pagination was applied. field_breakdowns
        # is a {field: {value: count}} dict per KPI row, already computed by
        # compute_monthly_kpi and covering both standard fields and every
        # dynamic raw_data field — its keys ARE the distinct-value list this
        # needed, at the cost of at most 12 small rows instead of every
        # ticket. See ``analytics._build_field_breakdowns``.
        standard_fields = [
            'ticket_id', 'title', 'status', 'created_at', 'resolved_at',
            'assignee', 'requester', 'priority', 'category',
            'time_to_resolution_hours', 'sla_breached',
        ]
        standard_set = set(standard_fields)
        # MonthlyKPI.month mirrors TicketImportBatch.month, so the same
        # month/year window keys apply with the ``batch__`` prefix dropped.
        kpi_time_filter = {k[len('batch__'):]: v for k, v in time_filter.items()}
        kpi_qs = MonthlyKPI.objects.filter(
            user=target_user, **kpi_time_filter
        ).only('field_breakdowns')

        field_values: dict = {}
        for kpi in kpi_qs:
            for field_name, counts in (kpi.field_breakdowns or {}).items():
                field_values.setdefault(field_name, set()).update(counts.keys())

        extra_fields = {name for name in field_values if name not in standard_set}
        for field_map in (
            TicketImportBatch.objects.filter(
                user=target_user, is_overridden=False, **kpi_time_filter
            ).values_list('detected_field_map', flat=True)
        ):
            duration_col = (field_map or {}).get('business_duration')
            if duration_col and duration_col not in standard_set:
                extra_fields.add(duration_col)
        available_fields = standard_fields + sorted(extra_fields)
        filter_options = {
            fname: sorted(values) for fname, values in field_values.items()
        }
        for fname in ('status', 'priority', 'category', 'assignee', 'requester'):
            filter_options.setdefault(fname, [])

        qs, err = _filter_tickets(request, base_qs)
        if err:
            return err

        total_count = qs.count()

        # ---- Pagination ----
        page_size, err = _safe_int(request.query_params.get('page_size', 25), 'page_size')
        if err:
            return err
        page_size = max(1, min(page_size, 100))
        page, err = _safe_int(request.query_params.get('page', 1), 'page')
        if err:
            return err
        page = max(1, page)
        total_pages = max(1, (total_count + page_size - 1) // page_size)
        page = min(page, total_pages)
        offset = (page - 1) * page_size
        page_qs = qs[offset:offset + page_size]

        results = NormalizedTicketSerializer(page_qs, many=True).data

        return Response({
            'count': total_count,
            'page': page,
            'page_size': page_size,
            'total_pages': total_pages,
            'results': results,
            'available_fields': available_fields,
            'filter_options': filter_options,
        })

    @extend_schema(responses={(200, 'text/csv'): OpenApiTypes.STR})
    @action(detail=False, methods=['get'], throttle_scope='export')
    def tickets_export(self, request):
        """Ticket rows as CSV for one person, or the leader's team with ``team=true``.

        Takes the list's period, filter and ordering parameters. A Project
        Manager reads rows on screen only and cannot export another person's.
        """
        time_filter, err = _ticket_time_filter(request)
        if err:
            return err
        if request.query_params.get('team') == 'true':
            members = _get_tl_team_members(request.user)
            if not members:
                return _error_response('You are not assigned as a team leader', status.HTTP_403_FORBIDDEN)
            owners = list(members)
        else:
            user_id = request.query_params.get('user_id')
            target = request.user
            if user_id:
                user_id, err = _safe_int(user_id, 'user_id')
                if err:
                    return err
                target, err = _check_cross_user_access(request, user_id)
                if err:
                    return err
            owners = [target]

        rows = []
        for owner in owners:
            qs, err = _filter_tickets(request, active_tickets(owner, **time_filter))
            if err:
                return err
            name = owner.get_full_name() or owner.username
            rows.extend((name, *row) for row in qs.values_list(*TICKET_EXPORT_COLUMNS).iterator())
        return csv_response('tickets.csv', ('name', *TICKET_EXPORT_COLUMNS), rows, stream=False)


def _fields_populated(kpi):
    """Return a list of human-readable field names that have data in this KPI.

    Used by the TL team page to show which breakdowns are available per member
    so the TL knows what they can drill into without opening the full dashboard.
    """
    fields = []
    if kpi.total_tickets > 0:
        fields.append('tickets')
    if kpi.avg_resolution_hours is not None:
        fields.append('resolution_time')
    if kpi.sla_compliance_pct is not None:
        fields.append('sla')
    if kpi.by_category:
        fields.append('category')
    if kpi.by_priority:
        fields.append('priority')
    if kpi.by_status:
        fields.append('status')
    # Dynamic field breakdowns (any custom categorical fields)
    if kpi.field_breakdowns:
        for key in kpi.field_breakdowns:
            # Skip the standard ones already covered above
            if key.lower() not in {'status', 'priority', 'category'}:
                fields.append(key)
    return fields


def _get_tl_team_members(user):
    """Return a queryset of Users managed by this team leader.

    Scope comes from core's ``UserProfile.get_team_member_ids()`` (link-only:
    direct italian_tl/albanian_tl FKs) so KPI can never drift from the rest of
    the app. Managers are the reporting line above the measured people, so other
    Managers are left out. Includes the TL themselves so their own data appears
    in team dashboards/reports.
    """
    if not hasattr(user, 'profile') or not has_team_leader_role(user):
        return User.objects.none()
    ids = (user.profile.get_team_member_ids() - italian_tl_user_ids()) | {user.id}
    return User.objects.filter(id__in=ids).select_related('profile').order_by('username')


def _team_percentiles(members, **period):
    """Resolution percentiles over every resolved ticket of the team, not an average of averages."""
    hours = sorted(
        NormalizedTicket.objects.filter(
            batch__user__in=members, batch__is_overridden=False,
            time_to_resolution_hours__isnull=False, **period,
        ).values_list('time_to_resolution_hours', flat=True)
    )
    figures = _resolution_percentiles(hours)
    return {key: figures[key] for key in ('p50_resolution_hours', 'p90_resolution_hours')}


def _subject_info(user):
    """Team and seniority shown beside a person's name on their performance page."""
    membership = (
        TeamMembership.objects.filter(
            user_profile__user=user, team__is_active=True, team__is_deleted=False, is_deleted=False,
        )
        .select_related('team')
        .order_by('-is_primary_team', 'pk')
        .first()
    )
    profile = getattr(user, 'profile', None)
    return {
        'team_name': membership.team.name if membership else None,
        'seniority': profile.get_seniority_level_display() if profile and profile.seniority_level else None,
    }


def _team_roster(request):
    """The team the team endpoints describe, as ``(users, error)``.

    A leader gets their own team. A Project Manager names one paired Line
    Manager with ``line_manager_id`` and reads that team; the parameter is
    refused for everyone else.
    """
    lm_param = request.query_params.get('line_manager_id')
    if lm_param is None:
        members = _get_tl_team_members(request.user)
        if not members:
            return None, _error_response('You are not assigned as a team leader', status.HTTP_403_FORBIDDEN)
        return members, None

    from apps.users.services.pm_scope import get_pm_scope, is_pm

    lm_id, err = _safe_int(lm_param, 'line_manager_id')
    if err:
        return None, err
    scope = get_pm_scope(request.user) if is_pm(request.user) else None
    if scope is None or lm_id not in scope.line_manager_ids:
        return None, _error_response('Permission denied', status.HTTP_403_FORBIDDEN)
    ids = {lm_id} | scope.members_by_lm.get(lm_id, set())
    ids -= italian_tl_user_ids(among=ids)
    return User.objects.filter(id__in=ids).select_related('profile').order_by('username'), None


TICKET_SORT_COLUMNS = frozenset({
    'ticket_id', 'title', 'status', 'priority', 'category', 'assignee', 'requester',
    'created_at', 'resolved_at', 'time_to_resolution_hours', 'sla_breached',
})

TICKET_EXPORT_COLUMNS = (
    'ticket_id', 'title', 'status', 'priority', 'category', 'assignee', 'requester',
    'created_at', 'resolved_at', 'time_to_resolution_hours', 'sla_breached',
)


def _ticket_time_filter(request):
    """``month`` or ``year`` as a ticket queryset filter: ``(filter, error)``."""
    month_str = request.query_params.get('month')
    year_str = request.query_params.get('year')
    if not month_str and not year_str:
        return None, _error_response(
            'month (YYYY-MM-DD) or year (YYYY) parameter required', status.HTTP_400_BAD_REQUEST)
    if month_str:
        month, err = _parse_month_param(month_str)
        return (None, err) if err else ({'batch__month': month}, None)
    year, err = _parse_dashboard_year(year_str)
    return (None, err) if err else ({'batch__month__year': year}, None)


def _filter_tickets(request, qs):
    """Apply the ticket list's query filters and ordering: ``(queryset, error)``."""
    params = request.query_params
    for field in ('status', 'priority', 'category', 'assignee', 'requester'):
        value = params.get(field)
        if value:
            qs = qs.filter(**{field: value})
    sla = params.get('sla_breached')
    if sla:
        qs = qs.filter(sla_breached=(sla.lower() == 'true'))
    standby = params.get('is_standby')
    if standby:
        if standby.lower() not in ('true', 'false'):
            return None, _error_response('is_standby must be true or false', status.HTTP_400_BAD_REQUEST)
        qs = qs.filter(is_standby=(standby.lower() == 'true'))
    search = params.get('search')
    if search:
        qs = qs.filter(
            Q(ticket_id__icontains=search)
            | Q(title__icontains=search)
            | Q(assignee__icontains=search)
            | Q(requester__icontains=search)
        )
    # Any "field_<name>" parameter filters that raw_data key.
    for key in params:
        if key.startswith('field_'):
            name, value = key[len('field_'):], params.get(key)
            if name and value:
                qs = qs.filter(**{f'raw_data__{name}': value})

    ordering = params.get('ordering')
    if not ordering:
        return qs.order_by('-created_at', '-id'), None
    column = ordering.removeprefix('-')
    if column not in TICKET_SORT_COLUMNS:
        return None, _error_response('Invalid ordering column', status.HTTP_400_BAD_REQUEST)
    expression = F(column).desc(nulls_last=True) if ordering.startswith('-') else F(column).asc(nulls_last=True)
    return qs.order_by(expression, 'id'), None


def _is_tl_for_user(tl_user, target_user):
    """Return True if tl_user is a team leader for target_user (not themselves)."""
    if tl_user == target_user:
        return False
    if not hasattr(tl_user, 'profile') or not has_team_leader_role(tl_user):
        return False
    # Managers are the reporting line above measured people (item 40): the
    # roster helper leaves them out, so this predicate must as well.
    return (
        target_user.id in tl_user.profile.get_team_member_ids()
        and target_user.id not in italian_tl_user_ids()
    )


def _can_tl_review_for_user(reviewer, target_user):
    """Return True if reviewer is a team leader who may review target_user's items (including self)."""
    if not has_team_leader_role(reviewer):
        return False
    if reviewer == target_user:
        return True
    return _is_tl_for_user(reviewer, target_user)


ALREADY_REVIEWED = 'This upload is already reviewed.'


def _review_batch_or_reason(batch, user, reviewed_at) -> Optional[str]:
    """Stamp ``batch`` reviewed by ``user``, or return a reason it can't be.

    Shared by ``review_batch`` and ``bulk_review_batches`` so the permission
    rule and the save can't drift between the single and bulk paths. Returns
    ``None`` on success (batch is already saved); a non-empty string means
    nothing was written.
    """
    is_admin = user.is_staff or user.is_superuser
    if not is_admin and not _can_tl_review_for_user(user, batch.user):
        return "Only administrators or the user's team leader can review this upload."
    # A concurrent single or bulk review may have stamped the row since it was read.
    updated = TicketImportBatch.objects.filter(pk=batch.pk, reviewed_by__isnull=True).update(
        reviewed_by=user, reviewed_at=reviewed_at,
    )
    if not updated:
        return ALREADY_REVIEWED
    batch.reviewed_at = reviewed_at
    return None


def _check_cross_user_access(request, target_user_id, *, allow_pm_dashboard=False):
    """Validate that `request.user` may access `target_user_id`'s data.

    Returns (target_user, None) on success, or (None, Response) on denial.
    Enforces:
      - Self access always allowed
      - Admin/superuser allowed
      - HR allowed (intentional broad access for HR reporting)
      - TL allowed ONLY for users in their team
    """
    if target_user_id == request.user.id:
        return request.user, None

    is_admin = request.user.is_staff or request.user.is_superuser
    is_hr = hasattr(request.user, 'profile') and request.user.profile.is_hr
    is_tl = hasattr(request.user, 'profile') and has_team_leader_role(request.user)
    from apps.users.services.pm_scope import get_pm_scope, is_pm

    is_pm_read = allow_pm_dashboard and is_pm(request.user)

    if not (is_admin or is_hr or is_tl or is_pm_read):
        return None, Response(
            {'error': 'Permission denied'},
            status=status.HTTP_403_FORBIDDEN,
        )

    try:
        target_user = User.objects.get(id=target_user_id)
    except User.DoesNotExist:
        return None, Response(
            {'error': 'User not found'},
            status=status.HTTP_404_NOT_FOUND,
        )

    # TLs are scoped to their own team members; PMs are read-only for paired LMs & their teams.
    if not (is_admin or is_hr):
        allowed_by_tl = is_tl and _is_tl_for_user(request.user, target_user)
        allowed_by_pm = (
            is_pm_read and target_user.id in get_pm_scope(request.user).all_visible_user_ids
            and target_user.id not in italian_tl_user_ids(among={target_user.id})
        )
        if not (allowed_by_tl or allowed_by_pm):
            return None, Response(
                {'error': "You can only view your team members' data"},
                status=status.HTTP_403_FORBIDDEN,
            )

    return target_user, None


def _dashboard_target(request):
    user_id = request.query_params.get('user_id')
    if not user_id:
        return request.user, None
    user_id, err = _safe_int(user_id, 'user_id')
    return (None, err) if err else _check_cross_user_access(
        request, user_id, allow_pm_dashboard=request.method in ('GET', 'HEAD')
    )


def _parse_dashboard_year(value):
    year, err = _safe_int(value, 'year')
    if err or not 1 <= year <= 9999:
        return None, _error_response('Invalid year format. Use YYYY', status.HTTP_400_BAD_REQUEST)
    return year, None


def _safe_int(value, field_name='parameter'):
    """Convert `value` to int, returning (int, None) or (None, Response 400)."""
    try:
        return int(value), None
    except (ValueError, TypeError):
        return None, Response(
            {'error': f'Invalid {field_name} format'},
            status=status.HTTP_400_BAD_REQUEST,
        )


MAX_TREND_MONTHS = 36


def _safe_months(value):
    """Parse the trend window: an int in 1..MAX_TREND_MONTHS, else a 400."""
    months, err = _safe_int(value, 'months')
    if err:
        return None, err
    if not 1 <= months <= MAX_TREND_MONTHS:
        return None, Response(
            {'error': f'months must be between 1 and {MAX_TREND_MONTHS}'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return months, None


def _parse_month_param(value, field_name='month'):
    """Parse YYYY-MM-DD and normalize to the first day of that month.

    MonthlyKPI / TicketImportBatch store months as first-of-month only.
    Accepting mid-month dates without normalization silently returns has_data=False.
    """
    try:
        parsed = datetime.strptime(value, '%Y-%m-%d').date()
    except (ValueError, TypeError):
        return None, Response(
            {'error': f'Invalid {field_name} format. Use YYYY-MM-DD'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return parsed.replace(day=1), None


def _parse_user_ids(value):
    """Parse a comma-separated user ID query parameter safely."""
    if not isinstance(value, str) or not value.strip():
        return None, Response(
            {'error': 'user_ids must be a comma-separated list of integers'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    try:
        values = [int(part.strip()) for part in value.split(',')]
    except (TypeError, ValueError):
        return None, Response(
            {'error': 'user_ids must be a comma-separated list of integers'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if any(user_id <= 0 for user_id in values):
        return None, Response(
            {'error': 'user_ids must contain positive integers'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return set(values), None


# ============================================================================
# REPORTS: Yearly Export
# ============================================================================

class TicketKPIReportViewSet(HrOnlyBlockedMixin, PluginPermissionMixin, viewsets.GenericViewSet):
    """
    Yearly report generation for admin/TL/HR.
    """
    serializer_class = MonthlyKPISerializer
    permission_classes = [permissions.IsAuthenticated]
    plugin_name = 'ticket_kpi'
    throttle_scope = 'export'
    permission_action_map = {
        'yearly_summary': 'view',
        'export_excel': 'view',
        'export_csv': 'view',
        'year_pack': 'view',
        'purge_media': 'manage',
    }

    @action(detail=False, methods=['get'], url_path='year-pack')
    def year_pack(self, request):
        """One person's year as PDF, XLSX or ZIP: the caller's own, or ``?user_id=``."""
        today = business_today()
        year, fmt = parse_year_pack_params(request.query_params, today)
        subject, error = self._year_pack_subject(request)
        if error:
            return error
        response = subject_year_pack_response(request.user, subject, year, fmt, today)
        if subject.id != request.user.id and response.status_code == status.HTTP_200_OK:
            _audit(request.user, 'export', f"Year pack {year} ({fmt}) exported for user #{subject.id}", subject)
        return response

    def _year_pack_subject(self, request):
        """Same visibility as the member's Performance page, with one refusal for every miss."""
        raw_user_id = request.query_params.get('user_id')
        if not raw_user_id:
            return request.user, None
        user_id, error = _safe_int(raw_user_id, 'user_id')
        if error:
            return None, error
        subject, denied = _check_cross_user_access(request, user_id)
        if denied:
            raise PermissionDenied('You can export your own year pack or one of your team members.')
        return subject, None

    def _parse_report_params(self, request):
        """Parse and validate common ``year`` and optional ``team_id`` query params."""
        raw_year = request.query_params.get('year', str(timezone.now().year))
        try:
            year = int(raw_year)
        except (TypeError, ValueError):
            return None, None, Response(
                {'error': 'year must be an integer'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if year < 2000 or year > 2100:
            return None, None, Response(
                {'error': 'year must be between 2000 and 2100'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        raw_team_id = request.query_params.get('team_id')
        if raw_team_id is not None:
            try:
                team_id = int(raw_team_id)
            except (TypeError, ValueError):
                return None, None, Response(
                    {'error': 'team_id must be an integer'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        else:
            team_id = None
        return year, team_id, None

    def _resolve_export_user_ids(self, request, team_id=None):
        """Resolve and authorize requested export user IDs."""
        user = request.user
        is_admin = user.is_staff or user.is_superuser
        is_hr = hasattr(user, 'profile') and user.profile.is_hr
        is_tl = hasattr(user, 'profile') and has_team_leader_role(user)

        if team_id is not None:
            try:
                team = Team.objects.get(id=team_id)
            except (Team.DoesNotExist, ValueError, TypeError):
                return None, Response(
                    {'error': 'Team not found'}, status=status.HTTP_404_NOT_FOUND
                )
            if not (is_admin or is_hr) and team.team_leader != user:
                return None, Response(
                    {'error': 'You can only view your own team'},
                    status=status.HTTP_403_FORBIDDEN,
                )
            team_member_ids = set(team.members.values_list('user__id', flat=True))
            if is_admin or is_hr:
                requested_ids = team_member_ids
            else:
                # Internal data scope is link-only: a calendar Team member who is
                # not linked via italian_tl/albanian_tl is excluded rather than
                # triggering a 403 for the team's own leader.
                allowed_ids = set(_get_tl_team_members(user).values_list('id', flat=True))
                requested_ids = team_member_ids & allowed_ids
        else:
            raw_user_ids = request.query_params.get('user_ids')
            if raw_user_ids is None:
                if is_tl and not (is_admin or is_hr):
                    requested_ids = set(_get_tl_team_members(user).values_list('id', flat=True))
                elif not (is_admin or is_hr):
                    requested_ids = {user.id}
                else:
                    requested_ids = None
            else:
                requested_ids, error = _parse_user_ids(raw_user_ids)
                if error:
                    return None, error

        if requested_ids is None:
            return None, None

        if is_admin or is_hr:
            return sorted(requested_ids), None

        allowed_ids = {user.id}
        if is_tl:
            allowed_ids.update(_get_tl_team_members(user).values_list('id', flat=True))
        unauthorized_ids = requested_ids - allowed_ids
        if unauthorized_ids:
            return None, Response(
                {'error': 'Requested users are outside your permitted scope'},
                status=status.HTTP_403_FORBIDDEN,
            )
        return sorted(requested_ids), None

    @action(detail=False, methods=['get'])
    def yearly_summary(self, request):
        """Get aggregated yearly summary."""
        year, team_id, error = self._parse_report_params(request)
        if error:
            return error

        user_ids, error = self._resolve_export_user_ids(request, team_id=team_id)
        if error:
            return error
        if user_ids is None and not (
            request.user.is_staff
            or request.user.is_superuser
            or getattr(getattr(request.user, 'profile', None), 'is_hr', False)
        ):
            user_ids = [request.user.id]

        data = compute_yearly_summary(year, user_ids=user_ids)
        return Response(data)

    @action(detail=False, methods=['get'])
    def export_excel(self, request):
        """Generate and download yearly Excel report."""
        from openpyxl import Workbook
        from core.utils.csv_safe import xlsx_safe_row

        year, team_id, error = self._parse_report_params(request)
        if error:
            return error
        user_ids, error = self._resolve_export_user_ids(request, team_id=team_id)
        if error:
            return error

        data = compute_yearly_summary(year, user_ids=user_ids)

        wb = Workbook()

        # Sheet 1: Summary
        ws1 = wb.active
        ws1.title = "Summary"
        ws1.append(['Metric', 'Value'])
        ws1.append(['Year', year])
        ws1.append(['Users with Data', data['users_with_data']])
        ws1.append(['Total Tickets', data['total_tickets']])
        ws1.append(['Avg Resolution (h)', data.get('avg_resolution_hours', 'N/A')])
        ws1.append(['SLA Compliance (%)', data.get('sla_compliance_pct', 'N/A')])

        # Sheet 2: Monthly Breakdown
        ws2 = wb.create_sheet("Monthly Breakdown")
        ws2.append(['Month', 'Total Tickets', 'Avg Resolution (h)', 'SLA Compliance (%)'])
        for m in data['monthly_breakdown']:
            ws2.append([
                m['month'],
                m['total_tickets'],
                m.get('avg_resolution_hours', 'N/A'),
                m.get('sla_compliance_pct', 'N/A'),
            ])

        # Sheet 3: Per-User Summary
        ws3 = wb.create_sheet("Per-User Summary")
        ws3.append(['User', 'Name', 'Total Tickets', 'Avg Resolution (h)', 'SLA Compliance (%)'])
        for u in data['per_user_summary']:
            ws3.append(xlsx_safe_row([
                u['username'],
                u['name'],
                u['total_tickets'],
                u.get('avg_resolution_hours', 'N/A'),
                u.get('sla_compliance_pct', 'N/A'),
            ]))

        response = HttpResponse(
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
        response['Content-Disposition'] = f'attachment; filename="ticket_kpi_report_{year}.xlsx"'
        wb.save(response)
        return response

    @action(detail=False, methods=['get'])
    def export_csv(self, request):
        """Generate and download yearly CSV report."""

        year, team_id, error = self._parse_report_params(request)
        if error:
            return error
        user_ids, error = self._resolve_export_user_ids(request, team_id=team_id)
        if error:
            return error

        data = compute_yearly_summary(year, user_ids=user_ids)

        header = ['Year', 'User', 'Name', 'Total Tickets', 'Avg Resolution (h)', 'SLA Compliance (%)']
        rows = (
            (
                year,
                u['username'],
                u['name'],
                u['total_tickets'],
                u.get('avg_resolution_hours', ''),
                u.get('sla_compliance_pct', ''),
            )
            for u in data['per_user_summary']
        )
        return csv_response(f'ticket_kpi_report_{year}.csv', header, rows, stream=False)

    @action(detail=False, methods=['post'], permission_classes=[permissions.IsAdminUser])
    def purge_media(self, request):
        """Delete all uploaded ticket import files from media storage."""
        import shutil
        from django.conf import settings

        media_dir = Path(settings.MEDIA_ROOT) / 'ticket_imports'
        deleted_count = 0
        deleted_bytes = 0

        if media_dir.exists():
            for item in media_dir.rglob('*'):
                if item.is_file():
                    deleted_bytes += item.stat().st_size
                    deleted_count += 1
            shutil.rmtree(media_dir)

        return Response({
            'status': 'success',
            'message': f'Purged {deleted_count} uploaded files ({deleted_bytes / (1024*1024):.1f} MB)',
            'files_deleted': deleted_count,
            'bytes_deleted': deleted_bytes,
        })

    @action(detail=False, methods=['get'], permission_classes=[permissions.IsAdminUser])
    def stats(self, request):
        """Get plugin statistics for admin dashboard."""
        from .models import TicketImportBatch, NormalizedTicket, MonthlyKPI, ExportProfile

        total_uploads = TicketImportBatch.objects.count()
        total_tickets = NormalizedTicket.objects.count()
        total_profiles = ExportProfile.objects.filter(is_active=True).count()
        months_with_data = MonthlyKPI.objects.values('month').distinct().count()

        # Disk usage
        from django.conf import settings
        media_dir = Path(settings.MEDIA_ROOT) / 'ticket_imports'
        disk_bytes = 0
        if media_dir.exists():
            for item in media_dir.rglob('*'):
                if item.is_file():
                    disk_bytes += item.stat().st_size

        return Response({
            'total_uploads': total_uploads,
            'total_tickets': total_tickets,
            'active_profiles': total_profiles,
            'months_with_data': months_with_data,
            'disk_usage_mb': round(disk_bytes / (1024 * 1024), 2),
        })


# ============================================================================
# EVIDENCE: KPI evidence uploads and review
# ============================================================================

class KPIEvidenceViewSet(HrOnlyBlockedMixin, PluginPermissionMixin, viewsets.ModelViewSet):
    """
    Evidence uploads (PDFs, images, email threads) linked to users, months, and clients.
    """
    queryset = KPIEvidence.objects.all().order_by('-created_at')
    serializer_class = KPIEvidenceSerializer
    permission_classes = [permissions.IsAuthenticated]
    plugin_name = 'ticket_kpi'
    parser_classes = [MultiPartParser, FormParser]
    throttle_scope = 'evidence_upload'

    def get_queryset(self):
        user = self.request.user
        is_admin = user.is_staff or user.is_superuser
        is_hr = hasattr(user, 'profile') and user.profile.is_hr
        is_tl = hasattr(user, 'profile') and has_team_leader_role(user)

        qs = KPIEvidence.objects.all().select_related('user', 'reviewed_by').prefetch_related('clients')

        if not (is_admin or is_hr or is_tl):
            # Asking for someone else's documents must return nothing, not the viewer's own
            # under that person's name (a Project Manager opens team members' pages).
            if self.request.query_params.get('user_id') not in (None, '', str(user.id)):
                return KPIEvidence.objects.none()
            qs = qs.filter(user=user)
        else:
            target_user_id = self.request.query_params.get('user_id')
            target_id = None
            if target_user_id:
                try:
                    target_id = int(target_user_id)
                except (ValueError, TypeError):
                    return KPIEvidence.objects.none()
            if target_id and not (is_admin or is_hr):
                # TLs can only view users they manage
                if not _get_tl_team_members(user).filter(id=target_id).exists():
                    return KPIEvidence.objects.none()
            elif not target_id and not (is_admin or is_hr):
                # SEC-02: no user_id must not widen a TL to every user's rows.
                qs = qs.filter(Q(user=user) | Q(user__in=_get_tl_team_members(user)))
            if target_id:
                qs = qs.filter(user_id=target_id)

        month = self.request.query_params.get('month')
        if month:
            # Accept YYYY-MM-DD or YYYY-MM; always store/filter as first-of-month.
            month_date = None
            for fmt in ('%Y-%m-%d', '%Y-%m'):
                try:
                    month_date = datetime.strptime(month, fmt).date().replace(day=1)
                    break
                except ValueError:
                    continue
            if month_date is None:
                return KPIEvidence.objects.none()
            qs = qs.filter(month=month_date)

        client_id = self.request.query_params.get('client_id')
        if client_id:
            qs = qs.filter(clients__id=client_id)

        status = self.request.query_params.get('status')
        if status:
            qs = qs.filter(status=status)

        return qs.distinct().order_by('-created_at')

    def _validate_client_ids(self, user, client_ids, current_ids=()):
        """Ensure selected clients belong to the user (or any client if unassigned).

        ``current_ids`` are the clients already linked to the record being edited;
        only clients added on top of them must be active.
        """
        if not client_ids:
            return client_ids
        user_client_ids = set()
        if hasattr(user, 'profile'):
            user_client_ids = set(user.profile.clients.values_list('id', flat=True))
        if not user_client_ids:
            # Unassigned users may use any active client
            return [cid for cid in client_ids if Client.objects.filter(id=cid, is_active=True).exists()]
        selected = set(client_ids)
        invalid = selected - user_client_ids
        if invalid:
            raise serializers.ValidationError(
                f"Invalid client selection: {list(invalid)}. You can only use your assigned clients."
            )
        archived_message = archived_client_error(
            Client.objects.filter(pk__in=selected - set(current_ids))
        )
        if archived_message:
            raise serializers.ValidationError(archived_message)
        return client_ids

    def _check_evidence_permission(self, evidence):
        user = self.request.user
        is_admin = user.is_staff or user.is_superuser
        if is_admin:
            return
        if evidence.user == user:
            return
        if _is_tl_for_user(user, evidence.user):
            return
        if hasattr(user, 'profile') and user.profile.is_hr:
            return
        raise PermissionDenied("You do not have permission to access this document.")

    def get_object(self):
        obj = super().get_object()
        self._check_evidence_permission(obj)
        return obj

    def perform_create(self, serializer):
        user = self.request.user
        client_ids = serializer.validated_data.pop('client_ids', [])
        client_ids = self._validate_client_ids(user, client_ids)

        file_obj = serializer.validated_data.get('file')
        if file_obj:
            max_mb = _resolve_evidence_max_mb(user)
            try:
                validate_upload(file_obj, "evidence", max_bytes_override_mb=max_mb)
            except UploadValidationError as exc:
                raise serializers.ValidationError({"file": exc.detail})

        evidence = serializer.save(user=user)
        if client_ids:
            evidence.clients.set(client_ids)

        # Parse email threads after the file is saved
        if evidence.evidence_type == 'email_thread' or evidence.file.name.lower().endswith(('.eml', '.msg')):
            evidence.parsed_email = parse_email_evidence(evidence)
            if evidence.parsed_email:
                evidence.save(update_fields=['parsed_email'])

    def perform_update(self, serializer):
        user = self.request.user
        evidence = serializer.instance
        self._check_evidence_permission(evidence)

        is_admin = user.is_staff or user.is_superuser
        is_owner = evidence.user == user
        is_tl = _is_tl_for_user(user, evidence.user)

        if not is_owner and not is_admin and not is_tl:
            raise PermissionDenied("You can only update your own or your team members' documents.")

        # Owners cannot edit evidence once it has been reviewed; TL/Admin can update as needed
        if is_owner and evidence.status != 'pending' and not is_admin:
            raise PermissionDenied("Reviewed documents cannot be edited by the owner.")

        # A replacement file goes through the same policy as an upload at create.
        file_obj = serializer.validated_data.get('file')
        if file_obj:
            try:
                validate_upload(file_obj, "evidence", max_bytes_override_mb=_resolve_evidence_max_mb(evidence.user))
            except UploadValidationError as exc:
                raise serializers.ValidationError({"file": exc.detail})

        client_ids = serializer.validated_data.pop('client_ids', None)
        if client_ids is not None:
            target_user = evidence.user
            client_ids = self._validate_client_ids(
                target_user, client_ids,
                current_ids=evidence.clients.values_list('pk', flat=True),
            )

        old_name = evidence.file.name
        evidence = serializer.save()
        if client_ids is not None:
            evidence.clients.set(client_ids)

        if file_obj:
            storage = evidence.file.storage
            if old_name and old_name != evidence.file.name:
                transaction.on_commit(partial(storage.delete, old_name))
        if file_obj or 'evidence_type' in serializer.validated_data:
            # The cached preview describes the previous file or type.
            is_email = (evidence.evidence_type == 'email_thread'
                        or evidence.file.name.lower().endswith(('.eml', '.msg')))
            evidence.parsed_email = parse_email_evidence(evidence) if is_email else {}
            evidence.save(update_fields=['parsed_email'])

    def perform_destroy(self, instance):
        self._check_evidence_permission(instance)
        # Owners can delete their own pending evidence; TL/Admin can delete any
        user = self.request.user
        if instance.user != user and not (user.is_staff or user.is_superuser) and not _is_tl_for_user(user, instance.user):
            raise PermissionDenied("Only the owner or a team leader/admin can delete this document.")
        if instance.user == user and instance.reviewed_by and not (user.is_staff or user.is_superuser):
            raise PermissionDenied("Reviewed documents cannot be deleted by the owner.")
        logger.info(
            "User %s deleted evidence %d (user=%s, month=%s, type=%s)",
            user.username, instance.id, instance.user.username,
            instance.month, instance.evidence_type,
        )
        instance.delete()

    @action(detail=True, methods=['post'])
    def review(self, request, pk=None):
        """Approve or reject evidence (TL/Admin only)."""
        evidence = self.get_object()
        new_status = request.data.get('status')
        if new_status not in ('approved', 'rejected'):
            return Response(
                {'error': "status must be 'approved' or 'rejected'"},
                status=status.HTTP_400_BAD_REQUEST
            )

        user = request.user
        if not (user.is_staff or user.is_superuser or _can_tl_review_for_user(user, evidence.user)):
            raise PermissionDenied("Only administrators or the user's team leader can review documents.")

        evidence.status = new_status
        evidence.reviewed_by = user
        evidence.reviewed_at = timezone.now()
        evidence.save(update_fields=['status', 'reviewed_by', 'reviewed_at'])

        logger.info(
            "User %s %s evidence %d (user=%s, month=%s)",
            user.username, new_status, evidence.id,
            evidence.user.username, evidence.month,
        )

        serializer = self.get_serializer(evidence)
        return Response(serializer.data)

    @action(detail=True, methods=['post'])
    def unreview(self, request, pk=None):
        """Reset evidence to pending (Admin/TL only)."""
        evidence = self.get_object()
        user = request.user
        if not (user.is_staff or user.is_superuser or _can_tl_review_for_user(user, evidence.user)):
            raise PermissionDenied("Only administrators or the user's team leader can unreview documents.")

        evidence.status = 'pending'
        evidence.reviewed_by = None
        evidence.reviewed_at = None
        evidence.save(update_fields=['status', 'reviewed_by', 'reviewed_at'])

        serializer = self.get_serializer(evidence)
        return Response(serializer.data)

    @action(detail=True, methods=['get'])
    def email_preview(self, request, pk=None):
        """Return the parsed email preview for an evidence item."""
        evidence = self.get_object()
        if evidence.evidence_type != 'email_thread' and not evidence.file.name.lower().endswith(('.eml', '.msg')):
            return Response(
                {'error': 'This document is not an email thread'},
                status=status.HTTP_400_BAD_REQUEST
            )
        if not evidence.parsed_email:
            evidence.parsed_email = parse_email_evidence(evidence)
            if evidence.parsed_email:
                evidence.save(update_fields=['parsed_email'])
        return Response(evidence.parsed_email or {})

    # File extensions that browsers can render inline (open in a tab).
    BROWSER_VIEWABLE_EXTENSIONS = {
        'pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp',
        'txt', 'html', 'htm', 'csv',
    }

    @action(detail=True, methods=['get'])
    def download(self, request, pk=None):
        """Serve the evidence file with appropriate Content-Disposition.

        Browser-viewable types (images, PDF, HTML, text, CSV) are served
        ``inline`` so they open in a new tab. Office documents (doc/xls/etc.)
        and email files are served ``attachment`` to trigger a download.
        Permission is enforced via ``get_object`` → ``_check_evidence_permission``.
        """
        evidence = self.get_object()
        if not evidence.file:
            return Response(
                {'error': 'No file attached to this document'},
                status=status.HTTP_404_NOT_FOUND,
            )

        file_path = evidence.file.path
        file_name = Path(file_path).name
        ext = file_name.rsplit('.', 1)[-1].lower() if '.' in file_name else ''
        is_browser_viewable = ext in self.BROWSER_VIEWABLE_EXTENSIONS

        # Guess content type; fall back to octet-stream for unknown types.
        content_type, _ = mimetypes.guess_type(file_name)
        if content_type is None:
            content_type = 'application/octet-stream'

        disposition = 'inline' if is_browser_viewable else 'attachment'
        response = FileResponse(
            open(file_path, 'rb'),
            content_type=content_type,
        )
        # Force attachment for HTML/SVG to prevent execution in the app origin.
        # These types can carry scripts; only images/PDF/text remain inline.
        if ext in {"html", "htm", "svg"}:
            disposition = "attachment"
            response["Content-Type"] = "application/octet-stream"
        # Safe filename quoting per RFC 6266 — strip quotes/backslashes that
        # could break header parsing or inject additional parameters.
        safe_name = file_name.replace('"', "").replace("\\", "").replace("\r", "").replace("\n", "")
        response['Content-Disposition'] = f'{disposition}; filename="{safe_name}"'
        response['X-Content-Type-Options'] = 'nosniff'
        return response


class _TicketLinkViewSet(HrOnlyBlockedMixin, PluginPermissionMixin, viewsets.ModelViewSet):
    """Shared scope and review rules for ticket links to work logs."""
    plugin_name = 'ticket_kpi'
    permission_classes = [permissions.IsAuthenticated]
    permission_action_map = {
        'create': 'manage',
        'update': 'manage',
        'partial_update': 'manage',
        'destroy': 'manage',
        'review': 'manage',
        'list': 'view',
        'retrieve': 'view',
        'search_tickets': 'view',
        'overtime_links': 'view',
        'standby_links': 'view',
    }

    def get_queryset(self):
        qs = super().get_queryset()
        user = self.request.user
        is_hr = hasattr(user, 'profile') and user.profile.is_hr
        if not (user.is_staff or user.is_superuser or is_hr):
            team_member_ids = set(
                _get_tl_team_members(user).values_list('id', flat=True)
            )
            qs = qs.filter(
                Q(**{f'{self.log_field}__user': user}) |
                Q(**{f'{self.log_field}__user_id__in': team_member_ids})
            )
        review_status = self.request.query_params.get('review_status')
        if review_status in {'pending', 'confirmed', 'rejected'}:
            qs = qs.filter(review_status=review_status)
        return qs

    def _check_link_mutation_permission(self, owner):
        user = self.request.user
        if user.is_staff or user.is_superuser or user == owner:
            return
        if _is_tl_for_user(user, owner):
            return
        raise PermissionDenied(
            f"Only the {self.log_name} owner, their team leader, or an administrator "
            f"can modify ticket-{self.log_name} links."
        )

    def _validate_link_target(self, log, ticket):
        self._check_link_mutation_permission(log.user)
        if ticket.batch.is_overridden:
            raise serializers.ValidationError(
                'Cannot link a ticket from an overridden batch.'
            )
        if ticket.batch.user_id != log.user_id:
            raise serializers.ValidationError(
                f'The KPI batch owner must match the {self.log_name} entry owner.'
            )

    def perform_create(self, serializer):
        log = serializer.validated_data[self.log_field]
        ticket = serializer.validated_data['normalized_ticket']
        self._validate_link_target(log, ticket)
        instance = serializer.save(
            linked_by=self.request.user,
            link_method='manual',
            review_status='confirmed',
        )
        _audit_link_action(self.request.user, 'create', instance)

    def perform_update(self, serializer):
        current_log = getattr(serializer.instance, self.log_field)
        log = serializer.validated_data.get(self.log_field, current_log)
        ticket = serializer.validated_data.get(
            'normalized_ticket', serializer.instance.normalized_ticket
        )
        self._check_link_mutation_permission(current_log.user)
        self._validate_link_target(log, ticket)
        instance = serializer.save()
        _audit_link_action(self.request.user, 'update', instance)

    def perform_destroy(self, instance):
        self._check_link_mutation_permission(getattr(instance, self.log_field).user)
        _audit_link_action(self.request.user, 'delete', instance)
        instance.delete()

    @action(detail=False, methods=['get'])
    def search_tickets(self, request):
        q = request.query_params.get('q', '').strip()
        if len(q) < 2:
            return Response({'results': []})
        user = request.user
        is_hr = hasattr(user, 'profile') and user.profile.is_hr
        if user.is_staff or user.is_superuser or is_hr:
            accessible_batch_ids = set(
                TicketImportBatch.objects.filter(
                    is_overridden=False
                ).values_list('id', flat=True)
            )
        else:
            accessible_batch_ids = set(
                TicketImportBatch.objects.filter(
                    user=user, is_overridden=False
                ).values_list('id', flat=True)
            )
            team_member_ids = set(
                _get_tl_team_members(user).values_list('id', flat=True)
            )
            if team_member_ids:
                accessible_batch_ids |= set(
                    TicketImportBatch.objects.filter(
                        user_id__in=team_member_ids,
                        is_overridden=False,
                    ).values_list('id', flat=True)
                )
        tickets = NormalizedTicket.objects.filter(
            ticket_id__icontains=q,
            batch_id__in=accessible_batch_ids,
        ).select_related('batch')[:20]
        return Response({'results': [
            {
                'id': ticket.id,
                'ticket_id': ticket.ticket_id,
                'title': ticket.title[:100],
                'status': ticket.status,
                'batch_month': ticket.batch.month.isoformat(),
            }
            for ticket in tickets
        ]})

    def _links_for_log(self, request):
        field = f'{self.log_field}_id'
        log_id, err = _safe_int(request.query_params.get(field), field)
        if err:
            return err
        links = self.get_queryset().filter(**{field: log_id})
        return Response({'results': self.get_serializer(links, many=True).data})

    @action(detail=True, methods=['post'])
    def review(self, request, pk=None):
        link = self.get_object()
        decision = request.data.get('decision')
        if decision not in ('confirmed', 'rejected'):
            return Response(
                {'error': 'decision must be confirmed or rejected'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        user = request.user
        if not (
            user.is_staff
            or user.is_superuser
            or _can_tl_review_for_user(user, getattr(link, self.log_field).user)
        ):
            raise PermissionDenied(
                f"Only an administrator or the {self.log_name} owner's team leader "
                "can review an auto-matched link."
            )
        link.review_status = decision
        link.reviewed_by = request.user
        link.reviewed_at = timezone.now()
        link.save(update_fields=['review_status', 'reviewed_by', 'reviewed_at'])
        _audit_link_action(request.user, f'review_{decision}', link)
        return Response(self.get_serializer(link).data)


class TicketOvertimeLinkViewSet(_TicketLinkViewSet):
    """CRUD, search and review for overtime links."""
    log_field = 'overtime_log'
    log_name = 'overtime'
    serializer_class = TicketOvertimeLinkSerializer
    queryset = TicketOvertimeLink.objects.select_related(
        'overtime_log', 'overtime_log__user', 'overtime_log__client',
        'normalized_ticket', 'normalized_ticket__batch', 'linked_by', 'reviewed_by',
    )

    @action(detail=False, methods=['get'])
    def overtime_links(self, request):
        return self._links_for_log(request)


class TicketStandbyLinkViewSet(_TicketLinkViewSet):
    """CRUD, search and review for standby links."""
    log_field = 'standby_log'
    log_name = 'standby'
    serializer_class = TicketStandbyLinkSerializer
    queryset = TicketStandbyLink.objects.filter(standby_log__is_deleted=False).select_related(
        'standby_log', 'standby_log__user', 'normalized_ticket', 'normalized_ticket__batch',
        'linked_by', 'reviewed_by',
    ).prefetch_related('standby_log__clients')

    @action(detail=False, methods=['get'])
    def standby_links(self, request):
        return self._links_for_log(request)
