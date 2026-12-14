"""
Importer for the Skills plugin catalog.

Ordering is automatic (A-Z by name) — there is no display_order field.
"""

from typing import Any, Dict, List, Optional

from django.db import transaction
from django.http import Http404

from plugins.skills.models import Skill, SkillCategory
from plugins.skills.services.standards import StandardsConflict, locked_skill_update, skill_move_error
from .base import ImportField
from .catalog import CodeKeyedImporter
from .authority import SkillsPluginAuthority
from .registry import register


@register
class SkillImporter(SkillsPluginAuthority, CodeKeyedImporter):
    target_key = "skills"
    display_name = "Skills"
    description = "Import or update the skill catalog. Categories must already exist."
    icon = "Sparkles"
    page_route = "/skills/catalog"

    model = Skill
    scalar_fields = ("name", "description")
    bool_fields = ("is_active",)

    def get_fields(self) -> List[ImportField]:
        return [
            ImportField(
                key="code",
                label="Code",
                required=True,
                field_type="string",
                help_text="Unique skill code. Used to match existing skills.",
            ),
            ImportField(key="name", label="Name", required=True, field_type="string"),
            ImportField(
                key="category_code",
                label="Category Code",
                required=True,
                field_type="string",
                help_text="Must match an existing SkillCategory.code.",
            ),
            ImportField(
                key="description", label="Description", required=False, field_type="string"
            ),
            ImportField(
                key="is_active",
                label="Active",
                required=False,
                field_type="bool",
                help_text="Defaults to true.",
            ),
        ]

    def get_alias_suggestions(self) -> Dict[str, List[str]]:
        return {
            "code": ["code", "skill code", "skill_code", "short code"],
            "name": ["name", "skill", "skill name", "skill_name"],
            "category_code": [
                "category code", "category_code", "category", "group", "area",
            ],
            "description": ["description", "notes", "details"],
            "is_active": ["active", "is_active", "enabled", "status"],
        }

    def resolve_relations(self, mapped_row, context) -> Dict[str, Any]:
        category_code = str(mapped_row.get("category_code") or "").strip()
        if not category_code:
            raise ValueError("category_code is required.")
        category = SkillCategory.objects.filter(code=category_code).first()
        if category is None:
            raise ValueError(f'Skill category with code "{category_code}" does not exist.')
        return {"category": category}

    @transaction.atomic
    def commit_row(self, *args, **kwargs):
        return super().commit_row(*args, **kwargs)

    def validate_update(self, existing, values: Dict[str, Any]) -> Optional[str]:
        try:
            with locked_skill_update(existing.pk, values["category"].pk) as (skill, target):
                existing.refresh_from_db()
                values["category"] = target
                return skill_move_error(skill, target)
        except (Http404, StandardsConflict):
            return "The skill catalog changed during import. Refresh the preview and retry."

    def validate_new(self, values: Dict[str, Any]) -> Optional[str]:
        """``(category, name)`` is unique — report a clash readably."""
        name = values.get("name")
        category = values.get("category")
        if name and category and Skill.objects.filter(category=category, name=name).exists():
            return f'"{name}" already exists in category "{category.name}".'
        return None

    def get_sample_rows(self) -> List[Dict[str, Any]]:
        return [
            {
                "code": "AWS",
                "name": "Amazon Web Services",
                "category_code": "CLOUD",
                "description": "EC2, S3, IAM and VPC administration",
                "is_active": True,
            },
            {
                "code": "PYTHON",
                "name": "Python",
                "category_code": "LANG",
                "description": "Application and automation development",
                "is_active": True,
            },
        ]

    def _build_dynamic_sample_rows(self) -> List[Dict[str, Any]]:
        categories = list(SkillCategory.objects.filter(is_active=True).order_by("code")[:2])
        if not categories:
            return []
        c1 = categories[0].code
        c2 = categories[1].code if len(categories) > 1 else c1
        return [
            {
                "code": "SKILL-NEW-1",
                "name": "Cloud Administration",
                "category_code": c1,
                "description": "Example skill",
                "is_active": True,
            },
            {
                "code": "SKILL-NEW-2",
                "name": "Data Analytics",
                "category_code": c2,
                "description": "Example data skill",
                "is_active": True,
            },
        ]

    def get_field_dropdowns(self) -> Dict[str, List[str]]:
        dropdowns = super().get_field_dropdowns()
        categories = list(
            SkillCategory.objects.filter(is_active=True)
            .values_list("code", flat=True)
            .order_by("code")[:50]
        )
        if categories:
            dropdowns["category_code"] = categories
        return dropdowns

    def get_reference_data(self) -> Dict[str, List[Dict[str, Any]]]:
        cats = [
            {"Category Code": c.code, "Category Name": c.name}
            for c in SkillCategory.objects.filter(is_active=True).order_by("code")
        ]
        return {"Active Skill Categories": cats} if cats else {}
