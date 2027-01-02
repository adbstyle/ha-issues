"""Jede Schnittstelle mit Admin, zweitem Elternkonto, Kind, Fremdkonto und ohne Konto.

Alle Daten sind erfunden.
"""

from datetime import date, datetime
import json
import logging
import re
from pathlib import Path

import pytest
from pytest_homeassistant.common import CLIENT_ID, MockConfigEntry, MockUser, async_mock_service

from homeassistant.core import Context, HomeAssistant
from homeassistant.helpers import llm
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util

from custom_components.family_tasks.board import Board, Denied, Invalid, NotFound, mentioned, next_due
from custom_components.family_tasks.reminders import async_send_reminders
from custom_components.family_tasks.views import FILTER

DOMAIN = "family_tasks"
SECRET = "Geheimnis-Drache"
ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture(autouse=True)
def _custom(enable_custom_integrations):
    return


@pytest.fixture
async def users(hass: HomeAssistant):
    admin_group = await hass.auth.async_get_group("system-admin")
    user_group = await hass.auth.async_get_group("system-users")
    return {
        name: MockUser(name=name, groups=[group]).add_to_hass(hass)
        for name, group in (
            ("merlin", admin_group), ("morgana", user_group), ("kind", user_group), ("gast", user_group),
        )
    }


@pytest.fixture
async def entry(hass: HomeAssistant, users):
    assert await async_setup_component(hass, "homeassistant", {})
    hass.config.language = "de"
    entry = MockConfigEntry(domain=DOMAIN, data={
        "members": [users[n].id for n in ("merlin", "morgana", "kind")],
        "parents": [users[n].id for n in ("merlin", "morgana")],
    })
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


@pytest.fixture
def board(entry) -> Board:
    return entry.runtime_data


def team(board) -> str:
    """Die Sichtbarkeit des Teams «Eltern», das aus der Einrichtung entsteht."""
    return next(f"team:{t['id']}" for t in board.teams.values() if t["name"] == "Eltern")


@pytest.fixture
async def tasks(board, users):
    """Je eine Aufgabe pro Sichtbarkeit, erstellt vom Admin, plus eine private des Kindes."""
    out = {}
    for key, vis in (("privat", "privat"), ("eltern", team(board)), ("familie", "alle")):
        out[key] = (await board.add(users["merlin"], {"title": f"{SECRET} {key}", "visibility": vis}))["id"]
    out["kind_privat"] = (await board.add(users["kind"], {"title": "Kind geheim", "visibility": "privat"}))["id"]
    return out


SEES = {
    "merlin": {"privat", "eltern", "familie"},
    "morgana": {"eltern", "familie"},
    "kind": {"familie", "kind_privat"},
}


def _keys(tasks, items):
    back = {v: k for k, v in tasks.items()}
    return {back[t["id"]] for t in items}


async def _token(hass, user):
    refresh = await hass.auth.async_create_refresh_token(user, CLIENT_ID)
    return hass.auth.async_create_access_token(refresh)


# ---------- Board ----------
async def test_visibility_matrix(board, users, tasks):
    for name, expected in SEES.items():
        assert _keys(tasks, board.tasks(users[name])) == expected, name


async def test_no_user_and_stranger_get_nothing(board, users, tasks):
    for user in (None, users["gast"]):
        with pytest.raises(Denied):
            board.tasks(user)
        with pytest.raises(Denied):
            board.task(user, tasks["familie"])
        with pytest.raises(Denied):
            await board.add(user, {"title": "x"})
        with pytest.raises(Denied):
            await board.update(user, tasks["familie"], {"title": "x"})
        with pytest.raises(Denied):
            await board.delete(user, tasks["familie"])
        with pytest.raises(Denied):
            await board.add_subtask(user, tasks["familie"], "x")
        with pytest.raises(Denied):
            await board.set_ai_access(user, True)
        with pytest.raises(Denied):
            await board.people(user)


async def test_inactive_user_loses_access(board, users, tasks):
    users["kind"].is_active = False
    with pytest.raises(Denied):
        board.tasks(users["kind"])


async def test_invisible_is_not_found_for_every_write(board, users, tasks):
    hidden = tasks["eltern"]
    for call in (
        board.update(users["kind"], hidden, {"title": "x"}),
        board.delete(users["kind"], hidden),
        board.add_subtask(users["kind"], hidden, "x"),
        board.update_subtask(users["kind"], hidden, "x", completed=True),
        board.delete_subtask(users["kind"], hidden, "x"),
    ):
        with pytest.raises(NotFound):
            await call
    with pytest.raises(NotFound):
        board.task(users["kind"], hidden)
    # Auch der Admin kommt nicht an die private Aufgabe des Kindes.
    with pytest.raises(NotFound):
        board.task(users["merlin"], tasks["kind_privat"])


async def test_default_is_the_last_choice(board, users):
    morgana, kind = users["morgana"], users["kind"]
    assert board.me(kind)["default_visibility"] == "alle"
    await board.add(morgana, {"title": "a", "visibility": team(board)})
    assert (await board.add(morgana, {"title": "b"}))["visibility"] == team(board)
    # Die Wahl einer Person ändert nichts für die andere.
    assert (await board.add(kind, {"title": "c"}))["visibility"] == "alle"
    # Gilt die letzte Wahl nicht mehr, ist der Vorschlag «privat».
    await board.delete_team(users["merlin"], team(board).removeprefix("team:"))
    assert board.me(morgana)["default_visibility"] == "privat"


async def test_only_creator_changes_visibility(board, users, tasks):
    with pytest.raises(Denied):
        await board.update(users["morgana"], tasks["familie"], {"visibility": team(board)})
    # Gleicher Wert zählt nicht als Änderung.
    await board.update(users["morgana"], tasks["familie"], {"visibility": "alle", "title": "neu"})
    assert (await board.update(users["merlin"], tasks["familie"], {"visibility": "privat"}))["visibility"] == "privat"


async def test_assignees_must_see_the_task(board, users, tasks):
    kind, morgana = users["kind"].id, users["morgana"].id
    with pytest.raises(Invalid):
        await board.update(users["merlin"], tasks["eltern"], {"assignees": [kind]})
    with pytest.raises(Invalid):
        await board.add(users["merlin"], {"title": "x", "assignees": [users["gast"].id]})
    await board.update(users["merlin"], tasks["familie"], {"assignees": [kind, morgana]})
    with pytest.raises(Invalid):
        await board.update(users["merlin"], tasks["familie"], {"visibility": team(board)})
    assert board.task(users["kind"], tasks["familie"])["visibility"] == "alle"


async def test_only_the_creator_deletes(board, users, tasks):
    for name in ("kind", "morgana"):
        with pytest.raises(Denied):
            await board.delete(users[name], tasks["familie"])
    await board.delete(users["merlin"], tasks["familie"])
    await board.delete(users["kind"], tasks["kind_privat"])


async def test_fields_subtasks_history(board, users, tasks):
    tid = tasks["familie"]
    task = await board.update(users["morgana"], tid, {
        "follow_up": "2027-01-05", "waiting_for": "Amt", "tags": ["Garten"], "due_date": "2027-01-10",
    })
    assert task["follow_up"] == "2027-01-05" and task["waiting_for"] == "Amt" and task["tags"] == ["garten"]
    task = await board.add_subtask(users["kind"], tid, "Teil")
    sid = task["subtasks"][0]["id"]
    task = await board.update_subtask(users["kind"], tid, sid, completed=True)
    assert task["history"][-1]["action"] == "subtask_completed"
    task = await board.delete_subtask(users["kind"], tid, sid)
    assert task["subtasks"] == []


