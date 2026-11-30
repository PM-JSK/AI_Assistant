"""T-001 scripted ports only: no retrieval or business algorithms."""
from collections import deque
from datetime import timedelta


class FrozenClock:
    def __init__(self, now):
        self.value = now

    def now(self):
        return self.value

    def advance(self, seconds):
        self.value += timedelta(seconds=seconds)


class Script:
    def __init__(self, outputs):
        self.outputs = deque(outputs)
        self.calls = []

    def take(self, fields):
        self.calls.append(fields)
        assert self.outputs, f"Unexpected extra call: {fields.keys()}"
        value = self.outputs.popleft()
        if isinstance(value, Exception):
            raise value
        return value


class ScriptedChat(Script):
    async def complete(self, *, purpose, messages, schema, timeout):
        return self.take(dict(purpose=purpose, messages=messages, schema=schema, timeout=timeout))


class ScriptedEmbedding(Script):
    async def embed(self, *, texts, timeout):
        return self.take(dict(texts=texts, timeout=timeout))


class ScriptedRerank(Script):
    async def rank(self, *, query, documents, timeout):
        return self.take(dict(query=query, documents=documents, timeout=timeout))


class CountingBudget:
    def __init__(self, max_calls):
        self.max_calls = max_calls
        self.reservations = {}
        self.reserves = []
        self.settles = []

    async def reserve(self, *, run_id, call_id, service, upper_bound_cny):
        self.reserves.append(dict(run_id=run_id, call_id=call_id, service=service,
                                  upper_bound_cny=upper_bound_cny))
        if call_id in self.reservations:
            return self.reservations[call_id]
        if len(self.reservations) >= self.max_calls:
            from src.modules.task.ports import BudgetExhausted
            raise BudgetExhausted("test budget exhausted")
        reservation = f"reservation-{len(self.reservations)}"
        self.reservations[call_id] = reservation
        return reservation

    async def settle(self, *, reservation_id, charged_cny):
        self.settles.append(dict(reservation_id=reservation_id, charged_cny=charged_cny))


class FixedKnowledge:
    def __init__(self, snapshot, current_version_ids):
        self.value = snapshot
        self.current_version_ids = current_version_ids
        self.snapshot_calls = 0
        self.version_calls = []

    async def snapshot(self):
        self.snapshot_calls += 1
        return self.value

    async def versions_current(self, *, version_ids):
        self.version_calls.append(version_ids)
        return set(version_ids) & self.current_version_ids


class FailOnceOnWrite:
    def __init__(self, entity, operation="create_task"):
        self.entity, self.operation = entity, operation
        self.fired = False
        self.calls = []

    async def before_write(self, *, operation, entity):
        self.calls.append((operation, entity))
        if not self.fired and (operation, entity) == (self.operation, self.entity):
            from src.repositories.transaction_observer import InjectedPersistenceError
            self.fired = True
            raise InjectedPersistenceError("T-001 injected rollback")
