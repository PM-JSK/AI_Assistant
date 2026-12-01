"""T002 offline tests. Real-model scenarios remain mandatory in docs/tests/T-002.md."""
import asyncio
import json
import pytest
from test_t001 import application, case_paths, no_network, data, headers, finish, upload, plain
pytestmark = pytest.mark.asyncio

async def submit(c, body=b"# VPN\nnew", name="it.md"):
    return await c.post("/api/documents", headers=headers(), files={"file": (name, body, "text/markdown")})

@pytest.mark.parametrize("name,body", [("empty.md", b""), ("blank.md", b" \t\r\n "), ("bad.md", b"\xff"), ("bad.txt", b"text"), ("large.md", b"x"*5242881)])
async def test_v1_invalid(case_paths, name, body):
    async with application(case_paths) as (rt,c,chat,emb,*_):
        before=data(await c.get("/api/documents"))
        r=await submit(c,body,name)
        assert r.status_code==400 and r.json()["error"]
        assert r.json()["error_code"]=="VALIDATION_ERROR"
        assert data(await c.get("/api/documents"))==before
        assert not chat.calls and not emb.calls

@pytest.mark.parametrize("enabled", [True, False])
@pytest.mark.parametrize("failure", [True, False])
async def test_v2_v3_replace(case_paths, enabled, failure):
    from src.modules.task.ports import DependencyUnavailable
    async with application(case_paths) as (rt,c,chat,emb,*_):
        old,detail=await upload(rt,c,chat,emb)
        url=f'/api/documents/{old["document_id"]}'
        data(await c.patch(url+"/enabled",headers=headers(),json={"enabled":enabled}))
        before=plain(await rt.agent_dependencies.knowledge.snapshot())
        accepted=data(await submit(c,b"# First\nnew first\n# Second\nnew second"),202)
        pending=data(await c.get(url))
        assert pending["active_version"]==detail["active_version"]
        assert pending["enabled"] is enabled
        assert plain(await rt.agent_dependencies.knowledge.snapshot())==before
        annotation=json.dumps({"topics":[],"qa_pairs":[]})
        chat.outputs.extend([annotation,DependencyUnavailable("section failed") if failure else annotation])
        emb.outputs.extend([[[1.,0.,0.]],[[1.,0.,0.]]])
        job=await finish(rt,c,accepted["job_id"])
        assert job["status"]==("failed" if failure else "succeeded")
        after=data(await c.get(url))
        assert accepted["document_id"]==old["document_id"]
        if failure:
            assert after["active_version"]==detail["active_version"]
            assert after["enabled"] is enabled
            assert after["latest_attempt"]["status"]=="failed" and after["latest_attempt"]["error"]
            for field in ("sections","chunks","qa_pairs"): assert after[field]==detail[field]
            assert plain(await rt.agent_dependencies.knowledge.snapshot())==before
        else:
            assert after["active_version"]["id"]!=detail["active_version"]["id"]
            assert after["enabled"] is True
            assert after["latest_attempt"]["id"]==after["active_version"]["id"]
            snap=plain(await rt.agent_dependencies.knowledge.snapshot())
            assert len(snap["sections"])==2
            assert {s["version_id"] for s in snap["sections"]}=={after["active_version"]["id"]}

async def test_v4_concurrent(case_paths):
    async with application(case_paths) as (rt,c,chat,emb,*_):
        responses=await asyncio.gather(submit(c),submit(c))
        assert sorted(r.status_code for r in responses)==[202,409]
        assert len(data(await c.get("/api/documents"))["items"])==1
        assert not chat.calls and not emb.calls

@pytest.mark.parametrize("seconds",[600,7])
async def test_v5_deadline(case_paths,seconds):
    async with application(case_paths,ingest_job_timeout=seconds) as (rt,c,chat,emb,rank,budget,clock,app):
        old,detail=await upload(rt,c,chat,emb)
        accepted=data(await submit(c),202)
        clock.advance(seconds)
        assert await rt.worker.expire_due()==1
        assert await rt.worker.expire_due()==0
        assert await rt.worker.run_once(job_id=accepted["job_id"]) is None
        job=data(await c.get(f'/api/jobs/{accepted["job_id"]}'))
        assert job["status"]=="failed" and job["error"]
        after=data(await c.get(f'/api/documents/{old["document_id"]}'))
        assert after["active_version"]==detail["active_version"]
        assert after["latest_attempt"]["status"]=="failed"
        data(await submit(c),202)

@pytest.mark.parametrize("retries",[0,1])
async def test_v6_retry_config(case_paths,retries):
    async with application(case_paths,format_retry=retries,model_timeout=7) as (rt,c,chat,emb,*_):
        chat.outputs.extend(["bad json"]*(retries+1))
        accepted=data(await submit(c),202)
        assert (await finish(rt,c,accepted["job_id"]))["status"]=="failed"
        assert len(chat.calls)==retries+1
        assert all(x["timeout"]<=7 for x in chat.calls)
        assert not emb.calls

async def test_v7_history_disable(case_paths):
    from test_t001 import create, understanding, judgment, answer
    from src.modules.task.ports import RankedItem
    async with application(case_paths) as (rt,c,chat,emb,rank,*_):
        old,_=await upload(rt,c,chat,emb)
        chat.outputs.extend([understanding(),judgment(),answer()])
        emb.outputs.append([[1.,0.,0.]])
        rank.outputs.append([RankedItem(index=0,relevance_score=1.)])
        task=await create(c)
        assert (await finish(rt,c,task["job_id"]))["status"]=="succeeded"
        original=data(await c.get(f'/api/tasks/{task["task_id"]}'))
        assert original["messages"][-1]["sources"]
        url=f'/api/documents/{old["document_id"]}/enabled'
        data(await c.patch(url,headers=headers(),json={"enabled":False}))
        snap=plain(await rt.agent_dependencies.knowledge.snapshot())
        assert snap["sections"]==snap["chunks"]==snap["qa_pairs"]==[]
        chat.outputs.append(understanding())
        new=await create(c)
        job=await finish(rt,c,new["job_id"])
        assert job["status"]=="succeeded" and job["result"]["sources"]==[]
        assert data(await c.get(f'/api/tasks/{task["task_id"]}'))==original
        data(await c.patch(url,headers=headers(),json={"enabled":True}))
        assert plain(await rt.agent_dependencies.knowledge.snapshot())["sections"]

async def test_v8_exact_size_accepted(case_paths):
    """AC004: exactly 5242880 bytes accepted; V1 covers one byte over."""
    async with application(case_paths) as (rt,c,chat,emb,*_):
        accepted=data(await submit(c,b"x"*5242880,"boundary.md"),202)
        assert accepted["document_id"] and accepted["job_id"]
        assert not chat.calls and not emb.calls

async def test_v9_filename_trim_and_case(case_paths):
    """AC005: trim outer spaces, preserve case for document identity."""
    async with application(case_paths) as (rt,c,chat,emb,*_):
        old,_=await upload(rt,c,chat,emb,filename="Guide.md")
        same=data(await submit(c,name="  Guide.md  "),202)
        assert same["document_id"]==old["document_id"]
        # Same normalized name is processing, regardless of outer spaces.
        assert (await submit(c,name="Guide.md")).status_code==409
        distinct=data(await submit(c,name="guide.md"),202)
        assert distinct["document_id"]!=old["document_id"]
        assert len(data(await c.get("/api/documents"))["items"])==2
