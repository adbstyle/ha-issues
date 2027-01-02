"""Aufgaben, Speicher und die einzige Rechteprüfung.

Jeder Zugriff (Oberfläche, LLM-API, MCP) geht durch `Board`. `_gate` entscheidet,
wer überhaupt herein darf, `_visible` wer welche Aufgabe sieht, `_admin` wer
Mitmachende und Teams verwaltet. Es gibt keine
Entitäten, Events oder Logmeldungen mit Aufgabeninhalten.
"""

from collections.abc import Callable
from copy import deepcopy
from calendar import monthrange
from datetime import date, datetime, time, timedelta
import re
from typing import Any
from uuid import uuid4

import voluptuous as vol

from homeassistant.auth.models import User
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from . import views
from .const import DOMAIN, EVERYONE, IDEA_TAGS, PRIVATE, RESOLUTIONS, STATUSES, TEAM, TYPES, VISIBILITY_PATTERN
from .i18n import pick

STORAGE_VERSION = 1
MAX_TASKS = 5000
MAX_SUBTASKS = 50
MAX_HISTORY = 200
MAX_COMMENTS = 200
MAX_LINKS = 30
MAX_TEAMS = 30
# So dürfen Teams nicht heissen: Die Namen meinen schon eine Sichtbarkeit.
RESERVED = ("privat", "private", "alle", "all", "everyone")
LINK_TYPES = ("blockiert", "haengt")
UNITS = ("day", "week", "month", "year")
# Ohne Uhrzeit erinnert die Integration am Fälligkeitstag um 9 Uhr.
DEFAULT_TIME = time(9, 0)
# Verpasste Erinnerungen (HA war aus) werden höchstens so lange nachgeholt.
LATE_LIMIT = timedelta(hours=24)


class Denied(HomeAssistantError):
    """Zugriff verweigert."""


class NotFound(HomeAssistantError):
    """Gibt es nicht, oder man darf es nicht sehen (bewusst nicht unterscheidbar)."""


class Invalid(HomeAssistantError):
    """Ungültige Eingabe. Die Meldung enthält nie Eingabewerte."""


def _date(value: Any) -> str | None:
    if value in (None, ""):
        return None
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise vol.Invalid("Datum als JJJJ-MM-TT")
    date.fromisoformat(value)
    return value


def _time(value: Any) -> str | None:
    if value in (None, ""):
        return None
    if not isinstance(value, str) or not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", value):
        raise vol.Invalid("Uhrzeit als HH:MM")
    return value


def _repeat(value: Any) -> dict[str, Any] | None:
    if value in (None, "", {}) or (isinstance(value, dict) and value.get("every") == 0):
        return None
    return vol.Schema(
        {
            vol.Required("every"): vol.All(int, vol.Range(min=1, max=99)),
            vol.Required("unit"): vol.In(UNITS),
            vol.Optional("day"): vol.All(int, vol.Range(min=1, max=31)),
        }
    )(value)


def _remind(value: Any) -> int | None:
    """Minuten vor der Fälligkeit; -1 oder leer heisst keine Erinnerung."""
    if value in (None, "", -1):
        return None
    return vol.All(int, vol.Range(min=0, max=43200))(value)


def next_due(due: str | None, repeat: dict[str, Any], today: date) -> tuple[str, dict[str, Any]]:
    """Nächster Termin nach heute. Monate merken sich den ursprünglichen Tag."""
    start = date.fromisoformat(due) if due else today
    every, unit = repeat["every"], repeat["unit"]
    anchor = repeat.get("day", start.day)
    current = start
    while True:
        if unit in ("day", "week"):
            current += timedelta(days=every * (7 if unit == "week" else 1))
        else:
            months = current.year * 12 + current.month - 1 + every * (12 if unit == "year" else 1)
            year, month = divmod(months, 12)
            current = date(year, month + 1, min(anchor, monthrange(year, month + 1)[1]))
        if current > today:
            break
    extra = {"day": anchor} if unit in ("month", "year") else {}
    return current.isoformat(), {"every": every, "unit": unit, **extra}


def _text(limit: int, required: bool = False) -> vol.All:
    rules: list[Any] = [str, str.strip, vol.Length(max=limit)]
    if required:
        rules.append(vol.Length(min=1))
    return vol.All(*rules)


FIELDS = vol.Schema(
    {
        "title": _text(255, required=True),
        "type": vol.In(TYPES),
        "notes": _text(20000),
        "due_date": _date,
        "due_time": _time,
        "follow_up": _date,
        "waiting_for": _text(100),
        "priority": vol.All(int, vol.Range(min=0, max=3)),
        "channels": vol.All([_text(150, required=True)], vol.Length(max=20)),
        "tags": vol.All([vol.All(_text(50, required=True), str.lower)], vol.Length(max=20)),
        "assignees": vol.All([str], vol.Length(max=10)),
        "visibility": vol.All(str, vol.Match(rf"^(?:{VISIBILITY_PATTERN})$")),
        "completed": bool,
        "resolution": vol.In(RESOLUTIONS),
        "status": vol.In(STATUSES),
        "repeat": _repeat,
        "remind": _remind,
    }
)

DEFAULTS: dict[str, Any] = {
    "title": "",
    "type": "task",
    "notes": "",
    "due_date": None,
    "due_time": None,
    "follow_up": None,
    "waiting_for": "",
    "priority": 0,
    "tags": [],
    "channels": [],
    "assignees": [],
    "completed": False,
    "resolution": None,
    "status": "offen",
    "repeat": None,
    "remind": None,
    "links": [],
}


