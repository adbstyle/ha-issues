"""Einrichtung: Welche Konten machen mit? Danach ändert man das in «Aufgaben» selbst."""

from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigFlow, ConfigFlowResult
from homeassistant.helpers import selector

from .const import CONF_MEMBERS, DOMAIN
from .i18n import name


class FamilyTasksConfigFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        users = [
            u for u in await self.hass.auth.async_get_users()
            if u.is_active and not u.system_generated
        ]
        ids = {u.id for u in users}
        errors: dict[str, str] = {}
        if user_input is not None:
            members = set(user_input[CONF_MEMBERS])
            if not members or not members <= ids:
                errors[CONF_MEMBERS] = "members"
            else:
                return self.async_create_entry(title=name(self.hass), data=user_input)

        options = selector.SelectSelector(selector.SelectSelectorConfig(
            multiple=True,
            options=[selector.SelectOptionDict(value=u.id, label=u.name or u.id) for u in users],
        ))
        return self.async_show_form(
            step_id="user",
            errors=errors,
            data_schema=vol.Schema({vol.Required(CONF_MEMBERS, default=sorted(ids)): options}),
        )