async def test_columns(board, users, tasks):
    tid = tasks["familie"]
    assert board.task(users["kind"], tid)["status"] == "offen"
    assert (await board.update(users["kind"], tid, {"status": "laufend"}))["status"] == "laufend"
    with pytest.raises(NotFound):
        await board.update(users["kind"], tasks["eltern"], {"status": "wartet"})


async def test_comments(hass, board, users, tasks, hass_ws_client):
    tid = tasks["familie"]
    task = await board.add_comment(users["kind"], tid, "  Mach ich  ")
    cid = task["comments"][0]["id"]
    assert task["comments"][0]["text"] == "Mach ich"
    with pytest.raises(Denied):
        await board.delete_comment(users["merlin"], tid, cid)
    with pytest.raises(Invalid):
        await board.add_comment(users["kind"], tid, "   ")
    for user in (None, users["gast"]):
        with pytest.raises(Denied):
            await board.add_comment(user, tid, "x")
    client = await _ws(hass, hass_ws_client, users["kind"])
    hidden = tasks["eltern"]
    reply = await _send(client, "comment/add", task_id=hidden, text="x")
    assert reply["error"]["code"] == "not_found"
    reply = await _send(client, "comment/delete", task_id=hidden, comment_id=cid)
    assert reply["error"]["code"] == "not_found"
    await board.set_ai_access(users["kind"], True)
    api = await llm.async_get_api(hass, DOMAIN, _context(users["kind"]))
    with pytest.raises(NotFound):
        await api.async_call_tool(llm.ToolInput(f"{DOMAIN}__add_comment", {"task_id": hidden, "text": "x"}))
    result = await api.async_call_tool(llm.ToolInput(f"{DOMAIN}__add_comment", {"task_id": tid, "text": "y"}))
    assert [c["by"] for c in result.data["result"]["comments"]] == ["kind", "kind"]
    assert (await board.delete_comment(users["kind"], tid, cid))["comments"][0]["text"] == "y"


@pytest.mark.parametrize("bad", [
    {"due_date": "2027-02-30"}, {"due_time": "25:00"}, {"priority": 9}, {"title": "  "},
    {"visibility": "familie"}, {"visibility": "team:gibtsnicht"}, {"status": "irgendwo"}, {"created_by": "x"}, {f"{SECRET}": 1},
])
async def test_invalid_input_does_not_echo_values(board, users, tasks, bad):
    with pytest.raises(Invalid) as err:
        await board.update(users["merlin"], tasks["familie"], bad)
    assert SECRET not in str(err.value)


async def test_persisted_with_version_and_survives_reload(hass, entry, board, users, tasks, hass_storage):
    stored = hass_storage[DOMAIN]
    assert stored["version"] == 1 and len(stored["data"]["tasks"]) == 4
    assert await hass.config_entries.async_reload(entry.entry_id)
    assert _keys(tasks, entry.runtime_data.tasks(users["morgana"])) == SEES["morgana"]


async def test_no_entities_and_no_content_events(hass, entry, users):
    seen = []
    hass.bus.async_listen("*", lambda event: seen.append(json.dumps(event.as_dict(), default=str)))
    before = set(hass.states.async_entity_ids())
    await entry.runtime_data.add(users["merlin"], {"title": SECRET})
    await hass.async_block_till_done()
    assert set(hass.states.async_entity_ids()) == before
    assert not [e for e in seen if SECRET in e]


# ---------- WebSocket ----------
async def _ws(hass, hass_ws_client, user):
    return await hass_ws_client(hass, await _token(hass, user))


async def _send(client, type_, **data):
    await client.send_json_auto_id({"type": f"{DOMAIN}/{type_}", **data})
    return await client.receive_json()


async def test_websocket_subscribe_per_user(hass, entry, users, tasks, hass_ws_client):
    for name, expected in SEES.items():
        client = await _ws(hass, hass_ws_client, users[name])
        assert (await _send(client, "subscribe"))["success"]
        event = (await client.receive_json())["event"]
        assert _keys(tasks, event["tasks"]) == expected, name
        assert event["me"]["id"] == users[name].id
        assert {p["name"] for p in event["people"]} == {"merlin", "morgana", "kind"}
    client = await _ws(hass, hass_ws_client, users["gast"])
    reply = await _send(client, "subscribe")
    assert reply["error"]["code"] == "unauthorized"


async def test_websocket_push_is_filtered(hass, board, users, tasks, hass_ws_client):
    client = await _ws(hass, hass_ws_client, users["kind"])
    await _send(client, "subscribe")
    await client.receive_json()
    await board.add(users["merlin"], {"title": f"{SECRET} neu", "visibility": "privat"})
    event = (await client.receive_json())["event"]
    assert _keys(tasks, event["tasks"]) == SEES["kind"]
    # Wird eine Aufgabe zurückgezogen, verschwindet sie beim Kind.
    await board.update(users["merlin"], tasks["familie"], {"visibility": team(board)})
    event = (await client.receive_json())["event"]
    assert _keys(tasks, event["tasks"]) == {"kind_privat"}


async def test_websocket_writes(hass, entry, users, tasks, hass_ws_client):
    kind = await _ws(hass, hass_ws_client, users["kind"])
    hidden = tasks["eltern"]
    for type_, data in (
        ("update", {"task_id": hidden, "data": {"title": "x"}}),
        ("delete", {"task_id": hidden}),
        ("subtask/add", {"task_id": hidden, "title": "x"}),
        ("subtask/update", {"task_id": hidden, "subtask_id": "x", "completed": True}),
        ("subtask/delete", {"task_id": hidden, "subtask_id": "x"}),
    ):
        assert (await _send(kind, type_, **data))["error"]["code"] == "not_found", type_
    assert (await _send(kind, "add", data={"title": "Vom Kind"}))["result"]["visibility"] == "privat"  # die letzte Wahl des Kindes
    gast = await _ws(hass, hass_ws_client, users["gast"])
    for type_, data in (
        ("add", {"data": {"title": "x"}}), ("ai_access", {"enabled": True}),
        ("delete", {"task_id": tasks["familie"]}),
    ):
        assert (await _send(gast, type_, **data))["error"]["code"] == "unauthorized", type_


async def test_reload_tells_clients_to_resubscribe(hass, entry, users, hass_ws_client):
    client = await _ws(hass, hass_ws_client, users["morgana"])
    await _send(client, "subscribe")
    await client.receive_json()
    assert await hass.config_entries.async_reload(entry.entry_id)
    assert (await client.receive_json())["event"] == {"reload": True}


# ---------- LLM-API ----------
def _context(user):
    return llm.LLMContext(
        platform="test", context=Context(user_id=user.id) if user else None,
        language="*", assistant="conversation", device_id=None,
    )


async def test_llm_needs_opt_in(hass, board, users, tasks):
    async def tools(user, api_id=DOMAIN):
        return (await llm.async_get_api(hass, api_id, _context(user))).tools

    for user in (None, users["gast"], users["merlin"], users["kind"]):
        assert await tools(user) == []
    await board.set_ai_access(users["kind"], True)
    assert await tools(users["kind"])
    assert await tools(users["merlin"]) == []


async def test_llm_does_not_break_merged_apis(hass, board, users):
    """«Alle APIs» im MCP-Server von HA darf an einem Konto ohne Freigabe nicht scheitern."""
    every = [api.id for api in llm.async_get_apis(hass)]
    api = await llm.async_get_api(hass, every, _context(users["merlin"]))
    assert not [t for t in api.tools if t.name.startswith("family_tasks")]


