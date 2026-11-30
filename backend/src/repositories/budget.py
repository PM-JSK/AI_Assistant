"""Persistent, atomic reservations; unknown charges remain reserved."""
import sqlite3
from pathlib import Path
from decimal import Decimal, ROUND_CEILING
from uuid import uuid4
from src.modules.task.ports import BudgetExhausted

SCALE = Decimal('1000000000')
def units(value):
    value = Decimal(str(value))
    if not value.is_finite() or value < 0:
        raise ValueError('Invalid budget amount')
    return int((value * SCALE).to_integral_value(rounding=ROUND_CEILING))

class SQLiteBudget:
    def __init__(self, path, limit_cny, initial_spent_cny='0.10'):
        self.path = str(path)
        self.limit = units(limit_cny)
        Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.execute('CREATE TABLE IF NOT EXISTS budget_ledger (id TEXT PRIMARY KEY, call_id TEXT UNIQUE, run_id TEXT, service TEXT, amount INTEGER NOT NULL, settled INTEGER NOT NULL)')
            db.execute('CREATE TABLE IF NOT EXISTS provider_usage (reservation_id TEXT PRIMARY KEY, service TEXT, input_tokens INTEGER, output_tokens INTEGER, total_tokens INTEGER)')
            db.execute('INSERT OR IGNORE INTO budget_ledger VALUES (?,?,?,?,?,1)', ('preflight','preflight','preflight','preflight',units(initial_spent_cny)))

    def connect(self):
        return sqlite3.connect(self.path, timeout=10)

    async def reserve(self, *, run_id, call_id, service, upper_bound_cny):
        amount = units(upper_bound_cny)
        with self.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT id FROM budget_ledger WHERE call_id=?',(call_id,)).fetchone()
            if row: return row[0]
            spent = db.execute('SELECT COALESCE(SUM(amount),0) FROM budget_ledger').fetchone()[0]
            if spent + amount > self.limit: raise BudgetExhausted('调用预算不足')
            ident = str(uuid4())
            db.execute('INSERT INTO budget_ledger VALUES (?,?,?,?,?,0)',(ident,call_id,run_id,service,amount))
            return ident

    async def settle(self, *, reservation_id, charged_cny):
        amount = units(charged_cny)
        with self.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT amount,settled FROM budget_ledger WHERE id=?',(reservation_id,)).fetchone()
            if row is None: raise ValueError('Unknown reservation')
            if row[1]:
                if amount != row[0]: raise ValueError('Conflicting settlement')
                return
            db.execute('UPDATE budget_ledger SET amount=?,settled=1 WHERE id=?',(amount,reservation_id))
        if amount > row[0]: raise BudgetExhausted('供应商费用超过预留，停止调用')

    async def record_usage(self, *, reservation_id, service, input_tokens, output_tokens, total_tokens):
        values = (input_tokens, output_tokens, total_tokens)
        if any(type(v) is not int or v < 0 for v in values):
            raise ValueError('Invalid token usage')
        with self.connect() as db:
            db.execute('INSERT OR IGNORE INTO provider_usage VALUES (?,?,?,?,?)',
                       (reservation_id, service, *values))
