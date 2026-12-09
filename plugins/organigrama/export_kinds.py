"""The organization chart's PDF and PNG, registered as the ``organigrama.chart`` export kind.

One payload serves both formats: a name tree normalised from the live scoped tree, a
published custom chart or the saved draft. Every source applies the rule the matching
endpoint applies, again when the renderer fetches the data.
"""

from types import SimpleNamespace

from django.http import Http404
from django.utils import timezone
from django.utils.text import slugify
from rest_framework import serializers
from rest_framework.exceptions import NotFound, PermissionDenied

from apps.permissions.display_names import role_display_name
from apps.reports.export_registry import ExportKindSpec, register_export_kind

from .models import OrgChart
from .services.audience_service import user_can_view_chart
from .services.draft_service import get_draft
from .services.tree_builder import build_scoped_tree
from .viewsets import OrgChartViewSet

TITLE = "Organization chart"
LINK_EDGES = ("reports_to", "contains")


class _Params(serializers.Serializer):
    source = serializers.ChoiceField(choices=("live", "published", "draft"))
    chart_id = serializers.IntegerField(required=False, min_value=1, max_value=2**63 - 1)

    def validate(self, attrs):
        if (attrs["source"] == "live") == ("chart_id" in attrs):
            raise serializers.ValidationError("A chart id is required for a custom chart and refused for the live chart.")
        return attrs


def _validate(params):
    serializer = _Params(data=params)
    serializer.is_valid(raise_exception=True)
    return dict(serializer.validated_data)


def _view(user):
    view = OrgChartViewSet()
    view.request = SimpleNamespace(user=user)
    return view


def _chart(user, params):
    """The chart ``user`` may export for this source, with the endpoints' refusals."""
    view = _view(user)
    if params["source"] == "draft":
        if not (user.is_staff or user.is_superuser):
            raise PermissionDenied()
        view.check_plugin_permission(view.plugin_name, "manage")
    else:
        view.check_plugin_permission(view.plugin_name, "view")
    chart = OrgChart.objects.prefetch_related("audience_roles", "audience_groups").filter(pk=params["chart_id"]).first()
    if chart is None:
        raise NotFound("Chart not found.")
    if params["source"] == "published":
        if chart.status != "published" or chart.published_revision is None:
            raise NotFound("This chart has no published revision.")
        if not user_can_view_chart(user, chart):
            raise PermissionDenied("You do not have access to this chart.")
    elif not user_can_view_chart(user, chart, as_staff=True):
        raise PermissionDenied("You do not have access to this chart.")
    return chart


def _check_permission(user, params):
    if params["source"] == "live":
        _live_access(user)
    else:
        _chart(user, params)
    return True


def _live_access(user):
    """``OrganigramaViewSet.check_permissions``: staff, or the plugin's view grant when one is set."""
    if user.is_superuser or user.is_staff:
        return
    from apps.plugins.models import PluginPermission

    perm = PluginPermission.objects.filter(plugin_name="organigrama", action="view").first()
    if perm is not None and not perm.has_access(user):
        raise PermissionDenied("You do not have access to this plugin.")


def _live_node(node):
    if node["type"] == "tech":
        return {"name": node.get("name") or "Technology", "role": "Technology", "detail": "", "children": []}
    badge = node.get("role_badge")
    role = role_display_name(badge, "") if badge in ("italian_tl", "albanian_tl") else ""
    return {
        "name": node.get("full_name") or node.get("username") or "Unknown", "role": role,
        "detail": ", ".join(node.get("tech_levels") or []), "children": [],
    }


def _live_tree(user):
    def convert(node):
        out = _live_node(node)
        out["children"] = [convert(child) for child in node.get("children", [])]
        return out

    return [convert(root) for root in build_scoped_tree(user)["roots"]]


def _custom_tree(graph):
    """Roots and children from ``reports_to``/``contains`` edges, then group membership (the viewer's rule)."""
    nodes = {n["node_uuid"]: n for n in graph["nodes"] if n.get("is_visible", True)}
    parent = {}
    for edge in graph["edges"]:
        source, target = edge["source_uuid"], edge["target_uuid"]
        if edge["edge_type"] in LINK_EDGES and source in nodes and target in nodes:
            parent.setdefault(target, source)
    for uuid, node in nodes.items():
        group = node.get("group_uuid")
        if uuid not in parent and group in nodes:
            parent[uuid] = group
    children = {}
    for uuid in sorted(nodes, key=lambda u: (nodes[u].get("sort_order") or 0, nodes[u]["display_name"])):
        if uuid in parent:
            children.setdefault(parent[uuid], []).append(uuid)

    def convert(uuid, path):
        node = nodes[uuid]
        return {
            "name": node["display_name"], "role": node.get("role_title") or "",
            "detail": node.get("department_label") or node.get("subtitle") or "",
            "children": [convert(c, path | {c}) for c in children.get(uuid, []) if c not in path],
        }

    roots = [u for u in nodes if u not in parent]
    return [convert(u, {u}) for u in sorted(roots, key=lambda u: (nodes[u].get("sort_order") or 0, nodes[u]["display_name"]))]


def _count(roots):
    return sum(1 + _count(node["children"]) for node in roots)


def _build_payload(user, params):
    if params["source"] == "live":
        _live_access(user)
        subject, roots = "Company", _live_tree(user)
    else:
        chart = _chart(user, params)
        graph = chart.published_revision.payload if params["source"] == "published" else get_draft(chart)
        subject, roots = chart.name, _custom_tree(graph)
    return {
        "title": TITLE, "subject": subject, "source": params["source"], "viewer": user.get_full_name() or user.username,
        "generated_at": timezone.now().isoformat(), "total_nodes": _count(roots), "roots": roots,
    }


def _filename(user, params):
    if params["source"] == "live":
        return "company-organigrama"
    chart = OrgChart.objects.filter(pk=params["chart_id"]).only("name").first()
    if chart is None:
        raise Http404("Chart not found.")
    return f"{slugify(chart.name) or 'org-chart'}-organigrama"


def register():
    register_export_kind(ExportKindSpec(
        kind="organigrama.chart", route="organigrama", plugin="organigrama",
        check_permission=_check_permission, validate_params=_validate,
        build_payload=_build_payload, filename=_filename,
        title=lambda params: TITLE, expected_marker=lambda params: TITLE, landscape=True, png_width=1400,
    ))
