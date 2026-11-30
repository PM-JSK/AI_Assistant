"""T-001 offline acceptance. R1 real semantics remain mandatory manual evidence.

Run from project root with backend/src importable (pytest pythonpath=backend).
No mocks implement production logic. All HTTP tests authenticate and use SQLite.
"""
import json
import shutil
import socket
from contextlib import asynccontextmanager
from dataclasses import asdict, is_dataclass, replace
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import bcrypt
import httpx
import pytest
from sqlalchemy import func, select

from fakes import (CountingBudget, FailOnceOnWrite, FrozenClock, ScriptedChat,
                   ScriptedEmbedding, ScriptedRerank)

pytestmark = pytest.mark.asyncio
DATA = Path(__file__).resolve().parents[1] / "data" / "test-it-helpdesk"


def plain(value):
    if is_dataclass(value):
        return asdict(value)
    if hasattr(value, "model_dump"):
        return value.model_dump(mode="json")
    return value


def understanding(action="retrieve", query="VPN故障", clarification=None):
    return json.dumps({"issues": [{"summary": "测试问题", "action": action,
        "query": query, "clarification": clarification, "capability_notice": False}]})


def judgment(decision="answer", use=None, qa=None, spans=None):
    return json.dumps({"decision": decision, "section_use": [True] if use is None else use,
        "qa_use": [] if qa is None else qa, "conflict_spans": spans or [], "comment": "测试解释"})


def answer(text="请重启客户端", use=None):
    return json.dumps({"answered": True, "text": text,
                       "section_use": [True] if use is None else use})


def headers(key=None):
    return {"X-Request-ID": key or str(uuid4())}


def data(response, status=200):
    assert response.status_code == status, response.text
    body = response.json()
    assert body["success"] is True
    assert body["error"] is None and body["error_code"] is None
    return body["data"]


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    def denied(*args, **kwargs):
        raise AssertionError("Offline T-001 must not open a network connection")
    monkeypatch.setattr(socket.socket, "connect", denied)
    monkeypatch.setattr(socket.socket, "connect_ex", denied)


@pytest.fixture
def case_paths():
    DATA.mkdir(parents=True, exist_ok=True)
    case_id = str(uuid4())
    db = DATA / f"{case_id}.db"
    uploads = DATA / f"{case_id}-uploads"
    yield db, uploads
    for suffix in ("", "-wal", "-shm", "-journal"):
        Path(str(db) + suffix).unlink(missing_ok=True)
    shutil.rmtree(uploads, ignore_errors=True)


@asynccontextmanager
async def application(case_paths, outputs=(), observer=None, max_calls=100, **settings_values):
    from src.api.deps import RuntimeOverrides
    from src.core.config import Settings
    from src.main import create_app

    db, uploads = case_paths
    clock = FrozenClock(datetime(2026, 11, 29, tzinfo=timezone.utc))
    chat, embedding, rerank = ScriptedChat(outputs), ScriptedEmbedding([]), ScriptedRerank([])
    budget = CountingBudget(max_calls)
    settings = Settings(_env_file=None, database_path=str(db), upload_dir=str(uploads),
        demo_username="t001", demo_password_hash=bcrypt.hashpw(b"test-only-password", bcrypt.gensalt()).decode(),
        session_secret=str(uuid4()), reply_mode="real", **settings_values)
    overrides = RuntimeOverrides(chat=chat, embedding=embedding, rerank=rerank,
        clock=clock, budget=budget, transaction_observer=observer, start_worker=False)
    app = create_app(settings=settings, overrides=overrides)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app,
            raise_app_exceptions=False), base_url="http://test") as client:
            data(await client.post("/api/sessions", json={"username": "t001",
                 "password": "test-only-password"}, headers=headers()))
            yield app.state.runtime, client, chat, embedding, rerank, budget, clock, app


async def counts(runtime):
    from src.db.models import TaskRow, MessageRow, JobRow, IdempotencyRow
    async with runtime.session_factory() as session:
        return tuple([await session.scalar(select(func.count()).select_from(model))
            for model in (TaskRow, MessageRow, JobRow, IdempotencyRow)])


async def create(client, text="VPN故障怎么办？", key=None):
    return data(await client.post("/api/tasks", json={"text": text},
                                 headers=headers(key)), 202)


async def finish(runtime, client, job_id):
    assert await runtime.worker.run_once(job_id=job_id) == job_id
    result = data(await client.get(f"/api/jobs/{job_id}"))
    assert result["status"] in {"succeeded", "failed"}
    assert await runtime.worker.run_once(job_id=job_id) is None
    return result


