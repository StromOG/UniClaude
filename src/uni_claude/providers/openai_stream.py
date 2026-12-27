"""Adapt the OpenAI SDK stream to Uni-Claude's asynchronous cleanup contract."""

from collections.abc import AsyncIterator, Callable

from openai import AsyncStream

from .stream_read import read_stream_event

_INTER_CHUNK_STALL_TIMEOUT_S = 30.0


def _is_keepalive(event: object) -> bool:
    return getattr(event, "type", None) == "ping"


class OpenAIStreamAdapter[EventT](AsyncIterator[EventT]):
    """Own an SDK response stream without closing its reusable client."""

    def __init__(
        self,
        stream: AsyncStream[EventT],
        *,
        read_timeout_s: float,
        on_event: Callable[[EventT], None] | None = None,
        transform_event: Callable[[EventT], EventT] | None = None,
    ) -> None:
        self._stream = stream
        self._read_timeout_s = read_timeout_s
        self._received_event = False
        self._on_event = on_event
        self._transform_event = transform_event

    def __aiter__(self) -> AsyncIterator[EventT]:
        return self

    async def __anext__(self) -> EventT:
        timeout = (
            min(self._read_timeout_s, _INTER_CHUNK_STALL_TIMEOUT_S)
            if self._received_event
            else self._read_timeout_s
        )
        event = await read_stream_event(
            self._stream, timeout=timeout, is_keepalive=_is_keepalive
        )
        self._received_event = True
        if self._transform_event is not None:
            event = self._transform_event(event)
        if self._on_event is not None:
            self._on_event(event)
        return event

    async def aclose(self) -> None:
        await self._stream.close()