async def test_llm_tools_are_filtered_and_recheck(hass, board, users, tasks):
    await board.set_ai_access(users["kind"], True)
    api = await llm.async_get_api(hass, DOMAIN, _context(users["kind"]))

    async def call(name, **args):
        return (await api.async_call_tool(llm.ToolInput(f"{DOMAIN}__{name}", args))).data["result"]

    assert _keys(tasks, await call("get_tasks")) == SEES["kind"]
    for name, args in (
        ("get_task", {}), ("update_task", {"completed": True}), ("delete_task", {}),
        ("add_subtask", {"title": "x"}), ("update_subtask", {"subtask_id": "x"}),
    ):
        with pytest.raises(NotFound):
            await call(name, task_id=tasks["eltern"], **args)
    added = await call("add_task", title="Per KI", assignees=["Kind"])
    assert added["assignees"] == ["kind"] and added["created_by"] == "kind"
    # Freigabe zurückgezogen: auch eine bereits geholte API gibt nichts mehr.
    await board.set_ai_access(users["kind"], False)
    with pytest.raises(Denied):
        await call("get_tasks")


# ---------- MCP über HTTP ----------
async def _mcp(client, token, method, params=None):
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    return await client.post(
        "/api/family_tasks/mcp", headers=headers,
        json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}},
    )


async def test_mcp_endpoint(hass, board, users, tasks, hass_client_no_auth):
    client = await hass_client_no_auth()
    assert (await _mcp(client, None, "tools/list")).status == 401
    kind = await _token(hass, users["kind"])
    assert (await _mcp(client, kind, "tools/list")).status == 403
    await board.set_ai_access(users["kind"], True)

    init = await (await _mcp(client, kind, "initialize", {"protocolVersion": "2025-03-26"})).json()
    assert init["result"]["protocolVersion"] == "2025-03-26"
    listed = await (await _mcp(client, kind, "tools/list")).json()
    names = {t["name"] for t in listed["result"]["tools"]}
    assert len(names) == 8
    add = next(t for t in listed["result"]["tools"] if t["name"].endswith("add_task"))
    assert add["inputSchema"]["required"] == ["title"]

    reply = await (await _mcp(client, kind, "tools/call", {"name": f"{DOMAIN}__get_tasks"})).json()
    text = reply["result"]["content"][0]["text"]
    assert f"{SECRET} familie" in text and f"{SECRET} eltern" not in text and f"{SECRET} privat" not in text

    reply = await (await _mcp(client, kind, "tools/call", {
        "name": f"{DOMAIN}__get_task", "arguments": {"task_id": tasks["privat"]},
    })).json()
    assert reply["result"]["isError"]
    reply = await (await _mcp(client, kind, "tools/call", {
        "name": f"{DOMAIN}__add_task", "arguments": {"title": 5},
    })).json()
    assert reply["result"]["isError"]

    gast = await _token(hass, users["gast"])
    assert (await _mcp(client, gast, "tools/list")).status == 403


async def test_ha_mcp_server_path_is_admin_only(hass, board, users, hass_client_no_auth):
    """Beleg für den HA-Quellcode: /api/mcp/<id> lässt Nicht-Admins nicht zu."""
    assert await async_setup_component(hass, "mcp_server", {})
    await board.set_ai_access(users["kind"], True)
    client = await hass_client_no_auth()
    resp = await client.post(
        f"/api/mcp/{DOMAIN}",
        headers={"Authorization": f"Bearer {await _token(hass, users['kind'])}",
                 "Accept": "application/json"},
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
    )
    assert resp.status == 403


# ---------- Oberfläche und Einrichtung ----------
async def test_panel_is_for_everyone_and_removed_on_unload(hass, entry):
    panel = hass.data["frontend_panels"]["family-tasks"]
    assert panel.require_admin is False
    assert await hass.config_entries.async_unload(entry.entry_id)
    assert "family-tasks" not in hass.data["frontend_panels"]
    assert DOMAIN not in {a.id for a in llm.async_get_apis(hass)}


async def test_config_flow(hass, users):
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    bad = await hass.config_entries.flow.async_configure(result["flow_id"], {"members": []})
    assert bad["errors"] == {"members": "members"}
    ok = await hass.config_entries.flow.async_configure(
        result["flow_id"], {"members": [users["merlin"].id, users["kind"].id]}
    )
    assert ok["type"] == "create_entry"
    await hass.async_block_till_done()
    assert ok["result"].runtime_data.teams == {}


async def test_channels(board, users):
    merlin = users["merlin"]
    entry = "Gärtner, Herr Moos: Signal «Kraut»"
    task = await board.add(merlin, {"title": "Hecke", "due_date": "2026-12-01", "channels": [f"  {entry}  "],
                                    "repeat": {"every": 1, "unit": "month"}})
    assert task["channels"] == [entry]
    await board.update(merlin, task["id"], {"completed": True})
    assert [t["channels"] for t in board.tasks(merlin) if not t["completed"]] == [[entry]]
    with pytest.raises(Invalid):
        await board.update(merlin, task["id"], {"channels": [""]})


# ---------- Übernahme ----------

ISSUE = """---
id: 20260101-drachen
titel: "Drachenstall: ausmisten"
typ: idee
status: verworfen
prio: hoch
bereich: haus
zustaendig: [merlin, alle]
betrifft: [kind]
erstellt: 2026-01-01
faellig: 2026-02-01
aktualisiert: 2026-03-04
von: merlin
wartet_auf: "Zauberer"
kanal: ["Fee, Gute: Signal «Staub»"]
verknuepft: [20260101-besen]
tags: [stall]
---

## Worum geht es

Es riecht.

## Erledigt, wenn

- [x] Mist weg
- [ ] Fenster auf,
  und zwar weit

## Nächster Schritt

Noch festzulegen.

## Verlauf

- 2026-01-02 (morgana): Besen geholt
"""


async def test_reopen_keeps_hidden_follow_up(board, users):
    merlin, kind = users["merlin"], users["kind"]
    task = await board.add(merlin, {"title": SECRET, "visibility": "privat", "repeat": {"every": 1, "unit": "week"}})
    await board.update(merlin, task["id"], {"completed": True})
    await board.update(merlin, task["id"], {"visibility": "alle"})
    await board.update(kind, task["id"], {"completed": False})
    assert len(board.tasks(merlin)) == 2

async def test_reminder_recipients(hass, board, users, caplog):
    for name, device in (("merlin", "Kristall"), ("morgana", "Spiegel"), ("kind", "Spiegel")):
        MockConfigEntry(domain="mobile_app", data={"user_id": users[name].id, "device_name": device}).add_to_hass(hass)
    ambiguous = async_mock_service(hass, "notify", "mobile_app_spiegel")

    async def broken(call):
        raise RuntimeError("offline")

    hass.services.async_register("notify", "mobile_app_kristall", broken)
    now = dt_util.utcnow()
    task = {"title": SECRET, "visibility": "alle", "remind": 0, "due_date": dt_util.as_local(now).date().isoformat(), "due_time": "00:00"}
    await board.add(users["merlin"], {**task, "assignees": [users["merlin"].id, users["morgana"].id]})
    await async_send_reminders(hass, board, now)
    await hass.async_block_till_done()
    assert ambiguous == []
    # Nur ohne Debug-Protokoll: dort schreibt HA selbst jeden Dienstaufruf mit.
    assert not [r for r in caplog.records if r.levelno >= logging.INFO and SECRET in r.getMessage() + str(r.exc_info)]

    sent = async_mock_service(hass, "notify", "mobile_app_kristall")
    await hass.auth.async_update_user(users["merlin"], is_active=False)
    board._tasks[next(iter(board._tasks))].pop("reminded")
    await async_send_reminders(hass, board, now)
    assert sent == []

