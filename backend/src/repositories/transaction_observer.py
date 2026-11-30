"""Transaction fault injection at the composition boundary only."""
from typing import Protocol


class InjectedPersistenceError(RuntimeError):
    pass


class TransactionObserver(Protocol):
    async def before_write(self, *, operation: str, entity: str) -> None: ...


class NoopTransactionObserver:
    async def before_write(self, *, operation: str, entity: str) -> None:
        return None
