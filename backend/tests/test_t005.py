"""T005 API authentication; browser and real closure remain mandatory."""
import pytest
import test_t001 as b
from test_t001 import case_paths, no_network  # noqa: F401
pytestmark = pytest.mark.asyncio

async def test_a01_authentication(case_paths):
    async with b.application(case_paths) as (_, c, *_):
        b.data(await c.delete('/api/sessions/current', headers=b.headers()))
        for path in ['/api/tasks', '/api/documents', '/api/sessions/current']:
            r = await c.get(path)
            assert r.status_code == 401
            assert r.json()['data'] is None
        r = await c.post('/api/sessions', json={'username':'t001','password':'wrong'}, headers=b.headers())
        assert r.status_code == 401 and r.json()['data'] is None
        assert (await c.get('/api/tasks')).status_code == 401
        r = await c.post('/api/sessions', json={'username':'t001','password':'test-only-password'}, headers=b.headers())
        assert b.data(r)['account_id']
        cookie = r.headers['set-cookie'].lower()
        assert 'httponly' in cookie and 'samesite' in cookie
        for path in ['/api/tasks','/api/documents']:
            assert b.data(await c.get(path))['items'] == []


async def test_t005_ac028_failed_job_link_survives_restart(case_paths):
    """Real SQLite/HTTP: old null user FK resolves to persisted failed job."""
    from src.modules.task.ports import DependencyUnavailable
    from src.db.models import MessageRow

    async with b.application(case_paths, [DependencyUnavailable('测试服务不可用')]) as (rt, c, *_):
        created = await b.create(c, '客户端启动失败')
        job = await b.finish(rt, c, created['job_id'])
        assert job['status'] == 'failed' and job['error']
        async with rt.session_factory() as session:
            stored_user = await session.get(MessageRow, created['message_id'])
            assert stored_user.job_id is None  # Existing rows need no migration.
        detail = b.data(await c.get('/api/tasks/' + created['task_id']))
        assert detail['active_job'] is None
        assert len(detail['messages']) == 1
        assert detail['messages'][0]['job_id'] == created['job_id']
        assert detail['messages'][0]['text'] == '客户端启动失败'

    async with b.application(case_paths) as (rt, c, chat, *_):
        restored = b.data(await c.get('/api/tasks/' + created['task_id']))
        assert restored == detail
        restored_job = b.data(await c.get('/api/jobs/' + restored['messages'][0]['job_id']))
        assert restored_job['status'] == 'failed'
        assert restored_job['error'] == job['error']
        assert await rt.worker.run_once(job_id=created['job_id']) is None
        assert not chat.calls
