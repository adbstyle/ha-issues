"""WebSocket-Befehle der Oberfläche. Rechte prüft ausschliesslich `Board`."""

from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.network import NoURLAvailableError, get_url

from .board import Board, Denied, Invalid, NotFound
from .const import DOMAIN

ERRORS = {Denied: "unauthorized", NotFound: "not_found", Invalid: "invalid_format"}


def get_board(hass: HomeAssistant) -> Board | None:
    entries = hass.config_entries.async_loaded_entries(DOMAIN)
    return entries[0].runtime_data if entries else None


def external_url(hass: HomeAssistant) -> str | None:
    """Adresse dieser Installation für unterwegs: die eingetragene, sonst ihre von Nabu Casa."""
    try:
        return get_url(hass, allow_internal=False, allow_ip=True)
    except NoURLAvailableError:
        return None


def _command(name: str, schema: dict[Any, Any]):
    """Befehl registrierbar machen und Fehler einheitlich übersetzen."""

    def wrap(func):
        async def handler(hass, connection, msg):
            if (board := get_board(hass)) is None:
                connection.send_error(msg["id"], "not_found", "Nicht geladen")
                return
            try:
                result = await func(board, connection.user, msg)
            except (Denied, NotFound, Invalid) as err:
                connection.send_error(msg["id"], ERRORS[type(err)], str(err))
                return
            connection.send_result(msg["id"], result)

        return websocket_api.websocket_command(
            {vol.Required("type"): f"{DOMAIN}/{name}", **schema}
        )(websocket_api.async_response(handler))

    return wrap


@_command("add", {vol.Required("data"): dict})
async def ws_add(board, user, msg):
    return await board.add(user, msg["data"])


@_command("update", {vol.Required("task_id"): str, vol.Required("data"): dict})
async def ws_update(board, user, msg):
    return await board.update(user, msg["task_id"], msg["data"])


@_command("delete", {vol.Required("task_id"): str})
async def ws_delete(board, user, msg):
    await board.delete(user, msg["task_id"])


@_command("subtask/add", {vol.Required("task_id"): str, vol.Required("title"): str})
async def ws_sub_add(board, user, msg):
    return await board.add_subtask(user, msg["task_id"], msg["title"])


@_command(
    "subtask/update",
    {
        vol.Required("task_id"): str,
        vol.Required("subtask_id"): str,
        vol.Optional("title"): str,
        vol.Optional("completed"): bool,
    },
)
async def ws_sub_update(board, user, msg):
    return await board.update_subtask(
        user, msg["task_id"], msg["subtask_id"], msg.get("title"), msg.get("completed")
    )


@_command("subtask/delete", {vol.Required("task_id"): str, vol.Required("subtask_id"): str})
async def ws_sub_delete(board, user, msg):
    return await board.delete_subtask(user, msg["task_id"], msg["subtask_id"])


@_command("comment/add", {vol.Required("task_id"): str, vol.Required("text"): str})
async def ws_comment_add(board, user, msg):
    return await board.add_comment(user, msg["task_id"], msg["text"])


@_command("comment/delete", {vol.Required("task_id"): str, vol.Required("comment_id"): str})
async def ws_comment_delete(board, user, msg):
    return await board.delete_comment(user, msg["task_id"], msg["comment_id"])


@_command(
    "link/add",
    {vol.Required("task_id"): str, vol.Required("target_id"): str, vol.Required("kind"): str},
)
async def ws_link_add(board, user, msg):
    return await board.add_link(user, msg["task_id"], msg["target_id"], msg["kind"])


@_command("link/delete", {vol.Required("task_id"): str, vol.Required("target_id"): str})
async def ws_link_delete(board, user, msg):
    return await board.delete_link(user, msg["task_id"], msg["target_id"])


@_command("import", {vol.Required("records"): [dict]})
async def ws_import(board, user, msg):
    return await board.import_tasks(user, msg["records"])


