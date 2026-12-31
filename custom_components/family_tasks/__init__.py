"""Familienaufgaben: eine Liste, Sichtbarkeit pro Aufgabe."""

from datetime import datetime, timedelta
from pathlib import Path

from homeassistant.components import frontend, panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv, llm
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.typing import ConfigType

from . import websocket
from .board import Board
from .i18n import pick
from .const import (
    CONF_MEMBERS, CONF_PARENTS, DOMAIN, NAME, PANEL_PATH, STATIC_URL, VERSION,
)
from .llm_api import FamilyTasksAPI
from .mcp_view import FamilyTasksMcpView
from .reminders import async_send_mention, async_send_reminders

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

type FamilyTasksEntry = ConfigEntry[Board]


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    websocket.async_register(hass)
    hass.http.register_view(FamilyTasksMcpView())
    await hass.http.async_register_static_paths(
        [StaticPathConfig(STATIC_URL, str(Path(__file__).parent / "frontend"), False)]
    )
    return True


async def async_setup_entry(hass: HomeAssistant, entry: FamilyTasksEntry) -> bool:
    board = Board(hass, entry.data[CONF_MEMBERS], entry.data[CONF_PARENTS])
    await board.async_load()
    entry.runtime_data = board

    @callback
    def mention(*args) -> None:
        # Im Hintergrund: Der Kommentar soll nicht auf die Telefone warten.
        hass.async_create_task(async_send_mention(hass, *args))

    board.on_mention = mention

    async def remind(now: datetime) -> None:
        await async_send_reminders(hass, board, now)

    entry.async_on_unload(async_track_time_interval(hass, remind, timedelta(minutes=1)))
    entry.async_on_unload(llm.async_register_api(hass, FamilyTasksAPI(hass)))
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEL_PATH,
        webcomponent_name="family-tasks-panel",
        sidebar_title=pick(hass, "Aufgaben", "Tasks"),
        sidebar_icon="mdi:check-circle-outline",
        module_url=f"{STATIC_URL}/family-tasks-panel.js?v={VERSION}",
        require_admin=False,
    )
    return True


async def async_unload_entry(hass: HomeAssistant, entry: FamilyTasksEntry) -> bool:
    frontend.async_remove_panel(hass, PANEL_PATH)
    entry.runtime_data.async_close()
    return True
