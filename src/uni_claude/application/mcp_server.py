"""Model Context Protocol (MCP) JSON-RPC 2.0 handler for Claude Desktop, Claude Code, and IDEs."""

import json

from uni_claude.application.ecosystem_commands import (
    CommandBackendPort,
    execute_ecosystem_command,
)
from uni_claude.core.json_types import JsonObject, JsonValue
from uni_claude.core.version import package_version

_PROTOCOL_VERSION = "2024-11-05"

_MCP_TOOLS: list[JsonValue] = [
    {
        "name": "uni_command",
        "description": "Execute any Uni-Claude /uni-* command or alias (e.g. '/uni-model opus', '/uq', '/uni-alias list', '/uni-status').",
        "inputSchema": {
            "type": "object",
            "properties": {
                "command": {
                    "type": "string",
                    "description": "The Uni-Claude command starting with '/' (e.g. '/um fast', '/uq', '/uh').",
                }
            },
            "required": ["command"],
        },
    },
    {
        "name": "uni_model_switch",
        "description": "Switch the active Uni-Claude model immediately by model name, alias ('fast', 'smart', 'coding', 'cheap'), 'auto', or 'previous'.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "target": {
                    "type": "string",
                    "description": "Model name, provider/model, alias, 'auto', or 'previous'.",
                },
                "provider": {
                    "type": "string",
                    "description": "Optional provider ID filter (e.g. 'nvidia_nim', 'groq', 'open_router').",
                },
            },
            "required": ["target"],
        },
    },
    {
        "name": "uni_quota",
        "description": "Show aggregated API quota, remaining credits/headroom, token counts, and estimated costs across all configured API keys.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "sync": {
                    "type": "boolean",
                    "description": "Set true to query official provider balance APIs before reporting.",
                }
            },
        },
    },
    {
        "name": "uni_alias",
        "description": "List, add, remove, or set-default persistent Uni-Claude model aliases.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["list", "add", "remove", "set-default"],
                },
                "name": {"type": "string", "description": "Alias name."},
                "target": {
                    "type": "string",
                    "description": "Target provider/model when action is 'add'.",
                },
            },
            "required": ["action"],
        },
    },
    {
        "name": "uni_status",
        "description": "Inspect current Uni-Claude active model, routing profile, configured providers, and server status.",
        "inputSchema": {"type": "object", "properties": {}},
    },
]

_MCP_PROMPTS: list[JsonValue] = [
    {
        "name": "uni-model",
        "description": "Switch or inspect the active Uni-Claude model",
        "arguments": [
            {
                "name": "target",
                "description": "Model name, alias, 'auto', or 'previous'",
                "required": False,
            }
        ],
    },
    {
        "name": "uni-quota",
        "description": "Show pooled API quota across all providers and API keys",
        "arguments": [],
    },
    {
        "name": "uni-status",
        "description": "Show Uni-Claude system status and active routing profile",
        "arguments": [],
    },
    {
        "name": "uni-help",
        "description": "List all Uni-Claude slash commands and aliases",
        "arguments": [],
    },
]


def _rpc_result(req_id: JsonValue, result: JsonObject) -> JsonObject:
    return {"jsonrpc": "2.0", "id": req_id, "result": result}


def _rpc_error(req_id: JsonValue, code: int, message: str) -> JsonObject:
    return {
        "jsonrpc": "2.0",
        "id": req_id,
        "error": {"code": code, "message": message},
    }


def _tool_response(
    markdown: str, *, structured: JsonObject | None = None, is_error: bool = False
) -> JsonObject:
    payload: JsonObject = {
        "content": [{"type": "text", "text": markdown}],
        "isError": is_error,
    }
    if structured is not None:
        payload["structuredContent"] = structured
    return payload


