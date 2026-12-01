"""Independent offline regression for annotation validation feedback."""
import json
from copy import deepcopy
from datetime import datetime,timezone,timedelta
from types import SimpleNamespace
import pytest
from src.workers.annotate import annotate

@pytest.mark.asyncio
@pytest.mark.parametrize('extra',[False,True])
async def test_feedback_excludes_model_text(caplog,extra):
    sentinel='PRIVATE_SOURCE_SENTINEL'
    qa={'question':sentinel,'answer':sentinel,'similar_questions':[]}
    invalid={'topics':[],'qa_pairs':[qa]*6}
    if extra: invalid={'topics':[],'qa_pairs':[],sentinel:'value'}
    calls=[]
    class Model:
        manages_budget=True
        async def complete(self,**kwargs):
            calls.append(deepcopy(kwargs))
            return json.dumps(invalid if len(calls)==1 else {'topics':[],'qa_pairs':[]})
    now=datetime.now(timezone.utc)
    deps=SimpleNamespace(format_retry=1,model_timeout=30,retrieval=SimpleNamespace(deadline=now+timedelta(seconds=120)),clock=SimpleNamespace(now=lambda:now),model=Model())
    await annotate({'content':sentinel},deps)
    assert len(calls)==2
    feedback=calls[1]['messages'][-1]['content']
    assert sentinel not in feedback
    assert sentinel not in caplog.text
    if not extra:
        assert 'too_long' in feedback and 'qa_pairs' in feedback
