"""T003 offline contracts. Event and real cases: docs/tests/T-003.md."""
import json
import pytest
import test_t001 as base
from test_t001 import case_paths, no_network  # noqa: F401

pytestmark = pytest.mark.asyncio


@pytest.mark.parametrize("action", ["retrieve", "clarify", "boundary"])
async def test_c01_routes(case_paths, action):
    await base.test_p1_route(case_paths, action)


async def test_c02_unknown_tool(case_paths):
    await base.test_p2_illegal_action_bounded(case_paths)


@pytest.mark.parametrize("case", ["answer", "insufficient", "bad_selection", "no_source", "number_warning"])
async def test_c03_c04_selection(case_paths, case):
    await base.test_p3_p4_p6_real_graph_fake_model(case_paths, case)


@pytest.mark.parametrize("decision", ["qa", "conflict"])
async def test_c03_c10_qa_checked(case_paths, decision):
    await base.test_p3_qa_and_same_section_conflict(case_paths, decision)


async def test_c02_history_isolation(case_paths):
    outputs = [base.understanding("clarify", None, "请明确问题")] * 2
    async with base.application(case_paths, outputs) as (rt, client, chat, *_):
        old = await base.create(client, "旧任务秘密事实：项目代号紫竹")
        await base.finish(rt, client, old["job_id"])
        new = await base.create(client, "刚才那个呢？")
        await base.finish(rt, client, new["job_id"])
        assert "紫竹" not in json.dumps(chat.calls[-1]["messages"], ensure_ascii=False)
        assert new["task_id"] != old["task_id"]


@pytest.mark.parametrize("limit", ["deadline", "calls", "steps"])
async def test_c05_global_stop(case_paths, limit):
    await base.test_p5_stop(case_paths, limit)

import asyncio
from src.modules.task.ports import RankedItem, DependencyUnavailable


async def setup_docs(rt, client, chat, emb, rank, layout="same"):
    if layout == "same":
        await base.upload(rt, client, chat, emb, "travel.md",
                          "# 差旅\n住宿上限500元。住宿上限800元。")
    else:
        await base.upload(rt, client, chat, emb, "travel.md", "# 差旅\n住宿上限500元。")
        await base.upload(rt, client, chat, emb, "other.md", "# 其他\n住宿上限800元。")
        if layout == "chapters":
            # Actual same-document sections, no invented retrieval IDs.
            from src.db.models import SectionRow
            snapshot = base.plain(await rt.agent_dependencies.knowledge.snapshot())
            a, b = snapshot["sections"]
            async with rt.session_factory() as session:
                row = await session.get(SectionRow, b["section_id"])
                row.version_id = a["version_id"]
                await session.commit()
    snapshot = base.plain(await rt.agent_dependencies.knowledge.snapshot())
    sections = snapshot["sections"]
    emb.outputs.append([[1., 0., 0.]])
    rank.outputs.append([RankedItem(index=i, relevance_score=1.) for i in range(len(snapshot["chunks"]))])
    return sections


async def result_trace(rt, client, created):
    job = await base.finish(rt, client, created["job_id"])
    assert job["status"] == "succeeded", job
    result = job["result"]
    trace = base.data(await client.get(f'/api/tasks/{created["task_id"]}/messages/{result["message_id"]}/trace'))
    return result, trace


@pytest.mark.parametrize("layout", ["same", "chapters", "documents"])
@pytest.mark.parametrize("kind", ["valid", "duplicate", "outside", "overlap"])
async def test_c10b_c11_spans(case_paths, layout, kind):
    async with base.application(case_paths) as (rt, client, chat, emb, rank, *_):
        secs = await setup_docs(rt, client, chat, emb, rank, layout)
        # Derive positions solely from retrieved immutable originals.
        spans = []
        for quote in ["住宿上限500元。", "住宿上限800元。"]:
            i = next(i for i, s in enumerate(secs) if quote in s["content"])
            start = secs[i]["content"].index(quote)
            spans.append(dict(section_index=i, start=start, end=start+len(quote)))
        if kind == "duplicate":
            spans[1] = dict(spans[0])
        elif kind == "outside":
            spans[1]["end"] = len(secs[spans[1]["section_index"]]["content"])+1
        elif kind == "overlap" and layout == "same":
            spans[0]["end"] = spans[1]["end"]
        chat.outputs.extend([base.understanding(query="住宿上限")] +
                            [base.judgment("conflict", use=[True]*len(secs), spans=spans)]*2)
        result, trace = await result_trace(rt, client, await base.create(client, "住宿上限多少？"))
        assert trace["route"] == "conflict"
        assert trace["issues"][0]["answered"] is False
        if kind in {"duplicate", "outside"}:
            assert result["conflict_evidence"] == []
            assert trace["issues"][0]["failure"]["code"] == "INVALID_OUTPUT"
            assert len([c for c in chat.calls if c["purpose"] == "judge"]) == 2
        else:
            assert len(result["sources"]) == len(secs)
            assert [e["quote"] for e in result["conflict_evidence"]] == [
                secs[s["section_index"]]["content"][s["start"]:s["end"]] for s in spans]
            assert len([c for c in chat.calls if c["purpose"] == "judge"]) == 1
        assert not any(c["purpose"] == "generate" for c in chat.calls)


