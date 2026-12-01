"""Real preview; private provider settings are loaded only by Settings."""
import argparse
import sys
from pathlib import Path

import bcrypt
import uvicorn

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))
from src.core.config import Settings
from src.main import create_app
from src.api.deps import RuntimeOverrides
from src.repositories.budget import SQLiteBudget

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--budget-limit', default='1.00', help='Cumulative CNY cap on the shared ledger')
    args = parser.parse_args()
    settings = Settings(
        database_path=str(BACKEND / 'data/real-preview.db'),
        demo_username='admin',
        demo_password_hash=bcrypt.hashpw(b'admin', bcrypt.gensalt()).decode(),
        reply_mode='real',
    )
    budget = SQLiteBudget(BACKEND / 'data/test-it-helpdesk/dev-real-t001.budget.db', args.budget_limit)
    app = create_app(settings=settings, overrides=RuntimeOverrides(budget=budget))
    uvicorn.run(app, host='127.0.0.1', port=8099, log_level='warning')

if __name__ == '__main__':
    main()