IMPORT = vol.Schema(
    {
        vol.Required("source"): _text(200, required=True),
        vol.Required("fields"): dict,
        vol.Optional("created_at", default=None): vol.Any(None, str),
        vol.Optional("completed_at", default=None): vol.Any(None, str),
        vol.Optional("subtasks", default=list): vol.All(
            [{vol.Required("title"): _text(255, required=True), vol.Required("completed"): bool}],
            vol.Length(max=MAX_SUBTASKS),
        ),
        vol.Optional("comments", default=list): vol.All(
            [{
                vol.Required("ts"): str,
                vol.Required("text"): _text(2000, required=True),
                vol.Optional("by", default=None): vol.Any(None, str),
            }],
            vol.Length(max=MAX_COMMENTS),
        ),
    }
)


def mentioned(text: str, people: list[dict[str, Any]]) -> list[str]:
    """Konto-IDs, die der Text mit «@Name» nennt; der Vorname genügt, wenn er eindeutig ist.

    Die Oberfläche (`aliases` im Panel) erkennt Namen nach derselben Regel.
    """
    full = {p["name"].strip().lower(): p["id"] for p in people if p["name"].strip()}
    firsts: dict[str, set[str]] = {}
    for name, uid in full.items():
        firsts.setdefault(name.split()[0], set()).add(uid)
    names = {first: next(iter(ids)) for first, ids in firsts.items() if len(ids) == 1} | full
    if not names:
        return []
    # Längste zuerst: «@Anna Maria» meint nicht «Anna».
    pattern = "|".join(re.escape(n) for n in sorted(names, key=len, reverse=True))
    found = re.finditer(rf"(?<![\w@./])@({pattern})(?![\w-])", text, re.IGNORECASE)
    return list(dict.fromkeys(uid for m in found if (uid := names.get(m[1].lower()))))


def typed(fields: dict[str, Any]) -> dict[str, Any]:
    """Aus dem früheren Label «idee» wird der Typ Idea; ein genannter Typ geht vor."""
    tags = fields.get("tags")
    if "type" in fields or not isinstance(tags, list):
        return fields
    rest = [t for t in tags if str(t).strip().lower() not in IDEA_TAGS]
    return fields if len(rest) == len(tags) else {**fields, "type": "idea", "tags": rest}


def _resolution(fields: dict[str, Any], completed: bool) -> str | None:
    """Erledigtes hat eine Lösung, ohne Angabe «done»; Offenes hat keine."""
    if "resolution" in fields and not completed:
        raise Invalid("Nur Erledigtes hat eine Lösung")
    return fields.get("resolution", "done") if completed else None


def _validate(changes: dict[str, Any]) -> dict[str, Any]:
    try:
        return FIELDS(changes)
    except (vol.Invalid, ValueError) as err:
        path = getattr(err, "path", None)
        field = str(path[0]) if path and str(path[0]) in FIELDS.schema else "Eingabe"
        raise Invalid(f"Ungültig: {field}") from None


def _now() -> str:
    return dt_util.utcnow().isoformat(timespec="seconds")


def _filters(state: dict[str, Any]) -> list[dict[str, Any]]:
    """Alle gespeicherten Filter eines Kontos."""
    return [*state.get("defaults", {}).values(), *(v["filter"] for v in state.get("own", []))]


