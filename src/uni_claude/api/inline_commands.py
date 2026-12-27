"""Zero-token fast-path for Uni-Claude slash commands across Messages, Chat, and Responses APIs."""

import json
import re
import time
import uuid
from collections.abc import AsyncIterator

from fastapi.responses import JSONResponse, Response, StreamingResponse

from uni_claude.application.ecosystem_commands import normalize_slash_command
from uni_claude.config.paths import ecosystem_state_path
from uni_claude.core.ecosystem_state import EcosystemStateStore
from uni_claude.core.json_types import JsonObject

from .ports import ApiServices

_STATE_STORE: EcosystemStateStore | None = None
_CMD_NAME_RE = re.compile(
    r"<command-name>\s*(/[^\s<]+)\s*</command-name>", re.IGNORECASE
)
_CMD_ARGS_RE = re.compile(
    r"<command-args>(.*?)</command-args>", re.IGNORECASE | re.DOTALL
)


def _store() -> EcosystemStateStore:
    global _STATE_STORE
    target = ecosystem_state_path()
    if _STATE_STORE is None or _STATE_STORE.path != target:
        _STATE_STORE = EcosystemStateStore(target)
    return _STATE_STORE


def extract_slash_command_from_text(text: str) -> str | None:
    """Extract a slash command from raw `/uni-*` text or Claude Code `<command-name>` XML."""
    stripped = text.strip()
    if not stripped:
        return None
    name_match = _CMD_NAME_RE.search(stripped)
    if name_match:
        cmd_name = name_match.group(1).strip()
        args_match = _CMD_ARGS_RE.search(stripped)
        args = args_match.group(1).strip() if args_match else ""
        return f"{cmd_name} {args}".strip() if args else cmd_name
    if stripped.startswith("/") and "\n" not in stripped:
        return stripped
    return None


def _extract_last_user_command_from_content(content: object) -> str | None:
    if isinstance(content, str):
        return extract_slash_command_from_text(content)
    if isinstance(content, list):
        text_blocks: list[str] = []
        for block in content:
            if not isinstance(block, dict):
                continue
            btype = block.get("type")
            if btype not in ("text", "input_text"):
                continue
            block_text = block.get("text")
            if isinstance(block_text, str) and block_text.strip():
                text_blocks.append(block_text)
        # Prefer explicit <command-name> envelope anywhere in the latest user turn.
        for block_text in reversed(text_blocks):
            if _CMD_NAME_RE.search(block_text):
                extracted = extract_slash_command_from_text(block_text)
                if extracted is not None:
                    return extracted
        # Otherwise check the last non-system-reminder plain text block.
        for block_text in reversed(text_blocks):
            stripped = block_text.strip()
            if stripped.startswith("<system-reminder>") and stripped.endswith(
                "</system-reminder>"
            ):
                continue
            return extract_slash_command_from_text(stripped)
    return None


def _extract_last_plain_user_command(raw_payload: JsonObject) -> str | None:
    """Return raw command text when the latest turn invokes a Uni-Claude slash command."""
    messages = raw_payload.get("messages")
    if isinstance(messages, list) and messages:
        last = messages[-1]
        if isinstance(last, dict) and last.get("role") == "user":
            return _extract_last_user_command_from_content(last.get("content"))
    return None


def _extract_responses_user_command(input_value: object) -> str | None:
    if isinstance(input_value, str):
        return extract_slash_command_from_text(input_value)
    if isinstance(input_value, list) and input_value:
        last = input_value[-1]
        if isinstance(last, dict) and last.get("role") == "user":
            return _extract_last_user_command_from_content(last.get("content"))
    return None


def _sse_event(event_type: str, data: JsonObject) -> str:
    return (
        f"event: {event_type}\n"
        f"data: {json.dumps(data, ensure_ascii=False, allow_nan=False)}\n\n"
    )


