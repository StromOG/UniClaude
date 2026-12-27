"""Request-scoped diagnostic fields shared by routing and HTTP delivery."""

from contextvars import ContextVar
from dataclasses import dataclass

from .failures import find_execution_failure


@dataclass
class RequestOutcome:
    """Mutable fields shared with the request's response and cleanup tasks."""

    provider_id: str | None = None
    model: str | None = None
    api_key_number: int = 1
    failure_reason: str | None = None
    input_tokens: int = 0
    output_tokens: int = 0


current_request_outcome: ContextVar[RequestOutcome | None] = ContextVar(
    "request_outcome", default=None
)


def record_request_route(
    provider_id: str, model: str, *, api_key_number: int = 1
) -> None:
    outcome = current_request_outcome.get()
    if outcome is not None:
        outcome.provider_id = provider_id
        outcome.model = model
        outcome.api_key_number = api_key_number


def record_request_usage(*, input_tokens: int = 0, output_tokens: int = 0) -> None:
    """Record observed token usage onto the active request outcome without blocking."""
    outcome = current_request_outcome.get()
    if outcome is None:
        return
    if input_tokens > outcome.input_tokens:
        outcome.input_tokens = input_tokens
    if output_tokens > outcome.output_tokens:
        outcome.output_tokens = output_tokens


def record_request_failure(reason: str) -> None:
    outcome = current_request_outcome.get()
    if outcome is not None and outcome.failure_reason is None:
        outcome.failure_reason = reason


def record_request_exception(error: BaseException) -> None:
    failure = find_execution_failure(error)
    record_request_failure(failure.kind.value if failure else type(error).__name__)