async def upload(runtime, client, chat, embedding, filename="it.md", content="# VPN\nVPN故障请重启客户端"):
    chat.outputs.append(json.dumps({"topics": ["支持"], "qa_pairs": []}))
    # One short section/chunk, one embedding batch; unexpected batching fails loudly.
    embedding.outputs.append([[1.0, 0.0, 0.0]])
    accepted = data(await client.post("/api/documents", headers=headers(),
        files={"file": (filename, content.encode(), "text/markdown")}), 202)
    result = await finish(runtime, client, accepted["job_id"])
    assert result["status"] == "succeeded", result
    detail = data(await client.get(f'/api/documents/{accepted["document_id"]}'))
    assert detail["active_version"] is not None
    assert detail["sections"] and detail["chunks"]
    assert "qa_pairs" in detail
    return accepted, detail


async def test_h1_upload_detail(case_paths):
    async with application(case_paths) as (rt, client, chat, emb, rank, budget, clock, app):
        for filename, content in [("it.md", "# VPN\nVPN故障请重启客户端"),
                                  ("travel.md", "# 差旅\n差旅住宿上限500元")]:
            accepted, detail = await upload(rt, client, chat, emb, filename, content)
            listing = data(await client.get("/api/documents"))
            assert accepted["document_id"] in json.dumps(listing)
            snapshot = plain(await rt.agent_dependencies.knowledge.snapshot())
            assert any(content.split("\n", 1)[1] in section["content"] for section in snapshot["sections"])
        assert [call["purpose"] for call in chat.calls] == ["annotate", "annotate"]
        assert not rank.calls


@pytest.mark.parametrize("text", ["", "  \n ", "字" * 2001])
async def test_h2_invalid_no_writes(case_paths, text):
    async with application(case_paths) as (rt, client, chat, *_):
        before = await counts(rt)
        response = await client.post("/api/tasks", json={"text": text}, headers=headers())
        assert response.status_code == 400
        assert response.json()["success"] is False
        assert await counts(rt) == before
        assert not chat.calls


@pytest.mark.parametrize("entity", ["message", "job"])
async def test_h2_transaction_rollback_retry(case_paths, entity):
    observer = FailOnceOnWrite(entity)
    async with application(case_paths, observer=observer) as (rt, client, chat, *_):
        before = await counts(rt)
        key = str(uuid4())
        response = await client.post("/api/tasks", json={"text": "VPN故障怎么办？"}, headers=headers(key))
        assert response.status_code == 500
        assert response.json()["error_code"] == "INTERNAL_ERROR"
        assert await counts(rt) == before
        assert data(await client.get("/api/tasks"))["items"] == []
        assert not chat.calls
        first = await create(client, key=key)
        assert await create(client, key=key) == first
        assert await counts(rt) == tuple(n + 1 for n in before)
        assert not chat.calls


async def test_h2_first_continue_new_client(case_paths):
    outputs = [understanding("clarify", None, "请补充现象")] * 2
    async with application(case_paths, outputs) as (rt, client, chat, emb, rank, budget, clock, app):
        key = str(uuid4())
        first = await create(client, key=key)
        assert await create(client, key=key) == first
        assert (await finish(rt, client, first["job_id"]))["status"] == "succeeded"
        second = data(await client.post(f'/api/tasks/{first["task_id"]}/messages',
            json={"text": "请再说明一次"}, headers=headers()), 202)
        assert second["task_id"] == first["task_id"]
        await finish(rt, client, second["job_id"])
        original = data(await client.get(f'/api/tasks/{first["task_id"]}'))
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as fresh:
            data(await fresh.post("/api/sessions", json={"username": "t001", "password": "test-only-password"}, headers=headers()))
            assert data(await fresh.get(f'/api/tasks/{first["task_id"]}')) == original
        assert len(data(await client.get("/api/tasks"))["items"]) == 1
        assert [m["text"] for m in original["messages"] if m["role"] == "user"] == ["VPN故障怎么办？", "请再说明一次"]


@pytest.mark.parametrize("action", ["retrieve", "clarify", "boundary"])
async def test_p1_route(case_paths, action):
    output = understanding(action, "VPN故障" if action == "retrieve" else None,
                           "请补充现象" if action == "clarify" else None)
    async with application(case_paths, [output]) as (rt, client, chat, emb, rank, budget, clock, app):
        emb.outputs.append([[1., 0., 0.]])
        first = await create(client)
        job = await finish(rt, client, first["job_id"])
        assert job["status"] == "succeeded", job
        trace = data(await client.get(f'/api/tasks/{first["task_id"]}/messages/{job["result"]["message_id"]}/trace'))
        tools = [e for e in trace["events"] if e["type"] == "tool_call"]
        assert len(tools) == (1 if action == "retrieve" else 0)
        if action != "retrieve":
            assert not emb.calls and not rank.calls
        else:
            assert not emb.calls or emb.calls[0]["texts"] == ["VPN故障"]


