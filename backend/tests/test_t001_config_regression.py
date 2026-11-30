"""T-001 model boundary configuration regression; no real model calls."""
import pytest
from test_t001 import application, case_paths, create, finish, understanding, no_network

@pytest.mark.asyncio
async def test_t001_ac032_format_retry_configuration(case_paths):
    async with application(case_paths, [understanding('shell')]*2, format_retry=0) as (rt, client, chat, *_):
        first = await create(client)
        await finish(rt, client, first['job_id'])
        assert len(chat.calls) == 1, 'FORMAT_RETRY=0 must not issue a repair call'
