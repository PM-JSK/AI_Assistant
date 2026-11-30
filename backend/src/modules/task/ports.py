"""Framework-free service boundaries for task execution."""
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Protocol


class BudgetExhausted(RuntimeError):
    pass


class DependencyUnavailable(RuntimeError):
    pass


class Clock(Protocol):
    def now(self) -> datetime: ...


@dataclass(frozen=True)
class RankedItem:
    index: int
    relevance_score: float


class ChatPort(Protocol):
    async def complete(self, *, purpose: str, messages: list[dict[str, str]],
                       schema: dict[str, object], timeout: float) -> str: ...


class EmbeddingPort(Protocol):
    async def embed(self, *, texts: list[str], timeout: float) -> list[list[float]]: ...


class RerankPort(Protocol):
    async def rank(self, *, query: str, documents: list[str],
                   timeout: float) -> list[RankedItem]: ...


class BudgetPort(Protocol):
    async def reserve(self, *, run_id: str, call_id: str, service: str,
                      upper_bound_cny: Decimal) -> str: ...

    async def settle(self, *, reservation_id: str, charged_cny: Decimal) -> None: ...
