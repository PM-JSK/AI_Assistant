"""Read-only hybrid retrieval; every candidate retains its original section."""
import asyncio
from collections import Counter
from dataclasses import asdict
from decimal import Decimal
import logging
import math
import re
from uuid import uuid4

from src.agents.dependencies import RetrievalDependencies
from src.modules.task.ports import BudgetExhausted, DependencyUnavailable

logger = logging.getLogger(__name__)


def tokens(text):
    # Preserve error codes and proper names; Chinese characters also match without spaces.
    return re.findall(r"[a-z0-9_-]+|[\u3400-\u9fff]", text.lower())


def cosine(left, right, dimension):
    if len(left) != dimension or len(right) != dimension:
        raise ValueError("向量维度不符")
    if not all(math.isfinite(x) for x in [*left, *right]):
        raise ValueError("向量含非法数值")
    norm = math.sqrt(sum(x*x for x in left)*sum(x*x for x in right))
    return sum(x*y for x, y in zip(left, right)) / norm if norm else 0.0


def keyword_scores(query, chunks):
    documents = [Counter(tokens(c.content)) for c in chunks]
    mean_length = sum(sum(d.values()) for d in documents) / max(1, len(documents))
    scores = []
    for document in documents:
        score = 0.0
        for term in set(tokens(query)):
            frequency = document[term]
            if not frequency:
                continue
            df = sum(term in d for d in documents)
            idf = math.log(1 + (len(documents)-df+0.5)/(df+0.5))
            score += idf*frequency*2.5/(frequency+1.5*(0.25+0.75*sum(document.values())/mean_length))
        scores.append(score)
    return scores


async def retrieve(query: str, deps: RetrievalDependencies) -> dict:
    """只读检索启用文档及标准问答，供依据判断；不查实时状态、不联网搜索、不修改文档。"""
    candidates = []
    def failure(code, message):
        logger.info("检索失败 run_id=%s code=%s rankings=%s", deps.run_id, code, candidates)
        return dict(ok=False, error_code=code, message=message, retryable=False)
    if not isinstance(query, str) or not query.strip():
        return failure("INVALID_INPUT", "查询不能为空")
    def timeout():
        remaining = (deps.deadline-deps.clock.now()).total_seconds()
        if remaining <= 0:
            raise TimeoutError
        return min(deps.model_timeout, remaining)
    async def paid(service, operation):
        timeout()
        port = deps.embedding if service == "embedding" else deps.rerank
        if not getattr(port, "manages_budget", False):
            # Only explicit test ports use the zero-price counting estimator.
            await deps.budget.reserve(run_id=deps.run_id, call_id=str(uuid4()), service=service,
                                      upper_bound_cny=Decimal("0"))
        result = await asyncio.wait_for(operation(), timeout=timeout())
        timeout()
        return result
    try:
        timeout()
        async with asyncio.timeout(min(60.0, (deps.deadline-deps.clock.now()).total_seconds())):
            snapshot = await deps.knowledge.snapshot()
            result = dict(ok=True, knowledge_revision=snapshot.revision, sections=[], qa_candidates=[], candidates=[])
            vectors = await paid("embedding", lambda: deps.embedding.embed(texts=[query], timeout=timeout()))
            if len(vectors) != 1:
                raise ValueError("查询向量数量不符")
            vector = vectors[0]
            limits = deps.limits
            sections = {s.section_id: s for s in snapshot.sections}
            scores = [cosine(vector, c.embedding, limits.embedding_dimension) for c in snapshot.chunks]
            keywords = keyword_scores(query, snapshot.chunks)
            vr = {i: rank for rank, i in enumerate(sorted(range(len(scores)), key=lambda i: -scores[i])[:limits.vector_top_k], 1) if scores[i] > 0}
            kr = {i: rank for rank, i in enumerate(sorted(range(len(keywords)), key=lambda i: -keywords[i])[:limits.keyword_top_k], 1) if keywords[i] > 0}
            fusion = {i: (limits.vector_weight/(limits.rrf_k+vr[i]) if i in vr else 0) + (limits.keyword_weight/(limits.rrf_k+kr[i]) if i in kr else 0) for i in vr.keys() | kr.keys()}
            selected = sorted(fusion, key=lambda i: (-fusion[i], i))[:limits.rrf_top_n]
            for i in selected:
                chunk = snapshot.chunks[i]
                section = sections[chunk.section_id]
                candidates.append(dict(chunk_id=chunk.chunk_id, section_id=chunk.section_id, version_id=section.version_id, vector_rank=vr.get(i), keyword_rank=kr.get(i), rrf_score=fusion[i], rerank_score=None))
            if selected:
                ranked = await paid("rerank", lambda: deps.rerank.rank(query=query, documents=[snapshot.chunks[i].content for i in selected], timeout=timeout()))
                seen = set()
                ordered = []
                for item in ranked:
                    if item.index in seen or not 0 <= item.index < len(selected) or not math.isfinite(item.relevance_score):
                        raise ValueError("重排结果非法")
                    seen.add(item.index)
                    candidate = candidates[item.index]
                    candidate['rerank_score'] = item.relevance_score
                    ordered.append(candidate)
                result['candidates'] = ordered
                for candidate in ordered:
                    section = asdict(sections[candidate['section_id']])
                    if section not in result['sections']:
                        result['sections'].append(section)
            for qa in snapshot.qa_pairs:
                score = cosine(vector, qa.embedding, limits.embedding_dimension)
                if score >= limits.qa_threshold:
                    section = sections[qa.section_id]
                    result['qa_candidates'].append(dict(qa_id=qa.qa_id, section_id=qa.section_id, version_id=section.version_id, question=qa.question, answer=qa.answer, score=score))
                    if asdict(section) not in result['sections']:
                        result['sections'].append(asdict(section))
            return result
    except BudgetExhausted:
        return failure("BUDGET_EXHAUSTED", "调用预算不足")
    except TimeoutError:
        return failure("DEADLINE", "检索期限已到")
    except (DependencyUnavailable, ValueError, TypeError, KeyError):
        return failure("DEPENDENCY_UNAVAILABLE", "检索依赖失败或向量维度不符")
    except Exception:
        return failure("STORAGE_ERROR", "知识读取失败")