def two_issues():
    issue = json.loads(base.understanding())["issues"][0]
    return json.dumps({"issues": [{**issue, "summary": "住宿", "query": "住宿上限"},
                                 {**issue, "summary": "VPN", "query": "VPN修复"}]})


@pytest.mark.parametrize("failure", ["dependency", "steps", "deadline"])
async def test_c05b_partial(case_paths, failure):
    options = {"agent_max_steps": 8} if failure == "steps" else {}
    async with base.application(case_paths, **options) as (rt, client, chat, emb, rank, budget, clock, _):
        await base.upload(rt, client, chat, emb, "travel.md", "# 差旅\n住宿上限500元。")
        chat.outputs.extend([two_issues(), base.judgment(), base.answer("住宿上限500元。"),
                             DependencyUnavailable("second issue injected")])
        emb.outputs.extend([[[1., 0., 0.]]]*2)
        rank.outputs.extend([[RankedItem(index=0, relevance_score=1.)]]*2)
        if failure == "deadline":
            original = chat.complete
            judges = 0
            async def complete(**kw):
                nonlocal judges
                if kw["purpose"] == "judge":
                    judges += 1
                    if judges == 2:
                        clock.advance(121)
                return await original(**kw)
            chat.complete = complete
        result, trace = await result_trace(rt, client, await base.create(client, "住宿上限多少以及VPN如何修复？"))
        assert trace["route"] == "multi" and trace["partial"]
        assert [i["route"] for i in trace["issues"]] == ["answer", "unavailable"]
        assert "住宿上限500元。" in result["text"]
        assert len(result["sources"]) == 1


@pytest.mark.parametrize("operation", ["disable", "replace"])
@pytest.mark.parametrize("conflict", [False, True])
async def test_c06_c12_publish_revalidation(case_paths, monkeypatch, operation, conflict):
    async with base.application(case_paths) as (rt, client, chat, emb, rank, *_):
        secs = await setup_docs(rt, client, chat, emb, rank)
        chat.outputs.append(base.understanding(query="住宿上限"))
        if conflict:
            content = secs[0]["content"]
            quotes = ["住宿上限500元。", "住宿上限800元。"]
            spans = [dict(section_index=0, start=content.index(q), end=content.index(q)+len(q)) for q in quotes]
            chat.outputs.append(base.judgment("conflict", spans=spans))
        else:
            chat.outputs.extend([base.judgment(), base.answer("住宿上限500元。")])
        entered, release = asyncio.Event(), asyncio.Event()
        knowledge = rt.agent_dependencies.knowledge
        original = knowledge.versions_current
        async def paused(**kw):
            entered.set()
            await asyncio.wait_for(release.wait(), 5)
            return await original(**kw)
        monkeypatch.setattr(knowledge, "versions_current", paused)
        created = await base.create(client, "住宿上限多少？")
        running = asyncio.create_task(rt.worker.run_once(job_id=created["job_id"]))
        try:
            await asyncio.wait_for(entered.wait(), 5)
            listing = base.data(await client.get("/api/documents"))
            doc_id = listing["items"][0]["id"]
            if operation == "disable":
                base.data(await client.patch(f"/api/documents/{doc_id}/enabled",
                                             json={"enabled": False}, headers=base.headers()))
            else:
                from src.workers.runner import Worker
                primary = rt.worker
                rt.worker = Worker(rt)
                try:
                    await base.upload(rt, client, chat, emb, "travel.md", "# 差旅\n住宿上限900元。")
                finally:
                    rt.worker = primary
        finally:
            release.set()
            await asyncio.wait_for(running, 5)
        job = base.data(await client.get(f'/api/jobs/{created["job_id"]}'))
        assert job["status"] == "succeeded", job
        assert job["result"]["sources"] == []
        assert job["result"]["conflict_evidence"] == []
        trace = base.data(await client.get(f'/api/tasks/{created["task_id"]}/messages/{job["result"]["message_id"]}/trace'))
        assert trace["issues"][0]["failure"]["code"] == "VERSION_CHANGED"