async def _anthropic_sse_stream(
    *,
    message_id: str,
    model_name: str,
    markdown: str,
) -> AsyncIterator[str]:
    yield _sse_event(
        "message_start",
        {
            "type": "message_start",
            "message": {
                "id": message_id,
                "type": "message",
                "role": "assistant",
                "content": [],
                "model": model_name,
                "stop_reason": None,
                "stop_sequence": None,
                "usage": {"input_tokens": 0, "output_tokens": 0},
            },
        },
    )
    yield _sse_event(
        "content_block_start",
        {
            "type": "content_block_start",
            "index": 0,
            "content_block": {"type": "text", "text": ""},
        },
    )
    yield _sse_event(
        "content_block_delta",
        {
            "type": "content_block_delta",
            "index": 0,
            "delta": {"type": "text_delta", "text": markdown},
        },
    )
    yield _sse_event("content_block_stop", {"type": "content_block_stop", "index": 0})
    yield _sse_event(
        "message_delta",
        {
            "type": "message_delta",
            "delta": {"stop_reason": "end_turn", "stop_sequence": None},
            "usage": {"output_tokens": 0},
        },
    )
    yield _sse_event("message_stop", {"type": "message_stop"})


async def _openai_chat_sse_stream(
    *,
    completion_id: str,
    model_name: str,
    markdown: str,
) -> AsyncIterator[str]:
    created = int(time.time())
    chunk_start: JsonObject = {
        "id": completion_id,
        "object": "chat.completion.chunk",
        "created": created,
        "model": model_name,
        "choices": [
            {
                "index": 0,
                "delta": {"role": "assistant", "content": markdown},
                "finish_reason": None,
            }
        ],
    }
    chunk_end: JsonObject = {
        "id": completion_id,
        "object": "chat.completion.chunk",
        "created": created,
        "model": model_name,
        "choices": [
            {
                "index": 0,
                "delta": {},
                "finish_reason": "stop",
            }
        ],
    }
    yield f"data: {json.dumps(chunk_start, ensure_ascii=False, allow_nan=False)}\n\n"
    yield f"data: {json.dumps(chunk_end, ensure_ascii=False, allow_nan=False)}\n\n"
    yield "data: [DONE]\n\n"


async def _openai_responses_sse_stream(
    *,
    response_id: str,
    item_id: str,
    model_name: str,
    markdown: str,
) -> AsyncIterator[str]:
    created = int(time.time())
    response_obj: JsonObject = {
        "id": response_id,
        "object": "response",
        "created_at": created,
        "status": "completed",
        "model": model_name,
        "output": [
            {
                "id": item_id,
                "type": "message",
                "status": "completed",
                "role": "assistant",
                "content": [
                    {"type": "output_text", "text": markdown, "annotations": []}
                ],
            }
        ],
        "usage": {"input_tokens": 0, "output_tokens": 0, "total_tokens": 0},
    }
    yield _sse_event(
        "response.output_text.delta",
        {
            "type": "response.output_text.delta",
            "item_id": item_id,
            "output_index": 0,
            "content_index": 0,
            "delta": markdown,
        },
    )
    yield _sse_event(
        "response.completed",
        {"type": "response.completed", "response": response_obj},
    )


async def try_handle_inline_command(
    raw_payload: JsonObject,
    *,
    services: ApiServices,
) -> Response | None:
    """Execute `/uni-*` commands directly at zero upstream token cost on `/v1/messages`."""
    state = _store().read()
    if not state.proxy_inline_commands:
        return None
    cmd_text = _extract_last_plain_user_command(raw_payload)
    if cmd_text is None:
        return None
    if normalize_slash_command(cmd_text, state=state) is None:
        return None

    result = await services.admin.execute_command(cmd_text, interface="claude")
    markdown = str(result.get("markdown", ""))
    model_raw = raw_payload.get("model")
    model_name = (
        model_raw.strip()
        if isinstance(model_raw, str) and model_raw.strip()
        else "uni-claude"
    )
    msg_id = f"msg_uc_{uuid.uuid4().hex[:20]}"

    if raw_payload.get("stream") is True:
        return StreamingResponse(
            _anthropic_sse_stream(
                message_id=msg_id, model_name=model_name, markdown=markdown
            ),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Uni-Claude-Command": str(result.get("command", cmd_text)),
            },
        )

    return JSONResponse(
        {
            "id": msg_id,
            "type": "message",
            "role": "assistant",
            "model": model_name,
            "content": [{"type": "text", "text": markdown}],
            "stop_reason": "end_turn",
            "stop_sequence": None,
            "usage": {"input_tokens": 0, "output_tokens": 0},
        },
        headers={"X-Uni-Claude-Command": str(result.get("command", cmd_text))},
    )


