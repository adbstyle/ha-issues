"""Eigener, zustandsloser MCP-Zugang (Streamable HTTP) unter /api/family_tasks/mcp.

Der MCP-Server von Home Assistant lässt Nicht-Administratoren nur entweder die
Assist-API oder *alle* dort gewählten APIs nutzen. Dieser Zugang ändert daran
nichts: Er bietet nur die Familienaufgaben an, mit dem Konto des Aufrufers.
"""

import json
from typing import Any

from aiohttp import web
import probatio

from homeassistant.components.http import KEY_HASS, HomeAssistantView
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import llm

from .const import DOMAIN, MCP_URL, NAME, VERSION

PROTOCOL = "2025-06-18"


def _tool(tool: llm.Tool) -> dict[str, Any]:
    schema = probatio.to_openapi(tool.parameters, openapi_version="3.1.0")
    return {
        "name": tool.name,
        "description": tool.description,
        "inputSchema": {
            "type": "object",
            "properties": schema["properties"],
            **({"required": schema["required"]} if schema.get("required") else {}),
        },
        "annotations": {
            "readOnlyHint": tool.annotations.read_only,
            "destructiveHint": tool.annotations.destructive,
        },
    }


class FamilyTasksMcpView(HomeAssistantView):
    url = MCP_URL
    name = f"api:{DOMAIN}:mcp"

    async def post(self, request: web.Request) -> web.Response:
        hass = request.app[KEY_HASS]
        try:
            message = await request.json()
            method, params = message["method"], message.get("params") or {}
        except (ValueError, KeyError, TypeError, AttributeError):
            return web.Response(status=400)
        if not isinstance(params, dict):
            return web.Response(status=400)
        if "id" not in message:
            return web.Response(status=202)

        def reply(**body: Any) -> web.Response:
            return web.json_response({"jsonrpc": "2.0", "id": message["id"], **body})

        llm_context = llm.LLMContext(
            platform=DOMAIN, context=self.context(request), language="*",
            assistant="conversation", device_id=None,
        )
        try:
            # Prüft Konto und KI-Freigabe bei jeder Anfrage.
            api = await llm.async_get_api(hass, DOMAIN, llm_context)
        except HomeAssistantError:
            return web.Response(status=404)
        if not api.tools:
            return web.Response(status=403, text="AI access is not enabled for this account")

        if method == "initialize":
            return reply(result={
                "protocolVersion": params.get("protocolVersion", PROTOCOL),
                "capabilities": {"tools": {}},
                "serverInfo": {"name": NAME, "version": VERSION},
                "instructions": api.api_prompt,
            })
        if method == "ping":
            return reply(result={})
        if method == "tools/list":
            return reply(result={"tools": [_tool(t) for t in api.tools]})
        if method == "tools/call":
            try:
                tool = next(t for t in api.tools if t.name == params.get("name"))
                result = await tool.async_call(
                    hass, llm.ToolInput(tool.name, params.get("arguments") or {}), llm_context
                )
            except StopIteration:
                return reply(error={"code": -32602, "message": "Unknown tool"})
            except HomeAssistantError as err:
                return reply(result={"content": [{"type": "text", "text": str(err)}], "isError": True})
            except (probatio.Invalid, TypeError, AttributeError):
                return reply(result={"content": [{"type": "text", "text": "Invalid input"}], "isError": True})
            text = json.dumps(result.data, ensure_ascii=False)
            return reply(result={"content": [{"type": "text", "text": text}], "isError": False})
        return reply(error={"code": -32601, "message": "Method not found"})