async def test_c05c_late_result_after_expiry(case_paths):
    async with base.application(case_paths) as (rt, client, chat, emb, rank, budget, clock, _):
        await base.upload(rt, client, chat, emb)
        chat.outputs.extend([two_issues(), base.judgment(), base.answer("第一项已完成"),
                             base.judgment(), base.answer("迟到内容")])
        emb.outputs.extend([[[1., 0., 0.]]]*2)
        rank.outputs.extend([[RankedItem(index=0, relevance_score=1.)]]*2)
        entered, release = asyncio.Event(), asyncio.Event()
        original = chat.complete
        generated = 0
        async def paused(**kw):
            nonlocal generated
            if kw["purpose"] == "generate":
                generated += 1
                if generated == 2:
                    entered.set()
                    await asyncio.wait_for(release.wait(), 5)
            return await original(**kw)
        chat.complete = paused
        created = await base.create(client, "住宿上限多少以及VPN如何修复？")
        running = asyncio.create_task(rt.worker.run_once(job_id=created["job_id"]))
        try:
            await asyncio.wait_for(entered.wait(), 5)
            clock.advance(121)
            assert await rt.worker.expire_due() == 1
            assert await rt.worker.expire_due() == 0
            before = base.data(await client.get(f'/api/tasks/{created["task_id"]}'))
            job_before = base.data(await client.get(f'/api/jobs/{created["job_id"]}'))
        finally:
            release.set()
            await asyncio.wait_for(running, 5)
        assert base.data(await client.get(f'/api/tasks/{created["task_id"]}')) == before
        assert base.data(await client.get(f'/api/jobs/{created["job_id"]}')) == job_before
        replies = [m for m in before["messages"] if m["role"] == "assistant"]
        assert len(replies) == 1
        assert "第一项已完成" in replies[0]["text"]
        assert "迟到内容" not in replies[0]["text"]


async def test_c36_dependency_failure(case_paths):
    async with base.application(case_paths, [DependencyUnavailable("injected")]) as (rt, client, chat, *_):
        created = await base.create(client)
        job = await base.finish(rt, client, created["job_id"])
        assert job["status"] == "failed"
        before = base.data(await client.get(f'/api/tasks/{created["task_id"]}'))
        assert [m["role"] for m in before["messages"]] == ["user"]
        assert base.data(await client.get(f'/api/tasks/{created["task_id"]}')) == before
        assert len(chat.calls) == 1


@pytest.mark.parametrize("window", [0, 6])
async def test_c35_same_task_history(case_paths, window):
    async with base.application(case_paths, history_message_limit=window) as (rt, client, chat, *_):
        chat.outputs.extend([base.understanding("clarify", None, "请补充差旅类型")]*2)
        created = await base.create(client, "如何报销？")
        await base.finish(rt, client, created["job_id"])
        follow = base.data(await client.post(f'/api/tasks/{created["task_id"]}/messages',
                         json={"text": "国内差旅"}, headers=base.headers()), 202)
        await base.finish(rt, client, follow["job_id"])
        payload = json.dumps(chat.calls[-1]["messages"], ensure_ascii=False)
        assert ("如何报销？" in payload) == bool(window)
        assert "国内差旅" in payload