async def try_handle_inline_command_chat(
    messages: object,
    *,
    model: str,
    stream: bool,
    services: ApiServices,
) -> Response | None:
    """Execute `/uni-*` commands directly at zero upstream token cost on `/v1/chat/completions`."""
    state = _store().read()
    if not state.proxy_inline_commands:
        return None
    if not isinstance(messages, list) or not messages:
        return None
    last = messages[-1]
    if not isinstance(last, dict) or last.get("role") != "user":
        return None
    cmd_text = _extract_last_user_command_from_content(last.get("content"))
    if cmd_text is None:
        return None
    if normalize_slash_command(cmd_text, state=state) is None:
        return None

    result = await services.admin.execute_command(cmd_text, interface="chat")
    markdown = str(result.get("markdown", ""))
    model_name = model.strip() if model.strip() else "uni-claude"
    completion_id = f"chatcmpl_uc_{uuid.uuid4().hex[:20]}"

    if stream:
        return StreamingResponse(
            _openai_chat_sse_stream(
                completion_id=completion_id, model_name=model_name, markdown=markdown
            ),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Uni-Claude-Command": str(result.get("command", cmd_text)),
            },
        )

    return JSONResponse(
        {
            "id": completion_id,
            "object": "chat.completion",
            "created": int(time.time()),
            "model": model_name,
            "choices": [
                {
                    "index": 0,
                    "message": {"role": "assistant", "content": markdown},
                    "finish_reason": "stop",
                }
            ],
            "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
        },
        headers={"X-Uni-Claude-Command": str(result.get("command", cmd_text))},
    )


async def try_handle_inline_command_responses(
    input_value: object,
    *,
    model: str,
    stream: bool,
    services: ApiServices,
) -> Response | None:
    """Execute `/uni-*` commands directly at zero upstream token cost on `/v1/responses`."""
    state = _store().read()
    if not state.proxy_inline_commands:
        return None
    cmd_text = _extract_responses_user_command(input_value)
    if cmd_text is None:
        return None
    if normalize_slash_command(cmd_text, state=state) is None:
        return None

    result = await services.admin.execute_command(cmd_text, interface="responses")
    markdown = str(result.get("markdown", ""))
    model_name = model.strip() if model.strip() else "uni-claude"
    response_id = f"resp_uc_{uuid.uuid4().hex[:20]}"
    item_id = f"msg_uc_{uuid.uuid4().hex[:20]}"

    if stream:
        return StreamingResponse(
            _openai_responses_sse_stream(
                response_id=response_id,
                item_id=item_id,
                model_name=model_name,
                markdown=markdown,
            ),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Uni-Claude-Command": str(result.get("command", cmd_text)),
            },
        )

    return JSONResponse(
        {
            "id": response_id,
            "object": "response",
            "created_at": int(time.time()),
            "status": "completed",
            "model": model_name,
            "output": [
                {
                    "id": item_id,
                    "type": "message",
                    "status": "completed",
                    "role": "assistant",
                    "content": [
                        {"type": "output_text", "text": markdown, "annotations": []}
                    ],
                }
            ],
            "usage": {"input_tokens": 0, "output_tokens": 0, "total_tokens": 0},
        },
        headers={"X-Uni-Claude-Command": str(result.get("command", cmd_text))},
    )