async def test_p2_illegal_action_bounded(case_paths):
    async with application(case_paths, [understanding("shell")] * 2) as (rt, client, chat, emb, rank, *_):
        first = await create(client)
        job = await finish(rt, client, first["job_id"])
        assert job["status"] == "failed"
        assert len(chat.calls) == 2
        assert not emb.calls and not rank.calls
        assert all(c["purpose"] == "understand" for c in chat.calls)


@pytest.mark.parametrize("limit", ["deadline", "calls", "steps"])
async def test_p5_stop(case_paths, limit):
    options = {"agent_max_steps": 1} if limit == "steps" else {}
    async with application(case_paths, [understanding()], max_calls=0 if limit == "calls" else 100,
                           **options) as (rt, client, chat, emb, rank, budget, clock, app):
        first = await create(client)
        if limit == "deadline":
            clock.advance(121)
            assert await rt.worker.expire_due() == 1
            assert await rt.worker.expire_due() == 0
            assert await rt.worker.run_once(job_id=first["job_id"]) is None
            assert not chat.calls
        else:
            await finish(rt, client, first["job_id"])
        job = data(await client.get(f'/api/jobs/{first["job_id"]}'))
        if job["status"] != "failed":
            assert job["status"] == "succeeded"
            result = job["result"]
            trace = data(await client.get(f'/api/tasks/{first["task_id"]}/messages/{result["message_id"]}/trace'))
            assert trace["route"] == "unavailable"
            assert result["sources"] == []
        assert not emb.calls and not rank.calls
        if limit == "calls":
            assert not chat.calls


@pytest.mark.parametrize("scenario", ["empty", "budget", "no_hit"])
async def test_k2_retrieval_boundaries(case_paths, scenario):
    from src.agents.tools.retrieve import retrieve
    async with application(case_paths, max_calls=0 if scenario == "budget" else 100) as (rt, client, chat, emb, rank, budget, clock, app):
        emb.outputs.append([[1., 0.] if scenario == "dimension" else [1., 0., 0.]])
        deps = replace(rt.retrieval_dependencies, run_id="case-k2", deadline=clock.now()+timedelta(seconds=60),
                       limits=replace(rt.retrieval_dependencies.limits, embedding_dimension=3))
        result = plain(await retrieve("" if scenario == "empty" else "VPN故障", deps))
        if scenario in {"empty", "budget"}:
            assert result["ok"] is False
            assert result["error_code"] == ("INVALID_INPUT" if scenario == "empty" else "BUDGET_EXHAUSTED")
            assert not emb.calls and not rank.calls
        elif scenario == "no_hit":
            assert result["ok"] is True
            assert result["sections"] == result["qa_candidates"] == result["candidates"] == []


@pytest.mark.parametrize("scenario", ["active", "disabled", "dimension", "rerank_failure"])
async def test_k1_k2_sql_snapshot(case_paths, scenario):
    from src.agents.tools.retrieve import retrieve
    from src.modules.task.ports import DependencyUnavailable, RankedItem
    async with application(case_paths) as (rt, client, chat, emb, rank, budget, clock, app):
        accepted, detail = await upload(rt, client, chat, emb, "travel.md", "# 差旅\n差旅住宿上限500元；专名VPN-E731需登记。")
        if scenario == "disabled":
            data(await client.patch(f'/api/documents/{accepted["document_id"]}/enabled',
                                    json={"enabled": False}, headers=headers()))
        emb.outputs.append([[1., 0.] if scenario == "dimension" else [1., 0., 0.]])
        rank.outputs.append(DependencyUnavailable("injected rerank failure") if scenario == "rerank_failure"
                            else [RankedItem(index=0, relevance_score=1.0)])
        deps = replace(rt.retrieval_dependencies, run_id="case-k1", deadline=clock.now()+timedelta(seconds=60),
                       limits=replace(rt.retrieval_dependencies.limits, embedding_dimension=3))
        result = plain(await retrieve("VPN-E731", deps))
        if scenario == "disabled":
            assert result["ok"] is True and result["sections"] == []
            assert result["qa_candidates"] == result["candidates"] == []
        elif scenario in {"dimension", "rerank_failure"}:
            assert result["ok"] is False
            if scenario == "rerank_failure":
                assert result["error_code"] == "DEPENDENCY_UNAVAILABLE"
        else:
            assert result["ok"] is True and result["sections"]
            assert any(c["keyword_rank"] is not None for c in result["candidates"])
            ids = {s["section_id"] for s in result["sections"]}
            assert all(c["section_id"] in ids for c in result["candidates"])
            assert any("差旅住宿上限500元" in s["content"] for s in result["sections"])