@_command("settings/get", {})
async def ws_settings(board, user, msg):
    return await board.settings(user)


@_command("settings/members", {vol.Required("members"): [str], vol.Optional("successors", default=dict): {str: str}})
async def ws_members(board, user, msg):
    await board.set_members(user, msg["members"], msg["successors"])


@_command(
    "settings/team/save",
    {vol.Required("name"): str, vol.Required("members"): [str], vol.Optional("team_id"): str},
)
async def ws_team_save(board, user, msg):
    return await board.save_team(user, msg["name"], msg["members"], msg.get("team_id"))


@_command("settings/team/delete", {vol.Required("team_id"): str})
async def ws_team_delete(board, user, msg):
    await board.delete_team(user, msg["team_id"])


@_command("ai_access", {vol.Required("enabled"): bool})
async def ws_ai_access(board, user, msg):
    await board.set_ai_access(user, msg["enabled"])


@_command("view/add", {vol.Required("name"): str, vol.Required("layout"): str, vol.Optional("filter", default=dict): dict})
async def ws_view_add(board, user, msg):
    return await board.add_view(user, msg["name"], msg["layout"], msg["filter"])


@_command("view/rename", {vol.Required("view_id"): str, vol.Required("name"): str})
async def ws_view_rename(board, user, msg):
    await board.rename_view(user, msg["view_id"], msg["name"])


@_command("view/delete", {vol.Required("view_id"): str})
async def ws_view_delete(board, user, msg):
    await board.delete_view(user, msg["view_id"])


@_command("view/restore", {vol.Required("view_id"): str})
async def ws_view_restore(board, user, msg):
    await board.restore_view(user, msg["view_id"])


@_command("view/order", {vol.Required("ids"): list})
async def ws_view_order(board, user, msg):
    await board.order_views(user, msg["ids"])


@_command("view/save", {vol.Required("view_id"): str, vol.Required("filter"): dict})
async def ws_view_save(board, user, msg):
    await board.save_view(user, msg["view_id"], msg["filter"])


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/subscribe"})
@websocket_api.async_response
async def ws_subscribe(hass, connection, msg):
    """Stand schicken, und bei jeder Änderung neu; Rechte bei jedem Mal geprüft."""
    if (board := get_board(hass)) is None:
        connection.send_error(msg["id"], "not_found", "Nicht geladen")
        return

    async def snapshot() -> dict[str, Any]:
        return {
            "people": await board.people(connection.user),
            "me": board.me(connection.user),
            "teams": board.team_list(connection.user),
            "tasks": board.tasks(connection.user),
            "views": board.views(connection.user),
            "url": external_url(hass),
        }

    async def push() -> None:
        try:
            data = await snapshot()
        except Denied:
            data = {"denied": True}
        connection.send_message(websocket_api.event_message(msg["id"], data))

    @callback
    def changed(closing: bool) -> None:
        if closing:
            connection.send_message(websocket_api.event_message(msg["id"], {"reload": True}))
        else:
            hass.async_create_task(push())

    try:
        first = await snapshot()
    except Denied as err:
        connection.send_error(msg["id"], "unauthorized", str(err))
        return
    connection.subscriptions[msg["id"]] = board.async_listen(changed)
    connection.send_result(msg["id"])
    connection.send_message(websocket_api.event_message(msg["id"], first))


@callback
def async_register(hass: HomeAssistant) -> None:
    for command in (
        ws_add, ws_update, ws_delete, ws_sub_add, ws_sub_update, ws_sub_delete,
        ws_comment_add, ws_comment_delete,
        ws_link_add, ws_link_delete, ws_import, ws_ai_access, ws_subscribe,
        ws_view_add, ws_view_rename, ws_view_delete, ws_view_save, ws_view_restore, ws_view_order,
        ws_settings, ws_members, ws_team_save, ws_team_delete,
    ):
        websocket_api.async_register_command(hass, command)
