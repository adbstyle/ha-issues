"""Eigene Ansichten und Standardfilter, je Konto. Rechte prüft `Board`, hier nur die Form."""

from copy import deepcopy
from typing import Any
from uuid import uuid4

import voluptuous as vol

from .const import RESOLUTIONS, STATUSES, TYPES, VISIBILITY_PATTERN

MAX_VIEWS = 30
# Vorgegebene Ansichten; Name und Standardfilter lassen sich ändern. Löschen geht bei allen ausser Board und Liste.
BUILTIN = ("board", "mine", "plan", "list", "archive")
FIXED = ("board", "list")
LAYOUTS = ("board", "list")
GROUPS = ("none", "assignee", "type", "status", "due")
DUE = ("late", "week", "month", "later", "none")


def _values(item: Any) -> vol.All:
    return vol.All([item], vol.Length(max=50))


FILTER = vol.Schema(
    {
        vol.Optional("who"): _values(vol.All(str, vol.Length(max=64))),
        vol.Optional("type"): _values(vol.In(TYPES)),
        vol.Optional("status"): _values(vol.In((*STATUSES, "fertig"))),
        # Der leere Eintrag steht für «Ohne Label».
        vol.Optional("tags"): _values(vol.All(str, vol.Length(max=50))),
        vol.Optional("vis"): _values(vol.All(str, vol.Match(rf"^(?:{VISIBILITY_PATTERN})$"))),
        vol.Optional("due"): _values(vol.In(DUE)),
        # «none» steht für «Ungelöst».
        vol.Optional("resolution"): _values(vol.In(("none", *RESOLUTIONS))),
        vol.Optional("done"): _values(vol.In(("recent", "old"))),
        vol.Optional("group"): vol.In(GROUPS),
    }
)
NAME = vol.All(str, str.strip, vol.Length(min=1, max=50))
# Reihenfolge der Reiter; was nicht darin steht, folgt hinten.
ORDER = vol.All([vol.All(str, vol.Length(max=64))], vol.Length(max=MAX_VIEWS + len(BUILTIN)))


def initial(ideas_name: str) -> dict[str, Any]:
    """Wer noch nichts gespeichert hat, bekommt «Ideen»; sie ist wie jede eigene Ansicht löschbar."""
    ideas = {"id": "ideas", "name": ideas_name, "layout": "list", "filter": {"type": ["idea"]}}
    return {"own": [ideas], "defaults": {}}


def add(state: dict[str, Any], name: str, layout: str, filters: dict[str, Any]) -> dict[str, Any]:
    if len(state["own"]) >= MAX_VIEWS:
        raise vol.Invalid("limit")
    view = {"id": uuid4().hex, "name": NAME(name), "layout": vol.In(LAYOUTS)(layout), "filter": FILTER(filters)}
    state["own"].append(view)
    return deepcopy(view)


def rename(state: dict[str, Any], view_id: str, name: str) -> bool:
    """Eine vorgegebene oder eigene Ansicht umbenennen; `False`, wenn es sie nicht gibt."""
    if view_id in BUILTIN:
        if view_id in state.get("hidden", []):
            return False
        state.setdefault("names", {})[view_id] = NAME(name)
    elif view := own(state, view_id):
        view["name"] = NAME(name)
    else:
        return False
    return True


def delete(state: dict[str, Any], view_id: str) -> bool:
    """Eine Ansicht entfernen; Board und Liste bleiben immer. `False`, wenn es nichts zu löschen gibt."""
    if view_id in BUILTIN:
        if view_id in FIXED or view_id in state.get("hidden", []):
            return False
        state.setdefault("hidden", []).append(view_id)
        state["defaults"].pop(view_id, None)
        state.get("names", {}).pop(view_id, None)
    elif view := own(state, view_id):
        state["own"].remove(view)
    else:
        return False
    return True


def restore(state: dict[str, Any], view_id: str) -> bool:
    """Eine gelöschte vorgegebene Ansicht zurückholen, mit ihrem vorgegebenen Filter."""
    if view_id not in state.get("hidden", []):
        return False
    state["hidden"].remove(view_id)
    return True


def own(state: dict[str, Any], view_id: str) -> dict[str, Any] | None:
    return next((v for v in state["own"] if v["id"] == view_id), None)
