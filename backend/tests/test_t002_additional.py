"""Independent M1/M2 acceptance supplements authorized by orchestrator."""
import asyncio
import json
import pytest
from test_t001 import application, case_paths, no_network, data, headers, finish, upload, plain
from test_t002 import submit
pytestmark=pytest.mark.asyncio

@pytest.mark.parametrize("enabled",[True,False])
async def test_m1_running_late(case_paths,enabled):
    async with application(case_paths) as (rt,c,chat,emb,rank,budget,clock,app):
        old,detail=await upload(rt,c,chat,emb)
        url=f'/api/documents/{old["document_id"]}'
        data(await c.patch(url+"/enabled",headers=headers(),json={"enabled":enabled}))
        before=plain(await rt.agent_dependencies.knowledge.snapshot())
        accepted=data(await submit(c,b"# One\nfirst\n# Two\nsecond"),202)
        reached=asyncio.Event();release=asyncio.Event()
        original=chat.complete
        count=0
        async def blocked(**kwargs):
            nonlocal count
            count+=1
            if count==2:
                reached.set()
                await asyncio.wait_for(release.wait(),10)
            return await original(**kwargs)
        chat.complete=blocked
        annotation=json.dumps({"topics":[],"qa_pairs":[{"question":"question","similar_questions":[],"answer":"first"}]})
        chat.outputs.extend([annotation,annotation])
        emb.outputs.extend([[[1.,0.,0.],[1.,0.,0.]],[[1.,0.,0.],[1.,0.,0.]]])
        running=asyncio.create_task(rt.worker.run_once(job_id=accepted["job_id"]))
        try:
            await asyncio.wait_for(reached.wait(),10)
            assert plain(await rt.agent_dependencies.knowledge.snapshot())==before
            clock.advance(600)
            assert await rt.worker.expire_due()==1
            assert await rt.worker.expire_due()==0
        finally:
            release.set()
            await asyncio.wait_for(running,10)
        job=data(await c.get(f'/api/jobs/{accepted["job_id"]}'))
        assert job["status"]=="failed" and job["error"]
        after=data(await c.get(url))
        assert after["latest_attempt"]["status"]=="failed"
        assert after["enabled"] is enabled and after["active_version"]==detail["active_version"]
        for field in ("sections","chunks","qa_pairs"): assert after[field]==detail[field]
        assert plain(await rt.agent_dependencies.knowledge.snapshot())==before
        data(await submit(c),202)

async def test_m2_markdown_and_qa(case_paths):
    listing="- "+ "清单内容"*30+"\n- 第二项"
    block=chr(96)*4+"text\n# 这不是章节\n~~~\n"+"代码"*60+"\n\n最后一行\n"+chr(96)*4
    table="| 项目 | 上限 |\n| --- | --- |\n| 住宿 | 500元 |\n| 交通 | 300元 |\n| 餐费 | 100元 |"
    body="# 差旅\n差旅住宿上限500元\n\n"+listing+"\n\n"+block+"\n\n"+table
    async with application(case_paths,chunk_max_chars=40) as (rt,c,chat,emb,*_):
        chat.outputs.append(json.dumps({"topics":["差旅"],"qa_pairs":[{"question":"差旅住宿上限多少？","similar_questions":[],"answer":"差旅住宿上限500元"}]}))
        async def vectors(*,texts,timeout):
            emb.calls.append({"texts":texts,"timeout":timeout})
            return [[1.,0.,0.] for _ in texts]
        emb.embed=vectors
        accepted=data(await submit(c,body.encode(),"structure.md"),202)
        assert (await finish(rt,c,accepted["job_id"]))["status"]=="succeeded"
        detail=data(await c.get(f'/api/documents/{accepted["document_id"]}'))
        assert len(detail["sections"])==1
        assert detail["sections"][0]["content"]==body
        chunks=[x["content"] for x in detail["chunks"]]
        assert any(listing in x for x in chunks)
        assert any(block in x for x in chunks)
        for row in ["| 住宿 | 500元 |","| 交通 | 300元 |","| 餐费 | 100元 |"]:
            assert any("| 项目 | 上限 |\n| --- | --- |" in x and row in x for x in chunks)
        assert detail["qa_pairs"][0]["answer"]=="差旅住宿上限500元"
        assert detail["qa_pairs"][0]["section_id"]==detail["sections"][0]["id"]
        assert any("差旅住宿上限多少？" in call["texts"] for call in emb.calls)