@pytest.mark.parametrize("case", ["answer", "insufficient", "bad_selection", "no_source", "number_warning"])
async def test_p3_p4_p6_real_graph_fake_model(case_paths, case):
    from src.modules.task.ports import RankedItem
    async with application(case_paths) as (rt, client, chat, emb, rank, budget, clock, app):
        await upload(rt, client, chat, emb)
        chat.outputs.append(understanding())
        if case == "bad_selection":
            chat.outputs.extend([judgment(use=[True, False])] * 2)
        elif case == "insufficient":
            chat.outputs.append(judgment("insufficient", use=[False]))
        else:
            chat.outputs.append(judgment())
            if case == "no_source":
                chat.outputs.extend([answer(use=[False])] * 2)
            else:
                chat.outputs.append(answer("请重启客户端，等待999分钟" if case == "number_warning" else "请重启客户端"))
        emb.outputs.append([[1., 0., 0.]])
        rank.outputs.append([RankedItem(index=0, relevance_score=1.0)])
        first = await create(client)
        job = await finish(rt, client, first["job_id"])
        assert job["status"] == "succeeded", job
        result = job["result"]
        trace = data(await client.get(f'/api/tasks/{first["task_id"]}/messages/{result["message_id"]}/trace'))
        expected = {"answer": "answer", "number_warning": "answer", "insufficient": "no_knowledge",
                    "bad_selection": "unavailable", "no_source": "unavailable"}[case]
        assert trace["route"] == expected
        if case in {"answer", "number_warning"}:
            assert result["sources"]
        else:
            assert result["sources"] == []
        if case == "number_warning":
            assert trace["warnings"]
            assert result["text"] == "请重启客户端，等待999分钟"
        judge_call = next(c for c in chat.calls if c["purpose"] == "judge")
        assert "VPN故障请重启客户端" in json.dumps(judge_call["messages"], ensure_ascii=False)


@pytest.mark.parametrize("decision", ["qa", "conflict"])
async def test_p3_qa_and_same_section_conflict(case_paths, decision):
    from src.modules.task.ports import RankedItem
    from src.db.models import QAPairRow
    async with application(case_paths) as (rt, client, chat, emb, rank, budget, clock, app):
        _, detail = await upload(rt, client, chat, emb, content="# VPN\n故障请重启客户端。故障禁止重启客户端。")
        snapshot = plain(await rt.agent_dependencies.knowledge.snapshot())
        section = snapshot["sections"][0]
        async with rt.session_factory() as session:
            session.add(QAPairRow(id=str(uuid4()), section_id=section["section_id"],
                question="VPN故障怎么办？", similar_questions=[], answer="故障请重启客户端。",
                embedding=[1., 0., 0.]))
            await session.commit()
        content = section["content"]
        first_quote, second_quote = "故障请重启客户端。", "故障禁止重启客户端。"
        spans = [{"section_index": 0, "start": content.index(q), "end": content.index(q)+len(q)}
                 for q in (first_quote, second_quote)]
        chat.outputs.extend([understanding(), judgment(decision, qa=[decision == "qa"],
            spans=spans if decision == "conflict" else [])])
        emb.outputs.append([[1., 0., 0.]])
        rank.outputs.append([RankedItem(index=0, relevance_score=1.)])
        created = await create(client)
        job = await finish(rt, client, created["job_id"])
        assert job["status"] == "succeeded", job
        result = job["result"]
        trace = data(await client.get(f'/api/tasks/{created["task_id"]}/messages/{result["message_id"]}/trace'))
        assert trace["route"] == ("qa_direct" if decision == "qa" else "conflict")
        assert len(result["sources"]) == 1
        assert not any(c["purpose"] == "generate" for c in chat.calls)
        if decision == "conflict":
            assert [e["quote"] for e in result["conflict_evidence"]] == [first_quote, second_quote]
            assert trace["issues"][0]["answered"] is False
        else:
            assert result["text"] == first_quote
        judge = next(c for c in chat.calls if c["purpose"] == "judge")
        assert content in "\n".join(m["content"] for m in judge["messages"]) or content in json.dumps(judge["messages"], ensure_ascii=False).replace("\\n", "\n")


async def test_k1_staging_excluded_from_sql_snapshot(case_paths):
    from src.db.models import DocumentVersionRow
    async with application(case_paths) as (rt, client, chat, emb, *_):
        await upload(rt, client, chat, emb)
        before = plain(await rt.agent_dependencies.knowledge.snapshot())
        assert before["sections"]
        version_id = before["sections"][0]["version_id"]
        async with rt.session_factory() as session:
            version = await session.get(DocumentVersionRow, version_id)
            version.status = "staging"
            await session.commit()
        after = plain(await rt.agent_dependencies.knowledge.snapshot())
        assert after["sections"] == after["chunks"] == after["qa_pairs"] == []