async def test_stale_assignee_is_dropped(board, users):
    merlin, morgana = users["merlin"], users["morgana"]
    task = await board.add(merlin, {"title": "Kessel", "assignees": [morgana.id]})
    board.members.discard(morgana.id)
    done = await board.update(merlin, task["id"], {"assignees": [morgana.id, merlin.id]})
    assert done["assignees"] == [merlin.id]

async def test_moved_date_moves_the_repeat_day(board, users):
    merlin = users["merlin"]
    task = await board.add(merlin, {"title": "Miete", "due_date": "2030-02-28", "repeat": {"every": 1, "unit": "month", "day": 31}})
    same = await board.update(merlin, task["id"], {"repeat": {"every": 1, "unit": "month"}})
    assert same["repeat"]["day"] == 31
    moved = await board.update(merlin, task["id"], {"due_date": "2030-02-10"})
    assert "day" not in moved["repeat"]

async def test_ai_access_ends_with_membership(board, users):
    await board.set_ai_access(users["kind"], True)
    await board.set_members(users["merlin"], [users["merlin"].id], {})
    await board.set_members(users["merlin"], [users["merlin"].id, users["kind"].id], {})
    assert board.me(users["kind"])["ai_access"] is False

async def test_mcp_rejects_odd_params(hass, board, users, hass_client, hass_access_token):
    client = await hass_client()
    response = await client.post("/api/family_tasks/mcp", json={"id": 1, "method": "initialize", "params": [1]})
    assert response.status == 400

# ---------- Wiederholung und Erinnerungen ----------
def test_next_due_keeps_month_day():
    feb, repeat = next_due("2027-01-31", {"every": 1, "unit": "month"}, date(2027, 1, 31))
    assert feb == "2027-02-28"
    assert next_due(feb, repeat, date(2027, 2, 28))[0] == "2027-03-31"
    # Überfällig: direkt auf den nächsten Termin in der Zukunft.
    assert next_due("2027-01-04", {"every": 1, "unit": "week"}, date(2027, 1, 20))[0] == "2027-01-25"


async def test_repeat_spawns_once_and_undo_removes_it(board, users):
    merlin = users["merlin"]
    task = await board.add(merlin, {"title": "Kessel putzen", "due_date": "2026-12-01", "visibility": "privat",
                                    "repeat": {"every": 1, "unit": "week"}})
    await board.add_subtask(merlin, task["id"], "Besen")
    done = await board.update(merlin, task["id"], {"completed": True})
    assert done["repeat"] is None
    (follow,) = [t for t in board.tasks(merlin) if not t["completed"]]
    assert follow["repeat"] == {"every": 1, "unit": "week"} and follow["visibility"] == "privat"
    assert follow["due_date"] > dt_util.now().date().isoformat()
    assert [s["completed"] for s in follow["subtasks"]] == [False]
    assert board.tasks(users["morgana"]) == []
    again = await board.update(merlin, task["id"], {"completed": False})
    assert again["repeat"] == {"every": 1, "unit": "week"} and len(board.tasks(merlin)) == 1


async def test_reminders_reach_only_allowed_devices_once(hass, board, users):
    calls = {}
    for name in ("merlin", "morgana", "kind"):
        MockConfigEntry(domain="mobile_app", data={"user_id": users[name].id, "device_name": f"Handy {name}"}).add_to_hass(hass)
        calls[name] = async_mock_service(hass, "notify", f"mobile_app_handy_{name}")
    base = {"due_date": "2027-01-10", "due_time": "12:00", "remind": 60}
    await board.add(users["merlin"], {**base, "title": "Eltern-Sache", "visibility": team(board),
                                      "assignees": [users["morgana"].id]})
    await board.add(users["kind"], {**base, "title": "Geheim", "visibility": "privat"})
    zone = dt_util.get_default_time_zone()
    await async_send_reminders(hass, board, datetime(2027, 1, 10, 10, 59, tzinfo=zone))
    assert not any(calls.values())
    for _ in range(2):
        await async_send_reminders(hass, board, datetime(2027, 1, 10, 11, 0, tzinfo=zone))
    assert [c.data["title"] for c in calls["morgana"]] == ["Eltern-Sache"]
    assert [c.data["title"] for c in calls["kind"]] == ["Geheim"]
    # Die Nachricht öffnet direkt die Aufgabe.
    number = next(t["number"] for t in board.tasks(users["kind"]) if t["title"] == "Geheim")
    assert calls["kind"][0].data["data"] == {"url": f"/family-tasks/I-{number}", "clickAction": f"/family-tasks/I-{number}"}
    assert calls["merlin"] == []


# ---------- Nummern und Verknüpfungen ----------
async def test_numbers_unique_and_never_reused(board, users, tasks):
    numbers = [t["number"] for t in board.tasks(users["merlin"])]
    assert len(set(numbers)) == len(numbers)
    last = await board.add(users["merlin"], {"title": "eins"})
    await board.delete(users["merlin"], last["id"])
    assert (await board.add(users["merlin"], {"title": "zwei"}))["number"] == last["number"] + 1


async def test_load_numbers_old_tasks_by_creation(hass, users, entry, hass_storage):
    hass_storage[DOMAIN] = {
        "version": 1, "key": DOMAIN,
        "data": {"tasks": {
            key: {"id": key, "title": key, "visibility": "familie", "created_by": users["merlin"].id,
                  "created_at": created, "completed": False, "assignees": [], "subtasks": [], "history": []}
            for key, created in (("neu", "2026-02-01"), ("alt", "2026-01-01"))
        }},
    }
    board = Board(hass, [users["merlin"].id], [users["merlin"].id])
    await board.async_load()
    assert {t["title"]: (t["number"], t["links"]) for t in board.tasks(users["merlin"])} == {
        "alt": (1, []), "neu": (2, []),
    }
    assert hass_storage[DOMAIN]["data"]["next_number"] == 3


async def test_links_only_visible_to_who_sees_both(board, users, tasks):
    family, private = tasks["familie"], tasks["privat"]
    await board.add_link(users["merlin"], family, private, "blockiert")
    assert board.task(users["merlin"], family)["links"] == [{"id": private, "type": "blockiert"}]
    for name in ("morgana", "kind"):
        assert board.task(users[name], family)["links"] == []
        assert private not in json.dumps(board.tasks(users[name]))
        with pytest.raises(NotFound):
            await board.delete_link(users[name], family, private)
        with pytest.raises(NotFound):
            await board.add_link(users[name], family, private, "haengt")


async def test_link_replaced_and_removed_with_task(board, users, tasks):
    a, b = tasks["familie"], tasks["eltern"]
    await board.add_link(users["merlin"], a, b, "blockiert")
    await board.add_link(users["merlin"], b, a, "haengt")
    assert board.task(users["merlin"], b)["links"] == [{"id": a, "type": "haengt"}]
    assert board.task(users["merlin"], a)["links"] == [{"id": b, "type": "haengt"}]
    with pytest.raises(Invalid):
        await board.add_link(users["merlin"], a, a, "haengt")
    with pytest.raises(Invalid):
        await board.add_link(users["merlin"], a, b, "quatsch")
    await board.delete(users["merlin"], a)
    assert board.task(users["merlin"], b)["links"] == []


async def test_blocked_task_shows_who_blocks_it(board, users, tasks):
    family, private = tasks["familie"], tasks["privat"]
    other = (await board.add(users["merlin"], {"title": "Ziel", "visibility": "alle"}))["id"]
    await board.add_link(users["merlin"], private, other, "blockiert")
    await board.add_link(users["merlin"], family, other, "blockiert")
    assert {l["id"] for l in board.task(users["merlin"], other)["links"]} == {private, family}
    seen = {t["id"]: t["links"] for t in board.tasks(users["morgana"])}
    assert seen[other] == [{"id": family, "type": "blockiert_von"}]


