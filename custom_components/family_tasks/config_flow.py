"""Einrichtung: Welche Konten sind Familie, welche davon Eltern?"""

from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigFlow, ConfigFlowResult
from homeassistant.helpers import selector

from .const import CONF_MEMBERS, CONF_PARENTS, DOMAIN
from .i18n import name


class FamilyTasksConfigFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        return await self._form("user", user_input)

    async def async_step_reconfigure(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        return await self._form("reconfigure", user_input)

    async def _form(self, step: str, user_input: dict[str, Any] | None) -> ConfigFlowResult:
        users = [
            u for u in await self.hass.auth.async_get_users()
            if u.is_active and not u.system_generated
        ]
        ids = {u.id for u in users}
        errors: dict[str, str] = {}
        if user_input is not None:
            members, parents = set(user_input[CONF_MEMBERS]), set(user_input[CONF_PARENTS])
            if not members or not members <= ids:
                errors[CONF_MEMBERS] = "members"
            elif not parents <= members:
                errors[CONF_PARENTS] = "parents"
            elif step == "reconfigure":
                return self.async_update_reload_and_abort(self._get_reconfigure_entry(), data=user_input)
            else:
                return self.async_create_entry(title=name(self.hass), data=user_input)

        current = self._get_reconfigure_entry().data if step == "reconfigure" else {}
        options = selector.SelectSelector(selector.SelectSelectorConfig(
            multiple=True,
            options=[selector.SelectOptionDict(value=u.id, label=u.name or u.id) for u in users],
        ))
        return self.async_show_form(
            step_id=step,
            errors=errors,
            data_schema=vol.Schema({
                vol.Required(CONF_MEMBERS, default=current.get(CONF_MEMBERS, sorted(ids))): options,
                vol.Required(CONF_PARENTS, default=current.get(CONF_PARENTS, [])): options,
            }),
        )
