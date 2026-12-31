"""Texte, die der Server selbst zeigt: Deutsch, wenn Home Assistant deutsch eingestellt ist, sonst Englisch.

Die Oberfläche richtet sich dagegen nach der Sprache der Person (`frontend/i18n.js`).
"""

from homeassistant.core import HomeAssistant


def pick(hass: HomeAssistant, german: str, english: str) -> str:
    # Schweizerdeutsch (gsw) zählt zu Deutsch.
    return german if hass.config.language.startswith(("de", "gsw")) else english


def name(hass: HomeAssistant) -> str:
    return pick(hass, "Familienaufgaben", "Family tasks")