async def test_c37_qa_capability_and_c12_history(case_paths):
    from src.db.models import QAPairRow
    from uuid import uuid4
    async with base.application(case_paths) as (rt, client, chat, emb, rank, *_):
        accepted, _ = await base.upload(rt, client, chat, emb, "travel.md",
                                       "# 报销\n提交发票至财务。")
        sec = base.plain(await rt.agent_dependencies.knowledge.snapshot())["sections"][0]
        async with rt.session_factory() as session:
            session.add(QAPairRow(id=str(uuid4()), section_id=sec["section_id"],
                question="如何报销", similar_questions=[], answer="提交发票至财务。",
                embedding=[1., 0., 0.]))
            await session.commit()
        u = json.loads(base.understanding(query="报销流程"))
        u["issues"][0]["capability_notice"] = True
        chat.outputs.extend([json.dumps(u), base.judgment("qa", qa=[True])])
        emb.outputs.append([[1., 0., 0.]])
        rank.outputs.append([RankedItem(index=0, relevance_score=1.)])
        created = await base.create(client, "替我办理报销，也告诉我流程")
        result, trace = await result_trace(rt, client, created)
        assert result["text"] == "当前只能依据知识资料说明，不能执行或查询实时状态。\n提交发票至财务。"
        assert any(c["purpose"] == "judge" for c in chat.calls)
        assert len(result["sources"]) == 1
        before = base.data(await client.get(f'/api/tasks/{created["task_id"]}'))
        base.data(await client.patch(f'/api/documents/{accepted["document_id"]}/enabled',
                                     json={"enabled": False}, headers=base.headers()))
        assert base.data(await client.get(f'/api/tasks/{created["task_id"]}')) == before


async def test_c11_zero_retry(case_paths):
    async with base.application(case_paths, format_retry=0) as (rt, client, chat, emb, rank, *_):
        await setup_docs(rt, client, chat, emb, rank)
        span = dict(section_index=0, start=0, end=2)
        chat.outputs.extend([base.understanding(), base.judgment("conflict", spans=[span, span])])
        result, trace = await result_trace(rt, client, await base.create(client))
        assert trace["route"] == "conflict"
        assert trace["issues"][0]["failure"]["code"] == "INVALID_OUTPUT"
        assert result["conflict_evidence"] == []
        assert len([c for c in chat.calls if c["purpose"] == "judge"]) == 1


async def test_c06_unrelated_result_retained(case_paths, monkeypatch):
    async with base.application(case_paths) as (rt, client, chat, emb, rank, *_):
        secs = await setup_docs(rt, client, chat, emb, rank, "documents")
        chat.outputs.extend([two_issues(), base.judgment(use=[True, False]), base.answer("第一来源结论"),
                             base.judgment(use=[False, True]), base.answer("第二来源结论")])
        emb.outputs.append([[1., 0., 0.]])
        rank.outputs.append([RankedItem(index=i, relevance_score=1.) for i in range(2)])
        original = rt.agent_dependencies.knowledge.versions_current
        async def invalidate(**kw):
            from src.db.models import DocumentVersionRow, DocumentRow
            async with rt.session_factory() as session:
                version = await session.get(DocumentVersionRow, secs[0]["version_id"])
                doc = await session.get(DocumentRow, version.document_id)
                doc.enabled = False
                await session.commit()
            return await original(**kw)
        monkeypatch.setattr(rt.agent_dependencies.knowledge, "versions_current", invalidate)
        result, trace = await result_trace(rt, client, await base.create(client, "住宿上限多少以及VPN如何修复？"))
        assert [i["route"] for i in trace["issues"]] == ["unavailable", "answer"]
        assert trace["issues"][0]["failure"]["code"] == "VERSION_CHANGED"
        assert "第一来源结论" not in result["text"]
        assert "第二来源结论" in result["text"]
        assert {s["version_id"] for s in result["sources"]} == {secs[1]["version_id"]}


async def test_c12_conflict_refresh_snapshot(case_paths):
    import httpx
    async with base.application(case_paths) as (rt, client, chat, emb, rank, budget, clock, app):
        secs = await setup_docs(rt, client, chat, emb, rank)
        content = secs[0]["content"]
        spans = [dict(section_index=0, start=content.index(q), end=content.index(q)+len(q))
                 for q in ["住宿上限500元。", "住宿上限800元。"]]
        chat.outputs.extend([base.understanding(), base.judgment("conflict", spans=spans)])
        created = await base.create(client, "住宿上限多少？")
        result, trace = await result_trace(rt, client, created)
        assert len(result["sources"]) == 1 and len(result["conflict_evidence"]) == 2
        before = base.data(await client.get(f'/api/tasks/{created["task_id"]}'))
        listing = base.data(await client.get("/api/documents"))
        base.data(await client.patch(f'/api/documents/{listing["items"][0]["id"]}/enabled',
                                     json={"enabled": False}, headers=base.headers()))
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as fresh:
            base.data(await fresh.post("/api/sessions", json={"username":"t001", "password":"test-only-password"},
                                       headers=base.headers()))
            assert base.data(await fresh.get(f'/api/tasks/{created["task_id"]}')) == before
            assert base.data(await fresh.get(f'/api/tasks/{created["task_id"]}/messages/{result["message_id"]}/trace')) == trace
