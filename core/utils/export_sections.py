"""Plugin-neutral hook for extra rows in another plugin's summary export.

A plugin registers a provider in its ``ready()``; the exporting plugin calls
``rows_for`` and never imports the contributing plugin. A disabled plugin
unregisters, so its rows disappear with it.

A provider is ``provider(leader, month, scope) -> list[dict]`` where each dict
is a Summary row: ``area``, ``metric``, ``value``, ``kind`` (``pct``, ``count``
or ``num``), ``target`` (None), ``status`` (``—``).
"""
from typing import Callable

Provider = Callable[..., list[dict]]

_providers: dict[str, Provider] = {}


def register(name: str, provider: Provider) -> None:
    _providers[name] = provider


def unregister(name: str) -> None:
    _providers.pop(name, None)


def rows_for(leader, month, scope: str) -> list[dict]:
    rows: list[dict] = []
    for provider in _providers.values():
        rows.extend(provider(leader, month, scope))
    return rows
