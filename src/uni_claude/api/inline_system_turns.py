"""Normalize inline system turns in Messages requests for Claude Code & gateway compatibility."""

import re
from collections.abc import Mapping

from uni_claude.application.errors import InvalidRequestError
from uni_claude.core.json_types import JsonObject, JsonValue

_CLAUDE_CODE_VERSION = re.compile(r"\bclaude-cli/(\d+(?:\.\d+)+)")
# Claude Code retries without system turns only when an explicit refusal carries this code.
MID_CONVERSATION_SYSTEM_NOT_SUPPORTED = "mid_conversation_system_not_supported"


def reject_inline_system_turns(
    body: Mapping[str, object], headers: Mapping[str, str] | None
) -> None:
    """Raise an actionable error when ``messages`` holds a ``system`` turn."""

    messages = body.get("messages")
    if not isinstance(messages, list) or not any(
        isinstance(message, Mapping) and message.get("role") == "system"
        for message in messages
    ):
        return
    user_agent = headers.get("user-agent", "") if headers is not None else ""
    if match := _CLAUDE_CODE_VERSION.search(user_agent):
        raise InvalidRequestError(
            f"Claude Code {match.group(1)} sent a system message inside `messages`, "
            "which Uni-Claude can't accept. Run `claude update`, then "
            "restart Claude Code.",
            error_code=MID_CONVERSATION_SYSTEM_NOT_SUPPORTED,
        )
    raise InvalidRequestError(
        "System messages belong in the top-level `system` field, not in "
        "`messages`. If you're using Claude Code, run `claude update`, then "
        "restart it.",
        error_code=MID_CONVERSATION_SYSTEM_NOT_SUPPORTED,
    )


def _extract_system_blocks(
    content: object, *, wrap_reminder: bool = False
) -> list[JsonObject]:
    blocks: list[JsonObject] = []
    if isinstance(content, str):
        text = content.strip()
        if text:
            rendered = (
                f"<system-reminder>\n{text}\n</system-reminder>"
                if wrap_reminder
                else text
            )
            blocks.append({"type": "text", "text": rendered})
        return blocks
    if isinstance(content, list):
        for item in content:
            if isinstance(item, Mapping):
                text_val = item.get("text")
                if isinstance(text_val, str) and text_val.strip():
                    rendered = (
                        f"<system-reminder>\n{text_val.strip()}\n</system-reminder>"
                        if wrap_reminder
                        else text_val
                    )
                    blocks.append({"type": "text", "text": rendered})
            elif isinstance(item, str) and item.strip():
                rendered = (
                    f"<system-reminder>\n{item.strip()}\n</system-reminder>"
                    if wrap_reminder
                    else item
                )
                blocks.append({"type": "text", "text": rendered})
    return blocks


def _append_blocks_to_user_message(
    message: JsonObject, extra_blocks: list[JsonObject]
) -> JsonObject:
    if not extra_blocks:
        return message
    updated = dict(message)
    existing = updated.get("content")
    if isinstance(existing, str):
        merged: list[JsonValue] = [{"type": "text", "text": existing}, *extra_blocks]
    elif isinstance(existing, list):
        merged = [*existing, *extra_blocks]
    else:
        merged = list(extra_blocks)
    updated["content"] = merged
    return updated


def normalize_inline_system_turns(body: JsonObject) -> JsonObject:
    """Lift leading `role='system'` turns to top-level `system` and convert mid-turn ones cleanly.

    Claude Code 2.1.295+ and Cowork sessions inject `role='system'` reminders
    inside `messages` (sometimes with `clear_at`). Lifting leading turns and
    folding mid-conversation system turns into valid user-turn reminders keeps
    every provider schema happy without interrupting chat sessions.
    """
    messages = body.get("messages")
    if not isinstance(messages, list) or not any(
        isinstance(message, Mapping) and message.get("role") == "system"
        for message in messages
    ):
        return body

    top_system_blocks: list[JsonObject] = []
    existing_system = body.get("system")
    if isinstance(existing_system, str) and existing_system.strip():
        top_system_blocks.append({"type": "text", "text": existing_system})
    elif isinstance(existing_system, list):
        top_system_blocks.extend(
            item for item in existing_system if isinstance(item, dict)
        )

    seen_conversation_turn = False
    out_messages: list[JsonObject] = []
    pending_reminders: list[JsonObject] = []

    for item in messages:
        if not isinstance(item, Mapping):
            continue
        role = item.get("role")
        if role == "system":
            if not seen_conversation_turn:
                top_system_blocks.extend(
                    _extract_system_blocks(item.get("content"), wrap_reminder=False)
                )
            else:
                pending_reminders.extend(
                    _extract_system_blocks(item.get("content"), wrap_reminder=True)
                )
            continue

        seen_conversation_turn = True
        msg_obj: JsonObject = dict(item)
        if role == "user" and pending_reminders:
            msg_obj = _append_blocks_to_user_message(msg_obj, pending_reminders)
            pending_reminders.clear()
        out_messages.append(msg_obj)

    if pending_reminders:
        if out_messages and out_messages[-1].get("role") == "user":
            out_messages[-1] = _append_blocks_to_user_message(
                out_messages[-1], pending_reminders
            )
        else:
            out_messages.append(
                {
                    "role": "user",
                    "content": list[JsonValue](pending_reminders),
                }
            )

    normalized = dict(body)
    if top_system_blocks:
        normalized["system"] = list[JsonValue](top_system_blocks)
    normalized["messages"] = list[JsonValue](out_messages)
    return normalized