async def test_completed_recurring_task_gets_successor(board, users):
    await board.add(users["merlin"], {
        "title": "Grüngut", "completed": True, "due_date": "2027-01-04",
        "repeat": {"every": 1, "unit": "week"},
    })
    assert sorted(t["completed"] for t in board.tasks(users["merlin"]) if t["title"] == "Grüngut") == [False, True]


async def test_recurring_without_date_or_at_end_of_calendar(board, users):
    weekly = {"every": 1, "unit": "week"}
    await board.add(users["merlin"], {"title": "Ohne Frist", "completed": True, "repeat": weekly})
    await board.add(users["merlin"], {
        "title": "Ewig", "completed": True, "due_date": "9999-12-30", "repeat": weekly,
    })
    titles = [t["title"] for t in board.tasks(users["merlin"])]
    assert (titles.count("Ohne Frist"), titles.count("Ewig")) == (2, 1)


async def test_impossible_reminder_does_not_stop_the_others(board, users):
    await board.add(users["merlin"], {"title": "Uralt", "due_date": "0001-01-01", "due_time": "00:00", "remind": 1440})
    await board.add(users["merlin"], {"title": "Heute", "due_date": "2027-01-04", "due_time": "09:00", "remind": 0})
    now = datetime(2027, 1, 4, 9, 0, tzinfo=dt_util.get_default_time_zone())
    assert [title for _, title, _, _ in await board.take_due_reminders(now)] == ["Heute"]


def test_mention_names():
    people = [{"id": i, "name": n} for i, n in (("1", "Merlin"), ("2", "Anna Maria"), ("3", "Anna"), ("4", "Jörg Muster"), ("5", "Jörg Beispiel"))]
    assert mentioned("@merlin, schau mal (@ANNA MARIA) @Merlin.", people) == ["1", "2"]
    assert mentioned("@Anna Meier", people) == ["3"]
    assert mentioned("@Jörg? @Jörg Muster!", people) == ["4"]  # Vorname allein ist nicht eindeutig
    assert mentioned("mail@merlin.ch https://x.ch/@merlin @merlins @anna-lena", people) == []


async def test_mention_pushes_only_to_who_sees(hass, board, users, tasks, hass_ws_client):
    calls = {}
    for name in ("merlin", "morgana", "kind", "gast"):
        MockConfigEntry(domain="mobile_app", data={"device_name": f"handy_{name}", "user_id": users[name].id}).add_to_hass(hass)
        calls[name] = async_mock_service(hass, "notify", f"mobile_app_handy_{name}")

    async def comment(who, vis, text):
        task = await board.add_comment(users[who], tasks[vis], text)
        await hass.async_block_till_done()
        sent = {n: [c.data for c in calls[n]] for n in calls if calls[n]}
        for c in calls.values():
            c.clear()
        return task["comments"][-1], sent

    # Sich selbst und Fremde erwähnen löst nichts aus.
    saved, sent = await comment("merlin", "familie", "@merlin @gast @kind  schau\n bitte")
    assert set(sent) == {"kind"}
    assert saved["mentions"] == [users["merlin"].id, users["kind"].id]
    push = sent["kind"][0]
    assert push["title"] == f"{SECRET} familie"
    assert push["message"] == "merlin hat dich erwähnt: @merlin @gast @kind schau bitte"
    assert push["data"]["url"].startswith("/family-tasks/I-")

    # Wer die Aufgabe nicht sieht, bekommt nichts.
    for vis, expected in (("eltern", {"morgana"}), ("privat", set())):
        saved, sent = await comment("merlin", vis, "@morgana @kind")
        assert set(sent) == expected, vis
        assert saved.get("mentions", []) == [users[n].id for n in expected]

    # Lange Kommentare werden gekürzt; ohne «@Name» kommt keine Meldung.
    _, sent = await comment("morgana", "familie", "@kind " + "x" * 500)
    assert len(sent["kind"][0]["message"]) < 220 and sent["kind"][0]["message"].endswith("…")
    saved, sent = await comment("morgana", "familie", "kind weiss Bescheid")
    assert not sent and "mentions" not in saved

    # Über die Oberfläche und über Claude genauso.
    client = await _ws(hass, hass_ws_client, users["kind"])
    assert (await _send(client, "comment/add", task_id=tasks["familie"], text="@morgana"))["success"]
    await hass.async_block_till_done()
    assert len(calls["morgana"]) == 1
    await board.set_ai_access(users["kind"], True)
    api = await llm.async_get_api(hass, DOMAIN, _context(users["kind"]))
    result = await api.async_call_tool(llm.ToolInput(f"{DOMAIN}__add_comment", {"task_id": tasks["familie"], "text": "@merlin"}))
    await hass.async_block_till_done()
    assert len(calls["merlin"]) == 1
    assert result.data["result"]["comments"][-1]["mentions"] == ["merlin"]


def test_every_german_text_has_english():
    """Jeder Text, den die Oberfläche übersetzen lässt, steht in i18n.js."""
    front = ROOT / "custom_components/family_tasks/frontend"
    known = set(re.findall(r'^  "((?:[^"\\]|\\.)*)": ', (front / "i18n.js").read_text(), re.M))
    panel = "\n".join(p.read_text() for p in sorted(front.glob("*.js")) if p.name != "i18n.js")
    used = set(re.findall(r'\btr\("((?:[^"\\]|\\.)*)"', panel))
    for table in re.findall(r"^(?:export )?const \w+ = words\((.*?)\);$", panel, re.M | re.S):
        # In Objekten zählen nur die Werte, in Listen jeder Eintrag.
        pattern = r':\s*"([^"]*)"' if table.startswith("{") else r'"([^"]*)"'
        used |= {v for v in re.findall(pattern, table) if v}
    # Auch beide Zweige von tr(a ? "…" : "…").
    for choice in re.findall(r'\btr\(([^()"]*\?\s*"[^"]*"\s*:\s*"[^"]*")', panel):
        used |= set(re.findall(r'[?:]\s*"([^"]*)"', choice))
    # Und die Listen, deren Texte als tr(l) übersetzt werden: ["head", "Titel"], ["labels", "square", "Labels"].
    used |= set(re.findall(r'\["[\w-]+", (?:"[\w-]+", )?"([A-ZÄÖÜ][^"]*)"\]', panel))
    # Feldnamen in «Ungültig: …».
    used |= {"Eingabe", "Verknüpfung"}
    for server in ("board.py", "websocket.py"):
        code = (front.parent / server).read_text()
        used |= set(re.findall(r'(?<![.\w])(?:Denied|NotFound|Invalid)\("([^"{]+)"\)', code))
        used |= set(re.findall(r'"not_found", "([^"]+)"', code))
    # «Ungültig: …» übersetzt i18n.js als Muster.
    assert not sorted(u for u in used - known if not u.startswith("Ungültig"))


@pytest.mark.parametrize("language, message", [("en", "Due: 2030-05-01"), ("gsw", "Fällig: 01.05.2030")])
async def test_server_texts_follow_system_language(hass, board, users, tasks, language, message):
    """Nicht deutsch eingestellt: Push-Meldungen auf Englisch, Schweizerdeutsch zählt zu Deutsch."""
    hass.config.language = language
    calls = async_mock_service(hass, "notify", "mobile_app_phone")
    MockConfigEntry(domain="mobile_app", data={"device_name": "phone", "user_id": users["kind"].id}).add_to_hass(hass)
    await board.update(users["merlin"], tasks["familie"], {"assignees": [users["kind"].id], "due_date": "2030-05-01", "remind": 0})
    await async_send_reminders(hass, board, dt_util.parse_datetime("2030-05-01T09:00:00").replace(tzinfo=dt_util.get_default_time_zone()))
    assert calls[-1].data["message"] == message