class Board:
    """Die eine Liste."""

    def __init__(self, hass: HomeAssistant, members: list[str], parents: list[str]) -> None:
        self.hass = hass
        # Aus der Einrichtung; gelten nur, bis die Einstellungen einmal gespeichert sind.
        self._initial = (list(members), list(parents))
        self.members: set[str] = set()
        self.teams: dict[str, dict[str, Any]] = {}
        self._last_visibility: dict[str, str] = {}
        self._store: Store[dict[str, Any]] = Store(
            hass, STORAGE_VERSION, DOMAIN, private=True, atomic_writes=True
        )
        self._tasks: dict[str, dict[str, Any]] = {}
        self._ai_users: set[str] = set()
        self._next_number = 1
        self._views: dict[str, dict[str, Any]] = {}
        self._listeners: set[Callable[[bool], None]] = set()
        # Verschickt die Meldung zu einer Erwähnung (Nummer, Titel, Absender, Text, Empfänger).
        self.on_mention: Callable[[int, str, str, str, list[str]], None] | None = None

    async def async_load(self) -> None:
        data = await self._store.async_load() or {}
        stored_tasks = data.get("tasks", {})
        # Vor jeder Umstellung den alten Stand einmal unverändert ablegen.
        if any("type" not in t for t in stored_tasks.values()):
            await self._async_keep(data, "backup_pre_types")
        if any("resolution" not in t for t in stored_tasks.values()):
            await self._async_keep(data, "backup_pre_resolution")
        if stored_tasks and "settings" not in data:
            await self._async_keep(data, "backup_pre_teams")

        self._tasks = {
            key: {"status": "offen", "comments": [], "repeat": None, "remind": None, "channels": [], "links": [], **task}
            for key, task in stored_tasks.items()
        }
        unnumbered = sorted(
            (t for t in self._tasks.values() if "number" not in t),
            key=lambda t: (t.get("created_at") or "", t["id"]),
        )
        self._next_number = max(
            data.get("next_number", 1),
            max((t.get("number", 0) for t in self._tasks.values()), default=0) + 1,
        )
        for task in unnumbered:
            task["number"] = self._take_number()
        untyped = [t for t in self._tasks.values() if "type" not in t]
        for task in untyped:
            tags = typed({"tags": task.get("tags", [])})
            task.update({"type": "task", **tags})

        unresolved = [t for t in self._tasks.values() if "resolution" not in t]
        for task in unresolved:
            task["resolution"] = "done" if task["completed"] else None

        self._views = dict(data.get("views", {}))
        upgraded = "settings" not in data
        if upgraded:
            self._adopt_settings()
        else:
            self.members = set(data["settings"]["members"])
            self.teams = {t["id"]: t for t in data["settings"]["teams"]}
        self._views = {u: v for u, v in self._views.items() if u in self.members}
        if upgraded:
            # Eltern erfassten bisher ohne eigene Wahl für die Eltern. Dabei bleibt es, bis sie
            # anders wählen: Sonst sähen beim nächsten Issue mehr Leute zu.
            self._last_visibility = {uid: TEAM + t["id"] for t in self.teams.values() for uid in t["members"]}
        else:
            self._last_visibility = {
                u: v for u, v in data.get("last_visibility", {}).items() if u in self.members
            }
        stored = set(data.get("ai_users", []))
        self._ai_users = stored & self.members
        # Wer nicht mehr mitmacht, verliert die KI-Freigabe auch für später.
        if (
            upgraded or unnumbered or untyped or unresolved or self._ai_users != stored
            or len(self._views) != len(data.get("views", {}))
        ):
            await self._async_save()

    def _adopt_settings(self) -> None:
        """Bis 0.9: feste Stufen «eltern» und «familie». Danach sieht niemand mehr oder weniger.

        Die Eltern werden zum Team, «familie» heisst «alle», auch im Verlauf und in
        gespeicherten Filtern.
        """
        members, parents = self._initial
        self.members = set(members)
        parents = sorted(set(parents) & self.members)
        renamed = {"familie": EVERYONE, "eltern": PRIVATE}
        if parents:
            team = {"id": uuid4().hex, "name": pick(self.hass, "Eltern", "Parents"), "members": parents}
            self.teams = {team["id"]: team}
            renamed["eltern"] = TEAM + team["id"]
        for task in self._tasks.values():
            if "visibility" in task:
                task["visibility"] = renamed.get(task["visibility"], task["visibility"])
            for entry in task.get("history", []):
                if entry.get("field") == "visibility":
                    for side in ("from", "to"):
                        entry[side] = renamed.get(entry.get(side), entry.get(side))
        for state in self._views.values():
            for filters in _filters(state):
                if "vis" in filters:
                    filters["vis"] = [renamed.get(v, v) for v in filters["vis"]]

    async def _async_keep(self, data: dict[str, Any], label: str) -> None:
        backup: Store[dict[str, Any]] = Store(
            self.hass, STORAGE_VERSION, f"{DOMAIN}.{label}", private=True, atomic_writes=True
        )
        if await backup.async_load() is None:
            await backup.async_save(data)

    def _data(self) -> dict[str, Any]:
        return {
            "tasks": self._tasks, "ai_users": sorted(self._ai_users),
            "next_number": self._next_number, "views": self._views,
            "settings": {"members": sorted(self.members), "teams": list(self.teams.values())},
            "last_visibility": self._last_visibility,
        }

    async def _async_save(self) -> None:
        await self._store.async_save(self._data())

    def _take_number(self) -> int:
        """Kurze Nummer («AUF-12»); sie wird nie ein zweites Mal vergeben."""
        number = self._next_number
        self._next_number += 1
        return number

    async def _async_changed(self) -> None:
        await self._async_save()
        for listener in list(self._listeners):
            listener(False)

    @callback
    def async_listen(self, listener: Callable[[bool], None]) -> Callable[[], None]:
        self._listeners.add(listener)
        return lambda: self._listeners.discard(listener)

    @callback
    def async_close(self) -> None:
        for listener in list(self._listeners):
            listener(True)
        self._listeners.clear()

    # ---------- Die Prüfstelle ----------
    def _gate(self, user: User | None, ai: bool) -> str:
        """Darf dieses Konto überhaupt etwas? Ohne Konto nie."""
        if (
            user is None
            or not user.is_active
            or user.system_generated
            or user.id not in self.members
            or (ai and user.id not in self._ai_users)
        ):
            raise Denied("Kein Zugriff")
        return user.id

    def _visible(self, task: dict[str, Any], uid: str) -> bool:
        if uid not in self.members:
            return False
        if task["created_by"] == uid:
            return True
        if task["visibility"] == EVERYONE:
            return True
        return uid in self._team_members(task["visibility"])

    def _team_members(self, visibility: str) -> list[str]:
        team = self.teams.get(visibility.removeprefix(TEAM)) if visibility.startswith(TEAM) else None
        return team["members"] if team else []

    def _choosable(self, uid: str, visibility: str) -> bool:
        """Wählen lässt sich privat, alle und jedes Team, in dem man selbst ist."""
        return visibility in (PRIVATE, EVERYONE) or uid in self._team_members(visibility)

    def _check_choice(self, uid: str, visibility: str) -> None:
        if not self._choosable(uid, visibility):
            raise Invalid("Dieses Team steht dir nicht zur Wahl")

    def _default_visibility(self, uid: str) -> str:
        """Die zuletzt gewählte; gilt sie nicht mehr, lieber zu eng als zu weit."""
        last = self._last_visibility.get(uid, EVERYONE)
        return last if self._choosable(uid, last) else PRIVATE

    def _find(self, uid: str, task_id: str) -> dict[str, Any]:
        task = self._tasks.get(task_id)
        if task is None or not self._visible(task, uid):
            raise NotFound("Issue nicht gefunden")
        return task

    def _incoming(self) -> dict[str, list[dict[str, str]]]:
        """Verknüpfungen aus Sicht des Ziels. Gespeichert ist jede nur bei ihrer Quelle."""
        found: dict[str, list[dict[str, str]]] = {}
        for task in self._tasks.values():
            for link in task["links"]:
                kind = "blockiert_von" if link["type"] == "blockiert" else link["type"]
                found.setdefault(link["id"], []).append({"id": task["id"], "type": kind})
        return found

    def _out(
        self, task: dict[str, Any], uid: str, incoming: dict[str, list[dict[str, str]]] | None = None
    ) -> dict[str, Any]:
        """Kopie für dieses Konto: Verknüpfungen beider Richtungen, nur zu Aufgaben, die es sieht."""
        out = deepcopy(task)
        if incoming is None:
            incoming = self._incoming()
        out["links"] = [
            link for link in out["links"] + incoming.get(task["id"], [])
            if (other := self._tasks.get(link["id"])) is not None and self._visible(other, uid)
        ]
        return out

    def _check_assignees(self, task: dict[str, Any]) -> None:
        if not all(self._visible(task, a) for a in task["assignees"]):
            raise Invalid("Zuständige müssen das Issue sehen dürfen")

    # ---------- Lesen ----------
    def tasks(self, user: User | None, ai: bool = False) -> list[dict[str, Any]]:
        uid = self._gate(user, ai)
        incoming = self._incoming()
        return [self._out(t, uid, incoming) for t in self._tasks.values() if self._visible(t, uid)]

    def task(self, user: User | None, task_id: str, ai: bool = False) -> dict[str, Any]:
        uid = self._gate(user, ai)
        return self._out(self._find(uid, task_id), uid)

    async def people(self, user: User | None, ai: bool = False) -> list[dict[str, Any]]:
        self._gate(user, ai)
        return [
            {"id": u.id, "name": u.name or "?"}
            for u in await self.hass.auth.async_get_users()
            if u.id in self.members and u.is_active
        ]

    def me(self, user: User | None, ai: bool = False) -> dict[str, Any]:
        uid = self._gate(user, ai)
        return {
            "id": uid,
            "ai_access": uid in self._ai_users,
            "default_visibility": self._default_visibility(uid),
        }

    def team_list(self, user: User | None, ai: bool = False) -> list[dict[str, Any]]:
        """Alle Teams mit Namen und Mitgliedern, für jede mitmachende Person."""
        self._gate(user, ai)
        return self._sorted_teams()

    def _sorted_teams(self) -> list[dict[str, Any]]:
        return sorted(deepcopy(list(self.teams.values())), key=lambda t: t["name"].lower())

    # ---------- Schreiben ----------
    async def add(
        self, user: User | None, fields: dict[str, Any], ai: bool = False
    ) -> dict[str, Any]:
        uid = self._gate(user, ai)
        fields = _validate(fields)
        if not fields.get("title"):
            raise Invalid("Ungültig: title")
        if len(self._tasks) >= MAX_TASKS:
            raise Invalid("Zu viele Issues")
        if "visibility" in fields:
            self._check_choice(uid, fields["visibility"])
        task = {
            **deepcopy(DEFAULTS),
            "visibility": self._default_visibility(uid),
            **fields,
            "resolution": _resolution(fields, fields.get("completed", False)),
            "id": uuid4().hex,
            "number": self._take_number(),
            "created_by": uid,
            "created_at": _now(),
            "completed_at": _now() if fields.get("completed") else None,
            "subtasks": [],
            "comments": [],
            "history": [],
        }
        self._check_assignees(task)
        self._log(task, uid, "created")
        self._tasks[task["id"]] = task
        # Die eigene Wahl wird beim nächsten Erfassen wieder vorgeschlagen.
        if not ai and "visibility" in fields:
            self._last_visibility[uid] = fields["visibility"]
        # Schon erledigt angelegt: die Wiederholung läuft trotzdem weiter.
        if task["completed"] and task["repeat"]:
            self._spawn_next(task, uid)
        await self._async_changed()
        return self._out(task, uid)

    async def update(
        self, user: User | None, task_id: str, changes: dict[str, Any], ai: bool = False
    ) -> dict[str, Any]:
        uid = self._gate(user, ai)
        old = self._find(uid, task_id)
        changes = _validate(changes)
        if repeat := changes.get("repeat", old["repeat"]):
            if "due_date" in changes and changes["due_date"] != old["due_date"]:
                # Neuer Termin, neuer Monatstag.
                changes["repeat"] = {k: v for k, v in repeat.items() if k != "day"}
            elif old["repeat"] and all(repeat[k] == old["repeat"][k] for k in ("every", "unit")):
                changes.pop("repeat", None)
        completed = changes.get("completed", old["completed"])
        if "resolution" in changes or completed != old["completed"]:
            # Die Lösung kommt mit dem Erledigen und geht mit dem Wiederöffnen.
            resolution = _resolution(changes, completed)
            changes["resolution"] = resolution
        changed = {k: v for k, v in changes.items() if old[k] != v}
        if "visibility" in changed and old["created_by"] != uid:
            raise Denied("Nur wer das Issue erstellt hat, ändert die Sichtbarkeit")
        if "visibility" in changed:
            self._check_choice(uid, changed["visibility"])
        new = {**deepcopy(old), **changed}
        if "assignees" in changed or "visibility" in changed:
            # Wer die Aufgabe schon vorher nicht mehr sah, fällt still weg.
            new["assignees"] = [
                a for a in new["assignees"] if a not in old["assignees"] or self._visible(old, a)
            ]
            if "assignees" in changed:
                changed["assignees"] = new["assignees"]
            self._check_assignees(new)
        if not changed:
            return self._out(old, uid)
        for key, value in changed.items():
            if key == "completed":
                new["completed_at"] = _now() if value else None
                self._log(new, uid, "completed" if value else "reopened", new=new["resolution"])
            elif key == "resolution" and "completed" in changed:
                continue  # Steht schon beim Erledigen oder Wiederöffnen.
            elif key == "notes":
                self._log(new, uid, "changed", field=key)
            else:
                self._log(new, uid, "changed", field=key, old=old[key], new=value)
        self._tasks[task_id] = new
        if changed.get("completed") and new["repeat"]:
            self._spawn_next(new, uid)
        elif changed.get("completed") is False:
            self._undo_next(new, uid)
        await self._async_changed()
        return self._out(new, uid)

    def _spawn_next(self, done: dict[str, Any], uid: str) -> None:
        """Die Wiederholung wandert auf eine neue Karte, die erledigte bleibt."""
        if len(self._tasks) >= MAX_TASKS:
            return
        try:
            due, repeat = next_due(done["due_date"], done["repeat"], dt_util.now().date())
        except (ValueError, OverflowError):
            return  # Der nächste Termin läge nach dem Jahr 9999: keine Folgekarte.
        task = {
            **deepcopy(DEFAULTS),
            **{k: deepcopy(done[k]) for k in (
                "title", "type", "notes", "due_time", "priority", "tags", "channels", "assignees",
                "visibility", "remind", "created_by",
            )},
            "due_date": due,
            "repeat": repeat,
            "id": uuid4().hex,
            "number": self._take_number(),
            "created_at": _now(),
            "completed_at": None,
            "subtasks": [
                {"id": uuid4().hex, "title": s["title"], "completed": False} for s in done["subtasks"]
            ],
            "comments": [],
            "history": [],
        }
        self._log(task, uid, "created")
        self._tasks[task["id"]] = task
        done["repeat"] = None
        done["next_id"] = task["id"]

    def _undo_next(self, task: dict[str, Any], uid: str) -> None:
        """Wieder geöffnet: die noch unberührte Folgekarte verschwindet."""
        follow = self._tasks.get(task.pop("next_id", None))
        if (
            follow is None
            or not self._visible(follow, uid)
            or follow["completed"]
            or follow["comments"]
            # Was die Einstellungen geändert haben, hat die Karte nicht angefasst.
            or len([h for h in follow["history"] if not h.get("settings")]) > 1
            or follow["links"]
            or any(link["id"] == follow["id"] for t in self._tasks.values() for link in t["links"])
        ):
            return
        task["repeat"] = follow["repeat"]
        del self._tasks[follow["id"]]

    # ---------- Übernahme ----------
    async def import_tasks(self, user: User | None, records: list[dict[str, Any]]) -> dict[str, int]:
        """Aufgaben aus einer anderen Ablage. Gleiche `source` wird übersprungen, nie überschrieben."""
        uid = self._gate(user, ai=False)
        if not user.is_admin:
            raise Denied("Importieren dürfen nur Administratoren")
        by_name = {t["name"].lower(): TEAM + t["id"] for t in self.teams.values()}
        known = {t.get("source") for t in self._tasks.values()}
        new: dict[str, dict[str, Any]] = {}
        skipped = 0
        for record in records:
            try:
                item = IMPORT(record)
            except (vol.Invalid, ValueError) as err:
                path = getattr(err, "path", None)
                raise Invalid(f"Ungültiger Datensatz ({path[0] if path else 'Eingabe'})") from None
            if item["source"] in known:
                skipped += 1
                continue
            known.add(item["source"])
            raw = dict(item["fields"])
            if isinstance(vis := raw.get("visibility"), str):
                # Ältere Ablagen kennen «familie»; Teams dürfen beim Namen genannt werden.
                vis = vis.lower()
                # «eltern» heisst auf englischen Systemen «Parents»; ohne solches Team bleibt es privat.
                fallback = by_name.get("parents", PRIVATE) if vis == "eltern" else raw["visibility"]
                raw["visibility"] = EVERYONE if vis == "familie" else by_name.get(vis, fallback)
            fields = _validate(typed(raw))
            if (vis := fields.get("visibility", "")).startswith(TEAM) and vis.removeprefix(TEAM) not in self.teams:
                raise Invalid("Ungültig: visibility")
            if not fields.get("title"):
                raise Invalid("Ungültig: title")
            created = item["created_at"] or _now()
            task = {
                **deepcopy(DEFAULTS),
                "visibility": PRIVATE,
                **fields,
                "resolution": _resolution(fields, fields.get("completed", False)),
                "id": uuid4().hex,
                "source": item["source"],
                "created_by": uid,
                "created_at": created,
                "completed_at": (item["completed_at"] or _now()) if fields.get("completed") else None,
                "subtasks": [{"id": uuid4().hex, **s} for s in item["subtasks"]],
                "comments": [
                    {"id": uuid4().hex, "by": c["by"] or uid, "ts": c["ts"], "text": c["text"]}
                    for c in item["comments"]
                ],
                "history": [{"ts": created, "by": uid, "action": "created"}],
            }
            # Ohne Angabe ist das Issue privat: Wer es so nicht sieht, ist nicht zuständig.
            if "visibility" not in fields:
                task["assignees"] = [a for a in task["assignees"] if self._visible(task, a)]
            self._check_assignees(task)
            new[task["id"]] = task
        if len(self._tasks) + len(new) > MAX_TASKS:
            raise Invalid("Zu viele Issues")
        if new:
            for task in sorted(new.values(), key=lambda t: t["created_at"]):
                task["number"] = self._take_number()
            self._tasks.update(new)
            await self._async_changed()
        return {"added": len(new), "skipped": skipped}

    # ---------- Erinnerungen ----------
    async def take_due_reminders(self, now: datetime) -> list[tuple[int, str, str, list[str]]]:
        """Fällige Erinnerungen als (Nummer, Titel, Termin, Empfänger), jede nur einmal."""
        out, marked = [], False
        for task in self._tasks.values():
            if task["completed"] or task["remind"] is None or not task["due_date"]:
                continue
            try:
                at = datetime.combine(
                    date.fromisoformat(task["due_date"]),
                    time.fromisoformat(task["due_time"]) if task["due_time"] else DEFAULT_TIME,
                    dt_util.get_default_time_zone(),
                ) - timedelta(minutes=task["remind"])
            except OverflowError:
                continue  # Frist am Anfang des Kalenders: darf die übrigen Erinnerungen nicht aufhalten.
            if now < at or task.get("reminded") == at.isoformat():
                continue
            task["reminded"] = at.isoformat()
            marked = True
            if now - at > LATE_LIMIT:
                continue
            to = [u for u in task["assignees"] or [task["created_by"]] if self._visible(task, u)]
            when = task["due_date"] + (f" {task['due_time']}" if task["due_time"] else "")
            out.append((task["number"], task["title"], when, to))
        if marked:
            await self._async_save()
        return out

    async def delete(self, user: User | None, task_id: str, ai: bool = False) -> None:
        uid = self._gate(user, ai)
        task = self._find(uid, task_id)
        if task["created_by"] != uid:
            raise Denied("Nur wer das Issue erstellt hat, löscht es")
        del self._tasks[task_id]
        for other in self._tasks.values():
            other["links"] = [link for link in other["links"] if link["id"] != task_id]
        await self._async_changed()

    # ---------- Verknüpfungen ----------
    def _unlink(self, a: dict[str, Any], b: dict[str, Any]) -> None:
        a["links"] = [link for link in a["links"] if link["id"] != b["id"]]
        b["links"] = [link for link in b["links"] if link["id"] != a["id"]]

    async def add_link(
        self, user: User | None, task_id: str, target_id: str, kind: str, ai: bool = False
    ) -> dict[str, Any]:
        """Verknüpfen darf, wer beide Aufgaben sieht. Je Paar gibt es eine Verknüpfung.

        Kein Verlaufseintrag: Er würde die andere Aufgabe auch denen verraten, die sie nicht sehen.
        """
        uid = self._gate(user, ai)
        task = self._find(uid, task_id)
        target = self._find(uid, target_id)
        if task is target or kind not in LINK_TYPES:
            raise Invalid("Ungültig: Verknüpfung")
        if len(task["links"]) >= MAX_LINKS:
            raise Invalid("Zu viele Verknüpfungen")
        self._unlink(task, target)
        task["links"].append({"id": target_id, "type": kind})
        await self._async_changed()
        return self._out(task, uid)

    async def delete_link(
        self, user: User | None, task_id: str, target_id: str, ai: bool = False
    ) -> dict[str, Any]:
        uid = self._gate(user, ai)
        task = self._find(uid, task_id)
        self._unlink(task, self._find(uid, target_id))
        await self._async_changed()
        return self._out(task, uid)

    async def add_subtask(
        self, user: User | None, task_id: str, title: str, ai: bool = False
    ) -> dict[str, Any]:
        uid = self._gate(user, ai)
        task = self._find(uid, task_id)
        title = _validate({"title": title})["title"]
        if len(task["subtasks"]) >= MAX_SUBTASKS:
            raise Invalid("Zu viele Unteraufgaben")
        task["subtasks"].append({"id": uuid4().hex, "title": title, "completed": False})
        self._log(task, uid, "subtask_added", new=title)
        await self._async_changed()
        return self._out(task, uid)

    async def update_subtask(
        self,
        user: User | None,
        task_id: str,
        subtask_id: str,
        title: str | None = None,
        completed: bool | None = None,
        ai: bool = False,
    ) -> dict[str, Any]:
        uid = self._gate(user, ai)
        task = self._find(uid, task_id)
        sub = self._subtask(task, subtask_id)
        if title is not None:
            title = _validate({"title": title})["title"]
            if title != sub["title"]:
                self._log(task, uid, "subtask_renamed", old=sub["title"], new=title)
                sub["title"] = title
        if completed is not None and bool(completed) != sub["completed"]:
            sub["completed"] = bool(completed)
            self._log(
                task, uid, "subtask_completed" if completed else "subtask_reopened", new=sub["title"]
            )
        await self._async_changed()
        return self._out(task, uid)

    async def delete_subtask(
        self, user: User | None, task_id: str, subtask_id: str, ai: bool = False
    ) -> dict[str, Any]:
        uid = self._gate(user, ai)
        task = self._find(uid, task_id)
        sub = self._subtask(task, subtask_id)
        task["subtasks"].remove(sub)
        self._log(task, uid, "subtask_removed", old=sub["title"])
        await self._async_changed()
        return self._out(task, uid)

    async def add_comment(
        self, user: User | None, task_id: str, text: str, ai: bool = False
    ) -> dict[str, Any]:
        """Kommentieren darf, wer die Aufgabe sieht.

        Mit «@Name» erwähnt ist nur, wer die Aufgabe sehen darf: Alle anderen
        bekommen weder eine Meldung noch den Inhalt.
        """
        uid = self._gate(user, ai)
        people = await self.people(user, ai)
        task = self._find(uid, task_id)
        text = text.strip() if isinstance(text, str) else ""
        if not text or len(text) > 2000:
            raise Invalid("Ungültig: Kommentar")
        if len(task["comments"]) >= MAX_COMMENTS:
            raise Invalid("Zu viele Kommentare")
        comment = {"id": uuid4().hex, "by": uid, "ts": _now(), "text": text}
        if mentions := [m for m in mentioned(text, people) if self._visible(task, m)]:
            comment["mentions"] = mentions
        task["comments"].append(comment)
        await self._async_changed()
        to = [m for m in mentions if m != uid]
        if to and self.on_mention:
            self.on_mention(task["number"], task["title"], uid, text, to)
        return self._out(task, uid)

    async def delete_comment(
        self, user: User | None, task_id: str, comment_id: str, ai: bool = False
    ) -> dict[str, Any]:
        uid = self._gate(user, ai)
        task = self._find(uid, task_id)
        comment = next((c for c in task["comments"] if c["id"] == comment_id), None)
        if comment is None:
            raise NotFound("Kommentar nicht gefunden")
        if comment["by"] != uid:
            raise Denied("Kommentare löscht nur, wer sie geschrieben hat")
        task["comments"].remove(comment)
        await self._async_changed()
        return self._out(task, uid)

    # ---------- Einstellungen: nur Administratoren, auch ohne selbst mitzumachen ----------
    def _admin(self, user: User | None) -> str:
        if user is None or not user.is_active or user.system_generated or not user.is_admin:
            raise Denied("Die Einstellungen ändern nur Administratoren")
        return user.id

    async def _accounts(self) -> dict[str, User]:
        return {u.id: u for u in await self.hass.auth.async_get_users() if not u.system_generated}

    def _sharers(self) -> set[str]:
        """Wer geteilte Issues erstellt hat."""
        return {t["created_by"] for t in self._tasks.values() if t["visibility"] != PRIVATE}

    async def settings(self, user: User | None) -> dict[str, Any]:
        """Konten und Teams. Von Issues verrät es nur, ob jemand geteilte erstellt hat."""
        self._admin(user)
        accounts = await self._accounts()
        # Auch wer vor 0.10 ausgetragen wurde: Seine geteilten Issues brauchen noch eine Nachfolge.
        sharers = self._sharers()
        users = [
            {
                "id": uid,
                "name": (accounts[uid].name or "?") if uid in accounts else "?",
                "member": uid in self.members,
                "shared": uid in sharers,
            }
            for uid in {*self.members, *sharers, *(u for u, a in accounts.items() if a.is_active)}
        ]
        return {
            "users": sorted(users, key=lambda u: (u["name"].lower(), u["id"])),
            "teams": self._sorted_teams(),
        }

    async def set_members(
        self, user: User | None, members: list[str], successors: dict[str, str]
    ) -> None:
        """Wer mitmacht. Geteilte Issues abgewählter Personen übernimmt eine gewählte Person.

        Private Issues bleiben gespeichert, ohne dass sie jemand sieht.
        """
        admin = self._admin(user)
        accounts = await self._accounts()
        chosen = set(members)
        if not chosen or not chosen <= self.members | {u for u, a in accounts.items() if a.is_active}:
            raise Invalid("Ungültig: Mitmachende")
        sharers = self._sharers()
        removed = (self.members | sharers) - chosen
        for uid in removed & sharers:
            if successors.get(uid) not in chosen:
                raise Invalid("Wer die geteilten Issues übernimmt, ist nicht gewählt")
        for task in self._tasks.values():
            if task["created_by"] in removed and task["visibility"] != PRIVATE:
                task["created_by"] = successors[task["created_by"]]
                self._log(task, admin, "handed_over", new=task["created_by"], settings=True)
        self.members = chosen
        for team in self.teams.values():
            team["members"] = [m for m in team["members"] if m in chosen]
        for gone in removed:
            self._views.pop(gone, None)
            self._last_visibility.pop(gone, None)
            self._ai_users.discard(gone)
        self._drop_blind_assignees(admin)
        await self._async_changed()

    async def save_team(
        self, user: User | None, name: str, members: list[str], team_id: str | None = None
    ) -> dict[str, Any]:
        admin = self._admin(user)
        name = name.strip()
        others = {t["name"].lower() for t in self.teams.values() if t["id"] != team_id}
        if not name or len(name) > 50 or name.lower() in RESERVED or name.lower() in others:
            raise Invalid("Ungültig: Teamname")
        if not set(members) <= self.members:
            raise Invalid("In Teams ist nur, wer mitmacht")
        if team_id is None:
            if len(self.teams) >= MAX_TEAMS:
                raise Invalid("Zu viele Teams")
            team_id = uuid4().hex
        elif team_id not in self.teams:
            raise NotFound("Team nicht gefunden")
        team = {"id": team_id, "name": name, "members": sorted(set(members))}
        self.teams[team_id] = team
        self._drop_blind_assignees(admin)
        await self._async_changed()
        return deepcopy(team)

    async def delete_team(self, user: User | None, team_id: str) -> None:
        """Die Issues des Teams werden privat."""
        admin = self._admin(user)
        if team_id not in self.teams:
            raise NotFound("Team nicht gefunden")
        gone = TEAM + team_id
        # Privat hiesse hier: für niemanden mehr sichtbar.
        if any(t["visibility"] == gone and t["created_by"] not in self.members for t in self._tasks.values()):
            raise Invalid("Speichere zuerst die Mitmachenden und wähle, wer die Issues ausgetragener Personen übernimmt")
        del self.teams[team_id]
        for task in self._tasks.values():
            if task["visibility"] == gone:
                task["visibility"] = PRIVATE
                self._log(task, admin, "changed", field="visibility", old=gone, new=PRIVATE, settings=True)
        self._drop_blind_assignees(admin)
        for state in self._views.values():
            for filters in _filters(state):
                if gone in filters.get("vis", []):
                    filters["vis"].remove(gone)
        await self._async_changed()

    def _drop_blind_assignees(self, uid: str) -> None:
        """Zuständig bleibt nur, wer das Issue noch sieht."""
        for task in self._tasks.values():
            # Private Issues Ausgetragener ruhen unverändert, bis sie wieder mitmachen.
            if task["visibility"] == PRIVATE and task["created_by"] not in self.members:
                continue
            seeing = [a for a in task["assignees"] if self._visible(task, a)]
            if seeing != task["assignees"]:
                self._log(task, uid, "changed", field="assignees", old=task["assignees"], new=seeing, settings=True)
                task["assignees"] = seeing

    async def set_ai_access(self, user: User | None, enabled: bool) -> None:
        """Jedes Konto schaltet den KI-Zugriff nur für sich selbst."""
        uid = self._gate(user, ai=False)
        if enabled:
            self._ai_users.add(uid)
        else:
            self._ai_users.discard(uid)
        await self._async_changed()

    # ---------- Ansichten: jede Person nur ihre eigenen ----------
    def _view_state(self, uid: str) -> dict[str, Any]:
        stored = self._views.get(uid)
        return deepcopy(stored) if stored else views.initial(pick(self.hass, "Ideen", "Ideas"))

    def views(self, user: User | None) -> dict[str, Any]:
        return self._view_state(self._gate(user, ai=False))

    async def _async_views(self, user: User | None, change: Callable[[dict[str, Any]], Any]) -> Any:
        uid = self._gate(user, ai=False)
        state = self._view_state(uid)
        try:
            result = change(state)
        except vol.Invalid:
            raise Invalid("Ungültig: Ansicht") from None
        self._views[uid] = state
        await self._async_changed()
        return result

    @staticmethod
    def _own_view(state: dict[str, Any], view_id: str) -> dict[str, Any]:
        if (view := views.own(state, view_id)) is None:
            raise NotFound("Ansicht nicht gefunden")
        return view

    async def add_view(
        self, user: User | None, name: str, layout: str, filters: dict[str, Any]
    ) -> dict[str, Any]:
        return await self._async_views(user, lambda s: views.add(s, name, layout, filters))

    async def rename_view(self, user: User | None, view_id: str, name: str) -> None:
        def change(state: dict[str, Any]) -> None:
            if not views.rename(state, view_id, name):
                raise NotFound("Ansicht nicht gefunden")

        await self._async_views(user, change)

    async def delete_view(self, user: User | None, view_id: str) -> None:
        def change(state: dict[str, Any]) -> None:
            if not views.delete(state, view_id):
                raise NotFound("Ansicht nicht gefunden")

        await self._async_views(user, change)

    async def restore_view(self, user: User | None, view_id: str) -> None:
        def change(state: dict[str, Any]) -> None:
            if not views.restore(state, view_id):
                raise NotFound("Ansicht nicht gefunden")

        await self._async_views(user, change)

    async def order_views(self, user: User | None, ids: list[str]) -> None:
        def change(state: dict[str, Any]) -> None:
            state["order"] = views.ORDER(ids)

        await self._async_views(user, change)

    async def save_view(self, user: User | None, view_id: str, filters: dict[str, Any]) -> None:
        """Den Filter als Standard dieser Ansicht speichern."""
        def change(state: dict[str, Any]) -> None:
            if view_id in views.BUILTIN:
                state["defaults"][view_id] = views.FILTER(filters)
            else:
                self._own_view(state, view_id)["filter"] = views.FILTER(filters)

        await self._async_views(user, change)

    @staticmethod
    def _subtask(task: dict[str, Any], subtask_id: str) -> dict[str, Any]:
        for sub in task["subtasks"]:
            if sub["id"] == subtask_id:
                return sub
        raise NotFound("Unteraufgabe nicht gefunden")

    @staticmethod
    def _log(
        task: dict[str, Any], uid: str, action: str, field: str | None = None,
        old: Any = None, new: Any = None, settings: bool = False,
    ) -> None:
        entry: dict[str, Any] = {"ts": _now(), "by": uid, "action": action}
        if settings:
            entry["settings"] = True
        for key, value in (("field", field), ("from", old), ("to", new)):
            if value is not None:
                entry[key] = value
        task["history"] = [*task["history"], entry][-MAX_HISTORY:]
