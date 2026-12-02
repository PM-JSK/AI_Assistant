"""Tester-only isolated live service, explicit shared cumulative cap."""
import sys
from pathlib import Path
import bcrypt,uvicorn
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'backend'))
from src.core.config import Settings
from src.main import create_app
from src.api.deps import RuntimeOverrides
from src.repositories.budget import SQLiteBudget
settings=Settings(database_path=str(ROOT/'backend/data/test-it-helpdesk/t006-live.db'),upload_dir=str(ROOT/'backend/data/test-it-helpdesk/t006-live-uploads'),demo_username='t006',demo_password_hash=bcrypt.hashpw(b'test-only-password',bcrypt.gensalt()).decode(),reply_mode='real')
budget=SQLiteBudget(ROOT/'backend/data/test-it-helpdesk/dev-real-t001.budget.db',sys.argv[1])
from src.agents.providers import Chat
from src.modules.task.ports import DependencyUnavailable
import json
from datetime import datetime,timezone,timedelta
class TestClock:
    shift=0
    def now(self):
        if not (ROOT/'.sdd/test-reports/t006-live/fault').exists():self.shift=0
        return datetime.now(timezone.utc)+timedelta(seconds=self.shift)
clock=TestClock()
class ObservedChat(Chat):
    async def complete(self,**kw):
        fault=ROOT/'.sdd/test-reports/t006-live/fault'
        if fault.exists():
            if fault.read_text()=='deadline':
                clock.shift=121
                raise TimeoutError('controlled deadline')
            raise DependencyUnavailable('隔离验收注入：服务不可用')
        if kw['purpose']=='judge':
            payload=json.loads(kw['messages'][1]['content'])
            with (ROOT/'.sdd/test-reports/t006-live/candidate-counts.jsonl').open('a') as f:
                f.write(json.dumps({'purpose':'judge','qa_candidates':len(payload.get('qa_candidates',[]))})+'\n')
        return await super().complete(**kw)
uvicorn.run(create_app(settings=settings,overrides=RuntimeOverrides(budget=budget,chat=ObservedChat(settings,budget),clock=clock)),host='127.0.0.1',port=8098,log_level='warning')