async def handle_mcp_request(
    message: JsonObject,
    *,
    backend: CommandBackendPort,
) -> JsonObject | None:
    """Handle one MCP JSON-RPC 2.0 request (returns None for notifications)."""
    method_raw = message.get("method")
    req_id: JsonValue = message.get("id")
    if not isinstance(method_raw, str):
        return _rpc_error(req_id, -32600, "Invalid Request: missing method")

    # Notifications have no 'id' or explicit notification method.
    if method_raw.startswith("notifications/"):
        return None

    if method_raw == "initialize":
        return _rpc_result(
            req_id,
            {
                "protocolVersion": _PROTOCOL_VERSION,
                "capabilities": {
                    "tools": {"listChanged": False},
                    "prompts": {"listChanged": False},
                },
                "serverInfo": {
                    "name": "uni-claude",
                    "version": package_version(),
                },
            },
        )

    if method_raw == "ping":
        return _rpc_result(req_id, {})

    if method_raw == "tools/list":
        return _rpc_result(req_id, {"tools": list(_MCP_TOOLS)})

    if method_raw == "prompts/list":
        return _rpc_result(req_id, {"prompts": list(_MCP_PROMPTS)})

    if method_raw == "prompts/get":
        params = message.get("params")
        if not isinstance(params, dict):
            return _rpc_error(req_id, -32602, "Invalid params")
        pname = str(params.get("name", ""))
        pargs = params.get("arguments")
        target = pargs.get("target", "") if isinstance(pargs, dict) else ""
        cmd_line = f"/{pname} {target}".strip()
        res = await execute_ecosystem_command(
            cmd_line, backend=backend, interface="mcp"
        )
        return _rpc_result(
            req_id,
            {
                "description": res.title,
                "messages": [
                    {
                        "role": "user",
                        "content": {
                            "type": "text",
                            "text": f"Display this Uni-Claude result concisely:\n\n{res.markdown}",
                        },
                    }
                ],
            },
        )

    if method_raw == "tools/call":
        params = message.get("params")
        if not isinstance(params, dict):
            return _rpc_error(req_id, -32602, "Invalid params")
        tool_name = params.get("name")
        args_raw = params.get("arguments")
        args: JsonObject = args_raw if isinstance(args_raw, dict) else {}

        if tool_name == "uni_command":
            cmd_text = str(args.get("command", "")).strip()
            if not cmd_text.startswith("/"):
                cmd_text = f"/{cmd_text}" if cmd_text else "/uni"
            res = await execute_ecosystem_command(
                cmd_text, backend=backend, interface="mcp"
            )
            return _rpc_result(
                req_id,
                _tool_response(res.markdown, structured=res.data, is_error=not res.ok),
            )

        if tool_name == "uni_model_switch":
            target = str(args.get("target", "")).strip()
            provider = args.get("provider")
            cmd_text = f"/uni-model {target}"
            if isinstance(provider, str) and provider.strip():
                cmd_text += f" --provider {provider.strip()}"
            res = await execute_ecosystem_command(
                cmd_text, backend=backend, interface="mcp"
            )
            return _rpc_result(
                req_id,
                _tool_response(res.markdown, structured=res.data, is_error=not res.ok),
            )

        if tool_name == "uni_quota":
            sync = bool(args.get("sync", False))
            res = await execute_ecosystem_command(
                "/uni-quota sync" if sync else "/uni-quota",
                backend=backend,
                interface="mcp",
            )
            return _rpc_result(
                req_id,
                _tool_response(res.markdown, structured=res.data, is_error=not res.ok),
            )

        if tool_name == "uni_alias":
            action = str(args.get("action", "list")).strip().lower()
            name = str(args.get("name", "")).strip()
            target = str(args.get("target", "")).strip()
            cmd_text = " ".join(
                part for part in ("/uni-alias", action, name, target) if part
            )
            res = await execute_ecosystem_command(
                cmd_text, backend=backend, interface="mcp"
            )
            return _rpc_result(
                req_id,
                _tool_response(res.markdown, structured=res.data, is_error=not res.ok),
            )

        if tool_name == "uni_status":
            res = await execute_ecosystem_command(
                "/uni-status", backend=backend, interface="mcp"
            )
            return _rpc_result(
                req_id,
                _tool_response(res.markdown, structured=res.data, is_error=not res.ok),
            )

        return _rpc_error(req_id, -32601, f"Unknown tool: {tool_name}")

    return _rpc_error(req_id, -32601, f"Method not found: {method_raw}")


def dumps_rpc(payload: JsonObject) -> str:
    return json.dumps(payload, ensure_ascii=False, allow_nan=False)
