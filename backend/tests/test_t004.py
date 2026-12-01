"""T004 offline contracts; real acceptance procedure in docs/tests/T-004.md."""
import asyncio
from dataclasses import replace
from uuid import uuid4
import pytest
import test_t001 as b
import test_t003 as p
from test_t001 import case_paths, no_network  # noqa: F401
pytestmark = pytest.mark.asyncio
@pytest.mark.parametrize('text',['',' \n ','字'*2001])
async def test_d01(case_paths,text):
    await b.test_h2_invalid_no_writes(case_paths,text)
@pytest.mark.parametrize('entity',['message','job','commit'])
async def test_d03(case_paths,entity):
    await b.test_h2_transaction_rollback_retry(case_paths,entity)
async def test_d02(case_paths):
    async with b.application(case_paths) as (rt,c,chat,*_):
        key=str(uuid4())
        values=await asyncio.gather(*(b.create(c,key=key) for _ in range(5)))
        assert all(v==values[0] for v in values)
        assert await b.counts(rt)==(1,1,1,1)
        assert not chat.calls
async def test_d04(case_paths):
    async with b.application(case_paths,[b.understanding('clarify',None,'请补充')]*2) as (rt,c,chat,*_):
        first=await b.create(c)
        await b.finish(rt,c,first['job_id'])
        key=str(uuid4())
        async def post(k):
            return await c.post(f"/api/tasks/{first['task_id']}/messages",json={'text':'客户端启动失败'},headers=b.headers(k))
        values=[b.data(r,202) for r in await asyncio.gather(*(post(key) for _ in range(5)))]
        assert all(v==values[0] for v in values)
        assert (await post(str(uuid4()))).status_code==409
        assert await b.counts(rt)==(1,3,2,2)
        await b.finish(rt,c,values[0]['job_id'])
        assert b.data(await post(key),202)==values[0]
        assert len(chat.calls)==2
        assert await b.counts(rt)==(1,4,2,2)
async def test_d05_client(case_paths):
    await b.test_h2_first_continue_new_client(case_paths)
async def test_d05_restart(case_paths):
    async with b.application(case_paths,[b.understanding('clarify',None,'请补充')]) as (rt,c,*_):
        for _ in range(5):
            assert b.data(await c.get('/api/tasks'))['items']==[]
        assert await b.counts(rt)==(0,0,0,0)
        first=await b.create(c)
        await b.finish(rt,c,first['job_id'])
        saved=b.data(await c.get(f"/api/tasks/{first['task_id']}"))
    async with b.application(case_paths) as (rt,c,*_):
        assert b.data(await c.get(f"/api/tasks/{first['task_id']}"))==saved
        assert await rt.worker.run_once(job_id=first['job_id']) is None
async def test_d06(case_paths):
    await p.test_c02_history_isolation(case_paths)
async def test_d07(case_paths):
    await p.test_c36_dependency_failure(case_paths)
async def test_d08_late(case_paths):
    await p.test_c05c_late_result_after_expiry(case_paths)
async def test_d08_queue(case_paths):
    async with b.application(case_paths) as (rt,c,chat,emb,rank,budget,clock,_):
        first=await b.create(c)
        clock.advance(121)
        assert await rt.worker.expire_due()==1
        assert await rt.worker.expire_due()==0
        job=b.data(await c.get(f"/api/jobs/{first['job_id']}"))
        assert job['status']=='failed' and job['error']
        assert not chat.calls
        detail=b.data(await c.get(f"/api/tasks/{first['task_id']}"))
        assert [m['role'] for m in detail['messages']]==['user']
async def test_d09(case_paths):
    async with b.application(case_paths) as (rt,c,chat,emb,rank,*_):
        rt.settings.reply_mode='simulated'
        first=await b.create(c,'请执行技能、联系专家并安排定时任务')
        job=await b.finish(rt,c,first['job_id'])
        assert job['status']=='succeeded'
        assert job['result']['is_simulated'] is True
        assert '模拟' in job['result']['text']
        assert not chat.calls and not emb.calls and not rank.calls
async def test_d10(case_paths):
    await p.test_c37_qa_capability_and_c12_history(case_paths)
async def test_d11_running_restart(case_paths):
    from src.db.models import JobRow
    async with b.application(case_paths) as (rt,c,*_):
        first=await b.create(c)
        async with rt.session_factory() as s:
            job=await s.get(JobRow,first['job_id'])
            job.status='running'
            await s.commit()
    async with b.application(case_paths) as (rt,c,chat,*_):
        job=b.data(await c.get(f"/api/jobs/{first['job_id']}"))
        assert job['status']=='failed' and job['error']
        assert await rt.worker.run_once(job_id=first['job_id']) is None
        detail=b.data(await c.get(f"/api/tasks/{first['task_id']}"))
        assert [m['role'] for m in detail['messages']]==['user']
        b.data(await c.post(f"/api/tasks/{first['task_id']}/messages",json={'text':'重新说明问题'},headers=b.headers()),202)
        assert not chat.calls

async def test_d12_real_missing_configuration(case_paths):
    from src.agents.providers import Chat
    async with b.application(case_paths) as (rt,c,chat,emb,rank,budget,*_):
        rt.settings.dashscope_api_key=''
        rt.agent_dependencies=replace(rt.agent_dependencies,model=Chat(rt.settings,budget))
        first=await b.create(c)
        job=await b.finish(rt,c,first['job_id'])
        assert job['status']=='failed' and job['error']
        detail=b.data(await c.get(f"/api/tasks/{first['task_id']}"))
        assert [m['role'] for m in detail['messages']]==['user']
