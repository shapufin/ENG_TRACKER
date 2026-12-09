"""Print kinds register from their owning app or plugin's AppConfig.ready()."""

import re
from collections.abc import Callable
from dataclasses import dataclass


@dataclass(frozen=True)
class ExportKindSpec:
    """``check_permission`` returns True to allow; False, None or a raised
    exception denies (fail-closed). Validated params are JSON data."""

    kind: str
    route: str
    plugin: str | None
    check_permission: Callable[..., bool]
    validate_params: Callable[[dict], dict]
    build_payload: Callable[..., dict]
    filename: Callable[..., str]
    title: Callable[[dict], str]
    expected_marker: Callable[[dict], str | None]
    system_allowed: bool = False
    landscape: bool = False
    png_width: int | None = None


_export_kinds: dict[str, ExportKindSpec] = {}


def register_export_kind(spec: ExportKindSpec) -> None:
    if spec.kind in _export_kinds:
        raise ValueError(f'Export kind already registered: {spec.kind}')
    if not re.fullmatch(r'[a-z][a-z0-9_.]{0,79}', spec.kind) or not re.fullmatch(r'[a-zA-Z0-9_-]+', spec.route):
        raise ValueError('An export kind requires a valid name and a print route slug.')
    _export_kinds[spec.kind] = spec


def get_export_kind(kind: str) -> ExportKindSpec | None:
    return _export_kinds.get(kind)


def all_export_kinds() -> tuple[ExportKindSpec, ...]:
    return tuple(_export_kinds.values())