async def test_snapshot_names_the_reachable_address(hass, entry, users, tasks, hass_ws_client, monkeypatch):
    client = await _ws(hass, hass_ws_client, users["kind"])

    async def url():
        await _send(client, "subscribe")
        return (await client.receive_json())["event"]["url"]

    hass.config.external_url = None
    hass.config.internal_url = "http://192.168.0.2:8123"
    assert await url() is None  # die interne Adresse gilt nicht
    # Jede Installation bekommt ihre eigene Nabu-Casa-Adresse, ohne Eintrag.
    hass.config.components.add("cloud")
    monkeypatch.setattr(
        "homeassistant.helpers.network._get_cloud_urls", lambda _: ["https://erfunden.ui.nabu.casa"]
    )
    assert await url() == "https://erfunden.ui.nabu.casa"
    # Eine selbst eingetragene externe Adresse geht vor.
    hass.config.external_url = "https://haus.example"
    assert await url() == "https://haus.example"


# ---------- Issue-Typen ----------
async def test_ideas_become_their_own_type_with_backup(hass, users, entry, hass_storage):
    def old(key, tags, **extra):
        return {"id": key, "number": 1 if key == "a" else 2, "title": key, "visibility": "familie",
                "created_by": users["merlin"].id, "created_at": "2026-01-01", "completed": False,
                "assignees": [], "subtasks": [], "history": [], "tags": tags, **extra}

    data = {"tasks": {"a": old("a", ["idee", "garten"]), "b": old("b", ["haus"], completed=True)}, "next_number": 3}
    hass_storage[DOMAIN] = {"version": 1, "key": DOMAIN, "data": data}
    board = Board(hass, [users["merlin"].id], [users["merlin"].id])
    await board.async_load()
    assert {t["title"]: (t["type"], t["tags"]) for t in board.tasks(users["merlin"])} == {
        "a": ("idea", ["garten"]), "b": ("task", ["haus"]),
    }
    backup = hass_storage[f"{DOMAIN}.backup_pre_types"]["data"]
    assert backup["tasks"]["a"]["tags"] == ["idee", "garten"] and "type" not in backup["tasks"]["a"]


async def test_type_is_validated_and_kept_by_repeats(board, users):
    task = await board.add(users["merlin"], {"title": "Giessen", "type": "idea", "due_date": "2030-01-01",
                                             "repeat": {"every": 1, "unit": "week"}})
    await board.update(users["merlin"], task["id"], {"completed": True})
    assert [t["type"] for t in board.tasks(users["merlin"])] == ["idea", "idea"]
    with pytest.raises(Invalid):
        await board.update(users["merlin"], task["id"], {"type": "bug"})


async def test_assistant_and_import_turn_the_old_label_into_the_type(hass, entry, board, users):
    await board.set_ai_access(users["merlin"], True)
    api = await llm.async_get_api(hass, DOMAIN, _context(users["merlin"]))
    result = await api.async_call_tool(llm.ToolInput(f"{DOMAIN}__add_task", {"title": "Picknick", "tags": ["Idee", "sommer"]}))
    assert (result.data["result"]["type"], result.data["result"]["tags"]) == ("idea", ["sommer"])
    await board.import_tasks(users["merlin"], [{"source": "x", "fields": {"title": "Alt", "tags": ["idea"]}}])
    assert next(t for t in board.tasks(users["merlin"]) if t["title"] == "Alt")["type"] == "idea"


# ---------- Ansichten ----------
async def test_views_belong_to_one_account(hass, entry, board, users, hass_ws_client):
    merlin, kind = users["merlin"], users["kind"]
    assert [v["name"] for v in board.views(kind)["own"]] == ["Ideen"]
    view = await board.add_view(merlin, " Garten ", "list", {"tags": ["garten"]})
    await board.save_view(merlin, "board", {"type": ["task"], "group": "assignee"})
    await board.rename_view(merlin, view["id"], "Beete")
    await board.delete_view(merlin, "ideas")
    assert [v["name"] for v in board.views(merlin)["own"]] == ["Beete"]
    assert board.views(merlin)["defaults"] == {"board": {"type": ["task"], "group": "assignee"}}
    assert [v["name"] for v in board.views(kind)["own"]] == ["Ideen"] and not board.views(kind)["defaults"]
    # Die fremde Ansicht gibt es für andere nicht.
    for change in (board.delete_view(kind, view["id"]), board.rename_view(kind, view["id"], "x"),
                   board.save_view(kind, view["id"], {})):
        with pytest.raises(NotFound):
            await change
    with pytest.raises(Denied):
        board.views(users["gast"])
    # Gelöschtes bleibt nach dem Neuladen gelöscht.
    assert await hass.config_entries.async_reload(entry.entry_id)
    assert [v["name"] for v in entry.runtime_data.views(merlin)["own"]] == ["Beete"]


async def test_preset_views(hass, entry, board, users):
    merlin, kind = users["merlin"], users["kind"]
    await board.save_view(merlin, "archive", {"status": ["fertig"]})
    await board.rename_view(merlin, "board", " Haushalt ")
    await board.rename_view(merlin, "mine", "Meins")
    for view_id in ("mine", "plan", "archive"):
        await board.delete_view(merlin, view_id)
    state = board.views(merlin)
    assert state["hidden"] == ["mine", "plan", "archive"] and state["names"] == {"board": "Haushalt"}
    assert not state["defaults"] and "hidden" not in board.views(kind)
    for change in (board.delete_view(merlin, "board"), board.delete_view(merlin, "list"),
                   board.delete_view(merlin, "plan"), board.rename_view(merlin, "plan", "x")):
        with pytest.raises(NotFound):
            await change
    await board.restore_view(merlin, "plan")
    assert board.views(merlin)["hidden"] == ["mine", "archive"]
    with pytest.raises(NotFound):
        await board.restore_view(merlin, "plan")
    await hass.config_entries.async_reload(entry.entry_id)
    assert entry.runtime_data.views(merlin)["hidden"] == ["mine", "archive"]


async def test_view_order_belongs_to_one_account(hass, entry, board, users):
    await board.order_views(users["merlin"], ["list", "board"])
    assert board.views(users["merlin"])["order"] == ["list", "board"]
    assert "order" not in board.views(users["kind"])
    with pytest.raises(Invalid):
        await board.order_views(users["merlin"], ["x" * 65])
    await hass.config_entries.async_reload(entry.entry_id)
    assert entry.runtime_data.views(users["merlin"])["order"] == ["list", "board"]


@pytest.mark.parametrize("name, layout, filters", [
    ("", "list", {}), ("x" * 51, "list", {}), ("x", "grid", {}), ("x", "list", {"group": "tags"}),
    ("x", "list", {"type": ["bug"]}), ("x", "list", {"unbekannt": []}),
])
async def test_invalid_views_are_rejected(board, users, name, layout, filters):
    with pytest.raises(Invalid):
        await board.add_view(users["merlin"], name, layout, filters)


