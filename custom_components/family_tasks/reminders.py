"""Push-Meldungen an die Companion-App: Erinnerungen und Erwähnungen.

Eine Erinnerung geht an die Zuständigen (sonst wer die Aufgabe erstellt hat),
eine Erwähnung an die mit «@Name» genannten, beides nur, wenn sie die Aufgabe
sehen dürfen. Die Geräte findet die Integration über die
Anmeldung der App (`mobile_app`), es ist nichts einzustellen.
"""

from datetime import date, datetime
import logging

from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util, slugify

from .board import Board
from .const import PANEL_PATH
from .i18n import pick

_LOGGER = logging.getLogger(__name__)
# Mehr zeigt eine Meldung auf dem Sperrbildschirm ohnehin nicht.
PREVIEW = 180


def _services(hass: HomeAssistant, user_id: str) -> list[str]:
    owners: dict[str, set[str]] = {}
    for entry in hass.config_entries.async_entries("mobile_app"):
        name = f"mobile_app_{slugify(entry.data.get('device_name', ''))}"
        owners.setdefault(name, set()).add(entry.data.get("user_id"))
    out = []
    for name, users in owners.items():
        if user_id not in users or not hass.services.has_service("notify", name):
            continue
        if len(users) > 1:
            # Gleicher Gerätename bei zwei Konten: unklar, wessen Telefon der Dienst trifft.
            _LOGGER.warning("Meldung ausgelassen, %s gehört zu mehreren Konten", name)
            continue
        out.append(name)
    return out


async def _async_push(
    hass: HomeAssistant, number: int, title: str, message: str, users: list[str], what: str
) -> None:
    """Meldung an alle Geräte dieser Konten; ein Tippen öffnet die Aufgabe."""
    url = f"/{PANEL_PATH}/AUF-{number}"
    for user_id in users:
        user = await hass.auth.async_get_user(user_id)
        if user is None or not user.is_active:
            continue
        for service in _services(hass, user_id):
            try:
                await hass.services.async_call(
                    "notify",
                    service,
                    {"title": title, "message": message, "data": {"url": url, "clickAction": url}},
                    # Sonst protokolliert HA Fehler samt Titel selbst.
                    blocking=True,
                )
            except Exception:  # Ein Gerät darf die anderen nicht aufhalten.
                _LOGGER.warning("%s an %s fehlgeschlagen", what, service)


async def async_send_reminders(hass: HomeAssistant, board: Board, now: datetime) -> None:
    for number, title, when, users in await board.take_due_reminders(dt_util.as_local(now)):
        day, _, clock = when.partition(" ")
        due_day = date.fromisoformat(day)
        due = f"{pick(hass, f'{due_day:%d.%m.%Y}', day)} {clock}".strip()
        await _async_push(hass, number, title, pick(hass, f"Fällig: {due}", f"Due: {due}"), users, "Erinnerung")


async def async_send_mention(
    hass: HomeAssistant, number: int, title: str, author: str, text: str, users: list[str]
) -> None:
    by = await hass.auth.async_get_user(author)
    text = " ".join(text.split())
    if len(text) > PREVIEW:
        text = f"{text[:PREVIEW - 1].rstrip()}…"
    who = (by and by.name) or "?"
    message = pick(hass, f"{who} hat dich erwähnt: {text}", f"{who} mentioned you: {text}")
    await _async_push(hass, number, title, message, users, "Erwähnung")