async def test_views_over_websocket(hass, entry, users, hass_ws_client):
    client = await _ws(hass, hass_ws_client, users["kind"])
    added = await _send(client, "view/add", name="Meins", layout="board")
    assert added["success"]
    view_id = added["result"]["id"]
    assert (await _send(client, "view/save", view_id=view_id, filter={"who": ["none"]}))["success"]
    assert (await _send(client, "view/rename", view_id=view_id, name="Neu"))["success"]
    assert (await _send(client, "view/delete", view_id=view_id))["success"]
    assert not (await _send(client, "view/delete", view_id=view_id))["success"]


# ---------- Mitmachende und Teams ----------
def _old_data(users, **extra):
    """Ablage, wie 0.9 sie geschrieben hat."""
    def task(number, vis, **more):
        return {"id": f"t{number}", "number": number, "type": "task", "title": f"Alt {number}", "visibility": vis,
                "created_by": users["merlin"].id, "created_at": "2026-01-01", "completed": False,
                "assignees": [], "subtasks": [], "history": [], "tags": [], **more}

    return {
        "tasks": {
            "t1": task(1, "privat"),
            "t2": task(2, "eltern", history=[{"action": "changed", "field": "visibility", "from": "familie", "to": "eltern"}]),
            "t3": task(3, "familie"),
        },
        "next_number": 4,
        "views": {users["merlin"].id: {
            "defaults": {"board": {"vis": ["eltern", "privat"]}},
            "own": [{"id": "v", "name": "Alt", "layout": "list", "filter": {"vis": ["familie"]}}],
        }},
        **extra,
    }


async def test_upgrade_keeps_who_sees_what(hass, users, entry, hass_storage):
    merlin, morgana, kind = (users[n].id for n in ("merlin", "morgana", "kind"))
    hass_storage[DOMAIN] = {"version": 1, "key": DOMAIN, "data": _old_data(users)}
    board = Board(hass, [merlin, morgana, kind], [merlin, morgana])
    await board.async_load()
    (team_,) = board.teams.values()
    parents = f"team:{team_['id']}"
    assert team_["name"] == "Eltern" and set(team_["members"]) == {merlin, morgana}
    for name, numbers in (("merlin", [1, 2, 3]), ("morgana", [2, 3]), ("kind", [3])):
        assert sorted(t["number"] for t in board.tasks(users[name])) == numbers, name
    seen = {t["number"]: t for t in board.tasks(users["merlin"])}
    assert [seen[n]["visibility"] for n in (1, 2, 3)] == ["privat", parents, "alle"]
    # Wer bisher ohne Wahl für die Eltern erfasste, tut das weiterhin.
    assert [board.me(users[n])["default_visibility"] for n in ("merlin", "morgana", "kind")] == [parents, parents, "alle"]
    assert (seen[2]["history"][0]["from"], seen[2]["history"][0]["to"]) == ("alle", parents)
    views = board.views(users["merlin"])
    assert views["defaults"]["board"]["vis"] == [parents, "privat"] and views["own"][0]["filter"]["vis"] == ["alle"]
    backup = hass_storage[f"{DOMAIN}.backup_pre_teams"]["data"]
    assert backup["tasks"]["t2"]["visibility"] == "eltern" and backup["tasks"]["t2"]["history"][0]["to"] == "eltern"
    assert backup["views"][merlin]["defaults"]["board"]["vis"] == ["eltern", "privat"]
    # Zweites Laden ändert nichts mehr, auch wenn die Einrichtung anderes sagt.
    again = Board(hass, [kind], [])
    await again.async_load()
    assert again.members == {merlin, morgana, kind} and again.teams == board.teams


async def test_settings_are_for_admins_only(board, users):
    for user in (None, users["morgana"], users["kind"]):
        with pytest.raises(Denied):
            await board.settings(user)
        with pytest.raises(Denied):
            await board.set_members(user, [users["morgana"].id], {})
        with pytest.raises(Denied):
            await board.save_team(user, "Neu", [])
        with pytest.raises(Denied):
            await board.delete_team(user, team(board).removeprefix("team:"))
    seen = await board.settings(users["merlin"])
    assert [(u["name"], u["member"]) for u in seen["users"]] == [
        ("gast", False), ("kind", True), ("merlin", True), ("morgana", True),
    ]


async def test_admin_outside_manages_but_sees_nothing(board, users, tasks):
    merlin, morgana, kind = (users[n].id for n in ("merlin", "morgana", "kind"))
    await board.set_members(users["merlin"], [morgana, kind], {merlin: morgana})
    with pytest.raises(Denied):
        board.tasks(users["merlin"])
    assert (await board.settings(users["merlin"]))["teams"][0]["members"] == [morgana]
    assert await board.save_team(users["merlin"], "Garten", [kind])


async def test_leaving_hands_over_shared_issues(board, users, tasks):
    merlin, morgana, kind = (users[n].id for n in ("merlin", "morgana", "kind"))
    await board.update(users["merlin"], tasks["familie"], {"assignees": [merlin, kind]})
    for successors in ({}, {merlin: merlin}, {merlin: users["gast"].id}):
        with pytest.raises(Invalid):
            await board.set_members(users["merlin"], [morgana, kind], successors)
    assert board.task(users["merlin"], tasks["privat"])
    await board.set_members(users["merlin"], [morgana, kind], {merlin: morgana})
    shared = board.task(users["morgana"], tasks["familie"])
    assert shared["created_by"] == morgana and shared["assignees"] == [kind]
    assert board.task(users["morgana"], tasks["eltern"])["created_by"] == morgana
    # Private Issues bleiben gespeichert, ohne dass sie jemand sieht.
    assert tasks["privat"] in board._tasks
    for name in ("morgana", "kind"):
        assert tasks["privat"] not in {t["id"] for t in board.tasks(users[name])}


async def test_issues_of_people_removed_earlier_can_be_handed_over(board, users, tasks):
    merlin, morgana, kind = (users[n].id for n in ("merlin", "morgana", "kind"))
    board.members.discard(merlin)  # wie nach dem früheren «Neu konfigurieren»
    seen = {u["id"]: u for u in (await board.settings(users["merlin"]))["users"]}
    assert seen[merlin]["shared"] and not seen[merlin]["member"]
    with pytest.raises(Invalid):
        await board.set_members(users["merlin"], [morgana, kind], {})
    await board.set_members(users["merlin"], [morgana, kind], {merlin: morgana})
    assert board.task(users["morgana"], tasks["familie"])["created_by"] == morgana


async def test_team_with_issues_of_removed_people_is_handed_over_first(board, users, tasks):
    merlin, morgana = users["merlin"].id, users["morgana"].id
    gone = team(board).removeprefix("team:")
    board.members.discard(merlin)
    with pytest.raises(Invalid):
        await board.delete_team(users["merlin"], gone)
    await board.set_members(users["merlin"], [morgana], {merlin: morgana})
    await board.delete_team(users["merlin"], gone)
    assert board.task(users["morgana"], tasks["eltern"])["visibility"] == "privat"


async def test_settings_changes_do_not_double_a_repeating_issue(board, users):
    merlin, morgana = users["merlin"], users["morgana"]
    task = await board.add(morgana, {"title": "Kessel", "due_date": "2030-01-01", "visibility": team(board),
                                     "repeat": {"every": 1, "unit": "week"}})
    await board.update(morgana, task["id"], {"completed": True})
    await board.set_members(merlin, [merlin.id, users["kind"].id], {morgana.id: merlin.id})
    await board.delete_team(merlin, team(board).removeprefix("team:"))
    await board.update(merlin, task["id"], {"completed": False})
    assert len(board.tasks(merlin)) == 1


async def test_leaving_and_returning_keeps_own_private_assignment(board, users):
    merlin, kind = users["merlin"], users["kind"]
    task = await board.add(kind, {"title": "x", "visibility": "privat", "assignees": [kind.id]})
    await board.set_members(merlin, [merlin.id], {})
    await board.set_members(merlin, [merlin.id, kind.id], {})
    assert board.task(kind, task["id"])["assignees"] == [kind.id]


async def test_import_without_visibility_or_team(board, users):
    merlin, morgana = users["merlin"], users["morgana"]
    await board.delete_team(merlin, team(board).removeprefix("team:"))
    await board.import_tasks(merlin, [
        {"source": "a", "fields": {"title": "a", "visibility": "eltern"}},
        {"source": "b", "fields": {"title": "b", "assignees": [merlin.id, morgana.id]}},
    ])
    assert {t["title"]: (t["visibility"], t["assignees"]) for t in board.tasks(merlin)} == {
        "a": ("privat", []), "b": ("privat", [merlin.id]),
    }


async def test_teams_decide_who_sees(board, users, tasks):
    merlin, morgana, kind = (users[n].id for n in ("merlin", "morgana", "kind"))
    garden = await board.save_team(users["merlin"], " Garten ", [merlin, kind])
    vis = f"team:{garden['id']}"
    assert garden["name"] == "Garten"
    for name, members in (("garten", [merlin]), ("Alle", [merlin]), ("", []), ("Fremd", [users["gast"].id])):
        with pytest.raises(Invalid):
            await board.save_team(users["merlin"], name, members)
    with pytest.raises(Invalid):
        await board.add(users["morgana"], {"title": "x", "visibility": vis})
    task = await board.add(users["kind"], {"title": "Beet", "visibility": vis, "assignees": [merlin, kind]})
    with pytest.raises(NotFound):
        board.task(users["morgana"], task["id"])
    # Wer aus dem Team fällt, sieht nichts mehr und ist nicht mehr zuständig.
    await board.save_team(users["merlin"], "Garten", [kind], garden["id"])
    assert board.task(users["kind"], task["id"])["assignees"] == [kind]
    with pytest.raises(NotFound):
        board.task(users["merlin"], task["id"])
    # Wer es erstellt hat, sieht es auch ausserhalb des Teams.
    await board.save_team(users["merlin"], "Garten", [morgana], garden["id"])
    assert board.task(users["kind"], task["id"])
    assert board.task(users["morgana"], task["id"])["assignees"] == [kind]


async def test_deleted_team_leaves_private_issues(board, users, tasks):
    merlin, morgana = users["merlin"].id, users["morgana"].id
    gone = team(board)
    await board.update(users["merlin"], tasks["eltern"], {"assignees": [merlin, morgana]})
    await board.save_view(users["morgana"], "board", {"vis": [gone, "alle"]})
    await board.delete_team(users["merlin"], gone.removeprefix("team:"))
    task = board.task(users["merlin"], tasks["eltern"])
    assert task["visibility"] == "privat" and task["assignees"] == [merlin]
    with pytest.raises(NotFound):
        board.task(users["morgana"], tasks["eltern"])
    assert board.views(users["morgana"])["defaults"]["board"]["vis"] == ["alle"]


async def test_settings_over_websocket(hass, entry, board, users, hass_ws_client):
    admin = await _ws(hass, hass_ws_client, users["merlin"])
    kind = await _ws(hass, hass_ws_client, users["kind"])
    for type_, data in (
        ("settings/get", {}), ("settings/members", {"members": [users["kind"].id]}),
        ("settings/team/save", {"name": "x", "members": []}), ("settings/team/delete", {"team_id": "x"}),
    ):
        assert (await _send(kind, type_, **data))["error"]["code"] == "unauthorized", type_
    saved = (await _send(admin, "settings/team/save", name="Garten", members=[users["kind"].id]))["result"]
    assert (await _send(admin, "settings/get"))["success"]
    await _send(kind, "subscribe")
    assert [t["name"] for t in (await kind.receive_json())["event"]["teams"]] == ["Eltern", "Garten"]
    assert (await _send(admin, "settings/team/delete", team_id=saved["id"]))["success"]


async def test_assistant_names_teams(hass, board, users, tasks):
    await board.set_ai_access(users["morgana"], True)
    api = await llm.async_get_api(hass, DOMAIN, _context(users["morgana"]))
    assert "Teams you are in: Eltern." in api.api_prompt

    async def call(name, **args):
        return (await api.async_call_tool(llm.ToolInput(f"{DOMAIN}__{name}", args))).data["result"]

    assert (await call("get_task", task_id=tasks["eltern"]))["visibility"] == "Eltern"
    added = await call("add_task", title="Per KI", visibility="eltern")
    assert added["visibility"] == "Eltern"
    assert board.task(users["merlin"], added["id"])["visibility"] == team(board)
    with pytest.raises(Invalid):
        await call("add_task", title="x", visibility="Unbekannt")


async def test_import_rights_and_old_names(board, users, hass):
    for name in ("morgana", "kind"):
        with pytest.raises(Denied):
            await board.import_tasks(users[name], [])
    await board.import_tasks(users["merlin"], [
        {"source": key, "fields": {"title": key, **({"visibility": vis} if vis else {})}}
        for key, vis in (("a", "familie"), ("b", "eltern"), ("c", None))
    ])
    assert {t["title"]: t["visibility"] for t in board.tasks(users["merlin"])} == {
        "a": "alle", "b": team(board), "c": "privat",
    }


# ---------- Lösung ----------
async def test_resolution_comes_and_goes_with_completion(board, users):
    uid = users["merlin"]
    task = await board.add(uid, {"title": "Anrufen"})
    assert task["resolution"] is None
    with pytest.raises(Invalid):
        await board.update(uid, task["id"], {"resolution": "wontdo"})
    with pytest.raises(Invalid):
        await board.add(uid, {"title": "Offen", "resolution": "done"})
    done = await board.update(uid, task["id"], {"completed": True})
    assert done["resolution"] == "done"
    changed = await board.update(uid, task["id"], {"resolution": "wontdo"})
    assert changed["resolution"] == "wontdo" and changed["history"][-1]["field"] == "resolution"
    # Nochmals «erledigt» ändert die Lösung nicht.
    assert (await board.update(uid, task["id"], {"completed": True}))["resolution"] == "wontdo"
    reopened = await board.update(uid, task["id"], {"completed": False})
    assert reopened["resolution"] is None and reopened["history"][-1]["action"] == "reopened"
    direct = await board.update(uid, task["id"], {"completed": True, "resolution": "duplicate"})
    assert direct["history"][-1]["action"] == "completed" and direct["history"][-1]["to"] == "duplicate"


async def test_completed_tasks_get_a_resolution_with_backup(hass, users, entry, hass_storage):
    def old(key, completed):
        return {"id": key, "number": 1 if key == "a" else 2, "type": "task", "title": key, "visibility": "alle",
                "created_by": users["merlin"].id, "created_at": "2026-01-01", "completed": completed,
                "assignees": [], "subtasks": [], "history": [], "tags": []}

    data = {"tasks": {"a": old("a", True), "b": old("b", False)}, "next_number": 3,
            "settings": {"members": [users["merlin"].id], "teams": []}}
    hass_storage[DOMAIN] = {"version": 1, "key": DOMAIN, "data": data}
    board = Board(hass, [users["merlin"].id], [])
    await board.async_load()
    assert {t["title"]: t["resolution"] for t in board.tasks(users["merlin"])} == {"a": "done", "b": None}
    assert "resolution" not in hass_storage[f"{DOMAIN}.backup_pre_resolution"]["data"]["tasks"]["a"]


async def test_views_can_filter_by_resolution():
    assert FILTER({"resolution": ["none", "wontdo"]}) == {"resolution": ["none", "wontdo"]}
